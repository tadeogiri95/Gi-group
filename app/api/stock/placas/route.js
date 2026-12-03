// /api/stock/placas — 🪚 Placas por asignar (pedido de Tadeo, 03/12;
// migración 224 opcional). Reglas del cálculo en app/lib/placasPorAsignar.js.
// Solo la oficina.
//
// GET  → por placa: lo que el operario cortó sin OT, y para cada OT que la
//        necesita cuánto avanzó el corte (piezas escaneadas en Corte), cuánto
//        le toca, lo ya asignado y la propuesta de reparto. También los
//        materiales de pieza a los que Gypi no les encontró placa.
// POST { accion: "asignar", sku, renglones: [{ ot, cantidad }] } → anula los
//        consumos por asignar de esa placa y crea los consumos con su OT (y
//        lo que sobra, otra vez por asignar), con la fecha y quién cortó.
//      { accion: "elegir", material, sku } → recuerda la placa de un material.
// Con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { placasPorAsignarBody } from "../../../lib/schemas";
import { sbGet, sbGetAll, sbPost, sbPatch, sbHeaders } from "../../../lib/sbHelpers";
import { broadcastRefresh } from "../../../lib/broadcast";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { reglasPieza } from "../../../lib/piezas";
import { claseMaterialMrp } from "../../../lib/materialMrp";
import {
  PREFIJO_POR_ASIGNAR, esPorAsignar, etapaCorte, claveMaterial, placaDelMaterial, avanceCorte,
  necesidadesPorOt, asignadoPorOt, placasPorAsignar, partirCortes,
} from "../../../lib/placasPorAsignar";
import { logger } from "../../../lib/logger";

const LOTE = 100;
const leer = (sesion, path, maxFilas = 100000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const enLista = (vals) => `in.(${[...new Set(vals)].map((v) => `"${String(v).replace(/["\\]/g, "")}"`).join(",")})`;
const lista = (vals) => encodeURIComponent(enLista(vals));
const filtroPorAsignar = `tipo=eq.consumo&anulado=eq.false&ot=is.null&notas=like.${encodeURIComponent(`${PREFIJO_POR_ASIGNAR}*`)}`;
const CAMPOS_CORTE = "id,sku,nombre,unidad,division,cantidad,fecha,created_at,notas,empleado_id,legajo,empleado_nombre,tipo,ot,anulado";

/** ¿Falta la migración 224? Sin ella la placa elegida no se recuerda. */
const falta224 = (err) => /placa_articulos/.test(String(err?.message)) && /does not exist|could not find|PGRST20[45]|42P01/i.test(String(err?.message));

async function permiso(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_GESTION.has(sesion.rol)) return { response: NextResponse.json({ error: "Las placas cortadas las asigna la oficina" }, { status: 403 }) };
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { response: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "stock");
  if (sinModulo) return { response: sinModulo };
  return { sesion };
}

/** Lee de a lotes cuando la lista es larga (la URL tiene un límite). */
async function porLotes(valores, leerLote) {
  const out = [];
  const unicos = [...new Set(valores)];
  for (let i = 0; i < unicos.length; i += LOTE) out.push(...(await leerLote(unicos.slice(i, i + LOTE))));
  return out;
}

async function recordados(sesion) {
  try {
    const filas = await leer(sesion, `placa_articulos?empresa_id=eq.${sesion.empresa_id}&select=material,sku`, 5000);
    return { mapa: new Map(filas.map((f) => [f.material, f.sku])), falta224: false };
  } catch (err) {
    if (falta224(err)) return { mapa: new Map(), falta224: true };
    throw err;
  }
}

export async function GET(request) {
  try {
    const { sesion, response } = await permiso(request);
    if (response) return response;
    const e = sesion.empresa_id;

    const cortes = (await leer(sesion, `movimientos_stock?empresa_id=eq.${e}&${filtroPorAsignar}&select=${CAMPOS_CORTE}&order=id.asc`)).filter(esPorAsignar);
    if (!cortes.length) return NextResponse.json({ placas: [], materiales: [] });
    const skus = [...new Set(cortes.map((c) => c.sku))];

    const etapas = (await sbGet(`etapas?empresa_id=eq.${e}&select=codigo,nombre,orden,activa,por_pieza,columna_pieza`, { sesion })) || [];
    const corte = etapaCorte(reglasPieza(etapas));

    const [necesidades, cambios, asignados, articulos, rec] = await Promise.all([
      porLotes(skus, (l) => leer(sesion, `necesidades_stock?empresa_id=eq.${e}&sku=${lista(l)}&select=ot,sku,cantidad,obra_terminada`)),
      porLotes(skus, (l) => leer(sesion, `necesidades_cambios?empresa_id=eq.${e}&sku=${lista(l)}&select=id,ot,sku,cantidad,created_at`)).catch(() => []),
      porLotes(skus, (l) => leer(sesion, `movimientos_stock?empresa_id=eq.${e}&sku=${lista(l)}&anulado=eq.false&tipo=in.(consumo,devolucion)&ot=not.is.null&select=ot,sku,cantidad,tipo,anulado`)),
      leer(sesion, `articulos_stock?empresa_id=eq.${e}&activo=eq.true&select=sku,nombre,unidad,division,familia,activo&order=sku.asc`, 20000),
      recordados(sesion),
    ]);
    const nec = necesidadesPorOt(necesidades, cambios);
    const ots = [...nec.keys()];

    // Todas las placas que necesita cada OT (no solo las por asignar), para
    // saber bien qué placa es cada material de sus piezas
    const placas = articulos.filter((a) => ["placa", "fondo"].includes(claseMaterialMrp(a)));
    const porSku = new Map(articulos.map((a) => [a.sku, a]));
    const otrasNec = ots.length
      ? await porLotes(ots, (l) => leer(sesion, `necesidades_stock?empresa_id=eq.${e}&ot=${lista(l)}&select=ot,sku`))
      : [];
    const placasDeOt = new Map();
    for (const n of otrasNec) {
      const a = porSku.get(n.sku);
      if (!a || !["placa", "fondo"].includes(claseMaterialMrp(a))) continue;
      const ot = String(n.ot);
      if (!placasDeOt.has(ot)) placasDeOt.set(ot, new Map());
      placasDeOt.get(ot).set(a.sku, a);
    }

    let piezas = [];
    let cortadas = new Set();
    if (corte && ots.length) {
      [piezas, cortadas] = await Promise.all([
        porLotes(ots, (l) => leer(sesion, `piezas_ot?empresa_id=eq.${e}&ot=${lista(l)}&select=id,ot,material,l1,l2&order=id.asc`)),
        porLotes(ots, (l) => leer(sesion, `pasos_pieza?empresa_id=eq.${e}&etapa=eq.${corte.codigo}&ot=${lista(l)}&select=pieza_id`))
          .then((f) => new Set(f.map((p) => Number(p.pieza_id)))),
      ]);
    }

    // Qué placa es cada material de cada OT
    const elegidos = new Map();
    const materiales = [];
    const skuDe = (ot, material) => {
      const k = `${ot}|${claveMaterial(material)}`;
      if (!elegidos.has(k)) {
        const r = placaDelMaterial({ material, deLaOt: [...(placasDeOt.get(ot)?.values() || [])], recordados: rec.mapa, catalogo: placas });
        elegidos.set(k, r);
        if (!r.sku) materiales.push({ ot, material, opciones: r.opciones.slice(0, 20).map((a) => ({ sku: a.sku, nombre: a.nombre })) });
      }
      return elegidos.get(k).sku;
    };
    const avance = avanceCorte({ piezas, cortadas, skuDe });
    const resultado = placasPorAsignar({ porAsignar: cortes, necesidades: nec, asignado: asignadoPorOt(asignados), avance });

    // Un material sin placa importa si es de una OT que necesita algo por asignar
    const otsConPorAsignar = new Set(ots.filter((ot) => skus.some((s) => nec.get(ot)?.get(s) > 0)));
    const resumen = (a) => (a ? { sku: a.sku, nombre: a.nombre, unidad: a.unidad || null } : null);
    return NextResponse.json({
      placas: resultado.map((p) => ({
        ...p,
        articulo: resumen(porSku.get(p.sku)) || { sku: p.sku, nombre: p.cortes[0]?.nombre || p.sku, unidad: p.cortes[0]?.unidad || null },
        cortes: p.cortes.map((c) => ({ id: c.id, cantidad: Number(c.cantidad), fecha: c.fecha || String(c.created_at || "").slice(0, 10), empleado: c.empleado_nombre || null })),
      })),
      materiales: materiales.filter((m) => otsConPorAsignar.has(m.ot)),
      sinEtapaCorte: !corte,
      falta224: rec.falta224,
      // Para elegir a mano la placa de un material
      catalogo: placas.slice(0, 3000).map(resumen),
    });
  } catch (err) {
    logger.error("[stock/placas] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

/** Guarda (o cambia) la placa de un material. */
async function recordar(sesion, material, sku) {
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/placa_articulos?on_conflict=empresa_id,material`, {
    method: "POST",
    headers: await sbHeaders({ sesion }, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify([{ empresa_id: sesion.empresa_id, material: claveMaterial(material), sku, updated_at: new Date().toISOString() }]),
  });
  if (!r.ok) throw new Error(`POST placa_articulos: ${await r.text()}`);
}

export async function POST(request) {
  try {
    const { sesion, response } = await permiso(request);
    if (response) return response;
    let raw;
    try { raw = await request.json(); } catch { return NextResponse.json({ error: "Datos inválidos" }, { status: 400 }); }
    const parsed = validateBody(placasPorAsignarBody, raw);
    if (parsed.error) return parsed.response;
    const datos = parsed.data;
    const e = sesion.empresa_id;
    const opts = { sesion };

    const [articulo] = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(datos.sku)}&select=sku,activo&limit=1`, opts)) || [];
    if (!articulo || articulo.activo === false) return NextResponse.json({ error: `El artículo ${datos.sku} no está en el stock. Puede que falte sincronizar la planilla.` }, { status: 404 });

    if (datos.accion === "elegir") {
      try {
        await recordar(sesion, datos.material, datos.sku);
      } catch (err) {
        if (falta224(err)) return NextResponse.json({ error: "Para recordar la placa de un material falta correr la migración 224 en Supabase." }, { status: 409 });
        throw err;
      }
      return NextResponse.json({ ok: true });
    }

    const ots = datos.renglones.map((r) => r.ot);
    const proyectos = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=${lista(ots)}&select=ot`, opts)) || [];
    const existe = new Set(proyectos.map((p) => String(p.ot)));
    const falta = ots.find((ot) => !existe.has(String(ot)));
    if (falta) return NextResponse.json({ error: `No encontré la OT ${falta}` }, { status: 404 });

    const cortes = (await leer(sesion, `movimientos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(datos.sku)}&${filtroPorAsignar}&select=${CAMPOS_CORTE}&order=id.asc`)).filter(esPorAsignar);
    if (!cortes.length) return NextResponse.json({ error: "Ya no hay placas por asignar de ese artículo. Actualizá la pantalla." }, { status: 409 });
    const partes = partirCortes(cortes, datos.renglones);
    if (partes.error) return NextResponse.json({ error: partes.error }, { status: 400 });

    const base = (c) => ({
      empresa_id: e, tipo: "consumo", sku: c.sku, nombre: c.nombre ?? null, unidad: c.unidad ?? null, division: c.division ?? null,
      empleado_id: c.empleado_id ?? null, legajo: c.legajo ?? null, empleado_nombre: c.empleado_nombre ?? null,
      ...(c.fecha ? { fecha: c.fecha } : {}),
    });
    const filas = [
      ...partes.nuevos.map((n) => ({ ...base(n.corte), cantidad: n.cantidad, ot: n.ot, notas: `Placas cortadas, asignadas con los escaneos de Corte (corte #${n.corte.id})`.slice(0, 300) })),
      ...partes.resto.map((r) => ({ ...base(r.corte), cantidad: r.cantidad, ot: null, notas: r.corte.notas })),
    ];

    // Primero se anulan los por asignar (si otro ya los asignó, no se duplica)
    const ids = cortes.map((c) => c.id);
    const anulados = (await sbPatch(`movimientos_stock?empresa_id=eq.${e}&id=in.(${ids.join(",")})&anulado=eq.false`, {
      anulado: true, anulado_por: sesion.empleado_id || null, anulado_at: new Date().toISOString(),
    }, opts)) || [];
    if (anulados.length !== ids.length) {
      const volver = anulados.map((a) => a.id);
      if (volver.length) await sbPatch(`movimientos_stock?empresa_id=eq.${e}&id=in.(${volver.join(",")})`, { anulado: false, anulado_por: null, anulado_at: null }, opts);
      return NextResponse.json({ error: "Alguien más asignó estas placas recién. Actualizá la pantalla." }, { status: 409 });
    }
    try {
      await sbPost("movimientos_stock", filas, opts);
    } catch (err) {
      await sbPatch(`movimientos_stock?empresa_id=eq.${e}&id=in.(${ids.join(",")})`, { anulado: false, anulado_por: null, anulado_at: null }, opts);
      throw err;
    }
    broadcastRefresh(e, "movimientos_stock");
    const asignado = Math.round(partes.nuevos.reduce((s, n) => s + n.cantidad, 0) * 1000) / 1000;
    const quedan = Math.round(partes.resto.reduce((s, r) => s + r.cantidad, 0) * 1000) / 1000;
    return NextResponse.json({ ok: true, asignado, quedan, ots: [...new Set(partes.nuevos.map((n) => n.ot))] });
  } catch (err) {
    logger.error("[stock/placas] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

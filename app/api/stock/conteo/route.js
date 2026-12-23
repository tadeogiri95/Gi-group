// /api/stock/conteo — 🔢 Contar stock (plan de control de inventario del
// 15/12, parte 2; migración 243). Reglas en app/lib/conteoStock.js.
//
// GET  → { para_contar, guiado, ultimos, exactitud, hoy }: guiado son los 20
//        artículos más usados y cuáles ya se contaron en el mes (U3, 22/12); lo que conviene contar (sin
//        precios: el valor solo ordena), los últimos 20 conteos, cuántos
//        coincidieron en los últimos 30 días y cuántos se contaron hoy entre
//        todos, con la meta del día (B5, auditoría 17/12).
// POST { renglones: [{ sku, contado }], notas?, op_id? } → por cada artículo
//        mira lo que tiene Gypi (planilla + lo cargado después), anota el
//        conteo y, si no coincide, carga solo el ajuste por la diferencia
//        (motor único de movimientos, así llega a la planilla MRP).
//        Cualquiera de la empresa puede contar: el ajuste lo arma Gypi con
//        lo contado, no lo escribe la persona. Sin la 243, 409 sin tocar nada.
// Todo con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { conteoStockBody } from "../../../lib/schemas";
import { sbGet, sbGetAll, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { registrarMovimientos, quienCarga, enLista } from "../../../lib/stockMotor";
import { revisarStockEmpresa, cambiosDesdeSync } from "../../../lib/avisoSinStockServidor";
import { CLAVE_STOCK_CSV } from "../../../lib/stock";
import { hoyMovimiento } from "../../../lib/movimientosStock";
import { diferenciaConteo, coincide, notaAjusteConteo, paraContar, conteoGuiado, exactitud, DIAS_RETIROS, DIAS_MAS_USADOS, DIAS_RECONTAR_VALOR, META_CONTEO_DIARIA } from "../../../lib/conteoStock";

const falta243 = (err) => /conteos_stock/.test(String(err?.message)) && /42P01|does not exist|PGRST205|schema cache/.test(String(err?.message));
const AVISO_243 = "Para contar stock falta correr la migración 243 en Supabase.";

async function entrar(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { res: respuestaNoAutorizado() };
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { res: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "stock");
  if (sinModulo) return { res: sinModulo };
  return { sesion };
}

const diaHace = (n) => hoyMovimiento(new Date(Date.now() - n * 86400000));
const haceDias = (n) => new Date(Date.now() - n * 86400000).toISOString();

export async function GET(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const e = sesion.empresa_id;
    const leer = (path) => sbGetAll(path, { sesion, maxFilas: 20000 }).then((r) => r.data || []);

    let conteos;
    try {
      conteos = await leer(`conteos_stock?empresa_id=eq.${e}&created_at=gte.${encodeURIComponent(haceDias(DIAS_RECONTAR_VALOR))}&select=id,sku,nombre,unidad,contado,sistema,diferencia,empleado_nombre,fecha,created_at&order=created_at.desc,id.desc`);
    } catch (err) {
      if (falta243(err)) return NextResponse.json({ error: AVISO_243, falta_migracion: 243 }, { status: 409 });
      throw err;
    }
    const leerArticulos = (extra) => leer(`articulos_stock?empresa_id=eq.${e}&activo=eq.true&select=sku,nombre,unidad,familia,stock,ultimo_precio,activo${extra}&order=sku.asc`);
    const [articulos, cfg, retiros90] = await Promise.all([
      // Sin la migración 211 no hay fotos: la lista sale igual
      leerArticulos(",foto_url").catch(() => leerArticulos("")),
      sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_STOCK_CSV}&select=valor&limit=1`, { silent: true, fallback: [] }),
      leer(`movimientos_stock?empresa_id=eq.${e}&tipo=eq.consumo&anulado=eq.false&fecha=gte.${diaHace(DIAS_MAS_USADOS)}&select=sku,fecha&order=id.asc`).catch(() => []),
    ]);
    const retiros = retiros90.filter((m) => String(m.fecha).slice(0, 10) >= diaHace(DIAS_RETIROS));
    const cambios = await cambiosDesdeSync(sesion, cfg?.[0]?.valor?.movs_incluidos, null);
    const hay = new Map(articulos.map((a) => [a.sku, Math.round(((Number(a.stock) || 0) + (cambios.get(a.sku) || 0)) * 1000) / 1000]));
    return NextResponse.json({
      ok: true,
      para_contar: paraContar({ articulos, hay, retiros, conteos }),
      guiado: conteoGuiado({ articulos, retiros: retiros90, conteos }),
      ultimos: conteos.slice(0, 20),
      exactitud: exactitud(conteos),
      hoy: { fecha: hoyMovimiento(), contados: new Set(conteos.filter((c) => c.fecha === hoyMovimiento()).map((c) => c.sku)).size, meta: META_CONTEO_DIARIA },
    });
  } catch (err) {
    logger.error("[stock/conteo] GET error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(conteoStockBody, raw);
    if (parsed.response) return parsed.response;
    const datos = parsed.data;
    const e = sesion.empresa_id;

    // Sin la 243 no se toca nada (ni el ajuste)
    try {
      await sbGet(`conteos_stock?empresa_id=eq.${e}&select=id&limit=0`, { sesion });
    } catch (err) {
      if (falta243(err)) return NextResponse.json({ error: AVISO_243, falta_migracion: 243 }, { status: 409 });
      throw err;
    }

    // El mismo artículo dos veces en la misma carga: vale el último
    const porSku = new Map(datos.renglones.map((r) => [r.sku, r.contado]));
    const skus = [...porSku.keys()];
    const [articulos, revision] = await Promise.all([
      sbGet(`articulos_stock?empresa_id=eq.${e}&sku=${encodeURIComponent(enLista(skus))}&select=sku,nombre,unidad,division,activo`, { sesion }),
      revisarStockEmpresa(sesion, skus.map((sku) => ({ sku, cantidad: 0 }))),
    ]);
    const art = new Map((articulos || []).map((a) => [a.sku, a]));
    const faltan = skus.filter((s) => !art.has(s));
    if (faltan.length) return NextResponse.json({ error: `El artículo ${faltan[0]} no está en el stock. Puede que falte sincronizar la planilla.` }, { status: 404 });
    const sistema = new Map(revision.map((r) => [r.sku, r.hay]));

    const quien = await quienCarga(sesion);
    const fecha = hoyMovimiento();
    const resultados = [];
    for (const [i, sku] of skus.entries()) {
      const a = art.get(sku);
      const contado = porSku.get(sku);
      const tenia = sistema.get(sku) ?? 0;
      const diferencia = diferenciaConteo(contado, tenia);
      let movimiento = null;
      let ya = false;
      if (!coincide(diferencia)) {
        const r = await registrarMovimientos(sesion, {
          tipo: "ajuste", sku, nombre: a.nombre ?? null, unidad: a.unidad ?? null, division: a.division ?? null,
          cantidad: diferencia, ot: null, notas: [notaAjusteConteo(contado, tenia), datos.notas].filter(Boolean).join(" · ").slice(0, 300),
          ...quien, fecha,
        }, { opIds: datos.op_id ? [`${datos.op_id}-${i + 1}`] : [] });
        movimiento = r.filas[0] || null;
        ya = r.ya;
      }
      // Un reintento del mismo conteo (señal cortada) no se anota dos veces
      if (!ya) {
        await sbPost("conteos_stock", {
          empresa_id: e, sku, nombre: a.nombre ?? null, unidad: a.unidad ?? null,
          contado, sistema: tenia, diferencia, movimiento_id: movimiento?.id ?? null,
          notas: datos.notas, empleado_id: quien.empleado_id, empleado_nombre: quien.empleado_nombre, fecha,
        }, { sesion });
      }
      resultados.push({ sku, nombre: a.nombre || sku, unidad: a.unidad || null, contado, sistema: tenia, diferencia, ajuste: !coincide(diferencia) });
    }
    return NextResponse.json({ ok: true, resultados });
  } catch (err) {
    logger.error("[stock/conteo] POST error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

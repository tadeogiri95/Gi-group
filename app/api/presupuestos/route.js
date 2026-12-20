// /api/presupuestos — 🧮 Presupuestero (pedido de Tadeo, 10/12; migración 233;
// reglas en app/lib/presupuestos.js).
//
//   GET              → { presupuestos, siguiente: { anio, numero } } la lista
//                      (sin los ítems) y el número que sigue en el año.
//   GET ?id=N        → { presupuesto, empresa } entero, con sus ítems, y los
//                      datos de la empresa (nombre, razón social, CUIT, logo)
//                      para el cómputo y el resumen del cliente.
//   GET ?clientes=1  → { clientes } los clientes de la agenda con sus datos de
//                      contacto (y las personas que todavía no son nada).
//   GET ?articulos=1 → { articulos, costo_hora } los artículos del MRP con su
//                      familia, unidad y último precio, y el valor hora de la
//                      empresa (Más → Producción → Costo) para computar.
//   POST  { codigo, cliente, fecha } → crea P-Año-N°-Versión (400 si el formato no va, 409 si ya existe)
//         con los valores generales de arranque (el valor hora de hoy) y el
//         contacto y las condiciones del último presupuesto (para no
//         escribirlos cada vez).
//   POST  { accion: "confirmar_precio", presupuesto_id, sku, precio } → el
//         precio cambiado queda en el historial del artículo como el más
//         reciente (precios_articulos, origen 'presupuesto', migración 234).
//   POST  { accion: "nueva_version", id } → copia el presupuesto como la
//         versión que sigue (P-2026-225 → P-2026-225-1 → -2…), en Borrador.
//   POST  { accion: "cliente", clave?, datos?, es_otro?, editar? } → elige,
//         da de alta o corrige un cliente de la agenda (presupuestoClientesServidor.js).
//   PATCH { id, cliente, cliente_id, fecha, items, ajustes, estado } → guarda el presupuesto entero.
//   DELETE ?id=N → lo elimina para siempre (11/12; solo Dueño y Administración).
//                  Queda una copia entera en el historial de auditoría.
//
// Entran la oficina (Dueño, Supervisor y Administración) y las personas del
// área Diseño, que pueden ser operarios. Por eso todo va con la clave del
// servidor, después de controlar acá quién pregunta y filtrando siempre por
// su empresa: la tabla (233) no se deja leer con el pase del usuario, y los
// precios (164) con el pase solo los ve la oficina.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { presupuestoCrearBody, presupuestoGuardarBody, presupuestoConfirmarPrecioBody, presupuestoNuevaVersionBody, presupuestoClienteBody, presupuestoPlanBody } from "../../lib/schemas";
import { sbGet, sbGetAll, sbPost, sbPatch, sbDelete, sbHeaders } from "../../lib/sbHelpers";
import { logAudit } from "../../lib/audit";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import { requireModuloSesion } from "../../lib/accesosServidor";
import { ultimosPrecios } from "../../lib/preciosArticulos";
import { hoyArg } from "../../lib/dates";
import { logger } from "../../lib/logger";
import { agendaEmpresa, clientesElegibles, guardarCliente } from "../../lib/presupuestoClientesServidor";
import { linksPlanilla } from "../../lib/csvProyectos";
import { descargarCsv } from "../../lib/syncOt";
import { leerHojaPlan, descripcionPresupuesto } from "../../lib/pasarAlPlan";
import {
  puedePresupuestar, puedeEliminarPresupuesto, fotosDeItem, codigoPresupuesto, siguienteCorrelativo, validarCodigoNuevo, siguienteVersion, totalesPresupuesto, ajustesDe, AVISO_MIGRACION_233, AVISO_MIGRACION_234, AVISO_MIGRACION_235,
} from "../../lib/presupuestos";

const json = (body, status = 200) => NextResponse.json(body, { status });
const CAMPOS_LISTA = "id,codigo,anio,numero,version,cliente,fecha,estado,total,creado_nombre,actualizado_nombre,updated_at";

/** ¿Falta la migración 235 (presupuestos.cliente_id)? */
const falta235 = (err) => /cliente_id/.test(String(err?.message)) && /does not exist|could not find|PGRST204|42703|schema cache/i.test(String(err?.message));

/**
 * Escribe en presupuestos; si falta la 235, lo vuelve a intentar sin cliente_id
 * (el nombre queda igual) y avisa.
 */
async function conCliente(escribir, fila) {
  try {
    return { filas: await escribir(fila) };
  } catch (err) {
    if (!("cliente_id" in fila) || !falta235(err)) throw err;
    const { cliente_id: _sinEnlace, ...resto } = fila;
    return { filas: await escribir(resto), aviso: AVISO_MIGRACION_235 };
  }
}

/** ¿Falta la migración 233? */
const falta233 = (err) => /presupuestos/.test(String(err?.message)) && /does not exist|could not find|PGRST20[45]|42P01|schema cache/i.test(String(err?.message));

async function permiso(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { response: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "presupuestos");
  if (sinModulo) return { response: sinModulo };
  const [yo] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=id,nombre,rol,area&limit=1`, { silent: true, fallback: [] })) || []
    : [];
  if (!puedePresupuestar({ rol: sesion.rol, area: yo?.area })) {
    return { response: json({ error: "El Presupuestero es de la oficina y del área Diseño" }, 403) };
  }
  return { sesion, yo: yo || null };
}

/** El valor de la hora completa de la empresa (102; null si no está cargado o falta la migración). */
async function costoHora(e) {
  const [fila] = (await sbGet(`costos_empresa?empresa_id=eq.${e}&select=costo_hora&limit=1`, { silent: true, fallback: [] })) || [];
  return fila && Number.isFinite(Number(fila.costo_hora)) ? Number(fila.costo_hora) : null;
}

/** ¿Falta la migración 234 (origen 'presupuesto' en los precios)? */
const falta234 = (err) => /origen_check|23514|check constraint/i.test(String(err?.message));

/** Artículos del MRP con su último precio (compra más nueva o el de la planilla). */
async function articulosConPrecio(e) {
  const [arts, precios] = await Promise.all([
    sbGetAll(`articulos_stock?empresa_id=eq.${e}&select=sku,nombre,familia,unidad,activo,ultimo_precio&order=sku.asc`, { maxFilas: 20000 }),
    sbGetAll(`v_precios_articulos?empresa_id=eq.${e}&precio_ars=not.is.null&select=sku,fecha,precio,moneda,precio_ars,origen,proveedor&order=fecha.desc`, { maxFilas: 100000 })
      .catch(() => ({ data: [] })),
  ]);
  const ultimos = ultimosPrecios(precios.data || [], arts.data || []);
  return (arts.data || []).map((a) => {
    const u = ultimos.get(a.sku);
    return {
      sku: a.sku, nombre: a.nombre, familia: a.familia, unidad: a.unidad, activo: a.activo !== false,
      ultimo: u ? { precio: u.precio, fecha: u.fecha } : null,
    };
  });
}

export async function GET(request) {
  try {
    const { sesion, response } = await permiso(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const url = new URL(request.url);
    if (url.searchParams.get("clientes")) {
      return json({ ok: true, clientes: clientesElegibles(await agendaEmpresa(e)) });
    }
    if (url.searchParams.get("articulos")) {
      const [articulos, hora] = await Promise.all([articulosConPrecio(e), costoHora(e)]);
      return json({ ok: true, articulos, costo_hora: hora });
    }
    try {
      const id = Number(url.searchParams.get("id"));
      if (id) {
        const [p] = (await sbGet(`presupuestos?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
        if (!p) return json({ error: "No encontré ese presupuesto" }, 404);
        const [emp] = (await sbGet(`empresa?id=eq.${e}&select=nombre,nombre_corto,razon_social,cuit,logo_url,color_primario&limit=1`, { silent: true, fallback: [] })) || [];
        return json({ ok: true, presupuesto: p, empresa: emp || null, puede_eliminar: puedeEliminarPresupuesto(sesion), en_plan: await otEnPlan(e, p.ajustes?.ot) });
      }
      const { data } = await sbGetAll(`presupuestos?empresa_id=eq.${e}&select=${CAMPOS_LISTA}&order=anio.desc,numero.desc,version.desc`, { maxFilas: 20000 });
      const anio = Number(hoyArg().slice(0, 4));
      return json({ ok: true, presupuestos: data || [], siguiente: { anio, numero: siguienteCorrelativo(data || []) } });
    } catch (err) {
      if (falta233(err)) return json({ ok: true, presupuestos: [], falta_migracion: true, aviso: AVISO_MIGRACION_233 });
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] GET", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function POST(request) {
  try {
    const { sesion, yo, response } = await permiso(request);
    if (response) return response;
    const raw = await request.json().catch(() => null);
    if (raw?.accion === "confirmar_precio") return confirmarPrecio(sesion, yo, raw);
    if (raw?.accion === "nueva_version") return nuevaVersion(sesion, yo, raw);
    if (raw?.accion === "plan_renglon" || raw?.accion === "ligar_ot") return pasarAlPlan(sesion, yo, raw);
    if (raw?.accion === "cliente") {
      const p = validateBody(presupuestoClienteBody, raw);
      if (p.response) return p.response;
      const r = await guardarCliente(sesion.empresa_id, p.data);
      if (r.status === 200) logger.info(`[presupuestos] ${yo?.nombre || "?"} ${r.body.nuevo ? "dio de alta" : "eligió"} el cliente ${r.body.cliente?.nombre || "(pregunta)"}`);
      return json(r.body, r.status);
    }
    const parsed = validateBody(presupuestoCrearBody, raw);
    if (parsed.response) return parsed.response;
    const { cliente, fecha, cliente_id } = parsed.data;
    const e = sesion.empresa_id;
    // 11/12: P-Año-N°-Versión, sugerido y editable (la primera versión es la 1)
    const texto = parsed.data.codigo
      || (parsed.data.numero ? codigoPresupuesto({ anio: Number(fecha.slice(0, 4)), numero: parsed.data.numero, version: 1 }) : "");
    const leido = validarCodigoNuevo(texto);
    if (leido.error) return json({ error: leido.error }, 400);
    const { anio, numero, version, codigo } = leido;
    try {
      const [ya] = (await sbGet(`presupuestos?empresa_id=eq.${e}&or=(codigo.eq.${encodeURIComponent(codigo)},and(anio.eq.${anio},numero.eq.${numero},version.eq.${version}))&select=id&limit=1`)) || [];
      if (ya) return json({ error: `El código ${codigo} ya está usado. Elegí otro.` }, 409);
      const [ultimo] = (await sbGet(`presupuestos?empresa_id=eq.${e}&select=ajustes&order=id.desc&limit=1`, { silent: true, fallback: [] })) || [];
      const pie = { condiciones: ultimo?.ajustes?.condiciones ?? null, contacto: ultimo?.ajustes?.contacto ?? null };
      const { filas: [nuevo], aviso } = await conCliente((f) => sbPost("presupuestos", f), {
        empresa_id: e, anio, numero, version, codigo, cliente: cliente || null, fecha,
        ...(cliente_id ? { cliente_id } : {}),
        // El valor hora queda fijo en el presupuesto: si la empresa lo cambia, los viejos no se mueven
        ajustes: ajustesDe(pie, await costoHora(e)),
        creado_por: yo?.id || null, creado_nombre: yo?.nombre || null, actualizado_nombre: yo?.nombre || null,
      });
      return json({ ok: true, presupuesto: nuevo, ...(aviso ? { aviso } : {}) });
    } catch (err) {
      if (falta233(err)) return json({ error: AVISO_MIGRACION_233 }, 503);
      if (/23505|duplicate key/i.test(String(err?.message))) return json({ error: `El código ${codigo} ya está usado. Elegí otro.` }, 409);
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] POST", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function PATCH(request) {
  try {
    const { sesion, yo, response } = await permiso(request);
    if (response) return response;
    const parsed = validateBody(presupuestoGuardarBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const { id, cliente, fecha, estado, cliente_id } = parsed.data;
    // Fotos: solo las subidas a Gypi (nada de links de afuera en el PDF al cliente)
    const items = parsed.data.items.map((it) => (it.fotos ? { ...it, fotos: fotosDeItem(it, process.env.NEXT_PUBLIC_SUPABASE_URL) } : it));
    const e = sesion.empresa_id;
    const { ot: _ot, ot_at: _otAt, ...enviados } = parsed.data.ajustes || {};
    // A1: la OT ligada no se cambia al guardar (queda la que está guardada)
    const [guardado] = (await sbGet(`presupuestos?id=eq.${id}&empresa_id=eq.${e}&select=ajustes&limit=1`, { silent: true, fallback: [] })) || [];
    const ligada = guardado?.ajustes?.ot ? { ot: guardado.ajustes.ot, ot_at: guardado.ajustes.ot_at || null } : {};
    const ajustes = ajustesDe({ ...enviados, ...ligada }, enviados.valor_hora != null ? null : await costoHora(e));
    try {
      const { filas, aviso } = await conCliente((f) => sbPatch(`presupuestos?id=eq.${id}&empresa_id=eq.${e}`, f), {
        cliente: cliente || null, fecha, items, ajustes,
        ...(cliente_id !== undefined ? { cliente_id } : {}),
        ...(estado ? { estado } : {}),
        total: totalesPresupuesto({ items, ajustes }).total,
        actualizado_nombre: yo?.nombre || null, updated_at: new Date().toISOString(),
      });
      if (!filas?.length) return json({ error: "No encontré ese presupuesto" }, 404);
      return json({ ok: true, presupuesto: filas[0], ...(aviso ? { aviso } : {}) });
    } catch (err) {
      if (falta233(err)) return json({ error: AVISO_MIGRACION_233 }, 503);
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] PATCH", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

/**
 * "Confirmar precio": el precio que se puso en el presupuesto pasa a ser el
 * último del artículo (lo ven Stock, la ficha, el costo de las OT nuevas y el
 * próximo presupuesto). Uno por artículo y presupuesto: confirmar de nuevo lo
 * reemplaza.
 */
async function confirmarPrecio(sesion, yo, raw) {
  const parsed = validateBody(presupuestoConfirmarPrecioBody, raw);
  if (parsed.response) return parsed.response;
  const { presupuesto_id, sku, precio } = parsed.data;
  const e = sesion.empresa_id;
  const [p] = (await sbGet(`presupuestos?id=eq.${presupuesto_id}&empresa_id=eq.${e}&select=id,codigo&limit=1`)) || [];
  if (!p) return json({ error: "No encontré ese presupuesto" }, 404);
  const [art] = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(sku)}&select=sku,nombre&limit=1`)) || [];
  if (!art) return json({ error: "Ese artículo no está en el MRP" }, 404);
  const fecha = hoyArg();
  const fila = {
    empresa_id: e, sku, fecha, precio, moneda: "ARS", tipo_cambio: null, precio_ars: precio,
    origen: "presupuesto", referencia: `${p.codigo}|${sku}`, proveedor: null,
    comprobante: p.codigo, cantidad: null, nombre: art.nombre ? String(art.nombre).slice(0, 200) : null,
    sincronizado_at: new Date().toISOString(),
  };
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/precios_articulos?on_conflict=empresa_id,origen,referencia`, {
    method: "POST",
    headers: await sbHeaders({}, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(fila),
  });
  if (!r.ok) {
    const texto = await r.text();
    if (falta234({ message: texto })) return json({ error: AVISO_MIGRACION_234 }, 503);
    throw new Error(`POST precios_articulos: ${texto}`);
  }
  logger.info(`[presupuestos] ${yo?.nombre || "?"} confirmó ${sku} a ${precio} en ${p.codigo}`);
  return json({ ok: true, sku, precio, fecha });
}

/**
 * "Nueva versión": copia el presupuesto entero (cliente, ítems, valores
 * generales) con el número de versión que sigue. La anterior queda como estaba.
 */
async function nuevaVersion(sesion, yo, raw) {
  const parsed = validateBody(presupuestoNuevaVersionBody, raw);
  if (parsed.response) return parsed.response;
  const e = sesion.empresa_id;
  const [p] = (await sbGet(`presupuestos?id=eq.${parsed.data.id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
  if (!p) return json({ error: "No encontré ese presupuesto" }, 404);
  const hermanas = (await sbGet(`presupuestos?empresa_id=eq.${e}&anio=eq.${p.anio}&numero=eq.${p.numero}&select=version`)) || [];
  const version = siguienteVersion(hermanas);
  const codigo = codigoPresupuesto({ anio: p.anio, numero: p.numero, version });
  try {
    const [nuevo] = await sbPost("presupuestos", {
      empresa_id: e, anio: p.anio, numero: p.numero, version, codigo, cliente: p.cliente, fecha: hoyArg(),
      ...(p.cliente_id ? { cliente_id: p.cliente_id } : {}),
      // La versión nueva no queda ligada a la OT de la anterior (A1)
      estado: "borrador", items: p.items || [], ajustes: sinOt(p.ajustes), total: p.total,
      creado_por: yo?.id || null, creado_nombre: yo?.nombre || null, actualizado_nombre: yo?.nombre || null,
    });
    logger.info(`[presupuestos] ${yo?.nombre || "?"} armó ${codigo} desde ${p.codigo}`);
    return json({ ok: true, presupuesto: nuevo });
  } catch (err) {
    if (/23505|duplicate key/i.test(String(err?.message))) return json({ error: "Otra persona armó una versión recién. Probá de nuevo." }, 409);
    throw err;
  }
}

/**
 * 🗑 Eliminar un presupuesto (11/12, pedido de Tadeo: los de ejemplo o mal
 * hechos). Solo Dueño y Administración; Diseño no. Es definitivo, pero queda
 * una copia entera en audit_log (datos_antes) por si hay que recuperarlo.
 */
export async function DELETE(request) {
  try {
    const { sesion, yo, response } = await permiso(request);
    if (response) return response;
    if (!puedeEliminarPresupuesto(sesion)) return json({ error: "Solo el Dueño y Administración pueden eliminar presupuestos" }, 403);
    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) return json({ error: "Falta el presupuesto" }, 400);
    const e = sesion.empresa_id;
    try {
      const [p] = (await sbGet(`presupuestos?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
      if (!p) return json({ error: "No encontré ese presupuesto" }, 404);
      await sbDelete(`presupuestos?id=eq.${id}&empresa_id=eq.${e}`);
      logAudit({
        empresa_id: e, actor_id: sesion.empleado_id, actor_legajo: sesion.legajo, actor_rol: sesion.rol,
        accion: "presupuesto.eliminar", entidad: "presupuesto", entidad_id: String(id), datos_antes: p,
      });
      logger.info(`[presupuestos] ${yo?.nombre || "?"} eliminó ${p.codigo}`);
      return json({ ok: true, codigo: p.codigo });
    } catch (err) {
      if (falta233(err)) return json({ error: AVISO_MIGRACION_233 }, 503);
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] DELETE", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

/** Los ajustes sin la OT ligada (para una versión nueva). */
function sinOt(ajustes) {
  const { ot: _ot, ot_at: _otAt, ...resto } = ajustes || {};
  return resto;
}

/** La OT ligada, si ya apareció en las OT de Gypi (que salen del Plan de trabajo). */
async function otEnPlan(e, ot) {
  if (!ot) return null;
  const [fila] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(ot)}&select=ot,cliente,obra,estado&limit=1`, { silent: true, fallback: [] })) || [];
  return fila || false;
}

/**
 * A1 (manual de gerencia, 20/12): "Pasar al Plan de trabajo".
 *   plan_renglon → los títulos de la hoja principal del Plan de trabajo, el
 *                  NUMERO SIGUIENTE y los datos del presupuesto para el renglón.
 *   ligar_ot     → deja el presupuesto ligado a esa OT (ajustes.ot).
 * Solo con el presupuesto aprobado (guardado así).
 */
async function pasarAlPlan(sesion, yo, raw) {
  const parsed = validateBody(presupuestoPlanBody, raw);
  if (parsed.response) return parsed.response;
  const { accion, id, ot } = parsed.data;
  const e = sesion.empresa_id;
  const [p] = (await sbGet(`presupuestos?id=eq.${id}&empresa_id=eq.${e}&select=id,codigo,cliente,estado,items,ajustes&limit=1`)) || [];
  if (!p) return json({ error: "No encontré ese presupuesto" }, 404);
  if (p.estado !== "aprobado") return json({ error: "Primero marcá el presupuesto como Aprobado y guardalo." }, 409);

  if (accion === "ligar_ot") {
    if (!ot) return json({ error: "Falta el número de OT" }, 400);
    const ajustes = { ...(p.ajustes || {}), ot, ot_at: new Date().toISOString() };
    await sbPatch(`presupuestos?id=eq.${id}&empresa_id=eq.${e}`, { ajustes, actualizado_nombre: yo?.nombre || null, updated_at: new Date().toISOString() });
    logger.info(`[presupuestos] ${yo?.nombre || "?"} pasó ${p.codigo} al Plan de trabajo como OT ${ot}`);
    return json({ ok: true, ot, ot_at: ajustes.ot_at, en_plan: await otEnPlan(e, ot) });
  }

  const totales = totalesPresupuesto(p);
  const datos = { cliente: p.cliente || "", descripcion: descripcionPresupuesto(p.items), precio: totales.neto, codigo: p.codigo };
  const [cfg] = (await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.proyectos_csv_url&select=valor&limit=1`, { silent: true, fallback: [] })) || [];
  const [link] = linksPlanilla(cfg?.valor);
  if (!link) return json({ ok: true, datos, titulos: [], siguiente: null, aviso: "No hay link del Plan de trabajo (Más → Planillas conectadas): copiá los datos a mano." });
  try {
    const { titulos, siguiente } = leerHojaPlan(await descargarCsv(link));
    return json({ ok: true, datos, titulos, siguiente, ...(titulos.length ? {} : { aviso: "No encontré la fila de títulos (con OT) en la hoja: copiá los datos a mano." }) });
  } catch (err) {
    logger.warn("[presupuestos] no se pudo leer el Plan de trabajo", { error: String(err?.message || err) });
    return json({ ok: true, datos, titulos: [], siguiente: null, aviso: "No pude leer el Plan de trabajo ahora: copiá los datos a mano." });
  }
}

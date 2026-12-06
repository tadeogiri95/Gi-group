// app/lib/syncStock.js — Copia los artículos y el stock de la planilla MRP de
// una empresa (Stock, parte 13; ítem 40; migración 106).
//
// Los links están en config_sistema, clave stock_csv_url:
//   { inventario: "https://…output=csv", articulos: "https://…" | null,
//     necesidades: "https://…" | null, tablas: "https://…" | null, ultima_sync }
// La hoja de necesidades (fact_necesidades_stock, parte 16) es opcional y va
// a necesidades_stock (108); si falla, el resto de la sincronización sigue.
// Lo usan /api/stock/sync (botón Sincronizar) y /api/cron/sync-ot (todas las
// mañanas, después de las OT). La planilla manda: lo que dejó de estar en
// ella queda inactivo en la app, no se borra; menos los artículos nuevos
// cargados en Gypi que la planilla todavía no trae (origen 'gypi', 124).
// La hoja TABLAS (opcional) da las listas del formulario de artículo nuevo y
// se guarda en config_sistema (CLAVE_TABLAS_MRP).
// La hoja fact_ingresos_stock (opcional, clave `ingresos`) da los precios con
// fecha de cada artículo (164, costo de materiales por OT): lo que deja de
// estar en la hoja se borra de precios_articulos.

import { resolverCorrecciones } from "./otCorregida";
import { logger } from "./logger";
import { safeErrorMessage } from "./validate";
import { sbHeaders } from "./sbHelpers";
import { descargarCsv } from "./syncOt";
import { CLAVE_STOCK_CSV, unirArticulos, leerNecesidades, renombresPorNumero } from "./stock";
import { TABLAS_CON_SKU } from "./articulosNuevos";
import { CLAVE_TABLAS_MRP, leerTablas } from "./articulosNuevos";
import { recalcularClases } from "./syncComplejidad";
import { recalcularMaterialMrp } from "./syncMaterialMrp";
import { leerIngresosMrp } from "./preciosArticulos";
import { CLAVE_PLANILLA_MRP } from "./movimientosStock";
import { incluidosAlSincronizar } from "./stockVivo";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const BATCH = 500;

/* Con `sesion` y RLS_RUTAS=on va con el pase del usuario; sin sesión (el
 * cron, que recorre todas las empresas) sigue con service_role. */
async function sbFetch(path, opts = {}, sesion) {
  if (!SB_URL || !SB_KEY) throw new Error("SUPABASE_URL/KEY no configuradas");
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...opts,
    headers: await sbHeaders({ sesion }, { Prefer: "return=representation", ...opts.headers }),
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

/** Error que se le puede mostrar tal cual al usuario (la ruta oculta los demás). */
function aviso(mensaje) {
  const e = new Error(mensaje);
  e.aviso = true;
  return e;
}

async function descargarHoja(url, hoja) {
  try {
    return await descargarCsv(url);
  } catch (e) {
    throw aviso(`No pude leer la hoja ${hoja} de la planilla MRP (${e.message}). Revisá que esté publicada como CSV.`);
  }
}

/** ¿El error es porque falta correr la migración 106? */
export function faltaMigracionStock(err) {
  return String(err?.message).includes("articulos_stock");
}

/**
 * @param {string} empresaId
 * @param {{ sesion?: object }} [opts]
 * @returns {Promise<{ articulos: number, desactivados: number, sinSku: number, errores: string[] }>}
 */
export async function syncStockEmpresa(empresaId, { sesion } = {}) {
  const [cfg] = (await sbFetch(
    `config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_STOCK_CSV}&select=valor&limit=1`,
    {},
    sesion
  )) || [];
  const urls = cfg?.valor || {};
  if (!urls.inventario) throw aviso("Falta el link de la hoja INVENTARIO de la planilla MRP");

  // O3: lo que el script de la planilla ya había anotado antes de bajar la hoja
  const bajadaAt = new Date().toISOString();
  const [inventario, articulos] = await Promise.all([
    descargarHoja(urls.inventario, "INVENTARIO"),
    urls.articulos ? descargarHoja(urls.articulos, "ARTICULOS") : null,
  ]);
  const { filas, sinSku, faltaColumnaSku } = unirArticulos({ inventario, articulos });
  if (faltaColumnaSku) throw aviso("No encontré la columna SKU en la planilla. ¿El link es de la hoja INVENTARIO (y ARTICULOS)?");
  if (!filas.length) throw aviso("La planilla no trae artículos con SKU");

  // 30/11 (Fase 2): el SKU que cambió en la planilla (mismo número de artículo)
  // se renombra en Gypi antes de guardar, así no queda un artículo nuevo y el
  // viejo apagado con sus movimientos, su foto y sus rótulos colgados.
  let renombrados = [];
  try {
    renombrados = await renombrarPorNumero(empresaId, filas.map((f) => f.sku), sesion);
  } catch (e) {
    logger.warn(`[stock/sync] renombrar por número: ${e?.message}`);
  }

  const ahora = new Date().toISOString();
  const errores = [];
  // Datos del artículo corregidos en Gypi (229): quedan mientras la planilla
  // no cambie ese dato (otCorregida.js). Sin la migración, manda la planilla.
  const corregidos = await sbFetch(`articulos_stock?empresa_id=eq.${empresaId}&correcciones_app=not.is.null&select=sku,correcciones_app`, {}, sesion).catch(() => null);
  const conCorrecciones = Array.isArray(corregidos);
  const corrPorSku = new Map((corregidos || []).map((a) => [String(a.sku), a.correcciones_app]));
  const conCorreccion = (f) => {
    if (!conCorrecciones) return f;
    const c = corrPorSku.get(String(f.sku));
    if (!c) return { ...f, correcciones_app: null };
    const rc = resolverCorrecciones(c, f);
    return { ...f, ...rc.valores, correcciones_app: rc.correcciones };
  };
  for (let i = 0; i < filas.length; i += BATCH) {
    const lote = filas.slice(i, i + BATCH).map((f) => ({ empresa_id: empresaId, ...conCorreccion(f), activo: true, origen: "planilla", sincronizado_at: ahora }));
    try {
      await sbFetch("articulos_stock?on_conflict=empresa_id,sku", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(lote),
      }, sesion);
    } catch (e) {
      if (faltaMigracionStock(e)) throw e;
      logger.error(`[stock/sync] Error en lote ${Math.floor(i / BATCH) + 1}`, e);
      errores.push(`Lote ${Math.floor(i / BATCH) + 1}: ${safeErrorMessage(e)}`);
    }
  }

  // Lo que ya no está en la planilla queda inactivo. Si un lote falló no se
  // toca nada: esos artículos parecerían borrados sin estarlo.
  let desactivados = 0;
  if (!errores.length) {
    const viejos = await sbFetch(
      `articulos_stock?empresa_id=eq.${empresaId}&activo=eq.true&origen=eq.planilla&sincronizado_at=lt.${encodeURIComponent(ahora)}&select=sku`,
      { method: "PATCH", body: JSON.stringify({ activo: false }) },
      sesion
    );
    desactivados = Array.isArray(viejos) ? viejos.length : 0;
  }

  const nec = urls.necesidades ? await syncNecesidades(empresaId, urls.necesidades, ahora, sesion) : { necesidades: 0, avisoNecesidades: null };
  // Clase A/B/C de las OT (159): las necesidades nuevas pueden cambiarla
  if (nec.necesidades > 0) await recalcularClases(empresaId, (path, opts) => sbFetch(path, opts, sesion));
  // Placas, fondos y canto del MRP para los tiempos de las OT que no los tienen en el Plan (202)
  if (nec.necesidades > 0) await recalcularMaterialMrp(empresaId, (path, opts) => sbFetch(path, opts, sesion));
  const tab = urls.tablas ? await syncTablas(empresaId, urls.tablas, ahora, sesion) : { avisoTablas: null };
  const pre = urls.ingresos ? await syncPrecios(empresaId, urls.ingresos, ahora, sesion) : { precios: 0, avisoPrecios: null };

  // Stock en vivo (O3, app/lib/stockVivo.js): hasta qué movimiento de Gypi
  // ya estaba en la planilla. Sin script conectado queda null (sin stock en vivo).
  let incluidos = null;
  try {
    const [plan] = (await sbFetch(`config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_PLANILLA_MRP}&select=valor&limit=1`, {}, sesion)) || [];
    incluidos = incluidosAlSincronizar(plan?.valor?.lecturas, bajadaAt);
  } catch (e) {
    logger.warn(`[stock/sync] stock en vivo: ${e?.message}`);
  }

  try {
    await sbFetch(
      `config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_STOCK_CSV}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ valor: { ...urls, ultima_sync: ahora, articulos_sync: filas.length, movs_incluidos: incluidos, ...(urls.necesidades ? { nec_sync: estadoNecesidades(nec, urls.nec_sync, ahora) } : {}) } }),
      },
      sesion
    );
  } catch (e) {
    logger.error("[stock/sync] No se pudo guardar la fecha de sincronización", e);
  }

  return { articulos: filas.length, desactivados, sinSku, errores, renombrados: renombrados.length, ...nec, ...tab, ...pre };
}

/**
 * Cómo salió la última lectura de la hoja de necesidades (30/11): queda
 * guardada para avisar en el tablero y en la Conexión con la planilla MRP,
 * porque la sincronización de la noche no muestra carteles. Si falló, se
 * guarda el aviso y se conserva cuándo fue la última que salió bien.
 * @returns {{ at: string, ok_at: string|null, renglones: number|null, aviso: string|null }}
 */
export function estadoNecesidades(nec, previo, ahora) {
  if (nec?.avisoNecesidades) return { at: ahora, ok_at: previo?.ok_at || null, renglones: previo?.renglones ?? null, aviso: nec.avisoNecesidades };
  return { at: ahora, ok_at: ahora, renglones: Number(nec?.necesidades) || 0, aviso: null };
}

/** Tablas de Gypi con el SKU de un artículo, además de las de compras y movimientos. */
export const TABLAS_RENOMBRAR = [...TABLAS_CON_SKU, "canto_articulos", "necesidades_cambios", "placa_articulos"];

/**
 * Los SKU de la planilla que Gypi ya tenía (de a 1000: Supabase corta ahí) y
 * los que cambiaron de SKU con el mismo número: se cambian en el artículo y en
 * las tablas que lo guardan. Devuelve los cambios hechos.
 */
async function renombrarPorNumero(empresaId, entrantes, sesion) {
  const existentes = [];
  for (let desde = 0; ; desde += 1000) {
    const lote = (await sbFetch(
      `articulos_stock?empresa_id=eq.${empresaId}&origen=eq.planilla&select=sku&order=sku.asc&offset=${desde}&limit=1000`,
      {},
      sesion
    )) || [];
    existentes.push(...lote.map((a) => a.sku));
    if (lote.length < 1000) break;
  }
  const cambios = renombresPorNumero(existentes, entrantes);
  const hechos = [];
  for (const { antes, sku } of cambios) {
    const viejo = encodeURIComponent(antes);
    try {
      await sbFetch(`articulos_stock?empresa_id=eq.${empresaId}&sku=eq.${viejo}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sku }),
      }, sesion);
    } catch (e) {
      // Ya hay otro artículo con ese SKU (un alta de Gypi): se deja como estaba
      logger.warn(`[stock/sync] no pude renombrar ${antes} → ${sku}: ${e?.message}`);
      continue;
    }
    hechos.push({ antes, sku });
    for (const tabla of TABLAS_RENOMBRAR) {
      try {
        await sbFetch(`${tabla}?empresa_id=eq.${empresaId}&sku=eq.${viejo}`, {
          method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sku }),
        }, sesion);
      } catch (e) {
        // La tabla puede no estar (migración sin correr): sigue con las demás
        logger.warn(`[stock/sync] renombrar ${tabla}: ${e?.message}`);
      }
    }
  }
  if (hechos.length) logger.warn(`[stock/sync] ${hechos.length} artículo(s) con SKU nuevo en la planilla y el mismo número: renombrados`);
  return hechos;
}

/**
 * Copia la hoja de necesidades por OT. Un renglón por OT y artículo; lo que ya
 * no está en la planilla se borra (si todo se guardó bien).
 * @returns {Promise<{ necesidades: number, avisoNecesidades: string|null }>}
 */
async function syncNecesidades(empresaId, url, ahora, sesion) {
  let texto;
  try {
    texto = await descargarCsv(url);
  } catch (e) {
    return { necesidades: 0, avisoNecesidades: `No pude leer la hoja de necesidades (${e.message}). Revisá que esté publicada como CSV.` };
  }
  const { filas, faltaColumnas } = leerNecesidades(texto);
  if (faltaColumnas) return { necesidades: 0, avisoNecesidades: "No encontré las columnas SKU, OT y CANTIDAD en la hoja de necesidades. Revisá que la fila de títulos de fact_necesidades_stock diga SKU, OT y CANTIDAD PRESUPUESTADA (si alguien escribió encima de un título, Gypi no la encuentra)." };
  try {
    for (let i = 0; i < filas.length; i += BATCH) {
      const lote = filas.slice(i, i + BATCH).map((f) => ({ empresa_id: empresaId, ...f, sincronizado_at: ahora }));
      await sbFetch("necesidades_stock?on_conflict=empresa_id,ot,sku", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(lote),
      }, sesion);
    }
    await sbFetch(
      `necesidades_stock?empresa_id=eq.${empresaId}&sincronizado_at=lt.${encodeURIComponent(ahora)}`,
      { method: "DELETE", headers: { Prefer: "return=minimal" } },
      sesion
    );
    return { necesidades: filas.length, avisoNecesidades: null };
  } catch (e) {
    if (String(e?.message).includes("necesidades_stock")) {
      return { necesidades: 0, avisoNecesidades: "Para las necesidades por OT falta correr la migración 108 en Supabase." };
    }
    logger.error("[stock/sync] Error en necesidades", e);
    return { necesidades: 0, avisoNecesidades: "No se pudieron guardar las necesidades por OT. Probá de nuevo." };
  }
}

/**
 * Copia las listas de la hoja TABLAS (marca, familia, tipo, medida, color,
 * pack y centro de costos) para el formulario de artículo nuevo.
 * @returns {Promise<{ avisoTablas: string|null }>}
 */
async function syncTablas(empresaId, url, ahora, sesion) {
  let texto;
  try {
    texto = await descargarCsv(url);
  } catch (e) {
    return { avisoTablas: `No pude leer la hoja TABLAS (${e.message}). Revisá que esté publicada como CSV.` };
  }
  const { listas, faltan } = leerTablas(texto);
  if (!Object.keys(listas).length) {
    return { avisoTablas: "No encontré las listas MARCA, FAMILIA… en la hoja TABLAS. ¿El link es de esa hoja?" };
  }
  try {
    await sbFetch("config_sistema?on_conflict=empresa_id,clave", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ empresa_id: empresaId, clave: CLAVE_TABLAS_MRP, valor: { listas, leidas_at: ahora } }),
    }, sesion);
  } catch (e) {
    logger.error("[stock/sync] Error guardando TABLAS", e);
    return { avisoTablas: "No se pudieron guardar las listas de TABLAS. Probá de nuevo." };
  }
  return { avisoTablas: faltan.length ? `En la hoja TABLAS no encontré: ${faltan.join(", ")}.` : null };
}

/** Sincroniza todas las empresas con planilla MRP; un error no frena a las demás. */
export async function syncStockTodas() {
  const rows = await sbFetch(`config_sistema?clave=eq.${CLAVE_STOCK_CSV}&select=empresa_id,valor&limit=500`);
  const results = [];
  for (const row of rows || []) {
    if (!row.valor?.inventario) continue;
    try {
      results.push({ empresa_id: row.empresa_id, ...(await syncStockEmpresa(row.empresa_id)) });
    } catch (e) {
      results.push({ empresa_id: row.empresa_id, error: e.message });
    }
  }
  return results;
}

/**
 * Copia los precios de la hoja fact_ingresos_stock a precios_articulos
 * (origen 'mrp'). Lo que ya no está en la hoja se borra (si todo se guardó).
 * @returns {Promise<{ precios: number, avisoPrecios: string|null }>}
 */
async function syncPrecios(empresaId, url, ahora, sesion) {
  let texto;
  try {
    texto = await descargarCsv(url);
  } catch (e) {
    return { precios: 0, avisoPrecios: `No pude leer la hoja fact_ingresos_stock (${e.message}). Revisá que esté publicada como CSV.` };
  }
  const { filas, faltaColumnas } = leerIngresosMrp(texto);
  if (faltaColumnas) return { precios: 0, avisoPrecios: "No encontré las columnas ID_SKU y PRECIO UNIT. S/IVA en la hoja de ingresos. ¿El link es de fact_ingresos_stock?" };
  try {
    for (let i = 0; i < filas.length; i += BATCH) {
      const lote = filas.slice(i, i + BATCH).map((f) => ({ empresa_id: empresaId, ...f, sincronizado_at: ahora }));
      await sbFetch("precios_articulos?on_conflict=empresa_id,origen,referencia", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(lote),
      }, sesion);
    }
    await sbFetch(
      `precios_articulos?empresa_id=eq.${empresaId}&origen=eq.mrp&sincronizado_at=lt.${encodeURIComponent(ahora)}`,
      { method: "DELETE", headers: { Prefer: "return=minimal" } },
      sesion
    );
    return { precios: filas.length, avisoPrecios: null };
  } catch (e) {
    if (String(e?.message).includes("precios_articulos")) {
      return { precios: 0, avisoPrecios: "Para los precios de los artículos falta correr la migración 164 en Supabase." };
    }
    logger.error("[stock/sync] Error en precios", e);
    return { precios: 0, avisoPrecios: "No se pudieron guardar los precios de los artículos. Probá de nuevo." };
  }
}

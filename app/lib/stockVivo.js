// app/lib/stockVivo.js — O3 de la auditoría del 28/11: el stock "en vivo".
//
// La planilla MRP sigue siendo la base del inventario (pedido de Tadeo,
// 29/11): Gypi muestra el stock que trajo de la planilla en la última
// sincronización, más lo cargado en Gypi que la planilla todavía no tenía en
// ese momento. Cuando la planilla vuelve a sincronizar, manda su número.
//
// Cómo se sabe qué movimientos ya estaban en la planilla:
//   1. Cada vez que el script de la planilla trae movimientos (GET
//      /api/stock/planilla) se anota hasta qué id trajo y cuándo
//      (config_sistema "stock_planilla_clave", lista lecturas).
//   2. Al sincronizar el stock (/api/stock/sync y el cron de la mañana) se
//      anota hasta qué id ya estaban en la planilla: los que el script trajo
//      un rato antes (MARGEN_MIN, lo que tarda Google en publicar la hoja).
//   3. Lo cargado después (id mayor) suma o resta al stock de la planilla.
//      Lo que se anuló después de esa lectura, y la planilla todavía contaba,
//      se descuenta.
// Sin script conectado (nunca leyó) no hay stock en vivo: se ve el de la
// planilla, como antes.
import { efectoMovimiento } from "./inventarioValorizado";

/** Cuántas lecturas del script se guardan (cada hora: dos días). */
export const MAX_LECTURAS = 48;
/** Lo que tarda la planilla en recalcular y Google en publicar el CSV. */
export const MARGEN_MIN = 15;

const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Suma una lectura del script a la lista guardada (las más nuevas al final).
 * @param {{ at: string, hasta: number }[]|undefined} lecturas
 */
export function sumarLectura(lecturas, hasta, at) {
  const lista = Array.isArray(lecturas) ? lecturas.filter((l) => l && Number.isFinite(Number(l.hasta)) && l.at) : [];
  lista.push({ at, hasta: Number(hasta) || 0 });
  return lista.slice(-MAX_LECTURAS);
}

/**
 * Hasta qué movimiento estaba en la planilla al sincronizar: lo que el script
 * trajo al menos MARGEN_MIN minutos antes. null si nunca leyó.
 * @returns {{ hasta: number, at: string }|null}
 */
export function incluidosAlSincronizar(lecturas, syncAt, margenMin = MARGEN_MIN) {
  const tope = new Date(syncAt).getTime() - margenMin * 60_000;
  let mejor = null;
  for (const l of Array.isArray(lecturas) ? lecturas : []) {
    const t = new Date(l?.at).getTime();
    const h = Number(l?.hasta);
    if (!Number.isFinite(t) || !Number.isFinite(h) || t > tope) continue;
    if (!mejor || h > mejor.hasta || (h === mejor.hasta && l.at > mejor.at)) mejor = { hasta: h, at: l.at };
  }
  return mejor;
}

/**
 * Lo que cambia el stock de cada artículo desde la última sincronización.
 * @param {object[]} nuevos movimientos con id mayor al incluido (vivos o anulados)
 * @param {object[]} anuladosDespues ya incluidos en la planilla y anulados después de esa lectura
 * @returns {Map<string, number>} sku → cantidad (sin los que dan 0)
 */
export function cambiosEnVivo(nuevos = [], anuladosDespues = []) {
  const res = new Map();
  const sumar = (sku, n) => { if (sku && n) res.set(sku, r3((res.get(sku) || 0) + n)); };
  for (const m of nuevos) sumar(m?.sku, efectoMovimiento(m));
  // La planilla todavía lo cuenta: se deshace (efectoMovimiento de uno anulado es 0)
  for (const m of anuladosDespues) sumar(m?.sku, -efectoMovimiento({ ...m, anulado: false }));
  for (const [sku, n] of res) if (!n) res.delete(sku);
  return res;
}

/**
 * Los artículos con el stock en vivo: stock y disponible + lo cargado después.
 * Cada uno con `en_vivo` (lo que se sumó) si cambió.
 * @param {object[]} articulos de articulos_stock
 * @param {Record<string, number>|Map<string, number>|null} cambios
 */
export function conStockEnVivo(articulos = [], cambios = null) {
  const mapa = cambios instanceof Map ? cambios : new Map(Object.entries(cambios || {}));
  if (!mapa.size) return articulos;
  return articulos.map((a) => {
    const d = mapa.get(a.sku);
    if (!d) return a;
    const mas = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? v : r3(Number(v) + d));
    return { ...a, stock: mas(a.stock), disponible: mas(a.disponible), en_vivo: d };
  });
}

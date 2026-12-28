// app/lib/margenContribucion.js — P1, margen de contribución por OT (K2,
// 28/12; Tadeo: "el margen de contribución se calcula restando solo los
// costos variables").
//
//   Margen de contribución = (precio − costos variables) ÷ precio
//   Costos variables = materiales reales (MRP + retirado de más + compras sin
//     stock) + lustrado tercerizado + gastos de Finanzas con la OT (fletes,
//     terceros…) + impuestos y comisiones sobre la venta (3,2 % del precio,
//     como el Budget 2027: débitos 1,6 %, internos 1,2 %, comisiones 0,4 %).
//   La mano de obra NO se resta: es costo fijo (Tadeo, 13/12).
//
// Materiales (28/12, Tadeo eligió seguir al Estado de Resultados): con el
// método que el Dueño eligió en Finanzas → Configuración (metodoMargen):
//   - % de entregas → el % sobre el precio de la OT;
//   - % con "costo real de materiales" tildado → el costo real de la OT;
//   - necesidades → las necesidades del MRP × el precio del mes de cierre
//     (finanzasMaterialesNecesidades.js); la OT sin necesidades, con el %;
//   - promedio de compras → no se reparte por OT: el costo real de la OT.
//
// Solo OT cerradas (costos_finales_ot.cerrada_at) con PRECIO del Plan
// (precios_ot): sin precio no hay margen. Por mes de cierre, ponderado por el
// precio (la contribución total ÷ la venta total), como el Estado de
// Resultados.

/** Impuestos y comisiones sobre la venta (% del precio). */
export const PCT_VENTAS = 3.2;

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export const MARGEN_REAL = "real";
export const MARGEN_PCT = "pct";
export const MARGEN_NECESIDADES = "necesidades";

/**
 * Cómo saca los materiales el margen según la configuración del Estado de
 * Resultados ({ materiales_pct, materiales_real?, materiales_metodo? }).
 * @returns {{ metodo: string, pct: number, compras: boolean }}
 */
export function metodoMargen(config = {}) {
  const pct = Number(config?.materiales_pct);
  const p = Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : 30;
  if (config?.materiales_metodo === "necesidades") return { metodo: MARGEN_NECESIDADES, pct: p, compras: false };
  if (config?.materiales_metodo === "compras") return { metodo: MARGEN_REAL, pct: p, compras: true };
  return { metodo: config?.materiales_real === true ? MARGEN_REAL : MARGEN_PCT, pct: p, compras: false };
}

const pctTxt = (n) => `${String(n).replace(".", ",")} %`;
/** Una frase para la tarjeta: de dónde salen los materiales. */
export function textoMetodo({ metodo, pct, compras } = metodoMargen()) {
  if (metodo === MARGEN_PCT) return `Materiales: ${pctTxt(pct)} del precio, como el Estado de Resultados`;
  if (metodo === MARGEN_NECESIDADES) return `Materiales: necesidades del MRP con el precio del mes de cierre, como el Estado de Resultados (sin necesidades, el ${pctTxt(pct)})`;
  if (compras) return "Materiales: costo real de cada OT (el promedio de compras del Estado de Resultados no se reparte por OT)";
  return "Materiales: costo real de cada OT, como el Estado de Resultados";
}

/**
 * Los materiales de una OT para el margen.
 * @param {{ metodo, pct }} m de metodoMargen
 * @param {{ precio: number|null, real: number, necesidades?: { total: number }|null }} ot
 * @returns {{ total: number, porPct: boolean }}
 */
export function materialesDelMargen(m, { precio, real, necesidades = null }) {
  const p = num(precio) || 0;
  if (m.metodo === MARGEN_PCT) return { total: r2((p * m.pct) / 100), porPct: true };
  if (m.metodo === MARGEN_NECESIDADES) return necesidades ? { total: r2(num(necesidades.total) || 0), porPct: false } : { total: r2((p * m.pct) / 100), porPct: true };
  return { total: r2(num(real) || 0), porPct: false };
}

/** Los costos variables reales de una OT, sin la mano de obra. */
export function costosVariables({ materiales = 0, extras = {} } = {}) {
  return r2((num(materiales) || 0) + (extras.fuera?.total || 0) + (extras.compras?.total || 0) + (extras.lustrado?.total || 0) + (extras.gastos?.total || 0));
}

/**
 * @param {{ precio: number|null, variables: number, pctVentas?: number }} d
 * @returns {{ precio, variables, ventas, contribucion, pct } | null} null sin precio
 */
export function margenDeOt({ precio, variables, pctVentas = PCT_VENTAS }) {
  const p = num(precio);
  if (p == null || p <= 0) return null;
  const ventas = r2((p * pctVentas) / 100);
  const contribucion = r2(p - (num(variables) || 0) - ventas);
  return { precio: p, variables: r2(num(variables) || 0), ventas, contribucion, pct: r1((contribucion / p) * 100) };
}

/** Los últimos n meses hasta el de hoy, "AAAA-MM", el más viejo primero. */
export function mesesHasta(hoy, n = 6) {
  const [a, m] = hoy.slice(0, 7).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/**
 * Por mes de cierre: margen ponderado, OT con precio y sin precio, y las 3
 * OT del mes más lejos de la meta (las de margen más bajo).
 * @param {{ ot, cliente?, mes: string, precio: number|null, variables: number }[]} ots
 */
export function margenPorMes(ots = [], meses = [], { pctVentas = PCT_VENTAS } = {}) {
  return meses.map((mes) => {
    const delMes = ots.filter((o) => o.mes === mes);
    const con = delMes.map((o) => ({ ...o, m: margenDeOt({ precio: o.precio, variables: o.variables, pctVentas }) })).filter((o) => o.m);
    const venta = con.reduce((s, o) => s + o.m.precio, 0);
    const contribucion = con.reduce((s, o) => s + o.m.contribucion, 0);
    return {
      mes,
      porPct: con.filter((o) => o.porPct).length,
      valor: venta > 0 ? r1((contribucion / venta) * 100) : null,
      conPrecio: con.length,
      sinPrecio: delMes.length - con.length,
      venta: r2(venta),
      peores: [...con].sort((a, b) => a.m.pct - b.m.pct).slice(0, 3).map((o) => ({ ot: o.ot, cliente: o.cliente || null, pct: o.m.pct })),
    };
  });
}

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
// Solo OT cerradas (costos_finales_ot.cerrada_at) con PRECIO del Plan
// (precios_ot): sin precio no hay margen. Por mes de cierre, ponderado por el
// precio (la contribución total ÷ la venta total), como el Estado de
// Resultados.

/** Impuestos y comisiones sobre la venta (% del precio). */
export const PCT_VENTAS = 3.2;

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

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
      valor: venta > 0 ? r1((contribucion / venta) * 100) : null,
      conPrecio: con.length,
      sinPrecio: delMes.length - con.length,
      venta: r2(venta),
      peores: [...con].sort((a, b) => a.m.pct - b.m.pct).slice(0, 3).map((o) => ({ ot: o.ot, cliente: o.cliente || null, pct: o.m.pct })),
    };
  });
}

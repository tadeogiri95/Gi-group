// app/lib/finanzasMaterialesNecesidades.js — Estado de Resultados, tercer
// método de materiales (04/12, pedido de Tadeo): el costo de materiales de
// cada mes es lo que piden las necesidades del MRP de las OT entregadas ese
// mes, valorizado con el precio de cada artículo sin IVA:
//   - el precio del mes más cercano al mes que se valoriza (si hay uno a la
//     misma distancia antes y después, el de antes);
//   - si en ese mes hay varios precios, el más caro.
// Los precios son los de v_precios_articulos (ingresos de la planilla MRP y
// facturas de las OC), ya en pesos. Acá no se usa el precio fijo de la OT.
// Sin servidor: lo usa estadoResultados (app/lib/finanzasResultados.js).

const MES = /^(\d{4})-(\d{2})/;
/** "2026-10" o "2026-10-15" → número de mes (año × 12 + mes); null si no es fecha. */
export function numeroMes(fecha) {
  const m = MES.exec(String(fecha || ""));
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
}

/**
 * El precio de un artículo para valorizar en un mes.
 * @param {{ fecha: string, precio_ars: number|string|null }[]} precios renglones del artículo
 * @param {string} mes "AAAA-MM"
 * @returns {number|null} el precio en pesos sin IVA, o null si no hay ninguno
 */
export function precioDelMes(precios = [], mes) {
  const objetivo = numeroMes(mes);
  if (objetivo === null) return null;
  let mejor = null; // { dist, antes, precio }
  for (const p of precios) {
    const n = numeroMes(p?.fecha);
    const v = Number(p?.precio_ars);
    if (n === null || p?.precio_ars === null || p?.precio_ars === undefined || !Number.isFinite(v) || v <= 0) continue;
    const dist = Math.abs(n - objetivo);
    const antes = n <= objetivo;
    const gana = !mejor
      || dist < mejor.dist
      || (dist === mejor.dist && antes && !mejor.antes)
      || (dist === mejor.dist && antes === mejor.antes && v > mejor.precio);
    if (gana) mejor = { dist, antes, precio: v };
  }
  return mejor ? mejor.precio : null;
}

/**
 * El costo de materiales de una OT valorizado en un mes.
 * @param {{ sku: string, nombre?: string, cantidad: number|string }[]} necesidades de la OT
 * @param {Map<string, object[]>} precios sku → renglones de precio
 * @returns {{ total: number, sinPrecio: { sku: string, nombre: string }[] }}
 */
export function materialesOtEnMes(necesidades = [], precios = new Map(), mes) {
  const cant = new Map();
  for (const n of necesidades) {
    const sku = String(n?.sku || "").trim();
    if (!sku) continue;
    const c = cant.get(sku) || { cantidad: 0, nombre: "" };
    c.cantidad += Number(n.cantidad) || 0;
    if (!c.nombre && n.nombre) c.nombre = String(n.nombre);
    cant.set(sku, c);
  }
  let total = 0;
  const sinPrecio = [];
  for (const [sku, c] of cant) {
    if (!(c.cantidad > 0)) continue;
    const p = precioDelMes(precios.get(sku) || [], mes);
    if (p === null) { sinPrecio.push({ sku, nombre: c.nombre }); continue; }
    total += c.cantidad * p;
  }
  return { total, sinPrecio };
}

/** ¿La OT tiene alguna necesidad con cantidad? */
export const tieneNecesidades = (necesidades = []) => necesidades.some((n) => (Number(n?.cantidad) || 0) > 0);

// app/lib/ingresosSoloGypi.js — 📥 Ingresos solo en Gypi (plan de control de
// inventario del 15/12, parte 7). Decisión de Tadeo (16/12): los ingresos de
// material se cargan solo en Gypi (recepción de OC, remito con foto, factura o
// ingreso a mano) y el script de la planilla MRP los pasa como "GY-…". En la
// planilla no se cargan más a mano.
//
// La empresa lo activa con una fecha (config_sistema "ingresos_solo_gypi":
// { desde }). Desde ese día, todo renglón de fact_ingresos_stock que NO sea
// "GY-…" y traiga cantidad es un ingreso cargado a mano en la planilla: Gypi
// lo muestra para que la próxima vez se cargue en Gypi. Ese ingreso ya cuenta
// en el stock de la planilla, así que no se vuelve a cargar.

export const CLAVE_INGRESOS_SOLO_GYPI = "ingresos_solo_gypi";

/** Fecha argentina (YYYY-MM-DD) de un timestamp. */
const fechaAr = (ts) => (ts ? new Date(new Date(ts).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : null);

/** ¿Está activo? Devuelve la fecha desde la que rige, o null. */
export function desdeSoloGypi(valor) {
  const d = valor?.desde;
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

/**
 * Los ingresos cargados a mano en la planilla desde que rige (los que llegaron
 * a Gypi en una sincronización de ese día o después).
 * @param {object[]} precios renglones de precios_articulos origen 'mrp'
 * @param {string|null} desde
 * @returns {{ sku, nombre, proveedor, comprobante, cantidad, fecha, visto }[]}
 */
export function cargadosEnPlanilla(precios = [], desde) {
  if (!desde) return [];
  return precios
    .filter((p) => p && p.origen === "mrp" && Number(p.cantidad) > 0 && !/^ING-GY-/i.test(String(p.referencia || "")) && (fechaAr(p.created_at) || "") >= desde)
    .map((p) => ({
      sku: p.sku, nombre: p.nombre || null, proveedor: p.proveedor || null, comprobante: p.comprobante || null,
      cantidad: Number(p.cantidad), fecha: p.fecha ? String(p.fecha).slice(0, 10) : null, visto: fechaAr(p.created_at),
    }))
    .sort((a, b) => String(b.visto).localeCompare(String(a.visto)) || String(a.nombre || a.sku).localeCompare(String(b.nombre || b.sku), "es"));
}

const dm = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");

/** El aviso, dicho simple. */
export function textoCargadosEnPlanilla(n, desde) {
  if (!n) return `✅ Desde el ${dm(desde)} todos los ingresos se cargaron en Gypi.`;
  return `${n === 1 ? "1 ingreso se cargó" : `${n} ingresos se cargaron`} a mano en la planilla desde el ${dm(desde)}. Ya cuentan en el stock: no los cargues de nuevo, pero la próxima cargalos en Gypi (📥 Ingreso, remito con foto o la orden de compra).`;
}

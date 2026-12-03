// app/lib/finanzasReimputar.js — Cambiar la cuenta de compras ya cargadas
// (pedido de Tadeo del 03/12). Sin migración.
//
// La cuenta de cada proveedor (finanzas_cuentas_proveedores) se usa para las
// compras nuevas. Para las que ya están cargadas: en la ficha del proveedor o
// al guardar su cuenta, se listan sus compras con la cuenta de hoy y se
// tildan las que pasan a la cuenta nueva (todas, algunas o una sola). El
// servidor (/api/finanzas/operaciones, "reimputar_ver" e "imputar") cambia
// solo la cuenta del gasto y anota en el historial de cada una quién, cuándo
// y de qué cuenta a cuál. La deuda con el proveedor y el IVA no cambian.

export const NOTA_REIMPUTAR = "Reimputada: cuenta del gasto";
export const NOTA_REGLA = "Reimputada con la cuenta del proveedor";

/** Las compras entre dos fechas (vacías = sin límite). */
export function comprasEnRango(compras = [], { desde = "", hasta = "" } = {}) {
  return compras.filter((c) => (!desde || c.fecha >= desde) && (!hasta || c.fecha <= hasta));
}

/** ¿Se puede tildar? (no está ya en esa cuenta y no tiene motivo para saltarla) */
export const sePuedeCambiar = (c) => !!c && !c.ya_esta && !c.motivo;

/** Las que vienen tildadas: todas las que se pueden cambiar. */
export function tildadasPorDefecto(compras = []) {
  return new Set(compras.filter(sePuedeCambiar).map((c) => c.id));
}

/** De a `max` por vez (lo que acepta "imputar"). */
export function enTandas(ids = [], max = 200) {
  const out = [];
  for (let i = 0; i < ids.length; i += max) out.push(ids.slice(i, i + max));
  return out;
}

/** Resumen de lo que va a cambiar: cuántas y por cuánta plata (en pesos; NC restan). */
export function resumenReimputar(compras = [], tildadas = new Set()) {
  let n = 0;
  let total = 0;
  for (const c of compras) {
    if (!tildadas.has(c.id)) continue;
    n++;
    total += (c.nota_credito ? -1 : 1) * (Number(c.total_ars) || 0);
  }
  return { n, total: Math.round(total * 100) / 100 };
}

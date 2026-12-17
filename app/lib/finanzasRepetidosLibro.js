// app/lib/finanzasRepetidosLibro.js — A6 de la auditoría del 17/12: lo que
// quedó cargado dos veces, una en el libro de Google (copiado a Gypi por el
// histórico) y otra en Gypi (planilla de la tarjeta, extracto, cheque, S.O.S,
// cobro, plazo fijo, a mano…). Sin migración.
//
// "🔎 Posibles repetidos" de Cajas y bancos solo mira cajas y bancos. Acá se
// mira cualquier cuenta: por ejemplo una compra con tarjeta que el libro anotó
// "Combustible a Proveedores" y la planilla de la tarjeta "Combustible a
// Tarjeta" (mismo gasto, mismo día, mismo importe: el gasto queda doble).
//
// Una pareja = un renglón del libro y una operación de Gypi:
//   - mismo importe (al centavo) y misma moneda;
//   - hasta 3 días de diferencia;
//   - las dos cuentas iguales, o una igual del mismo lado (las dos al debe o
//     las dos al haber) que no sea una caja o un banco (eso ya lo junta
//     Posibles repetidos y sale mucho por pases entre cajas);
//   - si las dos tienen proveedor o cliente y son distintos, no es pareja.
// Se propone anular la copia del libro: lo de Gypi queda (tiene su cheque, su
// extracto o su planilla detrás) y lo del libro anulado a mano no vuelve al
// pasar el histórico. Si lo de Gypi se anula desde acá (planilla de la
// tarjeta, extracto, a mano…), también se puede anular esa y dejar la del
// libro: sirve cuando solo coincide una cuenta (el libro lo pasó por
// Proveedores y la tarjeta por Tarjeta a pagar) y la buena es la del libro. "No es lo mismo" la saca de la lista para siempre.
// Cuando no queda ninguna, el libro puede pasar a copia de Gypi (solo para
// mirar): lo pidió Tadeo el 17/12.
import { ORIGENES } from "./finanzasOperaciones";
import { puedeAnular } from "./finanzasCorregir";

export const CLAVE_REPETIDOS_LIBRO = "finanzas_repetidos_libro";
export const DIAS_PAREJA = 3;
export const MESES_ATRAS = 12;
const MAX_REVISADAS = 5000;
const NO_CUENTAN = new Set(["libro", "saldo_inicial"]);

const dias = (a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000;
const centavos = (n) => Math.round((Number(n) || 0) * 100);
const txt = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** La clave de una pareja ("libro:gypi"), para "No es lo mismo". */
export const clavePareja = (libroId, gypiId) => `${Number(libroId)}:${Number(gypiId)}`;

/** Desde qué fecha se buscan (12 meses atrás, día 1). */
export function desdeParejas(hoy) {
  const [a, m] = String(hoy).slice(0, 7).split("-").map(Number);
  const total = a * 12 + (m - 1) - MESES_ATRAS;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

/** Las parejas ya revisadas ("No es lo mismo"), de config_sistema. */
export function leerRevisadas(valor) {
  const l = Array.isArray(valor?.no_son) ? valor.no_son : [];
  return l.filter((x) => /^\d+:\d+$/.test(String(x))).slice(-MAX_REVISADAS);
}

/** La lista con una pareja más (sin repetir, con tope). */
export function conRevisada(lista = [], libroId, gypiId) {
  const k = clavePareja(libroId, gypiId);
  return [...lista.filter((x) => x !== k), k].slice(-MAX_REVISADAS);
}

const quien = (o) => (o.proveedor_id ? `p${o.proveedor_id}` : o.cliente_id ? `c${o.cliente_id}` : "");

/** Cuántos puntos tiene la pareja (más = más parecida), o 0 si no es pareja. */
export function puntosPareja(libro, gypi, cajas = new Set()) {
  if (!libro || !gypi || libro.id === gypi.id) return 0;
  if ((libro.moneda || "ARS") !== (gypi.moneda || "ARS")) return 0;
  if (centavos(libro.total) !== centavos(gypi.total) || !centavos(libro.total)) return 0;
  const d = dias(libro.fecha, gypi.fecha);
  if (!(d <= DIAS_PAREJA)) return 0;
  const debe = libro.cuenta_debe && libro.cuenta_debe === gypi.cuenta_debe;
  const haber = libro.cuenta_haber && libro.cuenta_haber === gypi.cuenta_haber;
  const ambas = debe && haber;
  const unaQueNoEsCaja = (debe && !cajas.has(libro.cuenta_debe)) || (haber && !cajas.has(libro.cuenta_haber));
  if (!ambas && !unaQueNoEsCaja) return 0;
  const a = quien(libro);
  const b = quien(gypi);
  if (a && b && a !== b) return 0;
  return (ambas ? 20 : 10) + (d === 0 ? 5 : 3 - d) + (a && a === b ? 2 : 0);
}

const resumen = (o) => ({
  id: o.id, fecha: o.fecha, origen: o.origen || "manual", tipo: txt(o.tipo, 80), entidad: txt(o.entidad, 80),
  descripcion: txt(o.descripcion, 160), referencia: txt(o.referencia, 60), cuenta_debe: o.cuenta_debe, cuenta_haber: o.cuenta_haber,
});

/**
 * Las parejas libro–Gypi. Cada operación se usa una sola vez (la más parecida primero).
 * @param {{ ops: object[], cajas?: Set<string>, revisadas?: Iterable<string>, nombres?: Record<string,string> }} p
 * @returns {{ clave: string, nivel: "rojo"|"amarillo", importe: number, moneda: string, libro: object, gypi: object }[]}
 */
export function parejasLibroGypi({ ops = [], cajas = new Set(), revisadas = [], nombres = {} }) {
  const fuera = new Set(revisadas);
  const vivas = ops.filter((o) => o && !o.anulada_at && /^\d{4}-\d{2}-\d{2}$/.test(String(o.fecha || "")));
  const delLibro = vivas.filter((o) => o.origen === "libro");
  const deGypi = vivas.filter((o) => !NO_CUENTAN.has(o.origen || "manual"));
  // Por importe, para no comparar todas con todas
  const porImporte = new Map();
  for (const g of deGypi) {
    const k = `${g.moneda || "ARS"}|${centavos(g.total)}`;
    if (!porImporte.has(k)) porImporte.set(k, []);
    porImporte.get(k).push(g);
  }
  const candidatas = [];
  for (const l of delLibro) {
    for (const g of porImporte.get(`${l.moneda || "ARS"}|${centavos(l.total)}`) || []) {
      if (fuera.has(clavePareja(l.id, g.id))) continue;
      const p = puntosPareja(l, g, cajas);
      if (p) candidatas.push({ l, g, p });
    }
  }
  candidatas.sort((a, b) => b.p - a.p || a.l.id - b.l.id || a.g.id - b.g.id);
  const usadas = new Set();
  const salida = [];
  for (const { l, g, p } of candidatas) {
    if (usadas.has(l.id) || usadas.has(g.id)) continue;
    usadas.add(l.id);
    usadas.add(g.id);
    const mismoDia = l.fecha === g.fecha;
    const nombre = (c) => (c ? `${c}${nombres[c] ? ` ${nombres[c]}` : ""}` : "");
    salida.push({
      clave: clavePareja(l.id, g.id),
      nivel: mismoDia && p >= 20 ? "rojo" : "amarillo",
      importe: centavos(l.total) / 100,
      moneda: l.moneda || "ARS",
      libro: { ...resumen(l), debe: nombre(l.cuenta_debe), haber: nombre(l.cuenta_haber) },
      gypi: { ...resumen(g), debe: nombre(g.cuenta_debe), haber: nombre(g.cuenta_haber), se_anula: puedeAnular(g) },
      mismas_cuentas: l.cuenta_debe === g.cuenta_debe && l.cuenta_haber === g.cuenta_haber,
    });
  }
  // Los más grandes primero; a igual importe, los más nuevos
  return salida.sort((a, b) => b.importe - a.importe || b.libro.fecha.localeCompare(a.libro.fecha));
}

/** De dónde salió lo de Gypi, en palabras ("💳 Planilla de consumos de tarjeta"). */
export const origenGypi = (o) => (o === "manual" || !o ? "✍️ Cargado a mano en Gypi" : ORIGENES[o] || "Cargado en Gypi");

/** El aviso del Inicio de Finanzas. */
export function textoRepetidosLibro(n) {
  return n === 1
    ? "1 operación está cargada en el libro y también en Gypi: anulá la copia del libro"
    : `${n} operaciones están cargadas en el libro y también en Gypi: anulá las copias del libro`;
}

// app/lib/filtrosFinanzas.js — La barra de filtros de los cuadros de Finanzas
// (01/12, pedido de Tadeo: "filtros en el Mayor de cuentas, por fecha, por
// proveedor, por monto…, y en los otros cuadros donde sirva"). La pantalla
// está en app/components/FiltrosFinanzas.jsx; acá, las reglas, sin React.
//
// Cada cuadro dice cómo leer cada dato de su renglón (los "lectores"): así la
// misma regla sirve para el Mayor, los cheques o la ficha de un proveedor.
import { numero } from "./finanzasOperaciones";

/** Los filtros sin nada puesto. */
export const FILTROS_VACIOS = Object.freeze({
  texto: "", desde: "", hasta: "", entidad: "", montoDesde: "", montoHasta: "", lado: "", tipo: "", contra: "",
});

/** Para comparar sin mayúsculas ni acentos. */
export const normalTexto = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Un monto escrito a mano ("100.000", "1500,50", "$ 2000") o null si está vacío o no es un número. */
export function montoFiltro(v) {
  if (String(v ?? "").trim() === "") return null;
  const n = numero(v);
  return Number.isFinite(n) ? Math.abs(n) : null;
}

/** Qué está mal en los filtros (para avisar), o null. */
export function errorFiltros(f = {}) {
  const malo = (v) => String(v ?? "").trim() !== "" && montoFiltro(v) === null;
  if (malo(f.montoDesde) || malo(f.montoHasta)) return "El monto tiene que ser un número, por ejemplo 150000 o 150.000,50.";
  const a = montoFiltro(f.montoDesde);
  const b = montoFiltro(f.montoHasta);
  if (a !== null && b !== null && a > b) return "El monto desde es mayor que el monto hasta.";
  if (f.desde && f.hasta && f.desde > f.hasta) return "La fecha desde es posterior a la fecha hasta.";
  return null;
}

/** Cuántos filtros hay puestos, sin contar los de la lista `sin` (por ejemplo, el texto, que siempre se ve). */
export function cuantosFiltros(f = {}, sin = ["texto"]) {
  return Object.keys(FILTROS_VACIOS).filter((k) => !sin.includes(k) && String(f[k] ?? "").trim() !== "").length;
}

/**
 * Los renglones que pasan los filtros.
 * @param {any[]} filas
 * @param {Partial<typeof FILTROS_VACIOS>} f
 * @param {{ fecha?: (r: any) => string, texto?: (r: any) => string, entidad?: (r: any) => string,
 *   monto?: (r: any) => number, lado?: (r: any) => string, tipo?: (r: any) => string,
 *   contra?: (r: any) => string[] }} lee cómo leer cada dato del renglón; un filtro sin lector no filtra
 */
export function filtrarFilas(filas = [], f = {}, lee = {}) {
  const q = normalTexto(f.texto).trim();
  const palabras = q ? q.split(/\s+/) : [];
  const min = montoFiltro(f.montoDesde);
  const max = montoFiltro(f.montoHasta);
  return (filas || []).filter((r) => {
    if (lee.fecha && (f.desde || f.hasta)) {
      const d = String(lee.fecha(r) || "").slice(0, 10);
      if (f.desde && (!d || d < f.desde)) return false;
      if (f.hasta && (!d || d > f.hasta)) return false;
    }
    if (lee.monto && (min !== null || max !== null)) {
      const m = Math.abs(Number(lee.monto(r)) || 0);
      // Con medio centavo de tolerancia, para que "1500" encuentre 1.500,00
      if (min !== null && m < min - 0.005) return false;
      if (max !== null && m > max + 0.005) return false;
    }
    if (f.entidad && lee.entidad && String(lee.entidad(r) ?? "") !== String(f.entidad)) return false;
    if (f.lado && lee.lado && lee.lado(r) !== f.lado) return false;
    if (f.tipo && lee.tipo && String(lee.tipo(r) ?? "") !== String(f.tipo)) return false;
    if (f.contra && lee.contra && !(lee.contra(r) || []).some((c) => c === f.contra || String(c).startsWith(`${f.contra}.`))) return false;
    if (palabras.length && lee.texto) {
      const t = normalTexto(lee.texto(r));
      if (!palabras.every((p) => t.includes(p))) return false;
    }
    return true;
  });
}

/**
 * Las opciones de una lista desplegable sacadas de los renglones mismos (así
 * solo aparece lo que hay): [{ valor, nombre }] sin repetir, por nombre.
 * @param {any[]} filas
 * @param {(r: any) => ({ valor: string, nombre: string } | null)} de
 */
export function opcionesDe(filas = [], de) {
  const m = new Map();
  for (const r of filas || []) {
    const o = de(r);
    if (o && o.valor !== "" && o.valor != null && !m.has(String(o.valor))) m.set(String(o.valor), { valor: String(o.valor), nombre: String(o.nombre || o.valor) });
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Proveedor, cliente o el nombre escrito en la operación: { valor, nombre } o null. */
export function entidadDeOperacion(op, { proveedores = new Map(), clientes = new Map() } = {}) {
  if (!op) return null;
  if (op.proveedor_id != null && op.proveedor_id !== "") {
    return { valor: `p:${op.proveedor_id}`, nombre: proveedores.get(String(op.proveedor_id)) || op.entidad || `Proveedor ${op.proveedor_id}` };
  }
  if (op.cliente_id != null && op.cliente_id !== "") {
    return { valor: `c:${op.cliente_id}`, nombre: clientes.get(String(op.cliente_id)) || op.entidad || `Cliente ${op.cliente_id}` };
  }
  const t = String(op.entidad || "").trim();
  return t ? { valor: `t:${normalTexto(t)}`, nombre: t } : null;
}

// app/lib/presupuestos.js — 🧮 Presupuestero (pedido de Tadeo, 10/12;
// migración 233). Las reglas del cómputo, sin hablar con la base (las usan la
// pantalla y /api/presupuestos).
//
// Cómo se presupuesta (copiado de la hoja "Computo" de los Excel de GI):
//   - Cada presupuesto tiene un código correlativo: P-2026-226, P-2026-227…
//     Una versión nueva del mismo presupuesto suma "-1", "-2"… al final
//     (P-2026-225-1).
//   - Adentro van los ítems ("Cocina", "Vestidor suite"…), cada uno con su
//     descripción para el cliente y su cantidad.
//   - En cada ítem se computan los materiales del MRP agrupados por familia
//     (Placas, Cantos, Herrajes, Perfiles…): cantidad × precio unitario. El
//     precio viene solo (el último cargado del artículo) y se puede cambiar.
//
// Parte 1: código, ítems y materiales. Las partes siguientes suman otros
// ítems, servicios tercerizados, mano de obra, rentabilidad, descuento e IVA.

export const PREFIJO = "P";
export const MAX_ITEMS = 60;
export const MAX_RENGLONES = 400;
export const SIN_FAMILIA = "Sin familia";
export const AVISO_MIGRACION_233 = "Para usar el Presupuestero falta correr la migración 233 en Supabase.";

export const ESTADOS = {
  borrador: { texto: "Borrador", tono: "gray" },
  enviado: { texto: "Enviado", tono: "blue" },
  aprobado: { texto: "Aprobado", tono: "green" },
  rechazado: { texto: "Rechazado", tono: "red" },
};

/** "diseño", "Diseño", "diseno" → true. Las personas del área Diseño presupuestan. */
export function esDeDiseno(area) {
  const a = String(area || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return a.startsWith("disen");
}

/** ¿Puede usar el Presupuestero? La oficina (Dueño, Supervisor, Administración) y el área Diseño. */
export function puedePresupuestar(usuario) {
  if (!usuario) return false;
  return usuario.rol === "gerencial" || usuario.rol === "administrativo" || esDeDiseno(usuario.area);
}

/** { anio: 2026, numero: 225, version: 1 } → "P-2026-225-1" (versión 0: sin el final). */
export function codigoPresupuesto({ anio, numero, version = 0 }) {
  const base = `${PREFIJO}-${anio}-${numero}`;
  return version > 0 ? `${base}-${version}` : base;
}

/** "P-2026-225-1" → { anio: 2026, numero: 225, version: 1 }; null si no es un código. */
export function leerCodigo(codigo) {
  const m = /^P-(\d{4})-(\d{1,6})(?:-(\d{1,3}))?$/i.exec(String(codigo || "").trim());
  if (!m) return null;
  return { anio: Number(m[1]), numero: Number(m[2]), version: m[3] ? Number(m[3]) : 0 };
}

/**
 * El número que sigue en el año: el más alto usado + 1. Sin ninguno en el año,
 * `inicial` (para seguir la numeración de los Excel).
 * @param {{ anio: number, numero: number }[]} existentes
 */
export function siguienteNumero(existentes = [], anio, inicial = 1) {
  const delAnio = (existentes || []).filter((p) => Number(p?.anio) === Number(anio)).map((p) => Number(p.numero) || 0);
  if (!delAnio.length) return Math.max(1, Math.floor(Number(inicial) || 1));
  return Math.max(...delAnio) + 1;
}

/** Número con hasta 4 decimales (las cantidades del Excel tienen fracciones: 1,25 placas). */
const redondear = (n, d = 4) => Math.round(Number(n) * 10 ** d) / 10 ** d;

/** "1.234,5" o "1234.5" → 1234.5; vacío o malo → null. */
export function leerNumero(texto) {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  let t = String(texto ?? "").trim().replace(/\s|\$/g, "");
  if (!t) return null;
  // Con coma: la coma es el decimal y los puntos, miles
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Total de un renglón: cantidad × precio unitario (sin datos, 0). */
export function totalRenglon(r) {
  const c = Number(r?.cantidad);
  const p = Number(r?.precio);
  if (!Number.isFinite(c) || !Number.isFinite(p)) return 0;
  return Math.round(c * p * 100) / 100;
}

/** Familia del renglón para agrupar ("PLACAS", "HERRAJES"…). */
export const familiaDe = (r) => String(r?.familia || "").trim() || SIN_FAMILIA;

/**
 * Materiales de un ítem agrupados por familia, en el orden en que aparece cada
 * familia por primera vez (como en la hoja Computo).
 * @returns {{ familia: string, renglones: object[], total: number }[]}
 */
export function porFamilia(renglones = []) {
  const grupos = new Map();
  for (const r of renglones || []) {
    const f = familiaDe(r);
    if (!grupos.has(f)) grupos.set(f, { familia: f, renglones: [], total: 0 });
    const g = grupos.get(f);
    g.renglones.push(r);
    g.total = Math.round((g.total + totalRenglon(r)) * 100) / 100;
  }
  return [...grupos.values()];
}

/** Total de materiales de un ítem (una unidad del ítem). */
export function totalMateriales(item) {
  return Math.round((item?.materiales || []).reduce((s, r) => s + totalRenglon(r), 0) * 100) / 100;
}

/** Totales de un ítem: materiales por unidad y por la cantidad del ítem. */
export function totalesItem(item) {
  const materiales = totalMateriales(item);
  const cantidad = Number(item?.cantidad) > 0 ? Number(item.cantidad) : 1;
  return { materiales, cantidad, total: Math.round(materiales * cantidad * 100) / 100 };
}

/** Totales del presupuesto (parte 1: los materiales de todos los ítems). */
export function totalesPresupuesto(p) {
  const items = (p?.items || []).map((it) => ({ id: it.id, nombre: it.nombre, ...totalesItem(it) }));
  const total = Math.round(items.reduce((s, it) => s + it.total, 0) * 100) / 100;
  return { items, materiales: total, total };
}

let contador = 0;
/** Un id corto para ítems y renglones (solo tiene que ser único dentro del presupuesto). */
export function idNuevo() {
  contador = (contador + 1) % 1e6;
  return `${Date.now().toString(36)}${contador.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Un ítem vacío. */
export const itemNuevo = (nombre = "") => ({ id: idNuevo(), nombre, descripcion: "", cantidad: 1, materiales: [] });

/**
 * Un renglón de material a partir de un artículo del MRP y su último precio.
 * @param {{ sku: string, nombre?: string, familia?: string, unidad?: string }} articulo
 * @param {{ precio: number, fecha: string|null }|null} ultimo
 */
export function renglonDeArticulo(articulo, ultimo = null) {
  const precio = ultimo && Number.isFinite(Number(ultimo.precio)) ? redondear(ultimo.precio, 2) : null;
  return {
    id: idNuevo(),
    sku: articulo?.sku || null,
    nombre: articulo?.nombre || articulo?.sku || "",
    familia: String(articulo?.familia || "").trim() || null,
    unidad: articulo?.unidad || null,
    cantidad: null,
    precio,
    // El último precio cuando se eligió: para mostrar si se cambió
    precio_sugerido: precio,
    fecha_precio: ultimo?.fecha || null,
  };
}

/** Un renglón escrito a mano (un artículo que no está en el MRP). */
export function renglonAMano(nombre, familia = null) {
  return { id: idNuevo(), sku: null, nombre: String(nombre || "").trim(), familia: String(familia || "").trim() || null, unidad: null, cantidad: null, precio: null, precio_sugerido: null, fecha_precio: null };
}

/** ¿El precio del renglón es distinto del último cargado? */
export const precioCambiado = (r) => r?.precio_sugerido != null && r?.precio != null && Math.abs(Number(r.precio) - Number(r.precio_sugerido)) > 0.004;

/** Lo que le falta a un presupuesto para quedar completo (avisos, no impide guardar). */
export function faltantes(p) {
  const out = [];
  if (!String(p?.cliente || "").trim()) out.push("Falta el cliente.");
  if (!(p?.items || []).length) out.push("Todavía no tiene ítems.");
  for (const it of p?.items || []) {
    const nombre = it.nombre || "Ítem sin nombre";
    const sinCant = (it.materiales || []).filter((r) => !(Number(r.cantidad) > 0)).length;
    const sinPrecio = (it.materiales || []).filter((r) => r.precio == null).length;
    if (sinCant) out.push(`${nombre}: ${sinCant === 1 ? "1 artículo sin cantidad" : `${sinCant} artículos sin cantidad`}.`);
    if (sinPrecio) out.push(`${nombre}: ${sinPrecio === 1 ? "1 artículo sin precio" : `${sinPrecio} artículos sin precio`}.`);
  }
  return out;
}

/** 1234.5 → "$ 1.234,50". */
export function pesos(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return `$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 1.25 → "1,25". */
export function numeroTexto(n) {
  const v = Number(n);
  if (n === null || n === undefined || n === "" || !Number.isFinite(v)) return "";
  return v.toLocaleString("es-AR", { maximumFractionDigits: 4 });
}

/** "2026-12-10" → "10/12/2026". */
export const fechaTexto = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("/") : "");

/** Filtra la lista por código o cliente. */
export function buscarPresupuestos(lista = [], texto = "") {
  const t = String(texto || "").trim().toLowerCase();
  if (!t) return lista;
  return lista.filter((p) => `${p.codigo} ${p.cliente || ""}`.toLowerCase().includes(t));
}

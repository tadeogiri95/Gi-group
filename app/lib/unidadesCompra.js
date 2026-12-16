// app/lib/unidadesCompra.js — 📏 Unidad de compra de cada artículo (plan de
// control de inventario del 15/12, parte 8; migración 244).
//
// Lo que se compra no siempre viene en la unidad en que se consume: los
// perfiles se compran por tira de 6 MT y se consumen en metros, los tornillos
// vienen en cajas de 50 PZ y se retiran de a uno. Si el ingreso se carga "3"
// (tiras) en un artículo que va en MT, el stock queda 3 MT en vez de 18 y al
// retirar 12 MT da negativo.
//
// Cada artículo puede tener su equivalencia: "1 tira = 6 MT", "1 caja = 50 PZ".
//   • guardada: la que puso la oficina (tabla unidades_compra, 244);
//   • del nombre: si el artículo va en MT y el nombre termina en "6MT" (o
//     "5,8 MT"), Gypi ya sabe que se compra por tira de esos metros. Los
//     cantos no: se compran y se consumen en metros.
// El ingreso se carga como se compra (3 tiras) y Gypi lo pasa a la unidad del
// stock (18 MT); el precio por tira se divide por 6. En la nota del
// movimiento queda "3 tira × 6 MT" para saber de dónde salió.
import { esCanto, metrosPorUnidad } from "./stockARevisar";

export const MAX_FACTOR = 1e6;
export const MAX_UNIDAD = 20;

const redondear = (n, d = 3) => Math.round(Number(n) * 10 ** d) / 10 ** d;
const numTexto = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });

/**
 * Los metros de cada tira según el nombre: el último "N MT" (la marca del
 * proveedor va al final: "211 MARCO 6.15 MT NEGRO Aluar 6MT" → 6). Solo más
 * de 1 MT: "1 MT" es la unidad misma.
 * @param {string} nombre
 * @returns {number|null}
 */
export function largoDelNombre(nombre) {
  return metrosPorUnidad(nombre);
}

/**
 * La equivalencia sacada del nombre (perfiles en tiras), o null.
 * @param {{ nombre?: string, unidad?: string|null }} a
 */
export function equivalenciaDelNombre(a) {
  if (String(a?.unidad || "").toUpperCase() !== "MT" || esCanto(a)) return null;
  const largo = largoDelNombre(a?.nombre);
  return largo ? { unidad: "tira", factor: largo, origen: "nombre" } : null;
}

/**
 * La equivalencia de un artículo: la guardada manda; si no hay, la del nombre.
 * Una guardada con factor 1 quiere decir "se compra en la misma unidad"
 * (sirve para apagar la del nombre).
 * @param {{ sku: string, nombre?: string, unidad?: string|null }} a
 * @param {Map<string, { unidad: string, factor: number }>} guardadas
 * @returns {{ unidad: string, factor: number, origen: "guardada"|"nombre" }|null}
 */
export function equivalenciaDe(a, guardadas = new Map()) {
  const g = a?.sku ? guardadas.get(a.sku) : null;
  if (g) return Number(g.factor) > 0 && Number(g.factor) !== 1 ? { unidad: g.unidad, factor: Number(g.factor), origen: "guardada" } : null;
  return equivalenciaDelNombre(a);
}

/** Las filas de unidades_compra → Map por SKU. */
export function mapaUnidades(filas = []) {
  const m = new Map();
  for (const f of filas || []) if (f?.sku) m.set(f.sku, { unidad: f.unidad, factor: Number(f.factor) });
  return m;
}

/** Cantidad en la unidad de compra → en la unidad del stock. */
export function cantidadAStock(cantidad, eq) {
  const f = Number(eq?.factor) > 0 ? Number(eq.factor) : 1;
  return redondear(Number(cantidad || 0) * f);
}

/** Precio por unidad de compra → por unidad del stock (null si no hay precio). */
export function precioAStock(precio, eq) {
  if (precio === null || precio === undefined || precio === "") return null;
  const p = Number(precio);
  if (!Number.isFinite(p)) return null;
  const f = Number(eq?.factor) > 0 ? Number(eq.factor) : 1;
  return redondear(p / f, 4);
}

/** "1 tira = 6 MT" */
export function textoEquivalencia(eq, unidadBase) {
  if (!eq) return "";
  return `1 ${eq.unidad} = ${numTexto(eq.factor)} ${unidadBase || "unidades"}`;
}

/** La nota que queda en el movimiento: "3 tira × 6 MT". */
export function notaCompra(cantidad, eq, unidadBase) {
  if (!eq) return null;
  return `${numTexto(cantidad)} ${eq.unidad} × ${numTexto(eq.factor)} ${unidadBase || ""}`.trim().slice(0, 60);
}

/** "= 18 MT al stock" debajo de la cantidad. */
export function textoAlStock(cantidad, eq, unidadBase) {
  const n = Number(String(cantidad ?? "").replace(",", "."));
  if (!eq || !Number.isFinite(n) || n <= 0) return eq ? textoEquivalencia(eq, unidadBase) : "";
  return `= ${numTexto(cantidadAStock(n, eq))} ${unidadBase || "unidades"} al stock`;
}

/**
 * Revisa lo que escribió la oficina para guardar.
 * @returns {{ unidad: string, factor: number }|{ error: string }}
 */
export function validarEquivalencia({ unidad, factor }, unidadBase) {
  const u = String(unidad || "").trim().slice(0, MAX_UNIDAD);
  const f = Number(String(factor ?? "").replace(",", "."));
  if (!u) return { error: "Poné la unidad en que se compra (ej: tira, caja, rollo)" };
  if (!Number.isFinite(f) || f <= 0 || f > MAX_FACTOR) return { error: `Poné cuántas ${unidadBase || "unidades"} trae cada ${u}` };
  if (unidadBase && u.toUpperCase() === String(unidadBase).toUpperCase() && f !== 1) return { error: `Si se compra en ${unidadBase}, cada una trae 1` };
  return { unidad: u, factor: redondear(f, 4) };
}

/** El renglón de una OC sin unidad recordada: se propone la equivalencia del artículo. */
export function unidadParaOc(sku, articulo, guardadas) {
  const eq = equivalenciaDe({ sku, ...(articulo || {}) }, guardadas);
  return eq ? { unidad: eq.unidad, factor: eq.factor, unidad_stock: articulo?.unidad || null } : null;
}

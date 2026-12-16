// app/lib/stockARevisar.js — 🧯 Stock a revisar (plan de control de
// inventario del 15/12, parte 3). Los artículos en negativo, cada uno con la
// causa más probable y el arreglo al lado. Un stock negativo no existe en el
// estante: siempre es un dato mal cargado o que falta cargar.
//
// Causas, en este orden (gana la primera que aplica):
//   repetido   → hay otro artículo activo con el mismo nombre (sin contar
//                signos, mayúsculas ni "1 PZ", "-N", "S/Marca") que sí tiene stock: se compra
//                con un código y se consume con el otro. Arreglo: pasar el
//                stock del repetido a este (dos ajustes).
//   unidad     → el nombre dice que viene en tiras o rollos de varios metros
//                ("6MT", "6 MT") y la unidad es MT: se compra por tira y se
//                consume en metros. Arreglo: cargar el ingreso en metros o contar.
//   canto      → es canto: se descuenta solo con los escaneos de piezas, pero
//                sus compras no se cargan. Arreglo: cargar el ingreso de canto.
//   sin_ingreso→ nunca se cargó un ingreso (ni en Gypi ni en la planilla).
//                Arreglo: cargar el ingreso o contar.
//   consumo    → entró, pero se consumió más de lo que entró. Arreglo: contar.
// Aquí solo están las reglas; los datos los arma /api/stock/a-revisar.

export const CAUSAS = {
  repetido:    { id: "repetido",    icono: "👯", nombre: "Artículo repetido",        explica: "Hay otro artículo con el mismo nombre que sí tiene stock: seguramente se compró con un código y se consumió con el otro." },
  unidad:      { id: "unidad",      icono: "📏", nombre: "Unidad distinta",          explica: "Viene en tiras o rollos de varios metros y se consume en metros: el ingreso se carga en tiras y Gypi lo pasa a metros." },
  canto:       { id: "canto",       icono: "✂️", nombre: "Canto sin compras",        explica: "El canto se descuenta solo con los escaneos de piezas, pero sus compras no se cargaron." },
  sin_ingreso: { id: "sin_ingreso", icono: "📭", nombre: "Nunca se cargó un ingreso", explica: "Se consumió, pero nunca se cargó que haya entrado. Cargá el ingreso o contalo." },
  consumo:     { id: "consumo",     icono: "📉", nombre: "Se consumió de más",       explica: "Entró, pero se consumió más de lo que entró. Contalo para dejarlo bien." },
};
export const ORDEN_CAUSAS = ["repetido", "unidad", "canto", "sin_ingreso", "consumo"];

// Palabras que no cambian el artículo: la cantidad por envase ("1 PZ"), el
// "-N" o "S/Marca" que a veces se agrega. Dos nombres que solo difieren en
// eso son el mismo artículo cargado dos veces.
const RELLENO = new Set(["1", "pz", "pza", "un", "u", "n", "s", "marca", "sin"]);

/** El nombre para comparar: sin acentos, signos, mayúsculas ni palabras de relleno. */
export function claveNombre(nombre) {
  return String(nombre || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().split(/[^a-z0-9]+/).filter((t) => t && !RELLENO.has(t)).join(" ");
}

/** Los metros por tira o rollo que dice el nombre ("6MT", "6 MT", "3,05 MT"), o null. */
export function metrosPorUnidad(nombre) {
  // El último "N MT": la medida de la tira va al final ("211 MARCO 6.15 MT NEGRO Aluar 6MT" → 6)
  const todos = [...String(nombre || "").toUpperCase().matchAll(/(\d+(?:[.,]\d+)?)\s*MTS?\b/g)];
  if (!todos.length) return null;
  const n = Number(todos[todos.length - 1][1].replace(",", "."));
  return Number.isFinite(n) && n > 1 && n <= 100 ? n : null;
}

export const esCanto = (a) => /^\s*CANTO\b/i.test(String(a?.nombre || ""));

/**
 * La causa de un negativo.
 * @param {object} a artículo (sku, nombre, unidad)
 * @param {{ repetido?: object|null, ultimoIngreso?: object|null }} extra
 */
export function causaNegativo(a, { repetido = null, ultimoIngreso = null } = {}) {
  if (repetido) return "repetido";
  if (String(a?.unidad || "").toUpperCase() === "MT" && metrosPorUnidad(a?.nombre) && !esCanto(a)) return "unidad";
  if (esCanto(a)) return "canto";
  if (!ultimoIngreso) return "sin_ingreso";
  return "consumo";
}

/**
 * Los negativos con su causa, ordenados por causa y por lo negativo.
 * @param {object[]} articulos activos (sku, nombre, unidad, familia)
 * @param {Map<string, number>} hay sku → stock en vivo
 * @param {Map<string, object>} ultimos sku → último ingreso
 */
export function negativosConCausa(articulos = [], hay = new Map(), ultimos = new Map()) {
  const cantidad = (a) => Number(hay.get(a.sku) ?? a.stock) || 0;
  const porNombre = new Map();
  for (const a of articulos || []) {
    const k = claveNombre(a.nombre);
    if (!k) continue;
    if (!porNombre.has(k)) porNombre.set(k, []);
    porNombre.get(k).push(a);
  }
  const out = [];
  for (const a of articulos || []) {
    const n = cantidad(a);
    if (!(n < 0)) continue;
    const otros = (porNombre.get(claveNombre(a.nombre)) || []).filter((o) => o.sku !== a.sku && cantidad(o) > 0);
    otros.sort((x, y) => cantidad(y) - cantidad(x));
    const repetido = otros[0] ? { sku: otros[0].sku, nombre: otros[0].nombre, hay: cantidad(otros[0]) } : null;
    const ultimoIngreso = ultimos.get(a.sku) || null;
    const causa = causaNegativo(a, { repetido, ultimoIngreso });
    out.push({
      sku: a.sku, nombre: a.nombre || a.sku, unidad: a.unidad || null, familia: a.familia || null,
      hay: n, causa, repetido, ultimo_ingreso: ultimoIngreso,
      metros: causa === "unidad" ? metrosPorUnidad(a.nombre) : null,
    });
  }
  out.sort((x, y) => ORDEN_CAUSAS.indexOf(x.causa) - ORDEN_CAUSAS.indexOf(y.causa) || x.hay - y.hay);
  return out;
}

/** Cuántos hay de cada causa (para los filtros). */
export function contarCausas(lista = []) {
  const res = Object.fromEntries(ORDEN_CAUSAS.map((c) => [c, 0]));
  for (const r of lista || []) if (r?.causa in res) res[r.causa] += 1;
  return res;
}

/**
 * Pasar el stock del repetido a este: cuánto se pasa (lo que falta para
 * llegar a cero, sin dejar al otro en negativo) y los dos ajustes.
 */
export function pasoDesdeRepetido(negativo, repetido) {
  const falta = Math.max(0, -(Number(negativo?.hay) || 0));
  const tiene = Math.max(0, Number(repetido?.hay) || 0);
  const cantidad = Math.round(Math.min(falta, tiene) * 1000) / 1000;
  if (!(cantidad > 0)) return null;
  return {
    cantidad,
    ajustes: [
      { sku: repetido.sku, cantidad: -cantidad, notas: `Pasado a ${negativo.sku} (artículo repetido)` },
      { sku: negativo.sku, cantidad, notas: `Pasado desde ${repetido.sku} (artículo repetido)` },
    ],
  };
}

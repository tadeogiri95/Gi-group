// app/lib/corregirNegativos.js — I3 de la auditoría del 25/12: corregir juntos
// los artículos en negativo. Se anota cuánto hay de cada uno en una sola lista
// y Gypi carga los ajustes por el mismo camino que 🔢 Contar stock
// (/api/stock/conteo). Aquí las reglas; la pantalla es CorregirNegativos.jsx.
import { leerContado } from "./conteoStock";
import { cantidadAStock } from "./unidadesCompra";

/** Cuántos se mandan por vez: si se corta, lo anterior ya quedó guardado. */
export const TANDA_CONTEO = 10;
/** Lo anotado sin guardar se recuerda por estas horas (después el stock ya cambió). */
export const HORAS_BORRADOR = 12;

/** Por familia y nombre, para recorrer el depósito sin ir y venir. */
export function porFamilia(lista = []) {
  const es = (a, b) => String(a || "").localeCompare(String(b || ""), "es");
  const grupos = new Map();
  for (const r of [...lista].sort((a, b) => es(a.familia || "Otros", b.familia || "Otros") || es(a.nombre, b.nombre))) {
    const f = r.familia || "Otros";
    if (!grupos.has(f)) grupos.set(f, []);
    grupos.get(f).push(r);
  }
  return [...grupos].map(([familia, articulos]) => ({ familia, articulos }));
}

/**
 * Lo anotado listo para mandar. Lo que quedó en blanco no se cuenta.
 * @param {object[]} lista los negativos
 * @param {Record<string, string>} anotado sku → lo escrito
 * @param {(a: object) => ({ factor: number }|null)} eqDe la equivalencia si se cuenta en tiras o cajas
 * @returns {{ renglones: { sku: string, contado: number }[], malos: string[] }} malos: SKU con algo que no es un número
 */
export function conteosAnotados(lista = [], anotado = {}, eqDe = () => null) {
  const renglones = [];
  const malos = [];
  for (const r of lista) {
    const t = String(anotado[r.sku] ?? "").trim();
    if (!t) continue;
    const n = leerContado(t);
    if (n === null) { malos.push(r.sku); continue; }
    const eq = eqDe(r);
    renglones.push({ sku: r.sku, contado: eq ? cantidadAStock(n, eq) : n });
  }
  return { renglones, malos };
}

/** De a TANDA_CONTEO. */
export function enTandas(renglones = [], n = TANDA_CONTEO) {
  const out = [];
  for (let i = 0; i < renglones.length; i += n) out.push(renglones.slice(i, i + n));
  return out;
}

const CLAVE = "gypi-corregir-negativos";

/** Lo anotado en este equipo que quedó sin guardar, si es de hace poco: { anotado, enBase }. */
export function leerAnotado(ahora = Date.now()) {
  try {
    const b = JSON.parse(window.localStorage.getItem(CLAVE) || "null");
    if (b?.anotado && ahora - Number(b.at) < HORAS_BORRADOR * 3600000) return { anotado: b.anotado, enBase: b.enBase || {} };
  } catch { /* sin almacenamiento */ }
  return { anotado: {}, enBase: {} };
}

/** enBase va junto: "3" en tiras no es lo mismo que "3" en metros. */
export function guardarAnotado({ anotado, enBase }, ahora = Date.now()) {
  try {
    const vivos = Object.fromEntries(Object.entries(anotado).filter(([, v]) => String(v).trim()));
    if (Object.keys(vivos).length) window.localStorage.setItem(CLAVE, JSON.stringify({ at: ahora, anotado: vivos, enBase }));
    else window.localStorage.removeItem(CLAVE);
  } catch { /* sin almacenamiento no pasa nada */ }
}

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));

/** La hoja para contar con lápiz. No dice lo que tiene Gypi, para no copiarlo. */
export function htmlHojaConteo(lista = [], unidadDe = (r) => r.unidad) {
  const grupos = porFamilia(lista).map(({ familia, articulos }) => `<tr><th colspan="3" class="f">${esc(familia)}</th></tr>${articulos
    .map((r) => `<tr><td>${esc(r.nombre)}<small>${esc(r.sku)}</small></td><td class="u">${esc(unidadDe(r) || "")}</td><td class="c"></td></tr>`).join("")}`).join("");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hoja para contar stock</title><style>
body{font:13px system-ui,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px}table{width:100%;border-collapse:collapse}
td,th{border:1px solid #999;padding:6px 8px;text-align:left}tr{break-inside:avoid}.f{background:#eee}small{display:block;color:#555}.u{width:110px}.c{width:130px}
</style></head><body><h1>Hoja para contar stock</h1><p>Contá todo lo que hay de cada uno. Si no queda ninguno, poné 0. Contó: ____________________ Fecha: ____________</p>
<table><thead><tr><th>Artículo</th><th>Se cuenta en</th><th>¿Cuántos hay?</th></tr></thead><tbody>${grupos}</tbody></table></body></html>`;
}

export function imprimirHojaConteo(lista, unidadDe) {
  const ventana = window.open("", "_blank");
  if (!ventana) throw new Error("El navegador bloqueó la ventana. Permití las ventanas emergentes e intentá de nuevo.");
  ventana.document.write(htmlHojaConteo(lista, unidadDe));
  ventana.document.close();
  ventana.focus();
  setTimeout(() => ventana.print(), 300);
}

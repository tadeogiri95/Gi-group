// app/lib/pasarAlPlan.js — "Pasar al Plan de trabajo" desde un presupuesto
// aprobado (manual de gerencia, A1, 20/12). La OT sigue naciendo en la
// planilla (decisión del 17/12): Gypi lee los títulos de la hoja principal
// del Plan de trabajo (el mismo link que sincroniza las OT), arma el renglón
// con lo que ya sabe el presupuesto (OT, cliente, descripción, precio,
// código del presupuesto) y lo deja para copiar y pegar por tramos de
// columnas seguidas: así nunca se pisan las columnas con fórmulas. Al pasar,
// el presupuesto queda ligado a su OT (ajustes.ot).
import { filasCsv } from "./csvProyectos";

const FILAS_ANTES_DE_TITULOS = 10;
const limpio = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim();
const sinTilde = (s) => limpio(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Número de OT válido: letras, números, puntos y guiones (como "7932" o "M-7751"). */
export const OT_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,19}$/;

/** "A", "B"… "Z", "AA"… (índice 0 = A). */
export function letraColumna(i) {
  let n = i + 1;
  let s = "";
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/**
 * Lo que sirve de la hoja: los títulos (la primera fila que tiene una celda
 * "OT" entre las primeras) y el NUMERO SIGUIENTE que la hoja lleva arriba.
 * @param {string} csv
 * @returns {{ titulos: string[], siguiente: string|null }}
 */
export function leerHojaPlan(csv) {
  const filas = filasCsv(csv);
  const iTit = filas.slice(0, FILAS_ANTES_DE_TITULOS).findIndex((f) => f.some((c) => sinTilde(c) === "ot"));
  const titulos = iTit >= 0 ? filas[iTit].map(limpio) : [];
  let siguiente = null;
  for (const f of filas.slice(0, Math.max(iTit, 0))) {
    const i = f.findIndex((c) => /numero siguiente|proxima ot|siguiente ot/.test(sinTilde(c)));
    if (i < 0) continue;
    const valor = f.slice(i + 1).map(limpio).find((c) => /\d/.test(c));
    if (valor && OT_RE.test(valor)) { siguiente = valor; break; }
  }
  return { titulos, siguiente };
}

/** Qué dato del presupuesto va en cada título (o null si esa columna queda como está). */
function campoDeTitulo(t) {
  const s = sinTilde(t);
  if (s === "ot") return "ot";
  if (s === "cliente" || s.startsWith("cliente")) return "cliente";
  if (s.includes("descrip")) return "descripcion";
  if (s === "precio") return "precio";
  if (s.includes("presupuesto") || s === "presup" || s === "pto") return "codigo";
  return null;
}

/** "1234567.8" → "1234567,80" (lo que entiende la planilla en español). */
const precioTexto = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n).toFixed(2).replace(".", ",") : "");

/**
 * El renglón para el Plan de trabajo, en el orden de las columnas de la hoja.
 * @param {string[]} titulos
 * @param {{ ot: string, cliente?: string, descripcion?: string, precio?: number, codigo?: string }} datos
 * @returns {{ letra: string, titulo: string, valor: string }[]}  solo las columnas con dato
 */
export function renglonPlan(titulos, datos) {
  const valores = {
    ot: limpio(datos.ot),
    cliente: limpio(datos.cliente),
    descripcion: limpio(datos.descripcion).slice(0, 500),
    precio: precioTexto(datos.precio),
    codigo: limpio(datos.codigo),
  };
  const usados = new Set();
  const out = [];
  titulos.forEach((t, i) => {
    const campo = campoDeTitulo(t);
    if (!campo || usados.has(campo) || !valores[campo]) return;
    usados.add(campo);
    out.push({ i, letra: letraColumna(i), titulo: t, valor: valores[campo] });
  });
  return out;
}

/**
 * Las columnas con dato, juntas de a tramos seguidos (A-B, E, AE…): cada
 * tramo se copia y se pega aparte, así no se borra lo que hay entre medio.
 * @param {ReturnType<typeof renglonPlan>} renglon
 */
export function tramosPlan(renglon) {
  const tramos = [];
  for (const c of [...renglon].sort((a, b) => a.i - b.i)) {
    const ult = tramos.at(-1);
    if (ult && ult.hasta_i === c.i - 1) { ult.celdas.push(c); ult.hasta_i = c.i; ult.hasta = c.letra; }
    else tramos.push({ desde: c.letra, hasta: c.letra, hasta_i: c.i, celdas: [c] });
  }
  return tramos.map(({ hasta_i: _x, ...t }) => ({
    ...t,
    nombre: t.desde === t.hasta ? `Columna ${t.desde}` : `Columnas ${t.desde} a ${t.hasta}`,
    texto: t.celdas.map((c) => c.valor).join("\t"),
  }));
}

/** La descripción de la OT: los ítems del presupuesto ("Cocina / Vestidor"). */
export function descripcionPresupuesto(items = []) {
  return [...new Set((items || []).map((it) => limpio(it?.nombre)).filter(Boolean))].join(" / ");
}

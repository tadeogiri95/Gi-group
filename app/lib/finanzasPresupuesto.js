// app/lib/finanzasPresupuesto.js — 📊 Presupuesto del Estado de Resultados
// (pedido de Tadeo, 13/12; migración 242; /api/finanzas/presupuesto).
//
// El libro "Budget Gi 2027" (Google Sheets, descargado en Excel) tiene en la
// hoja BUDGET_EERR el Estado de Resultados presupuestado: columna A el código
// del renglón (los mismos de fin_cuentas.linea_eerr: CMV_MAT, GO_ADM...),
// columna B el concepto y una columna por mes. Acá se lee esa grilla (la
// devuelve leerHojaXlsx) y se queda con los renglones de detalle: los
// subtotales (Entregas brutas, CMV, Utilidad bruta, EBIT...) y los % se
// descartan porque Gypi los vuelve a sumar.
//
// Montos: positivos, como en el libro. Suman al resultado los ingresos
// (sección ING menos Descuentos y notas de crédito); el resto resta.
// Sin red ni base: se prueba con la grilla de un libro de verdad.
import { seccionDe } from "./finanzasResultados";

export const HOJA_PRESUPUESTO = "BUDGET_EERR";
export const MAX_RENGLONES = 300;
export const MAX_MESES = 24;

/** Subtotales y resultados del libro: Gypi los calcula, no se guardan. */
const TOTALES = new Set(["ING_ENT_BRU", "ING_ENT_NET", "ING_TOT", "CMV", "UTIL_BRU", "GO", "EBITDA", "EBIT", "FIN", "IMP", "RDO_AI"]);
/** El renglón del resultado neto del libro (para controlar que cuadre). */
const RESULTADO_NETO = "KPI_MN";

const MESES_CORTOS = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, set: 9, oct: 10, nov: 11, dic: 12 };

const sinAcentos = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * El mes ("AAAA-MM") de un encabezado de columna: la fecha que Excel guarda
 * como número de serie (46388 = 1/1/2027), "2027-01", "2027-01-01" o
 * "ene-27". null si no es un mes.
 */
export function mesDeEncabezado(v) {
  const t = String(v ?? "").trim();
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const n = Math.floor(Number(t));
    if (n < 36526 || n > 73051) return null; // 2000 a 2099
    const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  let m = t.match(/^(\d{4})-(0[1-9]|1[0-2])(-\d{2})?/);
  if (m) return `${m[1]}-${m[2]}`;
  m = sinAcentos(t).toLowerCase().match(/^([a-z]{3,4})[-./ ](\d{2}|\d{4})$/);
  if (m && MESES_CORTOS[m[1]]) {
    const anio = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return `${anio}-${String(MESES_CORTOS[m[1]]).padStart(2, "0")}`;
  }
  return null;
}

/** Número de una celda: "268770000", "-", "", "1.234,56" (es-AR). */
export function numeroDeCelda(v) {
  const t = String(v ?? "").trim().replace(/\$/g, "").replace(/\s/g, "");
  if (!t || /^[-–—]$/.test(t)) return 0;
  if (/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(t)) return Number(t);
  const ar = t.replace(/\./g, "").replace(",", ".");
  const n = Number(ar);
  return Number.isFinite(n) ? n : null;
}

/** ¿El renglón suma al resultado? Ingresos sí (menos descuentos y notas de crédito). */
export function sumaAlResultado(codigo) {
  const c = String(codigo || "").toUpperCase();
  return /^ING_/.test(c) && !/^ING_NC/.test(c);
}

/** La división de un renglón de entregas: "Entregas Madera" → "Madera". */
export function divisionDeConcepto(codigo, concepto) {
  if (!/^ING_ENT/i.test(String(codigo || ""))) return "";
  const m = String(concepto || "").trim().match(/^entregas\s+(.+)$/i);
  return m ? m[1].trim().slice(0, 60) : "";
}

const redondear = (n) => Math.round(n * 100) / 100;

/**
 * Lee la grilla de la hoja BUDGET_EERR.
 * @param {string[][]} grilla  filas de textos (leerHojaXlsx)
 * @returns {{ meses: string[], filas: { codigo, concepto, division, orden, valores: number[] }[],
 *   resumen: { mes, entregas, resultado, resultado_libro }[], avisos: string[], error?: string }}
 */
export function leerPresupuesto(grilla) {
  const avisos = [];
  const vacio = (error) => ({ meses: [], filas: [], resumen: [], avisos, error });
  if (!Array.isArray(grilla) || !grilla.length) return vacio("La hoja está vacía.");
  const iEnc = grilla.findIndex((f) => /^codigo$/i.test(sinAcentos(f?.[0]).trim()));
  if (iEnc < 0) return vacio("No encontré la fila de títulos (la que empieza con CÓDIGO).");
  const enc = grilla[iEnc];
  const columnas = [];
  for (let c = 2; c < enc.length; c++) {
    const mes = mesDeEncabezado(enc[c]);
    if (mes && !columnas.some((x) => x.mes === mes)) columnas.push({ col: c, mes });
  }
  if (!columnas.length) return vacio("No encontré columnas de meses en la fila de títulos.");
  if (columnas.length > MAX_MESES) return vacio(`El libro trae ${columnas.length} meses; se pueden importar hasta ${MAX_MESES} por vez.`);
  const meses = columnas.map((x) => x.mes);

  const filas = [];
  const vistos = new Set();
  let libroNeto = null;
  for (let i = iEnc + 1; i < grilla.length; i++) {
    const f = grilla[i] || [];
    const concepto = String(f[1] ?? "").replace(/\s+/g, " ").trim();
    if (/^memo\b/i.test(concepto)) break; // los cuadros de abajo (USD, indicadores) no son renglones
    const codigo = String(f[0] ?? "").trim().toUpperCase();
    if (!codigo || !concepto) continue;
    if (codigo === RESULTADO_NETO) {
      libroNeto = columnas.map(({ col }) => numeroDeCelda(f[col]));
      continue;
    }
    if (TOTALES.has(codigo) || /^KPI_/.test(codigo)) continue;
    if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(codigo) || !seccionDe(codigo)) {
      avisos.push(`Fila ${i + 1}: el código "${codigo.slice(0, 40)}" no es un renglón del Estado de Resultados; no se importa.`);
      continue;
    }
    const clave = `${codigo}|${concepto.toLowerCase()}`;
    if (vistos.has(clave)) {
      avisos.push(`Fila ${i + 1}: "${concepto}" está repetido; se importa una sola vez.`);
      continue;
    }
    vistos.add(clave);
    const valores = [];
    let malos = 0;
    for (const { col } of columnas) {
      const n = numeroDeCelda(f[col]);
      if (n === null) malos++;
      valores.push(n === null ? 0 : redondear(n));
    }
    if (malos) avisos.push(`Fila ${i + 1} ("${concepto}"): ${malos === 1 ? "una celda no es un número" : `${malos} celdas no son números`}; van en 0.`);
    filas.push({ codigo, concepto: concepto.slice(0, 160), division: divisionDeConcepto(codigo, concepto), orden: filas.length, valores });
    if (filas.length > MAX_RENGLONES) return vacio(`La hoja trae más de ${MAX_RENGLONES} renglones.`);
  }
  if (!filas.length) return vacio("La hoja no trae renglones con código del Estado de Resultados.");

  const resumen = meses.map((mes, j) => {
    let entregas = 0;
    let resultado = 0;
    for (const r of filas) {
      const v = r.valores[j];
      if (/^ING_ENT/.test(r.codigo)) entregas += v;
      if (/^ING_NC/.test(r.codigo)) entregas -= v;
      resultado += sumaAlResultado(r.codigo) ? v : -v;
    }
    const libro = libroNeto ? libroNeto[j] : null;
    return { mes, entregas: redondear(entregas), resultado: redondear(resultado), resultado_libro: libro == null ? null : redondear(libro) };
  });
  // Control: lo que suma Gypi tiene que dar el resultado neto del libro
  const descuadrados = resumen.filter((r) => r.resultado_libro != null && Math.abs(r.resultado - r.resultado_libro) > 1);
  if (descuadrados.length) avisos.push(`En ${descuadrados.length === 1 ? "1 mes" : `${descuadrados.length} meses`} la suma de los renglones no da el resultado neto del libro (${descuadrados.map((r) => r.mes).join(", ")}). Revisá que no falte un renglón con código.`);
  return { meses, filas, resumen, avisos };
}

/** Los renglones para guardar en fin_presupuesto (uno por mes y renglón). */
export function renglonesParaGuardar(leido, { empresaId, archivo = null, nombre = null }) {
  const out = [];
  leido.meses.forEach((mes, j) => {
    for (const f of leido.filas) {
      out.push({ empresa_id: empresaId, mes, codigo: f.codigo, concepto: f.concepto, division: f.division || null, orden: f.orden, monto: f.valores[j], archivo: archivo ? String(archivo).slice(0, 200) : null, importado_nombre: nombre ? String(nombre).slice(0, 120) : null });
    }
  });
  return out;
}

/**
 * Lo que hay cargado, por año: meses, entregas, resultado y cuándo se importó.
 * @param {{ mes, codigo, monto, archivo?, created_at? }[]} renglones
 */
export function resumenPorAnio(renglones) {
  const anios = new Map();
  for (const r of renglones || []) {
    const anio = String(r.mes || "").slice(0, 4);
    if (!/^\d{4}$/.test(anio)) continue;
    const a = anios.get(anio) || { anio, meses: new Set(), entregas: 0, resultado: 0, archivo: null, importado: null, importado_nombre: null };
    a.meses.add(r.mes);
    const v = Number(r.monto) || 0;
    if (/^ING_ENT/.test(r.codigo)) a.entregas += v;
    if (/^ING_NC/.test(r.codigo)) a.entregas -= v;
    a.resultado += sumaAlResultado(r.codigo) ? v : -v;
    if (r.created_at && (!a.importado || r.created_at > a.importado)) {
      a.importado = r.created_at;
      a.archivo = r.archivo || a.archivo;
      a.importado_nombre = r.importado_nombre || a.importado_nombre;
    }
    anios.set(anio, a);
  }
  return [...anios.values()].sort((x, y) => x.anio.localeCompare(y.anio)).map((a) => ({ ...a, meses: [...a.meses].sort(), entregas: redondear(a.entregas), resultado: redondear(a.resultado) }));
}

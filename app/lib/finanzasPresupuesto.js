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
import { SECCIONES_NIIF, claveDivision, niifDe, seccionDe } from "./finanzasResultados";

export const HOJA_PRESUPUESTO = "BUDGET_EERR";
/** Hojas con el desglose de los rubros (13/12: Tadeo no quería perder el detalle). */
export const HOJAS_DESGLOSE = ["BUDGET_CMV", "BUDGET_GASTOS_OP"];
export const MAX_RENGLONES = 300;
export const MAX_MESES = 24;

/** Subtotales y resultados del libro: Gypi los calcula, no se guardan. */
const TOTALES = new Set(["ING_ENT_BRU", "ING_ENT_NET", "ING_TOT", "CMV", "UTIL_BRU", "GO", "EBITDA", "EBIT", "FIN", "IMP", "RDO_AI"]);
/** El renglón del resultado neto del libro (para controlar que cuadre). */
const RESULTADO_NETO = "KPI_MN";

const MESES_CORTOS = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const NOMBRES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "setiembre", "octubre", "noviembre", "diciembre"];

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
  // "1/1/2027" del link publicado: día/mes (como en Argentina); si el
  // segundo número no puede ser mes, o es "2/1/2027", mes/día
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const mes = b > 12 || (b === 1 && a > 1 && a <= 12) ? a : b;
    return mes >= 1 && mes <= 12 ? `${m[3]}-${String(mes).padStart(2, "0")}` : null;
  }
  // "ene-27", "sept-27", "ene. 2027", "enero 2027"
  m = sinAcentos(t).toLowerCase().match(/^([a-z]{3,10})\.?[-./ ]*(\d{2}|\d{4})$/);
  if (m && MESES_CORTOS[m[1].slice(0, 3)] && (m[1].length <= 4 || NOMBRES_LARGOS.includes(m[1]))) {
    const anio = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return `${anio}-${String(MESES_CORTOS[m[1].slice(0, 3)]).padStart(2, "0")}`;
  }
  return null;
}

/**
 * Número de una celda. Del Excel viene el número crudo ("268770000",
 * "1181596.25"). Del link publicado (CSV) viene como se ve en la planilla:
 * "268.770.000", "$ 1.181.596,25", "1,181,596.25" o "(1.234)" → con
 * { texto: true } se toman los separadores de miles y decimales.
 */
export function numeroDeCelda(v, { texto = false } = {}) {
  let t = String(v ?? "").trim().replace(/\$/g, "").replace(/\s/g, "");
  if (!t || /^[-–—]$/.test(t)) return 0;
  let signo = 1;
  if (/^\(.*\)$/.test(t)) { signo = -1; t = t.slice(1, -1); }
  if (!texto && /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(t)) return signo * Number(t);
  const coma = t.lastIndexOf(",");
  const punto = t.lastIndexOf(".");
  let limpio;
  if (coma >= 0 && punto >= 0) limpio = coma > punto ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (coma >= 0) limpio = texto && /^-?[1-9]\d{0,2}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  else if (punto >= 0) limpio = /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  else limpio = t;
  const n = Number(limpio);
  return Number.isFinite(n) ? signo * n : null;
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

/** La fila de títulos (la que empieza con CÓDIGO) y la columna de cada mes. */
function encabezado(grilla) {
  const iEnc = (grilla || []).findIndex((f) => /^codigo$/i.test(sinAcentos(f?.[0]).trim()));
  const columnas = [];
  if (iEnc < 0) return { iEnc, columnas };
  const enc = grilla[iEnc];
  for (let c = 2; c < enc.length; c++) {
    const mes = mesDeEncabezado(enc[c]);
    if (mes && !columnas.some((x) => x.mes === mes)) columnas.push({ col: c, mes });
  }
  return { iEnc, columnas };
}

/** Un subtotal de una hoja de desglose: "SUBTOTAL GASTOS EN…", "Costo de mano de obra directa", "Subtotal CIF erogable". */
const ES_SUBTOTAL = /^(subtotal|costo de|total)\b/i;

/**
 * El desglose de una hoja (BUDGET_CMV, BUDGET_GASTOS_OP): para cada rubro
 * con subtotal (GO_ADM, CMV_MOD, CMV_CIF_E…), sus renglones de detalle con
 * los montos por mes. Los renglones van juntándose hasta el subtotal; un
 * título sin código (② MANO DE OBRA DIRECTA) arranca de nuevo. Los
 * materiales por división ("Materiales Madera", sin código) son el detalle
 * de CMV_MAT.
 * @returns {Map<string, { codigo, concepto, division, valores: Map<string, number> }[]>}
 */
export function leerDesglose(grilla, { texto = false } = {}) {
  const grupos = new Map();
  const { iEnc, columnas } = encabezado(grilla);
  if (iEnc < 0 || !columnas.length) return grupos;
  const valoresDe = (f) => new Map(columnas.map(({ col, mes }) => [mes, redondear(numeroDeCelda(f[col], { texto }) ?? 0)]));
  let junto = [];
  for (let i = iEnc + 1; i < grilla.length; i++) {
    const f = grilla[i] || [];
    const concepto = String(f[1] ?? "").replace(/\s+/g, " ").trim();
    const codigo = String(f[0] ?? "").trim().toUpperCase();
    if (!concepto) continue;
    if (!codigo) {
      const mat = concepto.match(/^materiales\s+(.+)$/i);
      if (mat) junto.push({ codigo: "CMV_MAT", concepto: concepto.slice(0, 160), division: mat[1].trim().slice(0, 60), valores: valoresDe(f) });
      else junto = [];
      continue;
    }
    if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(codigo)) { junto = []; continue; }
    if (ES_SUBTOTAL.test(concepto)) {
      if (junto.length && !grupos.has(codigo)) grupos.set(codigo, junto);
      junto = [];
      continue;
    }
    junto.push({ codigo, concepto: concepto.slice(0, 160), division: "", valores: valoresDe(f) });
  }
  return grupos;
}

/**
 * Lee la grilla de la hoja BUDGET_EERR.
 * @param {string[][]} grilla  filas de textos (leerHojaXlsx o el CSV del link)
 * @param {{ texto?: boolean, desglose?: Map[] }} [opciones]  texto: los números vienen como se ven;
 *   desglose: lo de leerDesglose de BUDGET_CMV y BUDGET_GASTOS_OP, que reemplaza cada rubro por su detalle
 * @returns {{ meses: string[], filas: { codigo, concepto, division, orden, valores: number[] }[],
 *   resumen: { mes, entregas, resultado, resultado_libro }[], avisos: string[], error?: string }}
 */
export function leerPresupuesto(grilla, { texto = false, desglose = [] } = {}) {
  const avisos = [];
  const vacio = (error) => ({ meses: [], filas: [], resumen: [], avisos, error });
  if (!Array.isArray(grilla) || !grilla.length) return vacio("La hoja está vacía.");
  const { iEnc, columnas } = encabezado(grilla);
  if (iEnc < 0) return vacio("No encontré la fila de títulos (la que empieza con CÓDIGO).");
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
      libroNeto = columnas.map(({ col }) => numeroDeCelda(f[col], { texto }));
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
      const n = numeroDeCelda(f[col], { texto });
      if (n === null) malos++;
      valores.push(n === null ? 0 : redondear(n));
    }
    if (malos) avisos.push(`Fila ${i + 1} ("${concepto}"): ${malos === 1 ? "una celda no es un número" : `${malos} celdas no son números`}; van en 0.`);
    filas.push({ codigo, concepto: concepto.slice(0, 160), division: divisionDeConcepto(codigo, concepto), orden: filas.length, valores });
    if (filas.length > MAX_RENGLONES) return vacio(`La hoja trae más de ${MAX_RENGLONES} renglones.`);
  }
  if (!filas.length) return vacio("La hoja no trae renglones con código del Estado de Resultados.");

  // El detalle de cada rubro (si suma lo mismo que el rubro, mes por mes)
  const meses0 = columnas.map((x) => x.mes);
  const conDetalle = [];
  for (const f of filas) {
    const detalle = desglose.map((g) => g.get(f.codigo)).find(Boolean);
    if (!detalle) { conDetalle.push(f); continue; }
    const cuadra = meses0.every((mes, j) => Math.abs(detalle.reduce((a, d) => a + (d.valores.get(mes) ?? 0), 0) - f.valores[j]) <= 1);
    if (!cuadra) {
      avisos.push(`"${f.concepto}": el detalle de su hoja no suma lo mismo que el rubro; se importa solo el total.`);
      conDetalle.push(f);
      continue;
    }
    for (const d of detalle) {
      const clave = `${d.codigo}|${d.concepto.toLowerCase()}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      conDetalle.push({ codigo: d.codigo, concepto: d.concepto, division: d.division, rubro: f.concepto, orden: 0, valores: meses0.map((mes) => d.valores.get(mes) ?? 0) });
    }
  }
  filas.splice(0, filas.length, ...conDetalle.map((f, i) => ({ ...f, orden: i })));
  // Un renglón que está en el detalle de un rubro y también suelto en BUDGET_EERR
  // (13/12: GO_BON estaba en Remuneraciones adicionales y aparte) suma dos veces
  for (const f of filas) {
    if (f.rubro) continue;
    const otro = filas.find((x) => x.rubro && x.codigo === f.codigo && f.valores.some((v) => v));
    if (otro) avisos.push(`"${f.concepto}" está en BUDGET_EERR y también dentro de "${otro.rubro}" (${otro.concepto}): en el libro suma dos veces.`);
  }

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

/** Clave de config_sistema con el link del libro del presupuesto. */
export const CLAVE_LINK = "finanzas_presupuesto_link";

/**
 * El link para bajar el libro entero en Excel, o null si no es de Google
 * Sheets. Acepta:
 *   - Publicar en la Web del documento completo: .../spreadsheets/d/e/<id>/pubhtml
 *     (o /pub?...) → .../pub?output=xlsx;
 *   - el link de la planilla (.../d/<id>/edit...) → .../export?format=xlsx:
 *     sirve si está compartida como "cualquier persona con el link".
 */
export function linkLibro(texto) {
  let u;
  try { u = new URL(String(texto || "").trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname !== "docs.google.com") return null;
  const pub = u.pathname.match(/^\/spreadsheets\/d\/e\/([\w-]+)\/pub(html)?$/);
  if (pub) return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=xlsx`;
  const id = u.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,})(\/|$)/);
  return id ? `https://docs.google.com/spreadsheets/d/${id[1]}/export?format=xlsx` : null;
}

// ─── Parte 2 (13/12): Real vs Presupuesto en el Estado de Resultados ───

/** El libro dice Madera y Hierro; las OT, MUEBLES y HERRERÍA. */
const MISMA_DIVISION = { MADERA: "MUEBLES", HIERRO: "HERRERIA", HERRERIA: "HERRERIA" };
export const divisionComparable = (d) => { const k = claveDivision(d); return MISMA_DIVISION[k] || k; };

/**
 * 14/12 (pedido de Tadeo): el presupuesto de una división, como el real de
 * esa división. Los renglones con división (entregas y materiales) van
 * enteros si son de esa división y no van si son de otra; los demás
 * (sueldos, alquiler, servicios…) son compartidos y se reparten con el % del
 * ponderador de la división (⚙ Compartidos).
 */
export function presupuestoDeDivision(renglones, division, ponderador = {}) {
  if (!division) return renglones || [];
  const clave = divisionComparable(division);
  const pct = (Number(ponderador?.[division]) || 0) / 100;
  const out = [];
  for (const r of renglones || []) {
    if (r.division) {
      if (divisionComparable(r.division) === clave) out.push(r);
    } else if (pct > 0) {
      out.push({ ...r, monto: redondear((Number(r.monto) || 0) * pct) });
    }
  }
  return out;
}

const centavosP = (n) => Math.round(n * 100) / 100;

/**
 * Pone el presupuesto al lado de cada fila del estado (lo que devuelve
 * estadoResultados), con el mismo signo que el real en su sección (en las
 * de ingresos, + = gana; en las de gastos, + = gasta), así el desvío es
 * real − presupuesto y efectoDe dice si es a favor.
 *   - sección: todo lo presupuestado que cae en esa sección NIIF;
 *   - grupo: lo del mismo rubro (GO_ADM, CMV_MOD…);
 *   - renglón: solo si hay un único renglón real con ese código (si no, el
 *     presupuesto se ve en el rubro);
 *   - resultados: con las mismas cuentas que el real.
 * Un rubro presupuestado sin movimientos reales se agrega como grupo con
 * real en 0 (solo_presupuesto). También trae las entregas por división.
 * @param {{ meses: string[], filas: object[] }} estado
 * @param {{ mes, codigo, concepto, division?, monto }[]} renglones
 */
/**
 * Los renglones del presupuesto de los meses pedidos, con su sección NIIF y
 * el importe con el signo del estado (en una sección de ingresos + = gana; en
 * una de costos + = cuesta). i = posición del mes. Sin IVA ni ventas.
 */
export function itemsPresupuesto(meses, renglones) {
  const idx = new Map((meses || []).map((m, i) => [m, i]));
  const items = [];
  for (const r of renglones || []) {
    const i = idx.get(r.mes);
    const ub = seccionDe(r.codigo);
    if (i == null || !ub || ub.seccion.id === "IVA") continue;
    const niif = niifDe(ub.seccion.id, ub.grupo);
    const sec = SECCIONES_NIIF.find((x) => x.id === niif);
    if (!sec) continue;
    const m = Number(r.monto) || 0;
    const v = (sec.ingreso ? 1 : -1) * (sumaAlResultado(r.codigo) ? m : -m);
    items.push({ i, v, codigo: String(r.codigo).toUpperCase(), concepto: r.concepto, division: r.division || "", niif, origen: ub.seccion.id, grupo: ub.grupo, clave: `${niif}_${ub.seccion.id}_${ub.grupo}` });
  }
  return items;
}

export function presupuestoEnEstado(estado, renglones) {
  const meses = estado?.meses || [];
  const cero = () => meses.map(() => 0);
  const items = itemsPresupuesto(meses, renglones);
  const suma = (lista) => { const t = cero(); for (const x of lista) t[x.i] += x.v; return t.map(centavosP); };
  const conTotal = (vals) => ({ ppto: vals, ppto_total: centavosP(vals.reduce((a, b) => a + b, 0)) });
  const hay = items.length > 0;

  const filas = (estado?.filas || []).map((f) => ({ ...f }));
  const lineas = filas.filter((f) => f.tipo === "linea");
  const usados = new Set();
  for (const f of filas) {
    if (f.tipo === "seccion") Object.assign(f, conTotal(suma(items.filter((x) => x.niif === f.id))));
    else if (f.tipo === "grupo") {
      const de = items.filter((x) => x.clave === f.id);
      de.forEach((x) => usados.add(x.clave));
      Object.assign(f, conTotal(suma(de)));
    } else if (f.tipo === "linea" && f.linea && !/^ING_ENT/i.test(f.linea)) {
      // (las entregas se comparan por división, abajo)
      // Solo si es el único renglón real con ese código (y esa división)
      const mismos = lineas.filter((l) => l.linea === f.linea && l.seccion === f.seccion);
      const de = items.filter((x) => x.codigo === String(f.linea).toUpperCase() && x.niif === f.seccion && (!x.division || !f.division || divisionComparable(x.division) === divisionComparable(f.division)));
      if (mismos.length === 1 && de.length) {
        de.forEach((x) => usados.add(x.clave));
        Object.assign(f, conTotal(suma(de)));
      }
    }
  }
  // Rubros presupuestados que no están en el real: un grupo con real en 0
  const real0 = cero();
  for (const clave of [...new Set(items.map((x) => x.clave))]) {
    if (usados.has(clave) || filas.some((f) => f.tipo === "grupo" && f.id === clave)) continue;
    const de = items.filter((x) => x.clave === clave);
    const { niif, origen, grupo } = de[0];
    // Si es lo único de una sección sin renglones reales, la sección ya lo muestra
    if (!filas.some((f) => f.seccion === niif) && new Set(items.filter((x) => x.niif === niif).map((x) => x.clave)).size === 1) continue;
    let pos = -1;
    filas.forEach((f, k) => { if (f.id === niif || f.seccion === niif) pos = k; });
    if (pos < 0) continue;
    const nombre = de.length === 1 || new Set(de.map((x) => x.concepto)).size === 1 ? de[0].concepto : `${de[0].concepto} y otros`;
    filas.splice(pos + 1, 0, { tipo: "grupo", id: clave, seccion: niif, origen, grupo, rubro: `${origen}_${grupo}`, nombre, solo_presupuesto: true, valores: real0, total: 0, ...conTotal(suma(de)) });
  }
  // Resultados, con las secciones del presupuesto
  const t = (id) => filas.find((f) => f.tipo === "seccion" && f.id === id)?.ppto || cero();
  const ing = t("ING");
  const bruta = ing.map((v, i) => v - t("CMV")[i]);
  const operativo = bruta.map((v, i) => v - t("COM")[i] - t("ADM")[i] + t("OTR")[i]);
  const antes = operativo.map((v, i) => v - t("FIN")[i]);
  const neto = antes.map((v, i) => v - t("GAN")[i]);
  const resultados = { UTIL_BRU: bruta, EBIT: operativo, RAI: antes, RDO_NETO: neto };
  for (const f of filas) if (f.tipo === "resultado" && resultados[f.id]) Object.assign(f, conTotal(resultados[f.id].map(centavosP)));

  // Entregas por división (real: los renglones de entregas; presupuesto: ING_ENT)
  const divs = new Map();
  const de = (clave, nombre) => { if (!divs.has(clave)) divs.set(clave, { division: nombre, real: cero(), ppto: cero() }); return divs.get(clave); };
  for (const f of lineas) {
    if (f.origen !== "ING" || f.grupo !== "ENT") continue;
    const d = de(divisionComparable(f.division) || "SIN", f.division || "Sin división");
    f.valores.forEach((v, i) => { d.real[i] += Number(v) || 0; });
  }
  for (const x of items) {
    if (!/^ING_ENT/.test(x.codigo)) continue;
    const d = de(divisionComparable(x.division) || "SIN", x.division || "Sin división");
    d.ppto[x.i] += x.v;
  }
  const por_division = [...divs.values()]
    .map((d) => ({ division: d.division, real: d.real.map(centavosP), ppto: d.ppto.map(centavosP), real_total: centavosP(d.real.reduce((a, b) => a + b, 0)), ppto_total: centavosP(d.ppto.reduce((a, b) => a + b, 0)) }))
    .filter((d) => Math.abs(d.real_total) >= 0.01 || Math.abs(d.ppto_total) >= 0.01)
    .sort((a, b) => b.ppto_total - a.ppto_total || b.real_total - a.real_total);
  return { hay, filas, por_division };
}

/** Desvío % (real − presupuesto) sobre el presupuesto; null si no hay presupuesto. */
export function desvioPct(real, ppto) {
  const p = Number(ppto) || 0;
  if (Math.abs(p) < 0.5) return null;
  return Math.round(((Number(real) || 0) - p) / Math.abs(p) * 1000) / 10;
}

/**
 * 14/12 (pedido de Tadeo): el presupuesto devengado al día. Del mes en curso
 * cuenta solo la parte que ya pasó (día de hoy ÷ días del mes, en días
 * corridos): a mitad de mes, la mitad de lo presupuestado, en entregas y en
 * costos. avanceDelMes da 1 para los meses que ya terminaron y 0 para los
 * que no empezaron; presupuestoAlDia solo cambia el mes en curso (los
 * futuros quedan enteros, para poder mirar el presupuesto que viene).
 */
export function avanceDelMes(mes, hoy) {
  const m = String(mes || "");
  const h = String(hoy || "").slice(0, 10);
  if (!/^\d{4}-\d{2}$/.test(m) || !/^\d{4}-\d{2}-\d{2}$/.test(h)) return 1;
  const actual = h.slice(0, 7);
  if (m < actual) return 1;
  if (m > actual) return 0;
  const dias = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  return Number(h.slice(8, 10)) / dias;
}

/** Los renglones con el mes en curso devengado al día. */
export function presupuestoAlDia(renglones, hoy) {
  const actual = String(hoy || "").slice(0, 7);
  return (renglones || []).map((r) => (r.mes !== actual ? r : { ...r, monto: redondear((Number(r.monto) || 0) * avanceDelMes(r.mes, hoy)) }));
}

/** "A ritmo" si el real está a ±5 % de lo esperado al día. */
export const TOLERANCIA_RITMO = 5;

/**
 * El ritmo del mes en curso: entregas reales contra las presupuestadas al
 * día, y la proyección a fin de mes (real ÷ avance). null si el mes en curso
 * no está en el lapso.
 */
export function ritmoDelMes({ meses, filas }, renglones, hoy) {
  const mes = String(hoy || "").slice(0, 7);
  const i = (meses || []).indexOf(mes);
  if (i < 0) return null;
  const avance = avanceDelMes(mes, hoy);
  const real = Number((filas || []).find((f) => f.tipo === "seccion" && f.id === "ING")?.valores?.[i]) || 0;
  const mesEntero = itemsPresupuesto([mes], renglones).filter((x) => x.niif === "ING").reduce((s, x) => s + x.v, 0);
  const esperado = mesEntero * avance;
  const desvio = desvioPct(real, esperado);
  const estado = desvio == null ? null : desvio > TOLERANCIA_RITMO ? "rapido" : desvio < -TOLERANCIA_RITMO ? "lento" : "a_ritmo";
  return {
    mes, avance: Math.round(avance * 1000) / 10, dia: Number(String(hoy).slice(8, 10)),
    real: redondear(real), esperado: redondear(esperado), mes_entero: redondear(mesEntero),
    proyeccion: avance > 0 ? redondear(real / avance) : null, desvio, estado,
  };
}

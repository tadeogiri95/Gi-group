// app/lib/finanzasPlazosFijos.js — Finanzas, parte 8 del plan del 11/11:
// plazos fijos con el interés aparte e importados del Excel del banco sin
// repetir (/api/finanzas/plazos-fijos). Sin migración: la lista va en
// config_sistema ("finanzas_plazos_fijos").
//
// Como en el libro:
//   - Constitución: PLAZO FIJO, Debe la cuenta del plazo fijo / Haber el banco,
//     por lo depositado.
//   - Vencimiento (siempre vuelve a la cuenta): PLAZO FIJO, Debe el banco /
//     Haber la cuenta del plazo fijo, por lo depositado.
//   - El interés aparte: RENDIMIENTOS FINANCIEROS, Debe el banco / Haber
//     Intereses Ganados, por lo que se cobra de más, con la fecha del
//     vencimiento (se cuenta en el mes en que vence).
// Cada operación lleva origen "plazo_fijo" y origen_id pf<certificado>:c, :r
// o :i, así la base no deja cargar dos veces la misma. Lo que ya está cargado
// a mano o copiado del libro se reconoce por "Operacion: <certificado>" en la
// descripción (y el interés por el importe, cerca del vencimiento).
import { fechaExtracto, importeAr } from "./finanzasExtracto";
import { fechaDeSerie } from "./leerXls";

export const CLAVE_PLAZOS_FIJOS = "finanzas_plazos_fijos";
export const ORIGEN_PLAZO_FIJO = "plazo_fijo";
export const MAX_PLAZOS = 500;
const TIPO_PF = "PLAZO FIJO";
const TIPOS_PF_VIEJOS = { c: "CONSTITUCIÓN PLAZO FIJO", r: "RESCATE PLAZO FIJO" };
const TIPO_INTERES = "RENDIMIENTOS FINANCIEROS";
const TIPO_INTERES_VIEJO = "COBRO RENDIMIENTOS FINANCIEROS";
const INTERESES = /^intereses ganados$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const clave = (v) => txt(v, 300).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const dias = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);
export const fechaPf = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : "");

function fecha(v) {
  const s = txt(v);
  if (/^\d{5}(\.\d+)?$/.test(s)) return fechaDeSerie(s);
  return fechaExtracto(s);
}

/** Solo los dígitos del certificado ("17415168"), o "" si no parece uno. */
export const certificadoDe = (v) => {
  const s = txt(v, 40).replace(/[\s.-]/g, "");
  return /^\d{4,20}$/.test(s) ? s : "";
};

/**
 * La planilla de plazos fijos vigentes que baja el banco (Credicoop: "Nro de
 * Certificado", "Monto Depositado", "Vencimiento", "Monto a reembolsar").
 * @param {string[][]} grilla
 * @returns {{ plazos: object[], exportado: string|null, avisos: string[], error?: string }}
 */
export function leerPlazosFijos(grilla = []) {
  const avisos = [];
  const filas = Array.isArray(grilla) ? grilla : [];
  let cab = -1;
  let c = null;
  for (let i = 0; i < Math.min(filas.length, 60) && cab < 0; i++) {
    const t = (filas[i] || []).map(clave);
    const col = (re) => t.findIndex((x) => re.test(x));
    const cert = col(/CERTIFICADO|N(RO|°|º)?\.? ?DE ?OPERACION|^OPERACION$/);
    const dep = col(/DEPOSITAD|CAPITAL|MONTO INICIAL|IMPORTE INICIAL/);
    const venc = col(/VENCIMIENTO|VENCE/);
    if (cert >= 0 && dep >= 0 && venc >= 0) {
      cab = i;
      c = { cert, dep, venc, reemb: col(/REEMBOLSAR|A COBRAR|MONTO FINAL|IMPORTE FINAL|TOTAL A/), interes: col(/INTERES/), tipo: col(/^TIPO/), moneda: col(/MONEDA/), alta: col(/CONSTITUCION|FECHA DE ALTA|^ALTA|^DESDE|FECHA DE INICIO/) };
    }
  }
  if (cab < 0) return { plazos: [], exportado: null, avisos, error: "No encontré las columnas de los plazos fijos (número de certificado, monto depositado y vencimiento). ¿Es la planilla de plazos fijos vigentes del banco?" };
  // La fecha en que se bajó la planilla (arriba de los títulos: "29/10/2026 - 12:50")
  let exportado = null;
  for (let i = 0; i < cab && !exportado; i++) for (const v of filas[i] || []) { const f = /\d{1,2}\/\d{1,2}\/\d{4}/.test(String(v)) ? fecha(v) : null; if (f) { exportado = f; break; } }
  const plazos = [];
  const vistos = new Set();
  for (let i = cab + 1; i < filas.length && plazos.length < MAX_PLAZOS; i++) {
    const f = filas[i] || [];
    const certificado = certificadoDe(f[c.cert]);
    if (!certificado) continue;
    if (vistos.has(certificado)) continue;
    const depositado = importeAr(f[c.dep]);
    const vencimiento = fecha(f[c.venc]);
    let reembolsar = c.reemb >= 0 ? importeAr(f[c.reemb]) : null;
    const interesCol = c.interes >= 0 ? importeAr(f[c.interes]) : null;
    if (reembolsar == null && interesCol != null && depositado != null) reembolsar = centavos(depositado + interesCol);
    if (!(depositado > 0) || !vencimiento || !(reembolsar > 0)) { avisos.push(`El certificado ${certificado} no tiene bien el monto o el vencimiento: no se tomó.`); continue; }
    if (reembolsar < depositado) { avisos.push(`El certificado ${certificado} devuelve menos de lo depositado: revisalo.`); }
    vistos.add(certificado);
    const moneda = /USD|DOLAR|U\$S/.test(clave(c.moneda >= 0 ? f[c.moneda] : "")) || /DOLAR/.test(clave(c.tipo >= 0 ? f[c.tipo] : "")) ? "USD" : "ARS";
    plazos.push({
      certificado, tipo: c.tipo >= 0 ? txt(f[c.tipo], 80) : "", moneda,
      depositado: centavos(depositado), reembolsar: centavos(reembolsar), interes: centavos(reembolsar - depositado),
      vencimiento, constituido: c.alta >= 0 ? fecha(f[c.alta]) : null,
    });
  }
  if (!plazos.length) return { plazos, exportado, avisos, error: "La planilla no tiene plazos fijos." };
  return { plazos, exportado, avisos };
}

/** Un plazo como llega del navegador → limpio, o null. */
export function plazoValido(p = {}) {
  const certificado = certificadoDe(p.certificado);
  const depositado = centavos(p.depositado);
  const reembolsar = centavos(p.reembolsar);
  if (!certificado || !(depositado > 0) || depositado >= 1e13 || !(reembolsar >= depositado) || reembolsar >= 1e13 || !FECHA.test(String(p.vencimiento || ""))) return null;
  return {
    certificado, tipo: txt(p.tipo, 80), moneda: p.moneda === "USD" ? "USD" : "ARS",
    depositado, reembolsar, interes: centavos(reembolsar - depositado),
    vencimiento: p.vencimiento, constituido: FECHA.test(String(p.constituido || "")) ? p.constituido : null,
  };
}

/** La lista guardada en config_sistema (vieja o rota → vacía). */
export function leerGuardados(valor) {
  const lista = Array.isArray(valor?.plazos) ? valor.plazos : [];
  return lista.map((p) => {
    const v = plazoValido(p);
    return v ? { ...v, banco: txt(p.banco, 40) || null, cuenta_pf: txt(p.cuenta_pf, 40) || null, importado: FECHA.test(String(p.importado || "")) ? p.importado : null } : null;
  }).filter(Boolean);
}

/** Junta lo guardado con lo nuevo por certificado: no se repite ninguno. Los más nuevos primero. */
export function unirPlazos(guardados = [], nuevos = []) {
  const por = new Map(guardados.map((p) => [p.certificado, p]));
  for (const n of nuevos) por.set(n.certificado, { ...(por.get(n.certificado) || {}), ...n });
  return [...por.values()].sort((a, b) => b.vencimiento.localeCompare(a.vencimiento) || a.certificado.localeCompare(b.certificado)).slice(0, MAX_PLAZOS);
}

/* ─── Cuentas y tipos ──────────────────────────────────────────────────── */

const PALABRAS_COMUNES = new Set(["PLAZO", "PLAZOS", "FIJO", "FIJOS", "BCO", "BANCO", "CTA", "CTE", "CC", "CA", "DE", "DEL", "LA", "EL", "PESOS", "ARS", "CUENTA", "CORRIENTE", "CAJA", "AHORRO", "COOP", "COOPERATIVO", "LTDO", "LTDA", "SA"]);
const palabras = (s) => new Set(String(s ?? "").slice(0, 20000).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 2 && !PALABRAS_COMUNES.has(w)));

/**
 * Las cuentas que se proponen: la cuenta de plazo fijo del banco que aparece en
 * el archivo (Credicoop…) y el banco en pesos que comparte el nombre.
 */
export function cuentasPorDefecto(tesoreria = [], pista = "") {
  const vivas = tesoreria.filter((t) => t.activa !== false && t.moneda !== "USD");
  const pfs = vivas.filter((t) => t.tipo === "plazo_fijo");
  const bancos = vivas.filter((t) => t.tipo === "banco");
  const enPista = palabras(pista);
  const comparte = (a, b) => [...palabras(a)].some((w) => b.has(w));
  const pf = pfs.find((t) => comparte(t.nombre, enPista)) || (pfs.length === 1 ? pfs[0] : null);
  const banco = pf ? bancos.find((t) => comparte(t.nombre, palabras(pf.nombre))) : bancos.find((t) => comparte(t.nombre, enPista));
  return { cuenta_pf: pf?.cuenta || "", banco: banco?.cuenta || (bancos.length === 1 ? bancos[0].cuenta : "") };
}

/**
 * Los tipos y cuentas para armar las operaciones.
 * @returns {{ ctx?: object, errores: string[] }}
 */
export function contextoPlazos({ tipos = [], cuentas = [], tesoreria = [], banco, cuenta_pf: cuentaPf }) {
  const errores = [];
  const vivo = (codigo) => tipos.find((t) => t.codigo === codigo && t.activo !== false);
  const b = tesoreria.find((t) => t.cuenta === banco && t.activa !== false && t.tipo !== "plazo_fijo");
  const pf = tesoreria.find((t) => t.cuenta === cuentaPf && t.activa !== false && t.tipo === "plazo_fijo");
  if (!b) errores.push("Elegí el banco de donde sale y adonde vuelve la plata");
  if (!pf) errores.push("Elegí la cuenta del plazo fijo");
  if (b && pf && b.cuenta === pf.cuenta) errores.push("El banco y la cuenta del plazo fijo tienen que ser distintos");
  const tipoC = vivo(TIPO_PF) ? TIPO_PF : vivo(TIPOS_PF_VIEJOS.c) ? TIPOS_PF_VIEJOS.c : null;
  const tipoR = vivo(TIPO_PF) ? TIPO_PF : vivo(TIPOS_PF_VIEJOS.r) ? TIPOS_PF_VIEJOS.r : null;
  const tipoI = vivo(TIPO_INTERES) || vivo(TIPO_INTERES_VIEJO) || null;
  if (!tipoC || !tipoR) errores.push("Falta el tipo de operación PLAZO FIJO: revisá la lista de tipos en Configuración");
  if (!tipoI) errores.push("Falta el tipo de operación RENDIMIENTOS FINANCIEROS: revisá la lista de tipos en Configuración");
  const existe = (codigo) => cuentas.some((c) => c.codigo === codigo && c.activa !== false);
  const cuentaInteres = tipoI && /^04/.test(String(tipoI.cuenta_haber || "")) && existe(tipoI.cuenta_haber)
    ? tipoI.cuenta_haber
    : cuentas.find((c) => c.activa !== false && INTERESES.test(txt(c.nombre)))?.codigo || null;
  if (!cuentaInteres) errores.push("Falta la cuenta Intereses Ganados en el plan de cuentas");
  if (errores.length) return { errores };
  return { errores, ctx: { banco: b.cuenta, nombre_banco: b.nombre, cuenta_pf: pf.cuenta, tipo_c: tipoC, tipo_r: tipoR, tipo_i: tipoI.codigo, cuenta_interes: cuentaInteres } };
}

/* ─── Qué ya está cargado ─────────────────────────────────────────────── */

/** ¿La descripción nombra el certificado (sin ser parte de otro número)? */
function tieneCert(op, cert) {
  const d = String(op.descripcion || "");
  for (let i = d.indexOf(cert); i >= 0; i = d.indexOf(cert, i + 1)) {
    if (!/\d/.test(d.charAt(i - 1)) && !/\d/.test(d.charAt(i + cert.length))) return true;
  }
  return false;
}
const esInteres = (op) => /RENDIMIENTOS FINANCIEROS/i.test(String(op.tipo || ""));

/** Palabras del extracto que dicen que un renglón es de un plazo fijo. */
const PISTA_PF = /plazo|\bp\.?\s?f\b|inter[eé]s|rendim|certif/i;
/** El banco puede retener (Ganancias, sellos) hasta la mitad del interés. */
const RETENCION = 0.5;
/**
 * 30/11 (Tadeo: el interés se volvía a cargar y había que tocar a mano el
 * renglón del banco): manda el banco. El renglón con capital e interés se
 * reconoce aunque el banco pague más que la planilla (hasta el doble del
 * interés) y hasta 10 días después del vencimiento (fines de semana y
 * feriados). Antes, con más de $1 de diferencia o más de 5 días, se
 * proponía cargar otra vez el vencimiento y el interés.
 */
const DE_MAS = 2;
const DIAS_DESPUES = 10;

/**
 * 19/11 (Tadeo: el interés se cargaba dos veces aunque ya venía en la
 * acreditación del banco): lo que entró al banco de ese plazo cerca del
 * vencimiento, sin importar contra qué cuenta lo cargó el extracto y aunque
 * el banco haya retenido parte del interés.
 *   - juntos: un renglón con capital e interés;
 *   - capital: el capital solo;
 *   - interes: el interés solo (con el número de certificado o una palabra
 *     como "plazo fijo" o "interés", para no confundirlo con otro cobro).
 * @param {Set<string>} pfs las cuentas de plazo fijo
 * @param {Set<number>} usadas operaciones que ya son de otro plazo
 * @param {string|null} banco la cuenta del banco del plazo (null = cualquiera)
 */
export function lineasDelBanco(p, ops = [], { pfs = new Set(), usadas = new Set(), banco = null } = {}) {
  const total = (o) => centavos(o.total);
  const cand = ops.filter((o) => o.origen === "banco" && !o.anulada_at && !usadas.has(o.id) && !pfs.has(o.cuenta_debe)
    && (!banco || o.cuenta_debe === banco) && dias(o.fecha, p.vencimiento) >= -1 && dias(o.fecha, p.vencimiento) <= DIAS_DESPUES)
    .sort((a, b) => Math.abs(dias(a.fecha, p.vencimiento)) - Math.abs(dias(b.fecha, p.vencimiento)) || a.id - b.id);
  const conInteres = p.interes > 2;
  // El más cercano a lo que dice la planilla
  const cerca = (o) => Math.abs(total(o) - p.reembolsar);
  const juntos = conInteres
    ? cand.filter((o) => total(o) >= p.depositado + p.interes * (1 - RETENCION) - 1 && total(o) <= p.depositado + p.interes * DE_MAS + 1).sort((a, b) => cerca(a) - cerca(b))[0] || null
    : null;
  if (juntos) return { juntos, capital: null, interes: null };
  const capital = cand.find((o) => Math.abs(total(o) - p.depositado) <= 1) || null;
  const interes = conInteres
    ? cand.find((o) => o !== capital && total(o) >= p.interes * (1 - RETENCION) - 1 && total(o) <= p.interes * DE_MAS + 1
      && (tieneCert(o, p.certificado) || PISTA_PF.test(String(o.descripcion || "")))) || null
    : null;
  return { juntos: null, capital, interes };
}

/**
 * Qué parte de cada plazo ya está en Gypi: la constitución, el vencimiento y el
 * interés (o null). Un interés del libro se reconoce por el importe (hasta $1
 * de diferencia) hasta 5 días antes o después del vencimiento, y un rescate
 * sin certificado por el capital y la fecha; cada operación sirve para un
 * solo plazo.
 *
 * 16/11: el interés que trajo el extracto del banco cuenta aunque se haya
 * cargado con otro tipo (contra Intereses Ganados o contra la cuenta del plazo
 * fijo), y el renglón del banco que trae capital e interés juntos cuenta como
 * vencimiento e interés a la vez. Antes se volvía a sumar el interés.
 * @param {{ cuentasInteres?: string[] }} [opts] las cuentas de Intereses Ganados
 * @returns {Map<string, { c: object|null, r: object|null, i: object|null }>}
 */
export function estadoDePlazos(plazos = [], ops = [], cuentasPf = [], { cuentasInteres = [], banco = null } = {}) {
  const pfs = new Set(cuentasPf);
  const deInteres = new Set(cuentasInteres.filter(Boolean));
  const vivas = ops.filter((o) => !o.anulada_at);
  const usadas = new Set();
  const out = new Map();
  for (const p of plazos) {
    const id = (paso) => `pf${p.certificado}:${paso}`;
    // El interés aparte de un renglón con capital e interés (:ij, 19/11) no
    // cuenta acá: ese plazo se reconoce por el renglón del banco (juntos)
    const buscar = (paso, cond) => vivas.find((o) => !usadas.has(o.id) && (o.origen === ORIGEN_PLAZO_FIJO ? o.origen_id === id(paso) : cond(o))) || null;
    // 13/11 (parte 5): lo que ya trajo el extracto del banco se une, no se carga otra vez
    const delBanco = (o, cuenta, fecha, margen) => o.origen === "banco" && pfs.has(o[cuenta]) && Math.abs(centavos(o.total) - p.depositado) <= 0.011
      && (fecha ? Math.abs(dias(o.fecha, fecha)) <= margen : o.fecha <= p.vencimiento && dias(p.vencimiento, o.fecha) <= 400);
    const c = buscar("c", (o) => tieneCert(o, p.certificado) && pfs.has(o.cuenta_debe))
      || buscar("c", (o) => delBanco(o, "cuenta_debe", p.constituido, 3));
    if (c) usadas.add(c.id);
    // 12/11: el rescate del libro sin el número de certificado se reconoce por
    // el capital y la fecha; el interés, con hasta $1 de diferencia y 5 días
    // (el banco a veces lo acredita al día hábil siguiente)
    const r = buscar("r", (o) => tieneCert(o, p.certificado) && pfs.has(o.cuenta_haber))
      || buscar("r", (o) => pfs.has(o.cuenta_haber) && !/\d{6,}/.test(String(o.descripcion || "")) && Math.abs(centavos(o.total) - p.depositado) <= 0.011 && Math.abs(dias(o.fecha, p.vencimiento)) <= 3)
      || buscar("r", (o) => delBanco(o, "cuenta_haber", p.vencimiento, 3));
    if (r) usadas.add(r.id);
    // El interés: por el tipo, o lo que entró al banco contra Intereses Ganados
    // o contra la cuenta del plazo fijo (16/11)
    const cercaDelVencimiento = (o, importe) => Math.abs(centavos(o.total) - importe) <= 1 && Math.abs(dias(o.fecha, p.vencimiento)) <= 5;
    const pareceInteres = (o) => esInteres(o) || deInteres.has(o.cuenta_haber) || (o.origen === "banco" && pfs.has(o.cuenta_haber) && !pfs.has(o.cuenta_debe));
    let i = p.interes > 0
      ? buscar("i", (o) => pareceInteres(o) && (tieneCert(o, p.certificado) || cercaDelVencimiento(o, p.interes)))
      : null;
    if (i) usadas.add(i.id);
    // 16/11: el banco devolvió capital e interés en un solo renglón
    let juntos = null;
    if (!r && !i && p.interes > 0) {
      juntos = vivas.find((o) => !usadas.has(o.id) && o.origen !== ORIGEN_PLAZO_FIJO && !pfs.has(o.cuenta_debe)
        && (pfs.has(o.cuenta_haber) || deInteres.has(o.cuenta_haber)) && cercaDelVencimiento(o, p.reembolsar)) || null;
      if (juntos) usadas.add(juntos.id);
    }
    // 19/11: lo del extracto cargado contra otra cuenta o con retención.
    // Esos renglones del banco se pasan a la cuenta que corresponde (ajustes).
    const ajustes = [];
    let rr = r;
    if (!juntos && (!rr || (!i && p.interes > 0))) {
      const b = lineasDelBanco(p, vivas, { pfs, usadas, banco: p.banco || banco });
      if (!rr && !i && b.juntos) {
        juntos = b.juntos;
        usadas.add(juntos.id);
      } else {
        if (!rr && b.capital) { rr = b.capital; usadas.add(rr.id); if (!pfs.has(rr.cuenta_haber)) ajustes.push({ id: rr.id, a: "pf", de: rr.cuenta_haber }); }
        if (!i && b.interes) { i = b.interes; usadas.add(i.id); if (!deInteres.has(i.cuenta_haber)) ajustes.push({ id: i.id, a: "interes", de: i.cuenta_haber }); }
      }
    }
    // Capital e interés en un renglón del banco: el renglón queda contra la
    // cuenta del plazo fijo y el interés se registra aparte, de la cuenta del
    // plazo fijo a Intereses Ganados (así el plazo fijo queda en cero y el
    // interés cuenta en el resultado). interesJunto = lo que falta registrar.
    let interesJunto = null;
    if (juntos) {
      if (juntos.origen === "banco" && !pfs.has(juntos.cuenta_haber)) ajustes.push({ id: juntos.id, a: "pf", de: juntos.cuenta_haber });
      const yaEsta = vivas.some((o) => o.origen === ORIGEN_PLAZO_FIJO && o.origen_id === id("ij"));
      const ganado = centavos(Number(juntos.total) - p.depositado);
      if (!yaEsta && ganado > 0 && (juntos.origen === "banco" ? true : pfs.has(juntos.cuenta_haber))) interesJunto = ganado;
    }
    out.set(p.certificado, { c, r: rr || juntos, i: i || juntos, ajustes, interesJunto });
  }
  return out;
}

/* ─── Las operaciones ─────────────────────────────────────────────────── */

/** La operación de un paso (c constitución, r vencimiento, i interés). */
export function operacionPlazo(p, paso, ctx, fechaAlta = null, importe = null) {
  const vence = `vence ${fechaPf(p.vencimiento)}`;
  const base = {
    proveedor_id: null, entidad: txt(ctx.nombre_banco, 120) || null, iva: 0, otros_impuestos: 0, moneda: "ARS", tipo_cambio: null,
    referencia: p.certificado, origen: ORIGEN_PLAZO_FIJO, origen_id: `pf${p.certificado}:${paso}`, estado: "confirmada",
    // 22/12 (T1, migración 254): la marca única del paso; la base no deja guardarlo dos veces
    hecho: `pf${p.certificado}:${paso}`,
  };
  const op = (fecha, tipo, debe, haber, importe, descripcion) => ({ ...base, fecha, tipo, cuenta_debe: debe, cuenta_haber: haber, neto: importe, total: importe, total_ars: importe, descripcion });
  if (paso === "c") return op(fechaAlta, ctx.tipo_c, ctx.cuenta_pf, ctx.banco, p.depositado, `Constitución de plazo fijo · Operacion: ${p.certificado} · ${vence}`);
  if (paso === "r") return op(p.vencimiento, ctx.tipo_r, ctx.banco, ctx.cuenta_pf, p.depositado, `Vencimiento de plazo fijo · Operacion: ${p.certificado}`);
  if (paso === "ij") {
    // El banco lo devolvió junto con el capital (19/11): sale de la cuenta del plazo fijo
    return { ...op(p.vencimiento, ctx.tipo_i, ctx.cuenta_pf, ctx.cuenta_interes, centavos(importe), `Intereses del plazo fijo (venían con el capital en el banco) · Operacion: ${p.certificado}`), origen_id: `pf${p.certificado}:ij`, hecho: `pf${p.certificado}:ij` };
  }
  return op(p.vencimiento, ctx.tipo_i, ctx.banco, ctx.cuenta_interes, p.interes, `Intereses del plazo fijo · Operacion: ${p.certificado}`);
}

/**
 * Lo que hay que hacer con lo que ya trajo el banco (19/11): pasar sus
 * renglones a la cuenta que corresponde y registrar aparte el interés que
 * vino con el capital.
 * @returns {{ cambios: { id: number, cuenta_haber: string }[], ops: object[] }}
 */
export function arreglosDelBanco(p, e, ctx) {
  const cambios = (e?.ajustes || []).map((a) => ({ id: a.id, cuenta_haber: a.a === "pf" ? ctx.cuenta_pf : ctx.cuenta_interes, de: a.de }))
    .filter((c) => c.cuenta_haber && c.cuenta_haber !== c.de)
    .map(({ id, cuenta_haber }) => ({ id, cuenta_haber }));
  const ops = e?.interesJunto > 0 ? [operacionPlazo(p, "ij", ctx, null, e.interesJunto)] : [];
  return { cambios, ops };
}

/**
 * Qué falta cargar de cada plazo de la planilla.
 *   - Si no está la constitución, se propone con la fecha elegida (por
 *     defecto, la de alta de la planilla o el día en que se bajó).
 *   - Si ya venció, el vencimiento y el interés que falten.
 * Los que están en dólares no se cargan solos (se avisa).
 * @returns {{ filas: { plazo, estado: "nuevo"|"cargado"|"vencido"|"dolares", ops: object[], ya: string[] }[], ops: object[] }}
 */
export function planPlazosFijos({ plazos = [], ops = [], ctx, cuentasPf = [], cuentasInteres = [], hoy, fechas = {}, fechaPorDefecto = null, omitir = [] }) {
  const estado = estadoDePlazos(plazos, ops, cuentasPf.length ? cuentasPf : [ctx.cuenta_pf], { cuentasInteres: [...cuentasInteres, ctx.cuenta_interes], banco: ctx.banco });
  const cambios = [];
  const saltear = new Set(omitir.map(String));
  const filas = plazos.map((p) => {
    const e = estado.get(p.certificado);
    const ya = ["c", "r", "i"].filter((k) => e[k]).map((k) => ({ c: "constitución", r: "vencimiento", i: "interés" })[k]);
    if (p.moneda === "USD") return { plazo: p, estado: "dolares", ops: [], ya };
    if (saltear.has(p.certificado)) return { plazo: p, estado: "omitido", ops: [], ya };
    const alta = FECHA.test(String(fechas[p.certificado] || "")) ? fechas[p.certificado] : p.constituido || fechaPorDefecto || hoy;
    const nuevas = [];
    if (!e.c) nuevas.push(operacionPlazo(p, "c", ctx, alta > p.vencimiento ? p.vencimiento : alta));
    let delBanco = [];
    if (p.vencimiento <= hoy) {
      if (!e.r) nuevas.push(operacionPlazo(p, "r", ctx));
      if (!e.i && p.interes > 0) nuevas.push(operacionPlazo(p, "i", ctx));
      const a = arreglosDelBanco(p, e, ctx);
      nuevas.push(...a.ops);
      cambios.push(...a.cambios);
      delBanco = a.cambios;
    }
    const est = !nuevas.length && !delBanco.length ? "cargado" : e.c ? "vencido" : "nuevo";
    return { plazo: p, estado: est, ops: nuevas, ya, en_banco: e.r?.origen === "banco" || e.i?.origen === "banco", cambios: delBanco, fecha_alta: e.c ? e.c.fecha : alta };
  });
  return { filas, ops: filas.flatMap((f) => f.ops), cambios };
}

/**
 * Los plazos guardados que ya vencieron, con la constitución en Gypi y sin el
 * vencimiento o el interés: se registran con un botón (siempre vuelven a la
 * cuenta).
 */
export function vencidosPendientes(guardados = [], ops = [], cuentasPf = [], hoy, opts = {}) {
  const estado = estadoDePlazos(guardados, ops, cuentasPf, opts);
  return guardados.filter((p) => {
    const e = estado.get(p.certificado);
    return p.moneda !== "USD" && p.vencimiento <= hoy && e.c && (!e.r || (!e.i && p.interes > 0) || e.ajustes.length > 0 || e.interesJunto > 0);
  }).map((p) => {
    const e = estado.get(p.certificado);
    return { ...p, falta: { r: !e.r, i: !e.i && p.interes > 0, ajustes: e.ajustes, interes_junto: e.interesJunto } };
  });
}

/**
 * 20/11: de los vencidos que faltan, cuántos no tienen el interés registrado
 * y cuánto suma (para el aviso de Resultados y del flujo de fondos).
 * @returns {{ cantidad: number, importe: number, certificados: string[] }}
 */
export function interesesSinRegistrar(pendientes = []) {
  const sin = pendientes.filter((p) => p?.falta?.i || p?.falta?.interes_junto > 0);
  const importe = sin.reduce((s, p) => s + (p.falta.i ? Number(p.interes) || 0 : Number(p.falta.interes_junto) || 0), 0);
  return { cantidad: sin.length, importe: centavos(importe), certificados: sin.map((p) => String(p.certificado)) };
}

/** Cómo está cada plazo guardado, para la lista: vigente, vencido sin registrar o terminado. */
export function listaPlazos(guardados = [], ops = [], cuentasPf = [], hoy, opts = {}) {
  const estado = estadoDePlazos(guardados, ops, cuentasPf, opts);
  return guardados.map((p) => {
    const e = estado.get(p.certificado);
    let situacion = "vigente";
    if (!e.c) situacion = "sin_cargar";
    else if (p.vencimiento <= hoy) situacion = e.r && (e.i || !(p.interes > 0)) ? "terminado" : "vencido";
    // 1/12: si el capital ya volvió al banco (aunque falte el interés), ya no está invertido
    return { ...p, situacion, capital_devuelto: !!(e.c && e.r) };
  });
}

/**
 * ¿Sigue invertido? (1/12, mismo criterio en el Reporte de Tesorería y en el
 * Flujo de caja): vigente, o vencido con el capital todavía sin volver.
 */
export const sigueInvertido = (p) => p?.situacion === "vigente" || (p?.situacion === "vencido" && !p.capital_devuelto);

/** Los intereses que van a entrar, para el flujo de caja (fecha = vencimiento). */
export function interesesPorCobrar(lista = [], hoy) {
  return lista
    .filter((p) => p.moneda !== "USD" && p.interes > 0 && (p.situacion === "vigente" || p.situacion === "vencido"))
    .map((p) => ({ fecha: p.vencimiento < hoy ? hoy : p.vencimiento, importe: p.interes, detalle: `Plazo fijo N° ${p.certificado} · vence ${fechaPf(p.vencimiento).slice(0, 5)}` }));
}

/**
 * Lo depositado que vuelve a la caja al vencer (3/12: el plazo fijo es una
 * inversión, no caja): los que siguen invertidos, en pesos.
 */
export function capitalPorVolver(lista = [], hoy) {
  return lista
    .filter((p) => p.moneda !== "USD" && Number(p.depositado) > 0 && sigueInvertido(p))
    .map((p) => ({ fecha: p.vencimiento < hoy ? hoy : p.vencimiento, importe: Number(p.depositado), detalle: `Plazo fijo N° ${p.certificado} · vence ${fechaPf(p.vencimiento).slice(0, 5)}` }));
}

/** Las cuentas de Intereses Ganados del plan de cuentas (por el nombre). */
export function cuentasDeInteres(cuentas = []) {
  return cuentas.filter((c) => c?.activa !== false && INTERESES.test(txt(c?.nombre))).map((c) => c.codigo);
}

/** Para leer el plan de cuentas que necesita cuentasDeInteres. */
export const pathCuentasInteres = (empresaId) => `fin_cuentas?empresa_id=eq.${empresaId}&select=codigo,nombre,activa`;

/**
 * Lee el plan de cuentas y las operaciones de los plazos fijos.
 * @param {(path: string) => Promise<object[]>} leer
 * @returns {Promise<{ ops: object[], cuentasInteres: string[] }>}
 */
export async function leerOpsPlazos(leer, empresaId, cuentasPf = [], hoy) {
  const cuentas = await leer(pathCuentasInteres(empresaId)).catch(() => []);
  const cuentasInteres = cuentasDeInteres(cuentas || []);
  const ops = await leer(pathOpsPlazos(empresaId, cuentasPf, hoy, cuentasInteres));
  return { ops: ops || [], cuentasInteres };
}

/**
 * Las operaciones que hacen falta para saber qué está cargado (las de las
 * cuentas de plazo fijo, las de Intereses Ganados y los intereses de los
 * últimos 2 años).
 */
export function pathOpsPlazos(empresaId, cuentasPf = [], hoy, cuentasInteres = []) {
  const desde = `${Number(hoy.slice(0, 4)) - 2}${hoy.slice(4)}`;
  const lista = cuentasPf.map((c) => `"${String(c).replace(/"/g, "")}"`).join(",");
  const interes = cuentasInteres.filter(Boolean).map((c) => `"${String(c).replace(/"/g, "")}"`).join(",");
  const or = [
    ...(lista ? [`cuenta_debe.in.(${lista})`, `cuenta_haber.in.(${lista})`] : []),
    ...(interes ? [`cuenta_haber.in.(${interes})`] : []),
    `tipo.in.("${TIPO_INTERES}","${TIPO_INTERES_VIEJO}")`, `origen.eq.${ORIGEN_PLAZO_FIJO}`,
    // 19/11: lo que trajo el extracto, aunque esté contra otra cuenta
    "origen.eq.banco",
  ].join(",");
  return `fin_operaciones?empresa_id=eq.${empresaId}&anulada_at=is.null&fecha=gte.${desde}&or=(${encodeURIComponent(or)})&select=id,fecha,tipo,total,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at&order=fecha.asc,id.asc`;
}

/**
 * 19/11: el vencimiento o el interés que cargó Gypi y que el banco ya trajo
 * en el extracto (aunque contra otra cuenta o con retención). Se anula el de
 * Gypi; después el renglón del banco pasa a la cuenta del plazo fijo y, si
 * venía con el capital, el interés se registra aparte (arreglosDelBanco).
 * @returns {{ gypi: object, otra: object }[]}
 */
export function repetidosConElBanco(guardados = [], ops = [], cuentasPf = []) {
  const pfs = new Set(cuentasPf);
  const vivas = ops.filter((o) => !o.anulada_at);
  const deGypi = new Map();
  for (const o of vivas) {
    const m = o.origen === ORIGEN_PLAZO_FIJO ? String(o.origen_id || "").match(/^pf(.+):([ri])$/) : null;
    if (m) deGypi.set(m[1], { ...(deGypi.get(m[1]) || {}), [m[2]]: o });
  }
  const usadas = new Set();
  const out = [];
  for (const p of guardados) {
    const g = deGypi.get(String(p.certificado));
    if (!g || p.moneda === "USD") continue;
    const b = lineasDelBanco(p, vivas, { pfs, usadas, banco: p.banco || null });
    if (b.juntos) {
      usadas.add(b.juntos.id);
      for (const x of [g.r, g.i]) if (x) out.push({ gypi: x, otra: b.juntos });
      continue;
    }
    if (b.capital && g.r) { usadas.add(b.capital.id); out.push({ gypi: g.r, otra: b.capital }); }
    if (b.interes && g.i) { usadas.add(b.interes.id); out.push({ gypi: g.i, otra: b.interes }); }
  }
  return out;
}

/** El interés no puede ser más que esta parte del capital (lo que pasa de eso es otro error del libro). */
const INTERES_MAXIMO = 0.25;

/** El certificado de una operación: por su marca o por el "Operacion: N" del texto. */
export function certificadoDeOp(o) {
  const m = String(o.hecho || (o.origen === ORIGEN_PLAZO_FIJO ? o.origen_id : "") || "").match(/^pf(\d+):/);
  if (m) return m[1];
  const t = String(o.descripcion || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/operacion\s*(?:n[°º.]?\s*)?:?\s*(\d{6,})/i);
  return t ? t[1] : null;
}

/**
 * 22/12 (T2, auditoría: $497.925 de intereses quedaron dentro del plazo fijo):
 * el banco devolvió capital e interés en un renglón y todo fue a la cuenta del
 * plazo fijo, de un plazo que no está en la planilla (por eso nadie separó el
 * interés). Se reconoce por el número: la constitución y el vencimiento del
 * mismo certificado, en la misma cuenta, con más plata en el vencimiento y sin
 * ningún interés registrado de ese certificado. El interés = lo que volvió −
 * lo depositado (manda el banco).
 * No se toca lo que el registro de plazos fijos ya maneja (los de la
 * planilla), ni una pareja que vino entera del libro (el libro a veces cruza
 * los números de certificado y ahí la diferencia no es interés), ni una
 * diferencia de más del 25 % del capital.
 * @param {object[]} ops las operaciones de los plazos fijos (leerOpsPlazos)
 * @param {string[]} cuentasPf las cuentas de plazo fijo en pesos
 * @returns {{ certificado: string, capital: number, devuelto: number, interes: number, fecha: string, cuenta_pf: string, banco: string, vencimiento_id: number }[]}
 */
export function interesesDentroDelPlazo(ops = [], cuentasPf = [], { guardados = [], cuentasInteres = [] } = {}) {
  const pfs = new Set(cuentasPf);
  const deInteres = new Set(cuentasInteres.filter(Boolean));
  const deLaPlanilla = new Set(guardados.map((p) => String(p.certificado)));
  const porCert = new Map();
  const conInteres = new Set();
  for (const o of ops) {
    if (o.anulada_at) continue;
    const cert = certificadoDeOp(o);
    if (!cert) continue;
    const marca = String(o.hecho || o.origen_id || "");
    if (/^pf\d+:(i|ij)$/.test(marca) || /RENDIMIENTOS FINANCIEROS/i.test(String(o.tipo || "")) || deInteres.has(o.cuenta_haber)) {
      conInteres.add(cert);
      continue;
    }
    const g = porCert.get(cert) || { c: [], r: [] };
    if (pfs.has(o.cuenta_debe) && !pfs.has(o.cuenta_haber)) g.c.push(o);
    else if (pfs.has(o.cuenta_haber) && !pfs.has(o.cuenta_debe)) g.r.push(o);
    porCert.set(cert, g);
  }
  const out = [];
  for (const [cert, g] of porCert) {
    if (deLaPlanilla.has(cert) || conInteres.has(cert) || g.c.length !== 1 || g.r.length !== 1) continue;
    const [c] = g.c;
    const [r] = g.r;
    if (c.cuenta_debe !== r.cuenta_haber || (c.origen === "libro" && r.origen === "libro")) continue;
    const capital = centavos(c.total);
    const devuelto = centavos(r.total);
    const interes = centavos(devuelto - capital);
    if (!(interes > 0.01) || interes > capital * INTERES_MAXIMO) continue;
    out.push({ certificado: cert, capital, devuelto, interes, fecha: r.fecha, cuenta_pf: r.cuenta_haber, banco: r.cuenta_debe, vencimiento_id: r.id });
  }
  return out.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || a.certificado.localeCompare(b.certificado));
}

// app/lib/finanzasTarjeta.js — Finanzas: cargar los consumos de una tarjeta de
// crédito desde una planilla (pedido de Tadeo del 16/12). Sin migración.
//
// La planilla trae una hoja por titular ("Consumos VISA - Ezequiel Giri
// (Tarjeta 0868)") con los títulos Fecha · Descripción Item · Monto · Período
// Resumen, y al pie TOTAL GENERAL. Sirve para cualquier tarjeta: se elige la
// cuenta "Tarjeta … a pagar" del plan de cuentas.
//
//   - Cada consumo es un asiento: Debe la cuenta del gasto, Haber la tarjeta.
//     Una devolución (monto negativo) va al revés.
//   - Las cuotas ("C.06/12", con la fecha de compra de meses atrás) van con la
//     fecha de cierre del resumen; el resto, con la fecha del consumo.
//   - El titular va al final de la descripción ("SAN URBANO S A - 529877 ·
//     Zacarias Giri") para poder filtrar por persona.
//   - No se duplica: lo importado de la planilla tiene su clave (origen
//     "tarjeta"); lo cargado por el libro o a mano se reconoce por el número de
//     comprobante y el importe, o por el mismo importe el mismo día.
//   - La cuenta se sugiere: la recordada para ese comercio, la más usada en
//     consumos anteriores de tarjeta (sin contar "Proveedores", que se usó como
//     genérica) o por palabras ("YPF" → Combustibles, "PEAJE" → Movilidad…).
import { claveTexto } from "./finanzasBanco";

export const ORIGEN_TARJETA = "tarjeta";
export const TIPO_TARJETA = "TARJETA DE CRÉDITO";
export const CLAVE_REGLAS_TARJETA = "finanzas_reglas_tarjeta";
const MAX_FILAS = 5000;
const DIAS_CERCA = 5;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v, max = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const sinAcentos = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");
const norm = (s) => sinAcentos(s).toLowerCase().replace(/\s+/g, " ").trim();

/** Las cuentas de tarjeta del plan: pasivo y con "tarjeta" (o la marca) en el nombre. */
export const ES_TARJETA = /t(a)?r?jeta|visa|master|cabal|amex|american|naranja/i;
export function cuentasTarjeta(cuentas = []) {
  return cuentas.filter((c) => c.activa !== false && ES_TARJETA.test(String(c.nombre || ""))
    && (String(c.codigo || "").startsWith("02") || /pasivo/i.test(String(c.rubro || ""))));
}

/** "1.234,56", "-54671.76" o un número → número (NaN si no es). */
export function montoTarjeta(v) {
  if (typeof v === "number") return v;
  let s = String(v ?? "").trim().replace(/\s|\$/g, "");
  if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return neg ? -Number(s) : Number(s);
}

/** "46111" (número de Excel), "30/03/2026" o "2026-03-30" → "2026-03-30" ("" si no es fecha). */
export function fechaTarjeta(v) {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const anio = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${anio}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return "";
}

/** "2026-08-27 al 2026-10-01" → { desde, hasta } (o null). */
export function periodoTarjeta(v) {
  const fechas = [...String(v ?? "").matchAll(/(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})/g)].map((m) => fechaTarjeta(m[1])).filter(Boolean);
  return fechas.length >= 2 ? { desde: fechas[0], hasta: fechas[fechas.length - 1] } : fechas.length === 1 ? { desde: fechas[0], hasta: fechas[0] } : null;
}

const RE_CUOTA = /\bC\.?\s?(\d{1,2})\s?\/\s?(\d{1,2})\b/i;
const RE_COMP = /\(\s*Comp\.?\s*(\d+)\s*\)/i;

/**
 * "C.07/12 EL PRACTICO P10 (Comp. 436573)" →
 * { comercio: "EL PRACTICO P10", cuota: "07/12", comp: "436573" }
 */
export function partesConsumo(descripcion) {
  let s = txt(descripcion, 300);
  const comp = s.match(RE_COMP)?.[1] || "";
  s = s.replace(RE_COMP, " ");
  const c = s.match(RE_CUOTA);
  const cuota = c ? `${c[1].padStart(2, "0")}/${c[2].padStart(2, "0")}` : "";
  s = s.replace(RE_CUOTA, " ");
  return { comercio: txt(s, 120), cuota, comp };
}

/** El comercio sin números ni signos, para reconocerlo en la próxima planilla ("MERPAGO*YPF" → "MERPAGO YPF"). */
export function claveComercio(comercio) {
  const s = sinAcentos(partesConsumo(comercio).comercio).toUpperCase().replace(/[^A-Z ]+/g, " ");
  return s.split(/\s+/).filter((w) => w.length > 1).slice(0, 4).join(" ").slice(0, 60);
}

/** El titular y la tarjeta del título de la hoja ("Consumos VISA - Ezequiel Giri (Tarjeta 0868)"). */
export function titularDeTitulo(titulo, hoja = "") {
  const t = txt(titulo, 200);
  const m = t.match(/-\s*([^()]+?)\s*\(\s*(?:tarjeta|tj|tarj\.?)\s*(?:n[°º.]?\s*)?[x*\s]*(\d{4})\s*\)/i);
  if (m) return { titular: txt(m[1], 80), ultimos: m[2] };
  const u = t.match(/\b(\d{4})\b(?!-)/);
  return { titular: txt(hoja, 80), ultimos: u && !/^20\d\d$/.test(u[1]) ? u[1] : "" };
}

/**
 * Lee las hojas de la planilla.
 * @param {{ nombre: string, filas: string[][] }[]} hojas
 * @returns {{ filas: object[], errores: string[] }}
 */
export function leerPlanillaTarjeta(hojas = []) {
  const filas = [];
  const errores = [];
  const vistas = new Map();
  for (const h of (Array.isArray(hojas) ? hojas : []).slice(0, 50)) {
    const grilla = Array.isArray(h?.filas) ? h.filas : [];
    const iTit = grilla.findIndex((f) => Array.isArray(f) && f.some((c) => norm(c) === "fecha") && f.some((c) => /monto|importe/.test(norm(c))));
    if (iTit < 0) { if (grilla.length) errores.push(`Hoja "${txt(h?.nombre, 60)}": no tiene los títulos Fecha y Monto`); continue; }
    const tit = grilla[iTit].map(norm);
    const col = (re) => tit.findIndex((c) => re.test(c));
    const c = {
      fecha: tit.indexOf("fecha"), desc: col(/descrip|detalle|concepto|comercio/), monto: col(/monto|importe/),
      periodo: col(/periodo|resumen|cierre/), titular: col(/titular|persona|socio/),
    };
    if (c.desc < 0) { errores.push(`Hoja "${txt(h?.nombre, 60)}": falta la columna Descripción`); continue; }
    // El título va arriba de los títulos de las columnas
    const arriba = grilla.slice(0, iTit).map((f) => (f || []).filter(Boolean).join(" ")).find((t) => /\(.*\d{4}\s*\)|consumos/i.test(t)) || "";
    const deHoja = titularDeTitulo(arriba, h?.nombre);
    for (let i = iTit + 1; i < grilla.length && filas.length < MAX_FILAS; i++) {
      const x = grilla[i] || [];
      const v = (k) => (c[k] >= 0 ? String(x[c[k]] ?? "").trim() : "");
      const desc = txt(v("desc"), 300);
      if (!desc && !v("monto")) continue;
      if (/^total/i.test(desc) || /^total/i.test(v("fecha"))) continue;
      const n = i + 1;
      const consumo = fechaTarjeta(v("fecha"));
      const monto = montoTarjeta(v("monto"));
      if (!consumo) { errores.push(`${txt(h?.nombre, 40)}, renglón ${n}: no se entiende la fecha`); continue; }
      if (!Number.isFinite(monto)) { errores.push(`${txt(h?.nombre, 40)}, renglón ${n}: el monto no es un número`); continue; }
      if (!monto) continue;
      const p = partesConsumo(desc);
      const periodo = periodoTarjeta(v("periodo"));
      const cierre = periodo?.hasta || "";
      // Cuotas: con el cierre del resumen (el gasto cae en el mes que se paga)
      const fecha = p.cuota && cierre ? cierre : consumo;
      const titular = txt(v("titular"), 80) || deHoja.titular;
      const base = [
        deHoja.ultimos || "x", consumo.replace(/-/g, ""), p.comp || claveTexto(p.comercio).replace(/\s/g, "").slice(0, 10),
        p.cuota.replace("/", ""), Math.round(Math.abs(monto) * 100) * Math.sign(monto),
      ].join("-");
      const rep = (vistas.get(base) || 0) + 1;
      vistas.set(base, rep);
      filas.push({
        clave: `${base}${rep > 1 ? `-${rep}` : ""}`.slice(0, 50), hoja: txt(h?.nombre, 60), renglon: n,
        fecha, fecha_consumo: consumo, cierre, desde: periodo?.desde || "", periodo: txt(v("periodo"), 60),
        titular, ultimos: deHoja.ultimos, descripcion_planilla: desc,
        comercio: p.comercio, cuota: p.cuota, comp: p.comp, clave_comercio: claveComercio(p.comercio),
        total: centavos(Math.abs(monto)), signo: monto < 0 ? -1 : 1,
      });
    }
  }
  if (!filas.length && !errores.length) errores.push("No encontré consumos en la planilla");
  return { filas, errores };
}

// ─── La cuenta sugerida ───

/** Palabras del comercio → nombre de la cuenta en el plan. */
const PALABRAS = [
  [/\b(YPF|APPYPF|AXION|SHELL|GNC|COMBUST\w*|PUMA|APIES|OPESSA|NAFTA|PETROBRAS|GULF)\b/i, /combustible/i],
  [/PEAJE|AUTOPISTA|CORREDORES|AUBASA|CORRESUR|CAMINOS|ESTACIONAM/i, /movilidad/i],
  [/AEROLINEAS|FLYBONDI|JETSMART|LATAM|HOTEL|SUITES|DESPEGAR|BOOKING|AIRBNB/i, /pasajes|hotel/i],
  [/SELLOS/i, /otros impuestos/i],
  [/\bI\.?V\.?A\b|PERCEP.*IVA/i, /iva cr[eé]dito/i],
  [/IIBB|INGRESOS BRUTOS/i, /ingresos brutos/i],
  [/COMISION|CARGO|MANTENIMIENTO DE CUENTA/i, /comisiones y gastos bancarios|gastos bancarios/i],
  [/INTERES/i, /intereses financieros|intereses/i],
  [/PEDIDOSYA|RESTAUR|GRILL|CAFE|\bCAF\b|PARADOR|PIZZ|NAPOLITANA|PROPINA|BAR\b|PARRILLA|SUPER|ANONIMA|\bDIA\b|CARREFOUR|COTO\b/i, /vi[aá]ticos|comida/i],
  [/FACEBOOK|GOOGLE\b|\bMETA\b|INSTAGRAM/i, /publicidad|propaganda/i],
  [/STARLINK|TELEFON|INTERNET|CLARO|MOVISTAR|\bPERSONAL\b|TELECOM/i, /internet|telefon|servicios/i],
];

/**
 * La cuenta del gasto que se sugiere para cada comercio.
 * @param {object[]} filas de leerPlanillaTarjeta
 * @param {{ cuentas: object[], operaciones?: object[], tarjetas: Set<string>, reglas?: Record<string,string>, excluir?: Set<string> }} ctx
 *   operaciones: consumos anteriores de tarjeta (Haber una tarjeta); excluir: Proveedores, cajas y bancos
 */
export function sugerirCuentas(filas, { cuentas = [], operaciones = [], tarjetas, reglas = {}, excluir = new Set() }) {
  const validas = cuentas.filter((c) => c.activa !== false && !tarjetas.has(c.codigo) && !excluir.has(c.codigo) && !String(c.codigo).startsWith("01.01.01."));
  const existe = new Set(validas.map((c) => c.codigo));
  // Lo aprendido del historial: el comercio → la cuenta más usada
  const conteo = new Map();
  for (const op of operaciones) {
    if (op.anulada_at || !tarjetas.has(op.cuenta_haber) || !existe.has(op.cuenta_debe)) continue;
    const k = claveComercio(String(op.descripcion || "").replace(/\s-\s*\d+(\s+\d+)*\s*(·.*)?$/, ""));
    if (!k) continue;
    const m = conteo.get(k) || new Map();
    m.set(op.cuenta_debe, (m.get(op.cuenta_debe) || 0) + 1);
    conteo.set(k, m);
  }
  const aprendida = (k) => {
    const m = conteo.get(k);
    return m ? [...m].sort((a, b) => b[1] - a[1])[0][0] : null;
  };
  const porPalabra = (texto) => {
    for (const [re, cuenta] of PALABRAS) {
      if (!re.test(texto)) continue;
      const c = validas.find((x) => cuenta.test(sinAcentos(x.nombre)) || cuenta.test(String(x.nombre || "")));
      if (c) return c.codigo;
    }
    return null;
  };
  const nombre = new Map(cuentas.map((c) => [c.codigo, c.nombre]));
  return filas.map((f) => {
    const k = f.clave_comercio;
    let cuenta = null;
    let por = null;
    if (k && reglas[k] && existe.has(reglas[k])) { cuenta = reglas[k]; por = "recordada"; }
    if (!cuenta && k) { const a = aprendida(k); if (a) { cuenta = a; por = "historial"; } }
    if (!cuenta) { const p = porPalabra(f.comercio || f.descripcion_planilla); if (p) { cuenta = p; por = "palabra"; } }
    return { ...f, cuenta, cuenta_nombre: cuenta ? nombre.get(cuenta) || cuenta : null, sugerida_por: por };
  });
}

// ─── ¿Ya está cargado? ───

const dias = (a, b) => Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
/** "SAN URBANO S A - 697684" o "… (Comp. 697684)" → "697684"; el número del final de la descripción. */
const compDe = (desc) => {
  const s = String(desc || "");
  return s.match(RE_COMP)?.[1] || s.match(/-\s*0*(\d{3,})(?:\s+\d+)?\s*(?:·.*)?$/)?.[1] || "";
};
const sinCeros = (s) => String(s || "").replace(/^0+/, "");

/**
 * Qué pasa con cada consumo.
 *   importada: ya se cargó desde una planilla de tarjeta (aunque después se haya anulado)
 *   ya_esta:   el libro o una carga a mano ya lo tiene (mismo comprobante e importe, o mismo importe el mismo día)
 *   dudosa:    hay uno con el mismo importe y fecha cerca, sin el número (se decide a mano)
 *   nueva:     no está
 * @param {object[]} filas
 * @param {{ operaciones: object[], cuenta: string }} ctx operaciones: las de esa tarjeta y las importadas
 */
export function compararTarjeta(filas, { operaciones = [], cuenta }) {
  const importadas = new Map();
  const libres = [];
  for (const op of operaciones) {
    if (op.origen === ORIGEN_TARJETA && op.origen_id) {
      if (!op.anulada_at || !importadas.has(op.origen_id)) importadas.set(op.origen_id, op);
      continue;
    }
    if (op.anulada_at) continue;
    // Un consumo va al Haber de la tarjeta; una devolución, al Debe (pero no el pago del resumen desde una caja)
    let signo = 0;
    if (op.cuenta_haber === cuenta) signo = 1;
    else if (op.cuenta_debe === cuenta && !String(op.cuenta_haber || "").startsWith("01.01.01.")) signo = -1;
    if (!signo) continue;
    const p = partesConsumo(op.descripcion);
    libres.push({ op, importe: signo * Math.abs(Number(op.total_ars ?? op.total) || 0), comp: sinCeros(compDe(op.descripcion)), cuota: p.cuota });
  }
  const usadas = new Set();
  const out = filas.map((f) => ({ ...f, origen_id: `${cuenta.replace(/\D/g, "")}-${f.clave}`.slice(0, 60) }));
  const importe = (f) => f.signo * f.total;
  const mismo = (f, l) => Math.abs(l.importe - importe(f)) <= 0.011;
  const cerca = (f, l) => Math.min(dias(l.op.fecha, f.fecha_consumo), dias(l.op.fecha, f.fecha)) <= DIAS_CERCA;
  const marcar = (f, l, estado) => { usadas.add(l.op.id); Object.assign(f, { estado, op_id: l.op.id, op_fecha: l.op.fecha, op_descripcion: l.op.descripcion || null }); };

  for (const f of out) {
    const op = importadas.get(f.origen_id);
    if (op) Object.assign(f, { estado: "importada", op_id: op.id, op_fecha: op.fecha, op_descripcion: op.descripcion || null });
  }
  // El mismo comprobante (y la misma cuota, si las dos la dicen) con el mismo importe
  for (const f of out) {
    if (f.estado || !f.comp) continue;
    const l = libres.find((x) => !usadas.has(x.op.id) && x.comp && x.comp === sinCeros(f.comp) && mismo(f, x) && (!x.cuota || !f.cuota || x.cuota === f.cuota));
    if (l) marcar(f, l, "ya_esta");
  }
  // El mismo importe el mismo día
  for (const f of out) {
    if (f.estado) continue;
    const l = libres.find((x) => !usadas.has(x.op.id) && mismo(f, x) && (x.op.fecha === f.fecha_consumo || x.op.fecha === f.fecha) && (!x.comp || !f.comp || x.comp === sinCeros(f.comp)) && (!x.cuota || !f.cuota || x.cuota === f.cuota));
    if (l) marcar(f, l, "ya_esta");
  }
  // Solo el importe y una fecha cerca: se decide a mano
  for (const f of out) {
    if (f.estado) continue;
    const l = libres.find((x) => !usadas.has(x.op.id) && mismo(f, x) && cerca(f, x) && (!x.comp || !f.comp || x.comp === sinCeros(f.comp)) && (!x.cuota || !f.cuota || x.cuota === f.cuota));
    if (l) marcar(f, l, "dudosa");
    else f.estado = "nueva";
  }
  return out;
}

/** La descripción del asiento: "SAN URBANO S A - 529877 · Zacarias Giri" (con la cuota si es en cuotas). */
export function descripcionTarjeta(f) {
  const nombre = [f.comercio || f.descripcion_planilla, f.cuota ? `C.${f.cuota}` : ""].filter(Boolean).join(" ");
  const titular = [f.titular, f.ultimos && !String(f.titular || "").includes(f.ultimos) ? `(${f.ultimos})` : ""].filter(Boolean).join(" ");
  return `${nombre}${f.comp ? ` - ${f.comp}` : ""}${titular ? ` · ${titular}` : ""}`.slice(0, 500);
}

/** La operación de un consumo: Debe la cuenta, Haber la tarjeta (al revés si es una devolución). */
export function operacionTarjeta(f, { cuentaTarjeta, cuenta }) {
  const devolucion = f.signo < 0;
  return {
    fecha: f.fecha, tipo: TIPO_TARJETA, proveedor_id: null, entidad: null,
    neto: f.total, iva: 0, otros_impuestos: 0, total: f.total, moneda: "ARS", tipo_cambio: null, total_ars: f.total,
    cuenta_debe: devolucion ? cuentaTarjeta : cuenta, cuenta_haber: devolucion ? cuenta : cuentaTarjeta,
    descripcion: descripcionTarjeta(f),
    referencia: null,
    origen: ORIGEN_TARJETA, origen_id: f.origen_id, estado: "confirmada",
  };
}

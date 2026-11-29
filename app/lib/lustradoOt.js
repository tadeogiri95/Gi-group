// app/lib/lustradoOt.js — Lustrado tercerizado de una OT (Tadeo, 29/11;
// migración 221).
//
// Algunas OT llevan partes lustradas que se mandan a un lustrador de afuera
// (uno solo). Según la OT el lustrado va antes o después del armado; si va
// antes, se arma igual lo que no va al lustrador, pero la OT no termina el
// Armado ni sale a entrega hasta que vuelve. Si va después, lo que espera es
// la entrega o la instalación.
//
// Cada tanda que va al lustrador es un renglón de lustrados_ot:
//   por mandar   → se marcó que lleva lustrado y todavía no salió,
//   en lustrador → salió y no volvió (cuenta los días contra los previstos),
//   volvió       → ya está de vuelta en la planta.
// No es una pausa (app/lib/pausaOt.js): el tiempo cuenta para el cliente,
// pero se ve aparte cuánto estuvo en el lustrador.

export const MOMENTOS_LUSTRADO = [
  { id: "antes_armado", label: "Antes del armado", ayuda: "Se arma igual lo que no va al lustrador; el armado termina cuando vuelve." },
  { id: "despues_armado", label: "Después del armado", ayuda: "Sale armado; la entrega o instalación espera que vuelva." },
];
const MOMENTOS = new Set(MOMENTOS_LUSTRADO.map((m) => m.id));
export const DIAS_PREVISTOS_LUSTRADO = 7;
export const AVISO_MIGRACION_221 = "Para guardar el lustrado falta correr la migración 221 en Supabase.";
export const AVISO_MIGRACION_223 = "Para guardar el precio del lustrador falta correr la migración 223 en Supabase.";

/** Precio acordado con el lustrador (parte 4): vacío o null lo borra; si no, pesos ≥ 0. */
export function validarPrecioLustrado(v) {
  if (v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (typeof v === "boolean" || !Number.isFinite(n)) return "El precio tiene que ser un número.";
  if (n < 0) return "El precio no puede ser negativo.";
  if (n > 1e12) return "El precio es demasiado grande.";
  return null;
}

const DIA = 86400000;
const ARG = 3 * 3600000; // Argentina: UTC-3
const ms = (t) => (t ? Date.parse(t) : NaN);
const esFecha = (t) => typeof t === "string" && Number.isFinite(Date.parse(t));
const diaArg = (t) => new Date(ms(t) - ARG).toISOString().slice(0, 10);
const nombreOk = (n) => n == null || (typeof n === "string" && n.length <= 120);

export const textoMomento = (id) => MOMENTOS_LUSTRADO.find((m) => m.id === id)?.label || "—";

/** Revisa un lustrado nuevo antes de guardarlo (en la pantalla y en /api/data). null si está bien. */
export function validarLustrado(l) {
  if (!l || typeof l !== "object") return "Faltan los datos";
  if (typeof l.ot !== "string" || !l.ot.trim() || l.ot.length > 40) return "Falta la OT";
  if (!MOMENTOS.has(l.momento)) return "Elegí si va antes o después del armado";
  if (l.que != null && (typeof l.que !== "string" || l.que.trim().length > 300)) return "Lo que se lustra es muy largo (hasta 300 letras)";
  if (l.dias_previstos != null && !(Number.isInteger(l.dias_previstos) && l.dias_previstos >= 1 && l.dias_previstos <= 90)) return "Los días que tarda van de 1 a 90";
  if (!nombreOk(l.creado_nombre)) return "Nombre inválido";
  for (const k of ["enviado_at", "vuelto_at", "anulado_at"]) if (l[k] != null) return "Un lustrado nuevo arranca sin salir";
  return null;
}

const CAMPOS_CAMBIO = new Set(["momento", "que", "dias_previstos", "enviado_at", "enviado_nombre", "vuelto_at", "vuelto_nombre", "anulado_at", "anulado_nombre"]);

/** Un cambio a un lustrado (datos, salió, volvió o anulado). null si está bien. */
export function validarCambioLustrado(body) {
  if (!body || typeof body !== "object" || !Object.keys(body).length) return "Falta el cambio";
  const extra = Object.keys(body).find((k) => !CAMPOS_CAMBIO.has(k));
  if (extra) return "A un lustrado no se le puede cambiar eso";
  if (body.momento !== undefined && !MOMENTOS.has(body.momento)) return "Elegí si va antes o después del armado";
  if (body.que !== undefined && body.que !== null && (typeof body.que !== "string" || body.que.length > 300)) return "Lo que se lustra es muy largo (hasta 300 letras)";
  if (body.dias_previstos !== undefined && !(Number.isInteger(body.dias_previstos) && body.dias_previstos >= 1 && body.dias_previstos <= 90)) return "Los días que tarda van de 1 a 90";
  for (const k of ["enviado_at", "vuelto_at", "anulado_at"]) if (body[k] !== undefined && body[k] !== null && !esFecha(body[k])) return "Fecha inválida";
  for (const k of ["enviado_nombre", "vuelto_nombre", "anulado_nombre"]) if (body[k] !== undefined && !nombreOk(body[k])) return "Nombre inválido";
  return null;
}

/** "por_enviar" | "en_lustrador" | "volvio" | "anulado" */
export function estadoLustrado(l) {
  if (!l) return null;
  if (l.anulado_at) return "anulado";
  if (l.vuelto_at) return "volvio";
  if (l.enviado_at) return "en_lustrador";
  return "por_enviar";
}

/** Tandas de una OT sin las anuladas, la más nueva primero. */
export function lustradosDe(lustrados = [], ot) {
  return (lustrados || []).filter((l) => String(l.ot) === String(ot) && !l.anulado_at)
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
}

/**
 * El lustrado que importa hoy de cada OT: la tanda sin volver si hay una, si
 * no la última que volvió. Map OT → tanda.
 */
export function lustradoPorOt(lustrados = []) {
  const m = new Map();
  for (const l of lustrados || []) {
    if (l?.ot == null || l.anulado_at) continue;
    const k = String(l.ot);
    const prev = m.get(k);
    const abierta = !l.vuelto_at, prevAbierta = prev && !prev.vuelto_at;
    if (!prev || (abierta && !prevAbierta) || (abierta === prevAbierta && String(l.created_at || "") > String(prev.created_at || ""))) m.set(k, l);
  }
  return m;
}

/** Días corridos que lleva (o llevó) afuera, con un decimal. 0 si no salió. */
export function diasEnLustrador(l, ahora = new Date()) {
  if (!l || !Number.isFinite(ms(l.enviado_at))) return 0;
  const fin = Number.isFinite(ms(l.vuelto_at)) ? ms(l.vuelto_at) : ahora.getTime();
  return Math.max(0, Math.round(((fin - ms(l.enviado_at)) / DIA) * 10) / 10);
}

/** Está afuera hace más de los días previstos. */
export function lustradoAtrasado(l, ahora = new Date()) {
  return estadoLustrado(l) === "en_lustrador" && diasEnLustrador(l, ahora) > (Number(l.dias_previstos) || DIAS_PREVISTOS_LUSTRADO);
}

/** Día en que debería volver (AAAA-MM-DD, Argentina), o null si no salió. */
export function vuelveElDia(l) {
  if (!l || !esFecha(l.enviado_at)) return null;
  return diaArg(new Date(ms(l.enviado_at) + (Number(l.dias_previstos) || DIAS_PREVISTOS_LUSTRADO) * DIA).toISOString());
}

/** "02/11" */
export const fechaCortaLustrado = (t) => { const d = esFecha(t) ? diaArg(t) : String(t || ""); return d.length >= 10 ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : ""; };

/**
 * Texto corto para la lista, el tablero y el detalle.
 * "🎨 En el lustrador · día 4 de 7", "🎨 Para mandar al lustrador (antes del armado)", "🎨 Volvió del lustrador el 25/11"
 */
export function textoLustrado(l, ahora = new Date()) {
  const e = estadoLustrado(l);
  if (!e || e === "anulado") return "";
  const momento = textoMomento(l.momento).toLowerCase();
  if (e === "por_enviar") return `🎨 Para mandar al lustrador (${momento})`;
  if (e === "volvio") return `🎨 Volvió del lustrador el ${fechaCortaLustrado(l.vuelto_at)}`;
  const dias = diasEnLustrador(l, ahora);
  const previstos = Number(l.dias_previstos) || DIAS_PREVISTOS_LUSTRADO;
  const dia = Math.floor(dias) + 1;
  return dias > previstos
    ? `🎨 En el lustrador · atrasado (día ${dia}, eran ${previstos})`
    : `🎨 En el lustrador · día ${dia} de ${previstos}`;
}

// ─── Gantt (parte 2) ────────────────────────────────────────────────────────

const sumarDias = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);

/**
 * El tramo del lustrado en el Gantt, en días (AAAA-MM-DD, Argentina). No usa
 * horas de la planta: es el tiempo afuera.
 *   - volvió: de cuándo salió a cuándo volvió;
 *   - en el lustrador: de cuándo salió a cuándo debería volver (si ya se
 *     pasó, hasta hoy y atrasado);
 *   - por mandar: estimado. Antes del armado sale cuando termina Mecanizado;
 *     después del armado, cuando termina Armado (del plan vivo).
 * @param {object} l  la tanda (lustradoPorOt)
 * @param {{ procesos?: { etapa: string, hasta: string }[] }|null} fila  la OT en el plan vivo
 * @returns {{ desde: string, hasta: string, estado: string, estimado: boolean, atrasado: boolean }|null}
 */
export function tramoLustrado(l, fila, hoy, ahora = new Date()) {
  const estado = estadoLustrado(l);
  if (!estado || estado === "anulado") return null;
  const previstos = Number(l.dias_previstos) || DIAS_PREVISTOS_LUSTRADO;
  if (estado === "volvio") return { desde: diaArg(l.enviado_at), hasta: diaArg(l.vuelto_at), estado, estimado: false, atrasado: false };
  if (estado === "en_lustrador") {
    const atrasado = lustradoAtrasado(l, ahora);
    const vuelve = vuelveElDia(l);
    return { desde: diaArg(l.enviado_at), hasta: atrasado && hoy > vuelve ? hoy : vuelve, estado, estimado: false, atrasado };
  }
  const procesos = fila?.procesos || [];
  const de = (id) => procesos.find((q) => q.etapa === id)?.hasta || null;
  const ultimo = procesos.reduce((m, q) => (q.hasta && (!m || q.hasta > m) ? q.hasta : m), null);
  let desde = (l.momento === "antes_armado" ? de("mecanizado") : de("armado")) || ultimo || hoy;
  if (desde < hoy) desde = hoy;
  return { desde, hasta: sumarDias(desde, previstos), estado, estimado: true, atrasado: false };
}

/**
 * La OT no se entrega ni se instala hasta que vuelve el lustrado (antes del
 * armado, el armado de lo lustrado termina cuando vuelve). Corre el fin de
 * producción que usa el Gantt de instalación.
 * @param {Map<string, {fin: string}>} finProduccion  OT → fin de producción (se cambia acá)
 * @param {Set<string>} producidas  OT ya producidas (se cambia acá)
 * @param {Map<string, object>} porOt  lustradoPorOt
 * @param {Map<string, object>} filas  OT → fila del plan vivo
 * @returns {Set<string>} las OT que esperan el lustrado
 */
export function esperarLustrado(finProduccion, producidas, porOt, filas, hoy, ahora = new Date()) {
  const esperan = new Set();
  for (const [ot, l] of porOt || new Map()) {
    const e = estadoLustrado(l);
    if (e !== "por_enviar" && e !== "en_lustrador") continue;
    const tramo = tramoLustrado(l, filas?.get(ot) || null, hoy, ahora);
    if (!tramo) continue;
    const fin = finProduccion.get(ot)?.fin || null;
    if (!fin && !producidas.has(ot)) continue; // sin producción en el plan: no se toca
    if (!fin || tramo.hasta > fin) {
      finProduccion.set(ot, { ...(finProduccion.get(ot) || {}), fin: tramo.hasta });
      producidas.delete(ot);
      esperan.add(ot);
    }
  }
  return esperan;
}

// ─── Logística (parte 3) ────────────────────────────────────────────────────

/** Para armar viajes: las OT abiertas que tienen que ir al lustrador y las que hay que traer. */
export function pendientesLustrador(lustrados = [], abiertas = null) {
  const llevar = [], traer = [];
  for (const [ot, l] of lustradoPorOt(lustrados)) {
    if (abiertas && !abiertas.has(ot)) continue;
    const e = estadoLustrado(l);
    if (e === "por_enviar") llevar.push(ot);
    else if (e === "en_lustrador") traer.push(ot);
  }
  return { llevar, traer };
}

/**
 * Al cumplir el chofer una parada en el lustrador (entregado o parcial): las
 * OT que se llevaron quedan "Salió al lustrador" y las que se trajeron,
 * "Volvió". Solo cambia la tanda abierta de cada OT de la parada.
 * @param {"entregar"|"retirar"|"entregar_retirar"} accion
 * @param {object[]} abiertas  tandas sin volver ni anular de esas OT
 * @returns {{ id: number, ot: string, cambio: object }[]}
 */
export function cambiosPorParada(accion, abiertas = [], ots = [], quien = null, ahora = new Date().toISOString()) {
  const lleva = accion === "entregar" || accion === "entregar_retirar";
  const trae = accion === "retirar" || accion === "entregar_retirar";
  const deLaParada = new Set((ots || []).map(String));
  const out = [];
  for (const l of abiertas || []) {
    if (!deLaParada.has(String(l.ot)) || l.vuelto_at || l.anulado_at) continue;
    const e = estadoLustrado(l);
    if (e === "por_enviar" && lleva) out.push({ id: l.id, ot: String(l.ot), cambio: { enviado_at: ahora, enviado_nombre: quien } });
    else if (e === "en_lustrador" && trae) out.push({ id: l.id, ot: String(l.ot), cambio: { vuelto_at: ahora, vuelto_nombre: quien } });
  }
  return out;
}

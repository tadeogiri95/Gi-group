// app/lib/etapasProduccion.js — Etapas de producción configurables (pedido de
// Tadeo, 09/12; parte 1 de 6, migración 231).
//
// Hasta ahora las etapas que compiten por horas estaban fijas en el código
// (ETAPAS_PLAN: Corte, Canteado, Mecanizado y Armado) con sus tiempos y
// máquinas en ⚙ Parámetros de planificación. Desde la 231 cada etapa de
// Configuración → Etapas guarda en etapas.plan si se planifica y cómo:
//   - calculo: con qué se cuentan sus horas (paneles, placas, metros de canto,
//     mecanizados, gabinetes o un tiempo fijo por OT);
//   - paneles: qué paneles pasan por ella (todos, con canto, con mecanizado o
//     los que van a un módulo), cuando se calcula por paneles;
//   - min_unidad: minutos por unidad (con toda la gente del puesto);
//   - tipo_puesto: "maquina" (seccionadora, canteadora, CNC…) o "gente"
//     (armado, embalaje…); puestos y personas_maquina para las máquinas,
//     max_por_ot y ot_a_la_vez para la gente;
//   - id_plan: con qué proceso de antes se corresponde (corte, canteado,
//     mecanizado o armado), para no perder el plan ni las horas guardadas.
// El orden de la línea es el de la ruta de la división que se planifica
// (Configuración → Rutas) o, sin ruta, el orden de las etapas.
//
// Mientras ninguna etapa tenga el tilde "Se planifica", etapasDePlanta arma
// las 4 de siempre con los Parámetros de planificación: Gypi calcula igual
// que antes. Esta parte solo guarda y muestra; las partes 2 a 5 hacen que
// Planificación, Gantt, Balanceo, Panel, Trello y OT lean de acá.
import { ETAPAS_PLAN, divisionPlan, etapasPlanDe, normalizarParametros } from "./planificacion";
import { rutaDe } from "./rutas";
import { esTipoProyecto, nombreTipo } from "./tipoProyecto";

/** Con qué se cuentan las horas de una etapa. */
export const CALCULOS_ETAPA = [
  { id: "paneles", label: "Paneles", unidad: "panel", plural: "paneles" },
  { id: "placas", label: "Placas y fondos", unidad: "placa", plural: "placas" },
  { id: "metros_canto", label: "Metros de canto", unidad: "metro", plural: "metros" },
  { id: "mecanizados", label: "Mecanizados", unidad: "mecanizado", plural: "mecanizados" },
  { id: "gabinetes", label: "Gabinetes (módulos)", unidad: "gabinete", plural: "gabinetes" },
  { id: "ot", label: "Tiempo fijo por OT", unidad: "OT", plural: "OT" },
];

/** Qué paneles pasan por la etapa cuando se calcula por paneles. */
export const PANELES_ETAPA = [
  { id: "todos", label: "Todos" },
  { id: "con_canto", label: "Los que llevan canto" },
  { id: "con_mecanizado", label: "Los que llevan mecanizado" },
  { id: "modulo", label: "Los que van a un módulo" },
  // Tadeo, 21/12: en Puertas cada puerta con su marco cuenta como un panel
  // (los módulos de la OT: de las etiquetas o estimados por placa)
  { id: "puertas", label: "Puertas (cada una con su marco = 1 panel)" },
];

/** Para qué OT es la etapa: todas, solo las de unos tipos o todas menos esos (Tadeo, 21/12: garlopa solo en Puertas). */
export const MODOS_TIPOS_OT = [
  { id: "solo", label: "Solo estos tipos" },
  { id: "menos", label: "Todos menos estos" },
];

/** ¿La etapa trabaja en una OT de ese tipo (tipoDeOt)? Sin tipos elegidos, en todas. */
export function aplicaATipo(q, tipo) {
  const tipos = Array.isArray(q?.tipos_ot) ? q.tipos_ot : [];
  if (!tipos.length) return true;
  const esta = tipo != null && tipos.includes(tipo);
  return q.tipos_modo === "menos" ? !esta : esta;
}

/** Quién hace el trabajo de la etapa. */
export const TIPOS_PUESTO = [
  { id: "maquina", label: "Máquinas", ayuda: "Pasa una OT a la vez por cada máquina (seccionadora, canteadora, CNC…)." },
  { id: "gente", label: "Personas", ayuda: "La hacen los operarios con ese puesto, varios en la misma OT (armado, embalaje…)." },
];

/** Procesos de antes (ETAPAS_PLAN) a los que se puede ligar una etapa. */
export const IDS_PLAN = ETAPAS_PLAN.map((e) => e.id);

/** Lo que trae una etapa sin configurar. */
export const PLAN_VACIO = {
  planifica: false, calculo: "paneles", paneles: "todos", min_unidad: null,
  tipo_puesto: "maquina", puestos: 1, personas_maquina: 1, max_por_ot: 4, ot_a_la_vez: 1, id_plan: null,
  // Tadeo, 13/12: % del tiempo que tarda la máquina con una 2ª persona (la
  // canteadora, 50); vacío = una 2ª persona no la acelera (corte, CNC)
  pct_dos_personas: null,
  // Tadeo, 28/12: la etapa arranca cuando la anterior hizo este lote de
  // paneles (un carro), no cuando termina toda la OT; vacío = como antes
  lote_paneles: null,
};

const LIMITES = { min_unidad: [0, 1440], puestos: [1, 30], personas_maquina: [1, 10], max_por_ot: [1, 30], ot_a_la_vez: [1, 10], pct_dos_personas: [10, 99], lote_paneles: [1, 100000] };
const ENTEROS = new Set(["puestos", "personas_maquina", "max_por_ot", "ot_a_la_vez", "lote_paneles"]);

function numero(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Valor válido de un campo numérico, o null si está fuera de rango. */
function enRango(id, v) {
  const n = numero(v);
  if (n == null) return null;
  const [min, max] = LIMITES[id];
  if (n < min || n > max) return null;
  if (ENTEROS.has(id) && !Number.isInteger(n)) return null;
  return n;
}

/** Lo guardado en etapas.plan, completo y limpio (lo inválido vuelve al valor de siempre). */
export function normalizarPlanEtapa(valor) {
  const v = valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {};
  const out = { ...PLAN_VACIO };
  out.planifica = v.planifica === true;
  if (CALCULOS_ETAPA.some((c) => c.id === v.calculo)) out.calculo = v.calculo;
  if (PANELES_ETAPA.some((p) => p.id === v.paneles)) out.paneles = v.paneles;
  if (TIPOS_PUESTO.some((t) => t.id === v.tipo_puesto)) out.tipo_puesto = v.tipo_puesto;
  for (const id of Object.keys(LIMITES)) {
    const n = enRango(id, v[id]);
    if (n != null) out[id] = n;
  }
  out.id_plan = IDS_PLAN.includes(v.id_plan) ? v.id_plan : null;
  // Tipos de OT (solo si se eligió alguno, así lo de antes queda igual)
  const tipos = Array.isArray(v.tipos_ot) ? [...new Set(v.tipos_ot.filter(esTipoProyecto))] : [];
  if (tipos.length) {
    out.tipos_ot = tipos;
    out.tipos_modo = v.tipos_modo === "menos" ? "menos" : "solo";
  }
  return out;
}

/** Qué está mal en un plan de etapa antes de guardarlo ("" = nada). */
export function errorPlanEtapa(plan) {
  if (!plan?.planifica) return "";
  for (const id of Object.keys(LIMITES)) {
    if (plan[id] == null || plan[id] === "") {
      if (id === "min_unidad") return "Falta el tiempo por unidad.";
      continue;
    }
    if (enRango(id, plan[id]) == null) {
      const [min, max] = LIMITES[id];
      return `${ETIQUETAS[id]}: tiene que ser un número entre ${min} y ${max}${ENTEROS.has(id) ? " (sin decimales)" : ""}.`;
    }
  }
  return "";
}

const ETIQUETAS = {
  min_unidad: "Tiempo por unidad", puestos: "Cantidad de máquinas", personas_maquina: "Personas por máquina",
  max_por_ot: "Máximo de personas por OT", ot_a_la_vez: "OT a la vez", pct_dos_personas: "Con 2 personas tarda",
  lote_paneles: "Paneles de la etapa anterior para arrancar",
};

/** Si una 2ª persona acelera la máquina de la etapa (13/12). */
export const aceleraConDos = (q) => Boolean(q) && q.tipo_puesto === "maquina" && q.pct_dos_personas > 0 && q.pct_dos_personas < 100;

/** Lo que tarda la máquina con la gente que tiene: con 2 o más personas y "Con 2 personas tarda", ese %. */
export const factorDosPersonas = (q) => (aceleraConDos(q) && (q.personas_maquina || 1) >= 2 ? q.pct_dos_personas / 100 : 1);

/** Minutos por unidad ↔ unidades por hora (la pantalla deja cargarlo de las dos formas). */
export const porHoraDeMinutos = (min) => (min > 0 ? Math.round((60 / min) * 100) / 100 : null);
export const minutosDePorHora = (porHora) => (porHora > 0 ? Math.round((60 / porHora) * 10000) / 10000 : null);

/** Identificador de la etapa en el plan: el proceso de antes si está ligada, si no "e" + código. */
export const idPlanDe = (etapa) => normalizarPlanEtapa(etapa?.plan).id_plan || `e${etapa?.codigo}`;

const calculo = (id) => CALCULOS_ETAPA.find((c) => c.id === id) || CALCULOS_ETAPA[0];

/** Texto corto para la lista: "Paneles con canto · 1,2 min · 1 máquina × 2 personas". */
export function resumenPlanEtapa(planValor) {
  const p = normalizarPlanEtapa(planValor);
  if (!p.planifica) return "";
  const c = calculo(p.calculo);
  const que = p.calculo === "paneles" && p.paneles !== "todos"
    ? `${c.label} (${PANELES_ETAPA.find((x) => x.id === p.paneles).label.toLowerCase()})`
    : c.label;
  const tiempo = p.min_unidad != null ? `${String(p.min_unidad).replace(".", ",")} min por ${c.unidad}` : "sin tiempo";
  const puesto = p.tipo_puesto === "maquina"
    ? `${p.puestos} ${p.puestos === 1 ? "máquina" : "máquinas"}${p.personas_maquina > 1 ? ` × ${p.personas_maquina} personas` : ""}${aceleraConDos(p) && p.personas_maquina === 1 ? ` (con 2 personas, ${p.pct_dos_personas} %)` : ""}`
    : `hasta ${p.max_por_ot} ${p.max_por_ot === 1 ? "persona" : "personas"} por OT`;
  const tipos = p.tipos_ot?.length ? ` · ${p.tipos_modo === "menos" ? "menos" : "solo"} ${p.tipos_ot.map(nombreTipo).join(", ")}` : "";
  return `${que} · ${tiempo} · ${puesto}${tipos}`;
}

/** Orden de la línea: la ruta de la división que se planifica o, sin ruta, el orden de las etapas. */
export function ordenarEtapas(etapas, division) {
  const ruta = rutaDe(division);
  const pos = (e) => {
    const i = ruta.indexOf(e.codigo);
    return i >= 0 ? i : ruta.length + 1;
  };
  return [...(etapas || [])].sort((a, b) => pos(a) - pos(b) || (a.orden ?? 99) - (b.orden ?? 99) || a.codigo - b.codigo);
}

/**
 * Las 4 etapas de siempre armadas con los Parámetros de planificación: lo que
 * propone el botón "Traer lo de hoy" y lo que usa Gypi mientras ninguna etapa
 * se planifique. Devuelve { [id_plan]: plan }.
 */
export function planesDeParametros(cfgValor) {
  const p = normalizarParametros(cfgValor);
  const porPaneles = p.modo_calculo === "paneles";
  const dosPersonas = p.personas_canteadora === 2 && p.pct_tiempo_canteadora_2 > 0 && p.pct_tiempo_canteadora_2 < 100;
  const base = (id, extra) => ({ ...PLAN_VACIO, planifica: !(p.sin_proceso || []).includes(id), id_plan: id, ...extra });
  const redondo = (n) => (n == null ? null : Math.round(n * 10000) / 10000);
  return {
    corte: base("corte", porPaneles
      ? { calculo: "paneles", paneles: "todos", min_unidad: p.min_panel_corte, puestos: p.maquinas_corte || 1 }
      : { calculo: "placas", min_unidad: p.min_placa, puestos: p.maquinas_corte || 1 }),
    canteado: base("canteado", {
      ...(porPaneles
        ? { calculo: "paneles", paneles: "con_canto", min_unidad: redondo(p.min_panel_canto) }
        : { calculo: "metros_canto", min_unidad: redondo(p.min_metro_canto) }),
      // Tadeo, 13/12: con 1 persona; la 2ª es una posibilidad, no un requisito
      puestos: 1, personas_maquina: 1, pct_dos_personas: dosPersonas ? p.pct_tiempo_canteadora_2 || null : null,
    }),
    mecanizado: base("mecanizado", porPaneles
      ? { calculo: "paneles", paneles: "con_mecanizado", min_unidad: p.min_panel_mecanizado, puestos: p.maquinas_cnc || 1 }
      : { calculo: "mecanizados", min_unidad: p.min_mecanizado, puestos: p.maquinas_cnc || 1 }),
    armado: base("armado", {
      ...(porPaneles ? { calculo: "paneles", paneles: "modulo", min_unidad: p.min_panel_armado } : { calculo: "gabinetes", min_unidad: p.min_armado_gabinete }),
      tipo_puesto: "gente", max_por_ot: p.max_armadores_ot || 4, ot_a_la_vez: p.ots_armado_paralelo || 1,
    }),
  };
}

/**
 * Qué cambios mandar para "Traer lo de hoy": a cada etapa de la empresa que
 * hoy hace de Corte, Canteado, Mecanizado o Armado (la elegida en Parámetros
 * o la que se reconoce por el nombre) se le pone el tilde y lo de los
 * Parámetros. Devuelve [{ etapa, plan }].
 */
export function traerDeParametros(etapas, cfgValor, divisiones) {
  const cfg = normalizarParametros(cfgValor);
  const codigos = etapasPlanDe(etapas, divisionPlan(divisiones, cfg.division_id), cfg.etapas);
  const planes = planesDeParametros(cfgValor);
  return IDS_PLAN.map((id) => ({ etapa: (etapas || []).find((e) => e.codigo === codigos[id]), plan: planes[id] }))
    .filter((x) => x.etapa);
}

/**
 * Las etapas que se planifican, en el orden de la línea. Cada una:
 * { id, codigo, nombre, icon, color, configurada, ...plan }. Sin ninguna
 * etapa con el tilde, las 4 de siempre con los Parámetros (configurada: false),
 * ligadas a la etapa de la empresa que corresponda (codigo puede ser null).
 */
export function etapasDePlanta(etapas, cfgValor, divisiones) {
  const cfg = normalizarParametros(cfgValor);
  const division = divisionPlan(divisiones, cfg.division_id);
  const activas = (etapas || []).filter((e) => e.codigo > 0 && e.activa !== false);
  const conTilde = activas.filter((e) => normalizarPlanEtapa(e.plan).planifica);
  if (conTilde.length) {
    const usados = new Set();
    return ordenarEtapas(conTilde, division).map((e) => {
      const plan = normalizarPlanEtapa(e.plan);
      // Dos etapas ligadas al mismo proceso de antes: la segunda va con su código
      let id = plan.id_plan || `e${e.codigo}`;
      if (usados.has(id)) id = `e${e.codigo}`;
      usados.add(id);
      return { ...plan, id, codigo: e.codigo, nombre: e.nombre, icon: e.icon || null, color: e.color || null, configurada: true };
    });
  }
  const codigos = etapasPlanDe(etapas, division, cfg.etapas);
  const planes = planesDeParametros(cfgValor);
  return ETAPAS_PLAN.filter((ep) => planes[ep.id].planifica).map((ep) => {
    const e = (etapas || []).find((x) => x.codigo === codigos[ep.id]);
    return { ...planes[ep.id], id: ep.id, codigo: codigos[ep.id] ?? null, nombre: e?.nombre || ep.nombre, icon: e?.icon || null, color: e?.color || null, configurada: false };
  });
}

// ─── Parte 2: el cálculo de horas y el plan leen las etapas de acá ─────────

/**
 * Las 4 de siempre como procesos, con lo de ⚙ Parámetros (para que el cálculo
 * sea uno solo con o sin etapas configuradas). activo: false si la empresa no
 * hace ese proceso (sin_proceso). puestos: máquinas (Armado: null);
 * personas_maquina: la canteadora con 2 personas; factor: la canteadora con 2
 * personas tarda el % de "Tiempo con 2 personas".
 */
export function procesosLegacy(params) {
  const p = params || {};
  const doble = p.personas_canteadora === 2;
  const sin = Array.isArray(p.sin_proceso) ? p.sin_proceso : [];
  const extra = {
    corte: { tipo_puesto: "maquina", puestos: p.maquinas_corte || 1, personas_maquina: 1 },
    canteado: { tipo_puesto: "maquina", puestos: 1, personas_maquina: doble ? 2 : 1 },
    mecanizado: { tipo_puesto: "maquina", puestos: p.maquinas_cnc || 1, personas_maquina: 1 },
    armado: { tipo_puesto: "gente", puestos: null, personas_maquina: 1 },
  };
  return ETAPAS_PLAN.map((ep) => ({
    id: ep.id, nombre: ep.nombre, codigo: p.etapas?.[ep.id] ?? null, activo: !sin.includes(ep.id), legacy: true,
    max_por_ot: p.max_armadores_ot || 1, ot_a_la_vez: p.ots_armado_paralelo || 1, ...extra[ep.id],
  }));
}

/** Los procesos con que se calcula: los configurados (conProcesos) o las 4 de siempre. */
export const procesosDe = (params) => (Array.isArray(params?.procesos) && params.procesos.length ? params.procesos : procesosLegacy(params));

/** Ids de los procesos, en el orden de la línea. */
export const idsProcesos = (params) => procesosDe(params).map((q) => q.id);

/** proceso → nombre, para las pantallas. */
export const nombresProcesos = (params) => Object.fromEntries(procesosDe(params).map((q) => [q.id, q.nombre]));

/** Personas que ocupa a la vez un proceso de máquinas (todas sus máquinas con su gente). */
export const personasProceso = (q) => (q.tipo_puesto === "maquina" ? (q.puestos || 1) * (q.personas_maquina || 1) : 1);

/**
 * Los parámetros con las etapas de Configuración → Etapas (si alguna tiene
 * el tilde "Se planifica"): params.procesos = la línea y params.etapas =
 * proceso → código de etapa (más corte/canteado/mecanizado/armado según qué
 * paneles cuenta cada una, para contar paneles con canto o mecanizado por el
 * escaneo). Sin etapas con tilde devuelve los mismos params: todo como antes.
 */
export function conProcesos(params, etapas, divisiones) {
  if (!params || !etapas?.length) return params;
  const linea = etapasDePlanta(etapas, params, divisiones);
  if (!linea.some((e) => e.configurada)) return params;
  const codigos = Object.fromEntries(linea.map((e) => [e.id, e.codigo]));
  const porPaneles = { corte: "todos", canteado: "con_canto", mecanizado: "con_mecanizado", armado: "modulo" };
  for (const [id, que] of Object.entries(porPaneles)) {
    if (codigos[id] != null) continue;
    const e = linea.find((x) => x.calculo === "paneles" && x.paneles === que);
    if (e) codigos[id] = e.codigo;
  }
  return { ...params, procesos: linea.map((e) => ({ ...e, activo: true })), etapas: codigos, sin_proceso: [] };
}

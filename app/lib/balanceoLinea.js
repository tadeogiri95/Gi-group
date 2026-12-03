// app/lib/balanceoLinea.js — ⚖️ Simulador de balanceo de línea (Tadeo, 03/12).
// Producción → Balanceo. Arranca con los números de la planta (Parámetros de
// planificación y la carga de las OT abiertas) y deja probar cambios sin
// guardar nada: puestos de cada etapa, minutos por panel, horas por día y
// eficiencia.
//
// Todo va en paneles (como el archivo "Capacidad de producción 2026" y el
// cálculo "por paneles" de Planificación): cada etapa tiene los paneles que
// pasan por ella, los minutos por panel de un puesto y cuántos puestos trabajan
// a la vez (seccionadoras, canteadoras, CNC o armadores). La canteadora puede
// llevar 1 o 2 personas: con 2 tarda el % de Parámetros.
//
// Ciclo de una etapa = minutos de reloj que necesita por cada panel de la
// carga (no por cada panel que pasa por ella: Canto ve solo el 76 %), así las
// etapas se comparan entre sí. La línea va al ritmo de la más lenta (el cuello
// de botella); las demás esperan.
import { ETAPAS_PLAN, MIN_PANEL, procesoActivo } from "./planificacion";
import { panelesOt, horasOt, personalPlanta, ventanasSemana } from "./cargaPlanta";

/** Nombre del puesto de cada etapa (para los textos). */
export const PUESTO_ETAPA = {
  corte: { uno: "seccionadora", varios: "seccionadoras" },
  canteado: { uno: "canteadora", varios: "canteadoras" },
  mecanizado: { uno: "CNC", varios: "CNC" },
  armado: { uno: "armador", varios: "armadores" },
};

const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const MAX_PUESTOS = 30;

/**
 * Escenario con los números de hoy.
 * @param {{ proyectos: object[], params: object, operarios: object[], paneles?: object|null, avance?: object[], piezas?: object[], modulos?: Map<string, number>|null, nombres?: Record<string,string>|null }} p
 * @returns {{ horasDia: number, diasSemana: number, eficiencia: number, factorCanteadora: number, total: number, ots: number, sinDatos: number, etapas: object[] }}
 */
export function escenarioActual({ proyectos = [], params = {}, operarios = [], paneles = null, avance = [], piezas = [], modulos = null, nombres = null }) {
  const factor = n(params.pct_tiempo_canteadora_2, 50) / 100 || 1;
  const personasCant = params.personas_canteadora === 2 ? 2 : 1;
  const acum = Object.fromEntries(ETAPAS_PLAN.map(({ id }) => [id, { paneles: 0, minutos: 0 }]));
  let total = 0, sinDatos = 0, ots = 0;
  for (const p of proyectos) {
    const pn = panelesOt(p, params, paneles);
    const h = horasOt(p, params, { modulosEtiquetas: modulos?.get(String(p.ot)) || null, avance, piezas, paneles });
    const falta = Math.max(...ETAPAS_PLAN.map(({ id }) => h.etapas[id].pendiente));
    if (!(pn.total > 0)) { if (falta > 0) sinDatos += 1; continue; }
    if (falta <= 0) continue;
    ots += 1;
    total += pn.total * falta;
    for (const { id } of ETAPAS_PLAN) {
      const pend = h.etapas[id].pendiente;
      acum[id].paneles += (pn[id] || 0) * pend;
      // Minutos de máquina (o de puesto en Armado) que la OT pide a la etapa,
      // con la canteadora pasados a 1 persona
      const min = (id === "armado" ? h.etapas[id].gente : h.etapas[id].maquina) * 60;
      acum[id].minutos += id === "canteado" && personasCant === 2 ? min / factor : min;
    }
  }
  const pers = personalPlanta(operarios, params);
  const puestos = {
    corte: params.maquinas_corte || 1,
    canteado: 1,
    mecanizado: params.maquinas_cnc || 1,
    armado: Math.max(1, Math.min((params.max_armadores_ot || 1) * (params.ots_armado_paralelo || 1), pers.armadores || 1)),
  };
  const etapas = ETAPAS_PLAN.map(({ id, nombre }) => {
    const deParametros = n(params[MIN_PANEL[id]]);
    const derivado = acum[id].paneles > 0 ? acum[id].minutos / acum[id].paneles : 0;
    return {
      id,
      nombre: nombres?.[id] || nombre,
      activo: procesoActivo(params, id),
      paneles: acum[id].paneles,
      minPanel: redondear(deParametros > 0 ? deParametros : derivado, 2),
      origenTiempo: deParametros > 0 ? "parametros" : derivado > 0 ? "calculado" : "falta",
      puestos: puestos[id],
      personasPorPuesto: id === "canteado" ? personasCant : 1,
    };
  });
  const { horasDia, diasSemana } = jornadaPlanta(operarios);
  // Qué parte de los paneles pasa por cada etapa: la de la carga o, sin carga, la mezcla de Parámetros
  const pct = (v, d) => Math.max(0, Math.min(100, n(v, d))) / 100;
  const mezcla = total > 0 ? Object.fromEntries(etapas.map((e) => [e.id, e.paneles / total]))
    : { corte: 1, canteado: pct(params.pct_paneles_canto, 76), mecanizado: pct(params.pct_paneles_mecanizado, 67), armado: pct(params.pct_paneles_armado, 67) };
  return { horasDia, diasSemana, eficiencia: n(params.eficiencia, 100) || 100, factorCanteadora: factor, total, ots, sinDatos, mezcla, etapas };
}

const redondear = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** Horas de un día normal (lo que está abierta la planta) y días por semana, de la grilla de horarios. Sin grilla, 9 h × 5 días. */
export function jornadaPlanta(operarios) {
  const dias = ventanasSemana(operarios).filter(Boolean);
  if (!dias.length) return { horasDia: 9, diasSemana: 5 };
  const horas = dias.reduce((s, d) => s + (d.fin - d.ini), 0) / dias.length / 60;
  return { horasDia: redondear(horas, 1), diasSemana: dias.length };
}

/**
 * Resultado de un escenario.
 * @returns {{ etapas: object[], cuello: object|null, ritmoDia: number, diasCarga: number, semanasCarga: number, balance: number, personas: number, takt: number|null }}
 *   ritmoDia: paneles de la carga por día al ritmo del cuello
 *   balance: qué parte del tiempo de la gente trabaja (0 a 1; 1 = línea balanceada)
 *   takt: minutos por panel que hacen falta para llegar a la meta (paneles por día)
 */
export function simularBalanceo(esc, { metaDia = null } = {}) {
  const ef = Math.max(0.01, n(esc.eficiencia, 100) / 100);
  const horasDia = Math.max(0, n(esc.horasDia));
  const total = Math.max(0, n(esc.total));
  const activas = (esc.etapas || []).filter((e) => e.activo !== false && n(e.paneles) > 0 && n(e.puestos) > 0);
  const etapas = activas.map((e) => {
    const personasPorPuesto = e.id === "canteado" && n(e.personasPorPuesto) === 2 ? 2 : 1;
    const minEfectivo = n(e.minPanel) * (personasPorPuesto === 2 ? n(esc.factorCanteadora, 1) : 1);
    const fraccion = total > 0 ? n(e.paneles) / total : 0;
    const ciclo = (minEfectivo * fraccion) / n(e.puestos) / ef;
    const horas = (n(e.paneles) * minEfectivo) / 60 / ef / n(e.puestos);
    return {
      ...e, personasPorPuesto, minEfectivo, fraccion, ciclo, horas,
      personas: n(e.puestos) * personasPorPuesto,
      ritmoDia: ciclo > 0 ? (horasDia * 60) / ciclo : Infinity,
      dias: horasDia > 0 ? horas / horasDia : Infinity,
    };
  });
  const cuello = etapas.reduce((a, b) => (!a || b.ciclo > a.ciclo ? b : a), null);
  const cicloLinea = cuello?.ciclo || 0;
  const personas = etapas.reduce((s, e) => s + e.personas, 0);
  for (const e of etapas) {
    e.uso = cicloLinea > 0 ? e.ciclo / cicloLinea : 0;
    // Horas que los puestos de la etapa esperan mientras el cuello termina la carga
    e.espera = Math.max(0, (cuello?.horas || 0) - e.horas) * n(e.puestos);
    e.esCuello = e.id === cuello?.id && cicloLinea > 0;
  }
  const ritmoDia = cicloLinea > 0 ? (horasDia * 60) / cicloLinea : 0;
  const diasCarga = ritmoDia > 0 ? total / ritmoDia : 0;
  const balance = personas > 0 ? etapas.reduce((s, e) => s + e.uso * e.personas, 0) / personas : 0;
  const takt = n(metaDia) > 0 && horasDia > 0 ? (horasDia * 60) / n(metaDia) : null;
  for (const e of etapas) {
    e.llega = takt == null ? null : e.ciclo <= takt + 1e-9;
    // Puestos que harían falta para llegar a la meta
    e.puestosMeta = takt == null || e.ciclo <= 0 ? null
      : Math.ceil(((e.minEfectivo * e.fraccion) / ef / takt) - 1e-9);
  }
  return {
    etapas, cuello: cicloLinea > 0 ? cuello : null, ritmoDia, diasCarga,
    semanasCarga: n(esc.diasSemana) > 0 ? diasCarga / n(esc.diasSemana) : 0,
    balance, personas, takt,
  };
}

/** El escenario con un cambio en una etapa. */
export function cambiarEtapa(esc, id, cambios) {
  return { ...esc, etapas: esc.etapas.map((e) => (e.id === id ? { ...e, ...cambios } : e)) };
}

/** Un puesto más (o una persona más en la canteadora, si tiene una sola). */
function sumarPuesto(esc, e) {
  if (e.id === "canteado" && n(e.personasPorPuesto) !== 2) return { esc: cambiarEtapa(esc, e.id, { personasPorPuesto: 2 }), texto: "una 2ª persona en la canteadora" };
  const p = PUESTO_ETAPA[e.id] || { uno: "puesto", varios: "puestos" };
  return { esc: cambiarEtapa(esc, e.id, { puestos: Math.min(MAX_PUESTOS, n(e.puestos) + 1) }), texto: e.id === "armado" ? "1 armador más" : `${e.id === "mecanizado" ? "un" : "una"} ${p.uno} más` };
}

/** Un puesto menos (o la canteadora con 1 persona); null si no se puede sacar. */
function sacarPuesto(esc, e) {
  if (e.id === "canteado" && n(e.personasPorPuesto) === 2) return cambiarEtapa(esc, e.id, { personasPorPuesto: 1 });
  if (n(e.puestos) <= 1) return null;
  return cambiarEtapa(esc, e.id, { puestos: n(e.puestos) - 1 });
}

/**
 * Qué conviene probar: sumar un puesto en el cuello y, si se puede, de qué
 * etapa sacar a la persona sin que la línea pierda (la que más espera).
 * @returns {{ etapa: string, texto: string, ritmoAntes: number, ritmoDespues: number, de: object|null }|null}
 */
export function sugerencia(esc, opts = {}) {
  const r = simularBalanceo(esc, opts);
  if (!r.cuello) return null;
  const { esc: conMas, texto } = sumarPuesto(esc, r.cuello);
  const despues = simularBalanceo(conMas, opts);
  if (despues.ritmoDia <= r.ritmoDia + 1e-9) return null;
  // De dónde sacar a esa persona: la etapa que más espera y con la que la línea sigue mejor que hoy
  let de = null;
  for (const e of r.etapas.filter((x) => !x.esCuello).sort((a, b) => a.uso - b.uso)) {
    // Solo los armadores (o la 2ª persona de la canteadora) pasan a otra etapa
    if (e.id !== "armado" && !(e.id === "canteado" && e.personasPorPuesto === 2)) continue;
    const sin = sacarPuesto(conMas, e);
    if (!sin) continue;
    const s = simularBalanceo(sin, opts);
    if (s.ritmoDia > r.ritmoDia + 1e-9) { de = { id: e.id, nombre: e.nombre, ritmo: s.ritmoDia }; break; }
  }
  return { etapa: r.cuello.id, nombre: r.cuello.nombre, texto, ritmoAntes: r.ritmoDia, ritmoDespues: despues.ritmoDia, de };
}

/** Lo que se puede tocar del escenario, limpio (para recordarlo en el navegador). */
export function limpiarEscenario(guardado, base) {
  if (!guardado || typeof guardado !== "object" || !Array.isArray(guardado.etapas)) return base;
  const lim = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
  const limpio = {
    ...base,
    horasDia: lim(guardado.horasDia, 1, 24, base.horasDia),
    diasSemana: lim(guardado.diasSemana, 1, 7, base.diasSemana),
    eficiencia: lim(guardado.eficiencia, 1, 100, base.eficiencia),
    etapas: base.etapas.map((e) => {
      const g = guardado.etapas.find((x) => x?.id === e.id) || {};
      return {
        ...e,
        minPanel: lim(g.minPanel, 0, 600, e.minPanel),
        puestos: Math.round(lim(g.puestos, 1, MAX_PUESTOS, e.puestos)),
        personasPorPuesto: e.id === "canteado" ? (Number(g.personasPorPuesto) === 2 ? 2 : Number(g.personasPorPuesto) === 1 ? 1 : e.personasPorPuesto) : 1,
      };
    }),
  };
  return guardado.totalManual ? conTotal(limpio, lim(guardado.total, 0, 1e7, base.total)) : limpio;
}

/** Con otra cantidad de paneles: cada etapa en la misma proporción. */
export function conTotal(esc, total) {
  const t = Math.max(0, n(total));
  return { ...esc, total: t, totalManual: true, etapas: esc.etapas.map((e) => ({ ...e, paneles: t * n(esc.mezcla?.[e.id], e.id === "corte" ? 1 : 0) })) };
}

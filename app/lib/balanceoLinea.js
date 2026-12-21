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
import { MIN_PANEL } from "./planificacion";
import { panelesOt, horasOt, personalPlanta, ventanasSemana, conPersonalDisponible, personasEtapaGente, cargaDeHoras } from "./cargaPlanta";
import { procesosDe, aceleraConDos, aplicaATipo } from "./etapasProduccion";

/** Nombre del puesto de cada etapa de siempre (para los textos). */
export const PUESTO_ETAPA = {
  corte: { uno: "seccionadora", varios: "seccionadoras" },
  canteado: { uno: "canteadora", varios: "canteadoras" },
  mecanizado: { uno: "CNC", varios: "CNC" },
  armado: { uno: "armador", varios: "armadores" },
};

/** Etapas configuradas (09/12): qué paneles de la OT pasan por cada una. */
const DE_PANELES = { todos: "corte", con_canto: "canteado", con_mecanizado: "mecanizado", modulo: "armado" };

/** Nombre del puesto de una etapa del escenario: las de siempre o "máquina"/"persona". */
export function puestoDe(e) {
  if (e?.legacy !== false && PUESTO_ETAPA[e?.id]) return PUESTO_ETAPA[e.id];
  return e?.tipo === "gente" ? { uno: "persona", varios: "personas" } : { uno: "máquina", varios: "máquinas" };
}

const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const MAX_PUESTOS = 30;

/**
 * Escenario con los números de hoy. Las etapas son las de la línea
 * (Configuración → Etapas con "Se planifica") o, sin ninguna, las 4 de siempre.
 * @param {{ proyectos: object[], params: object, operarios: object[], paneles?: object|null, avance?: object[], piezas?: object[], modulos?: Map<string, number>|null, nombres?: Record<string,string>|null }} p
 * @returns {{ horasDia: number, diasSemana: number, eficiencia: number, factorCanteadora: number, total: number, ots: number, sinDatos: number, etapas: object[] }}
 */
export function escenarioActual({ proyectos = [], params: paramsCfg = {}, operarios = [], paneles = null, avance = [], piezas = [], modulos = null, nombres = null }) {
  // Tadeo, 10/12: las máquinas que alcanzan a manejar los operarios de cada puesto
  // Tadeo, 13/12: la 2ª persona en la canteadora solo si con ella la carga termina antes
  const base = conPersonalDisponible(paramsCfg, operarios, false) || {};
  const opciones = (p) => ({ modulosEtiquetas: modulos?.get(String(p.ot)) || null, avance, piezas, paneles });
  const carga = operarios?.length ? cargaDeHoras(proyectos.map((p) => horasOt(p, base, opciones(p)))) : null;
  const params = conPersonalDisponible(paramsCfg, operarios, carga) || {};
  const factor = n(params.pct_tiempo_canteadora_2, 50) / 100 || 1;
  const procesos = procesosDe(params);
  // Máquinas que una 2ª persona acelera: la canteadora de siempre o la etapa con "Con 2 personas tarda" (13/12)
  const dosPersonas = (q) => (Boolean(q.legacy) && q.id === "canteado") || aceleraConDos(q);
  const factorDe = (q) => (q.legacy ? factor : aceleraConDos(q) ? q.pct_dos_personas / 100 : 1);
  // Qué paneles pasan por cada etapa: las de siempre los suyos; las configuradas, los que elige la etapa
  const clavePaneles = (q) => (q.legacy ? q.id : DE_PANELES[q.paneles] || "corte");
  const acum = Object.fromEntries(procesos.map(({ id }) => [id, { paneles: 0, minutos: 0 }]));
  let total = 0, sinDatos = 0, ots = 0;
  for (const p of proyectos) {
    const pn = panelesOt(p, params, paneles);
    const h = horasOt(p, params, { modulosEtiquetas: modulos?.get(String(p.ot)) || null, avance, piezas, paneles });
    const falta = Math.max(0, ...procesos.map(({ id }) => h.etapas[id]?.pendiente || 0));
    if (!(pn.total > 0)) { if (falta > 0) sinDatos += 1; continue; }
    if (falta <= 0) continue;
    ots += 1;
    total += pn.total * falta;
    for (const q of procesos) {
      const he = h.etapas[q.id];
      if (!he) continue;
      // Puertas (21/12): cada puerta con su marco es un panel; una etapa de otro tipo de OT no suma
      const pq = !aplicaATipo(q, h.tipo) ? 0 : q.paneles === "puertas" && !q.legacy ? h.gabinetes || 0 : pn[clavePaneles(q)] || 0;
      acum[q.id].paneles += pq * he.pendiente;
      // Minutos de máquina (o de puesto en las etapas de gente) que la OT pide a la etapa,
      // con la canteadora pasados a 1 persona
      const min = (q.tipo_puesto === "gente" ? he.gente : he.maquina) * 60;
      acum[q.id].minutos += dosPersonas(q) && q.personas_maquina === 2 ? min / factorDe(q) : min;
    }
  }
  const pers = personalPlanta(operarios, params);
  // Los armadores (las personas que no están en máquinas) van a Armado o a la primera etapa de gente
  const deGente = procesos.filter((q) => q.tipo_puesto === "gente");
  const armado = deGente.find((q) => q.id === "armado") || deGente[0];
  const idDe = (q) => (q === armado ? pers.idArmado : q.id);
  // Tadeo, 11/12: solo la gente que hay. Con puestos cargados, cada etapa con
  // los suyos (Armado también con los sin puesto); una etapa sin nadie queda
  // en 0 (no se inventa gente). Sin puestos cargados, todos hacen de todo.
  // Tadeo, 13/12: una etapa de gente sin nadie con ese puesto la hacen los
  // sin puesto fijo (los mismos que arman, no se cuentan dos veces); sin
  // ellos, queda en 0 y el aviso
  const deSinPuesto = (q) => (pers.categorizados && q.tipo_puesto === "gente" && q !== armado && !(pers.porPuesto[q.id] > 0) ? pers.sinPuesto : 0);
  const hayEn = (q) => (q === armado ? pers.armadores : pers.porPuesto[q.id] || deSinPuesto(q));
  const sinGente = (q) => pers.categorizados && q.activo !== false && !hayEn(q);
  const puestosDe = (q) => {
    if (sinGente(q)) return 0;
    if (q.tipo_puesto === "maquina") return q.puestos || 1;
    const tope = (q.max_por_ot || 1) * (q.ot_a_la_vez || 1);
    const hay = pers.categorizados ? hayEn(q) : personasEtapaGente(pers, idDe(q));
    return Math.max(1, Math.min(tope, hay || 1));
  };
  const gente = gentePorEtapa(operarios, pers, procesos, pers.idArmado);
  const etapas = procesos.map((q) => {
    const deParametros = q.legacy ? n(params[MIN_PANEL[q.id]]) : q.calculo === "paneles" ? n(q.min_unidad) : 0;
    const derivado = acum[q.id].paneles > 0 ? acum[q.id].minutos / acum[q.id].paneles : 0;
    return {
      id: q.id,
      nombre: nombres?.[q.id] || q.nombre,
      activo: q.activo !== false,
      legacy: Boolean(q.legacy),
      tipo: q.tipo_puesto === "gente" ? "gente" : "maquina",
      clavePaneles: clavePaneles(q),
      dosPersonas: dosPersonas(q),
      factorDos: dosPersonas(q) ? factorDe(q) : 1,
      paneles: acum[q.id].paneles,
      minPanel: redondear(deParametros > 0 ? deParametros : derivado, 2),
      origenTiempo: deParametros > 0 ? "parametros" : derivado > 0 ? "calculado" : "falta",
      puestos: puestosDe(q),
      personasPorPuesto: q.tipo_puesto === "maquina" ? q.personas_maquina || 1 : 1,
      sinGente: sinGente(q),
      // Personas sin puesto que hacen esta etapa además de armar (13/12)
      deSinPuesto: deSinPuesto(q),
      gente: gente[q.id] || null,
    };
  });
  const { horasDia, diasSemana } = jornadaPlanta(operarios);
  // Qué parte de los paneles pasa por cada etapa: la de la carga o, sin carga, la mezcla de Parámetros
  const pct = (v, d) => Math.max(0, Math.min(100, n(v, d))) / 100;
  const deParams = { corte: 1, canteado: pct(params.pct_paneles_canto, 76), mecanizado: pct(params.pct_paneles_mecanizado, 67), armado: pct(params.pct_paneles_armado, 67) };
  const mezcla = Object.fromEntries(etapas.map((e) => [e.id, total > 0 ? e.paneles / total : deParams[e.clavePaneles] ?? 1]));
  // Personas de la línea (11/12): la cuenta de cuántas usa cada escenario
  return { horasDia, diasSemana, eficiencia: n(params.eficiencia, 100) || 100, factorCanteadora: factor, total, ots, sinDatos, mezcla, etapas, personasHay: (operarios || []).length };
}

const redondear = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * Quiénes hay en cada etapa (Tadeo, 11/12), con los puestos cargados:
 * { total, instaladores, vienen: { [etapa de su 1° puesto]: n }, van: { [etapa a la que pasó]: n }, pasan: { [etapa]: n } }.
 * total: los que trabajan en la etapa (los que se fueron a otra ya no cuentan acá).
 * pasan: cuántos de esta etapa tienen la otra como puesto 1°, 2° o 3° (los
 * sin puesto, cualquiera): solo ellos pueden pasar a otra etapa.
 */
export function gentePorEtapa(operarios, pers, procesos, idArmado) {
  if (!pers?.categorizados) return {};
  const ids = procesos.map((q) => q.id);
  const out = Object.fromEntries(ids.map((id) => [id, { total: 0, instaladores: 0, vienen: {}, van: {}, pasan: {} }]));
  for (const e of operarios || []) {
    const asignado = pers.puestoDe?.get(e);
    const id = asignado == null ? idArmado : asignado;
    const g = out[id];
    if (!g) continue;
    g.total += 1;
    if (e.es_instalador) g.instaladores += 1;
    if (asignado != null && e.puesto_planta && e.puesto_planta !== id) {
      g.vienen[e.puesto_planta] = (g.vienen[e.puesto_planta] || 0) + 1;
      // Y en su etapa, que se fue (11/12: que se vea que se descontó de ahí)
      const origen = out[e.puesto_planta];
      if (origen) origen.van[id] = (origen.van[id] || 0) + 1;
    }
    const puede = asignado == null ? ids : [e.puesto_planta, e.puesto_planta_2, e.puesto_planta_3];
    for (const d of new Set(puede)) if (d && d !== id && ids.includes(d)) g.pasan[d] = (g.pasan[d] || 0) + 1;
  }
  return out;
}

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
    // La canteadora de siempre con 2 personas tarda el % de Parámetros; en las
    // etapas configuradas los minutos ya son de la máquina con toda su gente
    const dos = esCanteadora(e);
    const personasPorPuesto = personasDe(e);
    const minEfectivo = n(e.minPanel) * (dos && personasPorPuesto === 2 ? n(e.factorDos ?? esc.factorCanteadora, 1) : 1);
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
  // Etapas con trabajo y sin nadie (11/12): la línea no puede terminar esos paneles
  const sinGente = (esc.etapas || []).filter((e) => e.activo !== false && n(e.paneles) > 0 && !(n(e.puestos) > 0));
  const gente = cuentaPersonas(esc);
  return {
    etapas, cuello: cicloLinea > 0 ? cuello : null, ritmoDia, diasCarga,
    semanasCarga: n(esc.diasSemana) > 0 ? diasCarga / n(esc.diasSemana) : 0,
    balance, personas, takt, sinGente, gente,
  };
}

/** Personas por máquina (1 a 10; la canteadora de siempre, 1 o 2). Las etapas de gente: 1 por puesto. */
export function personasDe(e) {
  if (e?.tipo === "gente" || (!e?.tipo && e?.id === "armado")) return 1;
  const v = Math.round(n(e?.personasPorPuesto, 1));
  return esCanteadora(e) ? (v === 2 ? 2 : 1) : Math.min(MAX_PERSONAS_MAQUINA, Math.max(1, v));
}
const MAX_PERSONAS_MAQUINA = 10;

/** Personas que ocupa una etapa en el escenario: puestos × personas por puesto. */
export const ocupaEtapa = (e) => (e?.activo === false ? 0 : Math.max(0, n(e?.puestos)) * personasDe(e));

/**
 * Cuenta de personas del escenario (Tadeo, 11/12): las que hay en la línea,
 * las que usa y la diferencia (faltan > 0: el escenario usa gente que no hay).
 */
export function cuentaPersonas(esc) {
  // Los sin puesto que hacen una etapa de gente sin nadie ya cuentan en Armado (13/12)
  const usa = (esc?.etapas || []).reduce((t, e) => t + Math.max(0, ocupaEtapa(e) - Math.min(ocupaEtapa(e), n(e.deSinPuesto))), 0);
  const hay = Number.isFinite(Number(esc?.personasHay)) ? Number(esc.personasHay) : null;
  return { hay, usa, faltan: hay == null ? 0 : Math.max(0, usa - hay), sobran: hay == null ? 0 : Math.max(0, hay - usa) };
}

/**
 * Texto de la gente de una etapa: "Ocupa 2 · tiene 2 hoy · 1 vino de Canto (sobraba ahí)".
 * ocupa: las que usa en el escenario (por defecto, el total que tiene).
 */
export function textoGente(g, nombreDe = (id) => id, ocupa = null) {
  if (!g) return "";
  const usa = ocupa == null ? g.total : ocupa;
  const partes = [`Ocupa ${usa} ${usa === 1 ? "persona" : "personas"}`];
  partes.push(g.total ? `${g.total === 1 ? "tiene 1" : `tiene ${g.total}`} hoy` : "hoy nadie tiene este puesto");
  if (g.instaladores) partes.push(g.instaladores === 1 ? "1 es instalador" : `${g.instaladores} son instaladores`);
  for (const [id, k] of Object.entries(g.vienen || {})) partes.push(`${k} ${k === 1 ? "vino" : "vinieron"} de ${nombreDe(id)} (sobraba ahí)`);
  for (const [id, k] of Object.entries(g.van || {})) partes.push(`${k} ${k === 1 ? "pasó" : "pasaron"} a ${nombreDe(id)} (sobraba acá)`);
  return `${partes.join(" · ")}.`;
}

/** El escenario con un cambio en una etapa. */
export function cambiarEtapa(esc, id, cambios) {
  return { ...esc, etapas: esc.etapas.map((e) => (e.id === id ? { ...e, ...cambios } : e)) };
}

/** La canteadora de las 4 de siempre (la única que pasa de 1 a 2 personas). Escenarios viejos sin legacy: por el id. */
const esCanteadora = (e) => (e.dosPersonas ?? (e.legacy !== false && e.id === "canteado")) === true;
/** Etapa de gente (Armado o una configurada de gente): su gente puede pasar a otra etapa. */
const esDeGente = (e) => e.tipo === "gente" || (!e.tipo && e.id === "armado");

/** Un puesto más (o una persona más en la canteadora, si tiene una sola). */
function sumarPuesto(esc, e) {
  if (esCanteadora(e) && n(e.personasPorPuesto) !== 2) return { esc: cambiarEtapa(esc, e.id, { personasPorPuesto: 2 }), texto: "una 2ª persona en la canteadora" };
  const p = puestoDe(e);
  const texto = e.id === "armado" && e.legacy !== false ? "1 armador más"
    : esDeGente(e) ? "1 persona más"
    : `${["mecanizado"].includes(e.id) && e.legacy !== false ? "un" : "una"} ${p.uno} más`;
  return { esc: cambiarEtapa(esc, e.id, { puestos: Math.min(MAX_PUESTOS, n(e.puestos) + 1) }), texto };
}

/** Un puesto menos (o la canteadora con 1 persona); null si no se puede sacar. */
function sacarPuesto(esc, e) {
  if (esCanteadora(e) && n(e.personasPorPuesto) === 2) return cambiarEtapa(esc, e.id, { personasPorPuesto: 1 });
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
  // De dónde sale esa persona (11/12): primero alguien que sobra en otra
  // etapa y puede hacer el cuello; si no, la etapa que más espera y con la
  // que la línea sigue mejor que hoy
  let de = null;
  for (const e of esc.etapas || []) {
    if (e.id === r.cuello.id || !e.gente) continue;
    const libres = e.gente.total - ocupaEtapa(e);
    if (libres > 0 && e.gente.pasan?.[r.cuello.id] > 0) { de = { id: e.id, nombre: e.nombre, ritmo: despues.ritmoDia, libre: true }; break; }
  }
  for (const e of de ? [] : r.etapas.filter((x) => !x.esCuello).sort((a, b) => a.uso - b.uso)) {
    // Solo la gente de Armado (o de otra etapa de gente, o la 2ª persona de la canteadora) pasa a otra etapa
    if (!esDeGente(e) && !(esCanteadora(e) && e.personasPorPuesto === 2)) continue;
    // Y solo si alguien de ahí puede hacer la otra etapa (su 1°, 2° o 3° puesto, o sin puesto; 11/12)
    if (e.gente && !(e.gente.pasan?.[r.cuello.id] > 0)) continue;
    const sin = sacarPuesto(conMas, e);
    if (!sin) continue;
    const s = simularBalanceo(sin, opts);
    if (s.ritmoDia > r.ritmoDia + 1e-9) { de = { id: e.id, nombre: e.nombre, ritmo: s.ritmoDia }; break; }
  }
  // Sin nadie que pueda pasar: ¿hay gente sin ocupar en la línea o falta una persona?
  const mas = ocupaEtapa(conMas.etapas.find((e) => e.id === r.cuello.id)) - ocupaEtapa(r.cuello);
  const faltaGente = !de && r.gente.hay != null && r.gente.sobran < mas;
  return { etapa: r.cuello.id, nombre: r.cuello.nombre, texto, ritmoAntes: r.ritmoDia, ritmoDespues: despues.ritmoDia, de, faltaGente, libresLinea: r.gente.sobran };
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
        puestos: Math.round(lim(g.puestos, 0, MAX_PUESTOS, e.puestos)),
        // Personas por máquina en cualquier etapa de máquinas (11/12)
        personasPorPuesto: Number.isFinite(Number(g.personasPorPuesto)) ? personasDe({ ...e, personasPorPuesto: g.personasPorPuesto }) : e.personasPorPuesto,
      };
    }),
  };
  return guardado.totalManual ? conTotal(limpio, lim(guardado.total, 0, 1e7, base.total)) : limpio;
}

/** Con otra cantidad de paneles: cada etapa en la misma proporción. */
export function conTotal(esc, total) {
  const t = Math.max(0, n(total));
  const primera = esc.etapas[0]?.id;
  return { ...esc, total: t, totalManual: true, etapas: esc.etapas.map((e) => ({ ...e, paneles: t * n(esc.mezcla?.[e.id], e.id === primera ? 1 : 0) })) };
}

/**
 * Lunes a viernes de la semana de `hoy` (AAAA-MM-DD).
 */
export function diasHabilesSemana(hoy) {
  const t = Date.parse(`${hoy}T00:00:00Z`);
  const dow = new Date(t).getUTCDay();
  const lunes = t - ((dow + 6) % 7) * 86400000;
  return [0, 1, 2, 3, 4].map((i) => new Date(lunes + i * 86400000).toISOString().slice(0, 10));
}

/**
 * Vacaciones y ausencias aprobadas de esta semana en el Balanceo (Tadeo,
 * 12/12). El simulador cuenta personas enteras: el que falta la mayor parte
 * de la semana (3 de 5 días hábiles o más) no se cuenta; el que falta menos
 * sigue contando y se avisa.
 * @param {object[]} operarios
 * @param {Map<string, Set<string>>} ausencias  de ausenciasDe (capacidadReal.js)
 * @param {string} hoy
 * @returns {{ quedan: object[], fuera: {nombre:string, dias:number}[], parcial: {nombre:string, dias:number}[], dias: string[] }}
 */
export function sinLosQueFaltan(operarios = [], ausencias = new Map(), hoy) {
  const dias = diasHabilesSemana(hoy);
  const quedan = [], fuera = [], parcial = [];
  for (const e of operarios || []) {
    const suyos = ausencias?.get(e.id);
    const n = suyos ? dias.filter((f) => suyos.has(f)).length : 0;
    if (n >= 3) fuera.push({ nombre: e.nombre || "Un operario", dias: n });
    else {
      quedan.push(e);
      if (n > 0) parcial.push({ nombre: e.nombre || "Un operario", dias: n });
    }
  }
  return { quedan, fuera, parcial, dias };
}

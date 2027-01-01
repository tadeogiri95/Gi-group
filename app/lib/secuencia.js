// app/lib/secuencia.js — Un solo cálculo para la planificación y el Gantt de
// OT (Tadeo, 29/10: "usa un solo cálculo"). Lo usan el plan de 📊 Carga
// (planHorizonte) y el Gantt de Proyectos (procesosPlan), así las fechas que
// se ven al planificar son las mismas que ve la planta.
//
// Reglas (Tadeo, 27/10):
//  - en cada OT un proceso arranca cuando termina el anterior
//    (Corte → Canteado → Mecanizado → Armado); desde el 28/12, si la etapa
//    tiene "lote de paneles", arranca cuando la anterior hizo ese lote y no
//    termina antes que ella;
//  - por cada máquina pasa una sola OT a la vez, en el orden de prioridad;
//  - Armado va de a una OT por vez, con los armadores libres hasta el máximo por OT (crearArmado, 05/11);
//    desde el 24/11, hasta "OT a la vez en Armado" si sobran armadores;
//  - cada día tiene las horas de la grilla de horarios del personal operativo
//    (del primero que entra al último que sale); los días de horas extra
//    rinden como el día más largo de la semana.
// Las horas son de reloj: el plan guarda horas de gente y cada máquina las
// divide entre sus personas o máquinas (duracion).

/** Sin grilla de horarios cargada: 8 horas de lunes a viernes. Índice = día de la semana (0 = domingo). */
export const HORAS_SEMANA_POR_DEFECTO = [0, 8, 8, 8, 8, 8, 0];
const DIA_MS = 86400000;
const sumarDias = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const diaSemana = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

import { procesosDe, factorDosPersonas } from "./etapasProduccion";
import { FECHAS_NACIONALES } from "./feriadosNacionales";

export const MAQUINAS_PLAN = ["corte", "canteado", "mecanizado"];
export const ETAPAS_SECUENCIA = [...MAQUINAS_PLAN, "armado"];

const horasDeSemana = (horasSemana) => ((horasSemana || []).some((h) => h > 0) ? horasSemana : HORAS_SEMANA_POR_DEFECTO);

/**
 * Si en un día se trabaja (Tadeo, 01/11): tiene horas en la grilla de
 * horarios, o es un día de horas extra del plan. Los demás quedan vacíos en
 * el Gantt y la barra sigue el próximo día de trabajo.
 */
export function diaLaborable(horasSemana, extras = null, feriados = null) {
  const hs = horasDeSemana(horasSemana);
  return (fecha) => !!extras?.has(fecha) || (hs[diaSemana(fecha)] > 0 && !feriados?.has(fecha));
}

/** Los feriados nacionales (feriadosNacionales.js, auditoría 01/01/2027) más
 *  los cargados en ⚙ Parámetros (Tadeo, 01/11), como Set de "AAAA-MM-DD". */
export const feriadosDe = (params) => new Set([...FECHAS_NACIONALES, ...(params?.feriados || []).map((f) => f.fecha)]);

/**
 * Calendario de trabajo desde `base` con las horas de cada día de la semana.
 * t = horas de trabajo desde el comienzo de `base`. `extras` = días de horas
 * extra (un sábado o domingo sin nadie puesto), con las horas del día más largo.
 * `feriados`: días que no se trabajan aunque la grilla tenga horas (salvo que
 * el plan les ponga horas extra).
 */
export function calendario(base, horasSemana, extras = null, feriados = null) {
  const hs = horasDeSemana(horasSemana);
  const largo = Math.max(...hs);
  const horasDe = (f) => (feriados?.has(f) ? (extras?.has(f) ? largo : 0) : hs[diaSemana(f)] > 0 ? hs[diaSemana(f)] : extras?.has(f) ? largo : 0);
  const dias = []; // { fecha, horas, desde (t al empezar el día) }
  const siguiente = (desde) => {
    let f = desde;
    while (!(horasDe(f) > 0)) f = sumarDias(f, 1);
    return f;
  };
  const f0 = siguiente(base);
  dias.push({ fecha: f0, horas: horasDe(f0), desde: 0 });
  const dia = (i) => {
    while (dias.length <= i) {
      const u = dias[dias.length - 1];
      const f = siguiente(sumarDias(u.fecha, 1));
      dias.push({ fecha: f, horas: horasDe(f), desde: u.desde + u.horas });
    }
    return dias[i];
  };
  /** t al empezar el primer día de trabajo en o después de la fecha. */
  const inicio = (fecha) => {
    let i = 0;
    while (dia(i).fecha < fecha) i++;
    return dia(i).desde;
  };
  /** { fecha, frac } del momento t; si termina justo al final de un día, queda en ese día. */
  const punto = (t, esFin) => {
    let i = 0;
    while (t > dia(i).desde + dia(i).horas - 1e-9 && !(esFin && t <= dia(i).desde + dia(i).horas + 1e-9)) i++;
    const d = dia(i);
    return { fecha: d.fecha, frac: Math.min(1, Math.max(0, (t - d.desde) / d.horas)) };
  };
  /** Cuántas horas del tramo [t0, t1) caen en cada día: [{ fecha, horas }]. */
  const reparto = (t0, t1) => {
    const out = [];
    for (let i = 0; dia(i).desde < t1 - 1e-9; i++) {
      const d = dia(i);
      const h = Math.min(t1, d.desde + d.horas) - Math.max(t0, d.desde);
      if (h > 1e-9) out.push({ fecha: d.fecha, horas: h });
    }
    return out;
  };
  /** El día de trabajo en que cae el momento t: { fecha, horas, desde }. */
  const diaEn = (t) => {
    let i = 0;
    while (t > dia(i).desde + dia(i).horas - 1e-9) i++;
    return dia(i);
  };
  return { inicio, punto, reparto, diaEn };
}

/**
 * Horas de reloj que el proceso ocupa su línea (el plan guarda horas de
 * gente): se reparten entre sus máquinas y la gente de cada una (la
 * canteadora con 2 personas, 2 CNC…). La gente (Armado) va aparte.
 */
export function duracion(etapa, horas, params) {
  const q = procesosDe(params).find((x) => x.id === etapa);
  if (!q || q.tipo_puesto !== "maquina") return horas;
  return horas / ((q.puestos || 1) * (q.personas_maquina || 1));
}

/**
 * Armado (Tadeo, 05/11: "que armado vaya de a una OT"; 24/11: "2 OT a la vez
 * si sobran armadores"). Cada OT, en el orden del plan, arranca cuando está
 * lista (terminó su Mecanizado y llegó su día del plan), no antes que la OT
 * anterior de Armado, y toma los armadores libres hasta "máximo de armadores
 * por OT" (maxPorOt): con k armadores, G horas de gente tardan G / k. Se
 * arman hasta `paralelo` OT a la vez, y una OT más solo arranca si quedó al
 * menos un armador libre (con paralelo = 1, de a una OT como el 05/11). Los
 * operarios de una máquina que ya no tiene más trabajo pasan a Armado
 * (ayudantes[máquina], desde que se libera).
 */
function crearArmado({ armadores, maxPorOt, ayudantes, paralelo = 1, ausentes = null, cal = null }) {
  const activas = []; // { t0, t1, k } de las OT que se están armando
  let ultimoInicio = 0;
  // Armadores de vacaciones o ausentes ese día (Tadeo, 10/12): no suman
  const conAusentes = Boolean(ausentes?.size && cal);
  const fuera = (t) => (conAusentes ? ausentes.get(cal.diaEn(t).fecha) || 0 : 0);
  const deMaquinas = (t) => ayudantes.reduce((s, a) => s + (a.desde <= t + 1e-9 ? a.n : 0), 0);
  const pool = (t) => Math.max(0, armadores - fuera(t)) + deMaquinas(t);
  // Con ausentes, cada día la OT avanza con los que hay (hasta los k que tomó)
  const terminar = (t0, G, k, piezas) => {
    let t = t0, falta = G;
    for (let i = 0; i < 5000 && falta > 1e-9; i++) {
      const d = cal.diaEn(t);
      const fin = d.desde + d.horas;
      const otras = activas.filter((a) => a.t0 <= t + 1e-9 && a.t1 > t + 1e-9).reduce((s, a) => s + a.k, 0);
      const ritmo = Math.min(k, Math.max(0, pool(t) - otras));
      if (ritmo > 1e-9) {
        if ((fin - t) * ritmo >= falta - 1e-9) {
          piezas.push({ t0: t, t1: t + falta / ritmo, ritmo });
          return t + falta / ritmo;
        }
        piezas.push({ t0: t, t1: fin, ritmo });
        falta -= (fin - t) * ritmo;
      }
      t = fin;
    }
    return t;
  };
  const ocupadas = (t) => activas.filter((a) => a.t1 > t + 1e-9);
  const libres = (t) => pool(t) - ocupadas(t).reduce((s, a) => s + a.k, 0);
  // finMin(k, t0, t1): lo más temprano que puede terminar (arranque por lote, 28/12)
  return (listo, G, finMin = null) => {
    let t0 = Math.max(listo, ultimoInicio);
    // Espera a que haya lugar (menos de `paralelo` OT) y alguien libre: lo
    // próximo que cambia es que termine una OT o se libere una máquina
    for (let vuelta = 0; vuelta < 1000; vuelta++) {
      if (ocupadas(t0).length < paralelo && libres(t0) >= 1) break;
      // Con ausentes, también el día siguiente (puede volver alguien)
      const finDia = conAusentes ? [cal.diaEn(t0).desde + cal.diaEn(t0).horas] : [];
      const proximo = [...ocupadas(t0).map((a) => a.t1), ...ayudantes.map((a) => a.desde), ...finDia].filter((t) => t > t0 + 1e-9).sort((x, y) => x - y)[0];
      if (proximo == null) break;
      t0 = proximo;
    }
    // Con ausentes, la OT toma los armadores de un día normal y cada día avanza con los que vienen
    const libresNormal = conAusentes ? armadores + deMaquinas(t0) - ocupadas(t0).reduce((s, a) => s + a.k, 0) : libres(t0);
    const k = Math.max(1, Math.min(maxPorOt, libresNormal));
    const piezas = conAusentes ? [] : null;
    const t1Base = conAusentes ? terminar(t0, G, k, piezas) : t0 + G / k;
    const t1 = finMin ? Math.max(t1Base, finMin(k, t0, t1Base)) : t1Base;
    activas.push({ t0, t1, k });
    ultimoInicio = t0;
    return { t0, t1, k, piezas };
  };
}

/**
 * Operarios de vacaciones o ausentes en una máquina (Tadeo, 12/12): personas
 * de la máquina que trabajan el día del momento t (horas de gente por hora de
 * reloj). Normal = máquinas × personas por máquina; si faltan, rinde con los
 * que quedan y con nadie ese día no avanza. Sin ausencias de esa etapa, null.
 */
function ritmoMaquina(q, personal, cal) {
  const fuera = personal?.fueraEtapa?.[q.id];
  if (!fuera?.size || !cal) return null;
  const normal = (q.puestos || 1) * (q.personas_maquina || 1);
  const hay = Number(personal?.porPuesto?.[q.id] ?? normal);
  return (t) => Math.min(normal, Math.max(0, hay - (fuera.get(cal.diaEn(t).fecha) || 0)));
}

/**
 * Desde t0, G horas de gente al ritmo de cada día: { t0, t1 }. Si el primer
 * día no hay nadie, arranca el próximo día en que hay alguien.
 */
function avanzar(t0, G, ritmo, cal) {
  let t = t0, falta = G, inicio = null;
  // Tramos en que de verdad se trabaja, con su ritmo (13/12: las horas van a esos días, no a los de vacaciones)
  const piezas = [];
  for (let i = 0; i < 5000; i++) {
    const d = cal.diaEn(t);
    const fin = d.desde + d.horas;
    const r = ritmo(t);
    if (r > 1e-9) {
      if (inicio == null) inicio = t;
      if ((fin - t) * r >= falta - 1e-9) {
        piezas.push({ t0: t, t1: t + falta / r, ritmo: r });
        return { t0: inicio, t1: t + falta / r, piezas };
      }
      piezas.push({ t0: t, t1: fin, ritmo: r });
      falta -= (fin - t) * r;
    }
    t = fin;
  }
  return { t0: inicio ?? t0, t1: t, piezas };
}


/**
 * Arranque por lote (Tadeo, 28/12: "una vez que está cortado el primer panel
 * ya puede seguir la secuencia"): horas de reloj que tarda el proceso q en
 * hacer n paneles, con su gente (máquinas: puestos; gente: las personas que
 * tomó la OT) y la eficiencia. 0 si la etapa no se calcula por paneles.
 */
export function horasDeLote(q, n, params, personas = null) {
  const min = Number(q?.min_unidad) || 0;
  if (!(n > 0) || !(min > 0) || q.calculo !== "paneles") return 0;
  const ef = (Number(params?.eficiencia) || 100) / 100;
  const k = q.tipo_puesto === "maquina" ? (q.puestos || 1) : Math.max(1, Number(personas) || q.max_por_ot || 1);
  return (n * min * factorDosPersonas(q)) / 60 / ef / k;
}

/**
 * Tramos de cada OT, en el orden recibido: Map<clave, [{ etapa, t0, t1, horas, personas, piezas? }]>.
 * piezas (13/12, con vacaciones): los ratos en que de verdad se trabaja,
 * { t0, t1, ritmo } con ritmo = horas de gente por hora de reloj; sin piezas,
 * el trabajo va parejo de t0 a t1.
 * @param {{ clave: string, horas: Record<string, number> }[]} ots  horas de gente (de reloj) por etapa
 * @param {{ params?: object, personal?: { armadores: number, maxPorOt: number, ayudantes?: Record<string, number> }|null, inicio?: (o: object, etapa: string) => number }} opciones
 *   inicio: lo más temprano que puede arrancar cada proceso (t); por defecto 0.
 *   Sin `personal`, Armado lo hace una persona por vez (como una máquina).
 *   ordenEtapa: orden propio de algún proceso ({ canteado: [clave, …] }), el
 *   que se arma en "OT por proceso" del Gantt (Tadeo, 29/10); en los demás,
 *   el orden recibido.
 *   primero: procesos ya empezados ("clave|etapa"): la máquina termina lo
 *   que empezó antes de agarrar otra OT (Tadeo, 01/11).
 *   cal: el calendario de t (calendario); con personal.ausentes (fecha →
 *   armadores que no están), Armado cuenta solo a los que vienen (10/12).
 */
export function secuenciar(ots, { params = null, personal = null, inicio = () => 0, ordenEtapa = null, primero = null, cal = null } = {}) {
  const lugar = new Map(ots.map((o, i) => [o.clave, i]));
  const enOrden = (etapa) => {
    const propio = ordenEtapa?.[etapa];
    const pos = new Map((propio || []).map((c, i) => [c, i]));
    const en = (o) => (pos.has(o.clave) ? pos.get(o.clave) : pos.size + lugar.get(o.clave));
    const empezado = (o) => (primero?.has(`${o.clave}|${etapa}`) ? 0 : 1);
    if (!pos.size && !primero?.size) return ots;
    return [...ots].sort((a, b) => empezado(a) - empezado(b) || en(a) - en(b));
  };
  // Las etapas en el orden de la línea (09/12: las de Configuración → Etapas;
  // si no, Corte → Canteado → Mecanizado → Armado). Por cada máquina pasa una
  // OT a la vez; las de gente (Armado…) reparten a su gente entre las OT.
  const procesos = procesosDe(params);
  const libre = {}; // hasta cuándo está ocupada cada máquina
  const tramos = new Map(ots.map((o) => [o.clave, []]));
  const listoOt = new Map(); // cuándo terminó cada OT su último proceso
  const previo = new Map(); // el último proceso de cada OT: { q, t0, t1, personas }
  // Con "Arranca cuando la etapa anterior hizo N paneles" (28/12): desde
  // cuándo puede empezar la etapa q de la OT y hasta cuándo no puede terminar
  // (le faltan los últimos N paneles de la anterior). Sin lote, como siempre:
  // arranca cuando termina el anterior.
  const lote = (clave, q) => {
    const fin = listoOt.get(clave) || 0;
    const ant = previo.get(clave);
    const n = Number(q.lote_paneles) || 0;
    if (!ant || !(n > 0)) return { desde: fin, finMin: 0 };
    const hAnt = horasDeLote(ant.q, n, params, ant.personas);
    if (!(hAnt > 0)) return { desde: fin, finMin: 0 };
    return { desde: Math.min(ant.t1, ant.t0 + hAnt), finMin: ant.t1, n };
  };
  const maquinas = procesos.filter((q) => q.tipo_puesto === "maquina").map((q) => q.id);
  // Armado: el de siempre, o la primera etapa de gente
  const idArmado = (procesos.find((q) => q.id === "armado" && q.tipo_puesto === "gente") || procesos.find((q) => q.tipo_puesto === "gente"))?.id;
  for (const q of procesos) {
    const id = q.id;
    if (q.tipo_puesto === "maquina") {
      const rinde = ritmoMaquina(q, personal, cal);
      for (const o of enOrden(id)) {
        const h = duracion(id, o.horas[id] || 0, params);
        if (h <= 0) continue;
        // No antes de lo que diga `inicio`, ni de que termine el anterior de la OT
        // (o le llegue el primer lote, 28/12), ni de que se libere la máquina
        const l = lote(o.clave, q);
        let t0 = Math.max(l.desde, libre[id] || 0, inicio(o, id));
        let t1 = t0 + h, piezas = null;
        // Con operarios de vacaciones (12/12): cada día la máquina rinde con los que vienen
        if (rinde) ({ t0, t1, piezas } = avanzar(t0, o.horas[id] || 0, rinde, cal));
        // Con lote: no termina antes de procesar los últimos paneles que le pasa la anterior
        if (l.n) t1 = Math.max(t1, l.finMin + Math.min(h, horasDeLote(q, l.n, params)));
        libre[id] = t1;
        listoOt.set(o.clave, t1);
        previo.set(o.clave, { q, t0, t1, personas: null });
        tramos.get(o.clave).push({ etapa: id, t0, t1, horas: t1 - t0, personas: null, ...(piezas ? { piezas } : {}) });
      }
      continue;
    }
    // Gente: con sus personas y, en Armado, los de cada máquina cuando se queda sin trabajo
    const esArmado = id === idArmado;
    const ayudantes = esArmado ? Object.entries(personal?.ayudantes || {}).filter(([m]) => maquinas.includes(m))
      .map(([m, n]) => ({ desde: libre[m] || 0, n: Number(n) || 0 })).filter((a) => a.n > 0) : [];
    const propios = esArmado ? personal?.armadores : personal?.porEtapa?.[id] ?? (q.max_por_ot || 1) * (q.ot_a_la_vez || 1);
    const armadores = personal ? Math.max(0, Number(propios) || 0) : 1;
    const armar = crearArmado({
      armadores: armadores || (ayudantes.length ? 0 : 1),
      maxPorOt: personal ? Math.max(1, Number(esArmado ? personal.maxPorOt : q.max_por_ot) || 1) : 1,
      ayudantes,
      // OT a la vez en Armado (24/11): sin `personal`, una sola persona arma de a una
      paralelo: personal ? Math.max(1, Number(esArmado ? personal.paralelo : q.ot_a_la_vez) || 1) : 1,
      // Los que no vienen: armadores, o los de esta etapa de gente (12/12)
      ausentes: (esArmado ? personal?.ausentes : personal?.fueraEtapa?.[id]) || null, cal,
    });
    for (const o of enOrden(id)) {
      const G = o.horas[id] || 0;
      if (G <= 0) continue;
      const lista = tramos.get(o.clave);
      const l = lote(o.clave, q);
      const listo = Math.max(l.desde, inicio(o, id));
      // Con lote (28/12): no termina antes de armar los últimos paneles que le llegan
      const finMin = l.n ? (k, a, b) => l.finMin + Math.min(b - a, horasDeLote(q, l.n, params, k)) : null;
      const { t0, t1, k, piezas } = armar(listo, G, finMin);
      listoOt.set(o.clave, t1);
      previo.set(o.clave, { q, t0, t1, personas: k });
      lista.push({ etapa: id, t0, t1, horas: t1 - t0, personas: personal ? k : null, ...(piezas ? { piezas } : {}) });
    }
  }
  return tramos;
}

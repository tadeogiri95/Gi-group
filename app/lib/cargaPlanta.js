// app/lib/cargaPlanta.js — Carga de la planta contra su capacidad
// (planificación de la producción, parte 39; diseño en
// notes/diseno-planificacion-produccion.md). Todo se calcula en el momento:
// todavía no se guarda ningún plan (eso es la parte 41).
//
// Horas de una OT por etapa (solo lo que falta):
//   Corte      = (placas + fondos) × min por placa
//   Canteado   = metros de canto × min por metro (con 2 personas la máquina
//                tarda menos, pero ocupa a las 2: mismas horas de gente)
//   Mecanizado = mecanizados × min por mecanizado. Mecanizados = MECANIZADOS
//                de la planilla, o placas × mecanizados por placa del tipo de
//                proyecto (con el switch en "%": solo el % de placas que se
//                mecanizan)
//   Armado     = gabinetes × min por gabinete (módulos de la OT, o las
//                etiquetas de módulo, o placas × gabinetes por placa del tipo)
// Placas, fondos y metros de canto: los del Plan de trabajo y, lo que falte, de
// las necesidades del MRP (app/lib/materialMrp.js, Tadeo 23/11).
// Capacidad = horario semanal de los operarios de la división que no son
// instaladores, sin los feriados ni las vacaciones o ausencias aprobadas; las
// máquinas paradas no suman (auditoría 12/11, parte 7). La eficiencia se aplica
// a las horas de trabajo: con 85 %, una hora de reloj rinde 51 minutos.
import { buscarDivision } from "./rutas";
import { ETAPAS_PLAN, procesoActivo, relacionesTipo } from "./planificacion";
import { tipoDeOt } from "./tipoProyecto";
import { materialProduccion } from "./materialMrp";

const DIAS_KEY = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const DIA = 86400000;

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const ms = (fecha) => Date.parse(`${fecha}T00:00:00Z`);

/** Días ("AAAA-MM-DD") entre dos fechas, las dos incluidas. */
export function diasDelPeriodo(desde, hasta) {
  const out = [];
  for (let t = ms(desde); t <= ms(hasta) && out.length < 62; t += DIA) out.push(iso(t));
  return out;
}

/** Los próximos `n` días desde una fecha, incluida (plan sin límite de semanas). */
export function diasDesde(desde, n) {
  const out = [];
  for (let i = 0, t = ms(desde); i < n; i++, t += DIA) out.push(iso(t));
  return out;
}

/** Semana (desde el primer día que cuenta la empresa) o mes que contiene la fecha, corrido `paso` lugares. */
export function periodo(tipo, fecha, paso = 0, modo = "semana_domingo") {
  if (tipo === "mes") {
    const [a, m] = fecha.split("-").map(Number);
    const ini = new Date(Date.UTC(a, m - 1 + paso, 1));
    const fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0));
    return { tipo, desde: iso(ini.getTime()), hasta: iso(fin.getTime()) };
  }
  const t = ms(fecha);
  const dia = new Date(t).getUTCDay();
  const ini = t - (modo === "semana_domingo" ? dia : (dia + 6) % 7) * DIA + paso * 7 * DIA;
  return { tipo: "semana", desde: iso(ini), hasta: iso(ini + 6 * DIA) };
}

const minutos = (h) => {
  const [hh, mm] = String(h || "").split(":").map(Number);
  return Number.isFinite(hh) ? hh * 60 + (Number.isFinite(mm) ? mm : 0) : null;
};

/** Turno de ese día en minutos desde las 0: { in, out } (out > 24 h si cruza la medianoche), o null. */
function turno(empleado, fecha) {
  const t = empleado?.diagrama?.[DIAS_KEY[new Date(ms(fecha)).getUTCDay()]];
  if (!t) return null;
  const a = minutos(t.in), b = minutos(t.out);
  if (a == null || b == null || a === b) return null;
  return { in: a, out: b > a ? b : b + 24 * 60 };
}

/**
 * Horario de la planta en cada día de la semana (0 = domingo): desde que entra
 * el primero hasta que sale el último, en minutos desde las 0; null si nadie
 * trabaja ese día. Para el lead time en horas de trabajo (Tadeo, 30/10).
 */
export function ventanasSemana(operarios) {
  return Array.from({ length: 7 }, (_, i) => {
    const fecha = `2026-01-${String(4 + i).padStart(2, "0")}`; // del domingo 4 al sábado 10 de enero de 2026
    let ini = null, fin = null;
    for (const e of operarios || []) {
      const t = turno(e, fecha);
      if (!t) continue;
      ini = ini == null ? t.in : Math.min(ini, t.in);
      fin = fin == null ? t.out : Math.max(fin, t.out);
    }
    return ini == null ? null : { ini, fin };
  });
}

/**
 * Puesto de cada operario en la planta (empleados.puesto_planta, migración
 * 140). Los de "otra línea" (por ejemplo Puertas) no cuentan para esta
 * planificación. Vacío = sin puesto (hace cualquier cosa).
 */
export const PUESTOS_PLANTA = [
  { id: "corte", nombre: "Corte (seccionadora)" },
  { id: "canteado", nombre: "Canteado" },
  { id: "mecanizado", nombre: "Mecanizado (CNC)" },
  { id: "armado", nombre: "Armado" },
  { id: "otra_linea", nombre: "Otra línea (no se planifica)" },
];
export const esPuestoPlanta = (id) => PUESTOS_PLANTA.some((p) => p.id === id);

/** Operarios que suman capacidad: activos, rol operativo, no instaladores, de la división y no de otra línea. */
export function operariosDePlanta(empleados, divisiones, division) {
  return (empleados || []).filter((e) =>
    e?.rol === "operativo" && e?.activo !== false && !e?.es_instalador && e?.puesto_planta !== "otra_linea"
    && (!division || buscarDivision(divisiones, e.division)?.id === division.id));
}

/** Personas que necesita cada máquina: 1 por seccionadora, las de la canteadora y 1 por CNC. */
export function personasMaquinas(params) {
  // O2: una máquina de un proceso que la empresa no hace no necesita a nadie
  const si = (id, n) => (procesoActivo(params, id) ? n : 0);
  return { corte: si("corte", params?.maquinas_corte || 1), canteado: si("canteado", params?.personas_canteadora || 1), mecanizado: si("mecanizado", params?.maquinas_cnc || 1) };
}

/**
 * Operarios por puesto contra lo que necesitan las máquinas y los armadores.
 * Si nadie tiene puesto, los armadores son los que sobran de las máquinas
 * (todos hacen de todo). Los que no tienen puesto, cuando otros sí, arman.
 * avisos: textos para mostrar si algo no cierra.
 */
export function personalPlanta(operarios, params) {
  const total = (operarios || []).length;
  const porPuesto = Object.fromEntries(PUESTOS_PLANTA.filter((p) => p.id !== "otra_linea").map((p) => [p.id, 0]));
  let sinPuesto = 0;
  for (const e of operarios || []) {
    if (esPuestoPlanta(e.puesto_planta) && e.puesto_planta !== "otra_linea") porPuesto[e.puesto_planta] += 1;
    else sinPuesto += 1;
  }
  const necesarios = personasMaquinas(params);
  const enMaquinas = necesarios.corte + necesarios.canteado + necesarios.mecanizado;
  const categorizados = total - sinPuesto > 0;
  const armadores = categorizados ? porPuesto.armado + sinPuesto : Math.max(0, total - enMaquinas);
  const avisos = [];
  if (categorizados) {
    for (const m of ["corte", "canteado", "mecanizado"]) {
      if (porPuesto[m] < necesarios[m]) avisos.push(`${PUESTOS_PLANTA.find((p) => p.id === m).nombre}: hacen falta ${necesarios[m]} y hay ${porPuesto[m]}`);
    }
  }
  if (enMaquinas + (categorizados ? porPuesto.armado : 0) > total) {
    avisos.push(`Las máquinas (${enMaquinas})${categorizados ? ` más los armadores (${porPuesto.armado})` : ""} suman más que los ${total} operarios de la grilla de horarios`);
  }
  if (!armadores) avisos.push("No queda nadie para Armado");
  return { total, porPuesto, sinPuesto, necesarios, enMaquinas, armadores, categorizados, avisos };
}

/**
 * Capacidad del período en horas de reloj.
 * gente: suma de los turnos de cada operario (sin los feriados ni los días que
 * cada uno está de vacaciones o ausente con aviso aprobado).
 * maquina: horas en que la planta está abierta (del primero que entra al
 * último que sale, cada día); una máquina trabaja como mucho eso.
 */
export function capacidadPlanta(operarios, dias, { ausencias = null, feriados = null } = {}) {
  let gente = 0, maquina = 0;
  const porDia = [];
  for (const fecha of dias) {
    let g = 0, ini = null, fin = null;
    // Feriados y vacaciones o ausencias aprobadas no suman (12/11, parte 7; app/lib/capacidadReal.js)
    const feriado = Boolean(feriados?.has(fecha));
    for (const e of operarios) {
      if (feriado || ausencias?.get(e.id)?.has(fecha)) continue;
      const t = turno(e, fecha);
      if (!t) continue;
      g += t.out - t.in;
      ini = ini == null ? t.in : Math.min(ini, t.in);
      fin = fin == null ? t.out : Math.max(fin, t.out);
    }
    const m = ini == null ? 0 : fin - ini;
    gente += g; maquina += m;
    porDia.push({ fecha, gente: g / 60, maquina: m / 60 });
  }
  return { gente: gente / 60, maquina: maquina / 60, porDia, personas: operarios.length };
}

/**
 * Capacidad con los días de horas extra del plan "Según fechas objetivo"
 * (Tadeo, 29/10: que el paso ③ las sume). Cada día extra rinde como el día de
 * más horas de la grilla, igual que en el plan (planHorizonte).
 * @param {{gente:number, maquina:number}} capacidad  la del período, con el horario normal
 * @param {number} diasExtra  días de horas extra que caen en el período
 * @param {{gente:number, maquina:number}[]} porDia  días de la grilla, para buscar el más largo
 * @param {number|null} [horasUsadas]  horas de gente que el plan pone esos días
 */
export function conHorasExtra(capacidad, diasExtra, porDia, horasUsadas = null) {
  if (!(diasExtra > 0)) return { ...capacidad, horasExtra: 0, diasExtra: 0 };
  const mejor = (porDia || []).reduce((a, d) => (d.gente > a.gente ? d : a), { gente: 0, maquina: 0 });
  // horasUsadas (Tadeo, 24/11): las horas de gente que el plan de verdad pone
  // esos días; sin eso, como si viniera todo el equipo el día entero (y el
  // paso ③ mostraba horas que sobran)
  const extraGente = Number.isFinite(horasUsadas) ? horasUsadas : diasExtra * mejor.gente;
  return {
    ...capacidad,
    gente: capacidad.gente + extraGente,
    maquina: capacidad.maquina + diasExtra * mejor.maquina,
    horasExtra: extraGente,
    diasExtra,
  };
}

/** Qué parte de la etapa falta: 0 si está terminada, lo que falta escanear si se escanea por pieza, si no 1. */
export function pendienteEtapa({ ot, codigo, avance = [], piezas = [] }) {
  if (codigo == null) return 1;
  const fila = avance.find((a) => String(a.ot) === String(ot) && Number(a.etapa) === Number(codigo));
  if (fila && ["terminada", "aprobada", "no_aplica"].includes(fila.estado)) return 0;
  const p = piezas.find((x) => String(x.ot) === String(ot) && Number(x.etapa) === Number(codigo));
  if (p && Number(p.total) > 0) return Math.max(0, 1 - Math.min(Number(p.pasaron) || 0, Number(p.total)) / Number(p.total));
  return 1;
}

/**
 * Gabinetes de una OT: los módulos de la planilla, o las etiquetas de módulo
 * de Gypi, o placas × gabinetes por placa de su tipo. Lo usan el Armado y la
 * instalación (app/lib/instalacionPlan.js).
 * @returns {{ gabinetes: number, origen: "modulos"|"etiquetas"|"placas" }}
 */
export function gabinetesOt(proyecto, params, { modulosEtiquetas = null } = {}) {
  if (num(proyecto?.total_modulos)) return { gabinetes: num(proyecto.total_modulos), origen: "modulos" };
  if (modulosEtiquetas) return { gabinetes: modulosEtiquetas, origen: "etiquetas" };
  const mat = materialProduccion(proyecto);
  const placas = (mat.placas || 0) + (mat.fondos || 0);
  const rel = relacionesTipo(params, tipoDeOt(proyecto || {}).id);
  return { gabinetes: placas * (rel.gab || 0), origen: "placas" };
}

/**
 * Horas de una OT por etapa (horas de trabajo efectivas, antes de la eficiencia).
 * @returns {{ ot, tipo: string|null, sinDatos: boolean, delMrp: { placas: boolean, fondos: boolean, metros: boolean }, algunoDelMrp: boolean, placas, metros, mecanizados, origenMecanizados, gabinetes, origenGabinetes, etapas: Record<string,{gente:number, maquina:number, pendiente:number}>, total: number, completo: number }}
 */
export function horasOt(proyecto, params, { modulosEtiquetas = null, avance = [], piezas = [] } = {}) {
  const mat = materialProduccion(proyecto);
  const placas = (mat.placas || 0) + (mat.fondos || 0);
  const metros = mat.metros || 0;
  const tipo = tipoDeOt(proyecto).id;
  const rel = relacionesTipo(params, tipo);
  // La columna MECANIZADOS de la planilla (placas_mecanizadas) es la cantidad de mecanizados
  const deLaPlanilla = num(proyecto.placas_mecanizadas);
  const pct = params.modo_mecanizado === "porcentaje" ? (params.pct_mecanizado || 0) / 100 : 1;
  const mecanizados = deLaPlanilla ?? placas * pct * (rel.mec || 0);
  const origenMecanizados = deLaPlanilla != null ? "planilla" : "tipo";
  const { gabinetes, origen: origenGabinetes } = gabinetesOt(proyecto, params, { modulosEtiquetas });
  const sinDatos = mat.placas == null && mat.fondos == null && mat.metros == null;

  const pend = (id) => pendienteEtapa({ ot: proyecto.ot, codigo: params.etapas?.[id], avance, piezas });
  const doble = params.personas_canteadora === 2;
  const factorCanteadora = doble ? (params.pct_tiempo_canteadora_2 || 100) / 100 : 1;
  const personasCanteadora = doble ? 2 : 1;

  const base = {
    corte: placas * (params.min_placa || 0),
    canteado: metros * (params.min_metro_canto || 0),
    mecanizado: mecanizados * (params.min_mecanizado || 0),
    armado: gabinetes * (params.min_armado_gabinete || 0),
  };
  // O2: lo que la empresa no hace no suma horas (y el plan lo saltea)
  for (const id of Object.keys(base)) if (!procesoActivo(params, id)) base[id] = 0;
  const etapas = {};
  let completo = 0; // horas de gente de toda la OT, lo hecho y lo que falta (valorización, 142)
  for (const { id } of ETAPAS_PLAN) {
    const pendiente = pend(id);
    completo += (id === "canteado" ? base[id] * factorCanteadora * personasCanteadora : base[id]) / 60;
    // Minutos de máquina (o de puesto, en Armado) y de gente
    const maquina = id === "canteado" ? base[id] * factorCanteadora * pendiente : base[id] * pendiente;
    const gente = id === "canteado" ? maquina * personasCanteadora : maquina;
    etapas[id] = { gente: gente / 60, maquina: maquina / 60, pendiente };
  }
  const total = Object.values(etapas).reduce((s, e) => s + e.gente, 0);
  return { ot: proyecto.ot, tipo, sinDatos, delMrp: mat.delMrp, algunoDelMrp: mat.algunoDelMrp, placas, metros, mecanizados, origenMecanizados, gabinetes, origenGabinetes, etapas, total, completo };
}

const MAQUINAS = [
  { id: "corte", nombre: "Seccionadora", cantidad: (p) => p.maquinas_corte || 1 },
  { id: "canteado", nombre: "Canteadora", cantidad: () => 1 },
  { id: "mecanizado", nombre: "CNC", cantidad: (p) => p.maquinas_cnc || 1 },
];

/**
 * Carga del período contra la capacidad, todo en horas de reloj.
 * nombres (O2): proceso → nombre de la etapa de la empresa (procesosDeEmpresa).
 * @returns {{ necesarias, disponibles, extra, viable, porEtapa, maquinas, cuello, ots }}
 */
export function cargaPeriodo({ ots, params, capacidad, nombres = null }) {
  const ef = (params.eficiencia || 100) / 100;
  const reloj = (h) => h / ef;
  const porEtapa = Object.fromEntries(ETAPAS_PLAN.map(({ id, nombre }) => [id, {
    id, nombre: nombres?.[id] || nombre, activo: procesoActivo(params, id),
    gente: reloj(ots.reduce((s, o) => s + o.etapas[id].gente, 0)),
    maquina: reloj(ots.reduce((s, o) => s + o.etapas[id].maquina, 0)),
  }]));
  const necesarias = Object.values(porEtapa).reduce((s, e) => s + e.gente, 0);
  const disponibles = capacidad.gente;
  const extra = Math.max(0, necesarias - disponibles);

  const maquinas = MAQUINAS.filter((m) => procesoActivo(params, m.id)).map((m) => {
    // Las máquinas paradas o fuera de servicio no trabajan (12/11, parte 7)
    const paradas = Math.min(m.cantidad(params), capacidad.paradas?.[m.id] || 0);
    const cantidad = m.cantidad(params) - paradas;
    const disp = capacidad.maquina * cantidad;
    const nec = porEtapa[m.id].maquina;
    return { id: m.id, nombre: m.nombre, cantidad, paradas, necesarias: nec, disponibles: disp, extra: Math.max(0, nec - disp), uso: disp > 0 ? nec / disp : (nec > 0 ? Infinity : 0) };
  });

  // Armado (Tadeo, 24/11): va de a "OT a la vez en Armado" OT con hasta
  // "máximo de armadores por OT" cada una, así que a la vez arman como mucho
  // esos (o los operarios que haya, si son menos), aunque sobre gente
  const otsArmado = params.ots_armado_paralelo || 1;
  const personasArmado = Math.max(1, Math.min((params.max_armadores_ot || 1) * otsArmado, capacidad.personas || 1));
  const dispArmado = capacidad.maquina * personasArmado;
  const necArmado = porEtapa.armado.gente;
  const armado = { id: "armado", nombre: porEtapa.armado.nombre, activo: porEtapa.armado.activo, personas: personasArmado, ots: otsArmado, necesarias: necArmado, disponibles: dispArmado,
    extra: Math.max(0, necArmado - dispArmado), uso: dispArmado > 0 ? necArmado / dispArmado : (necArmado > 0 ? Infinity : 0) };

  // Cuello de botella: lo más cargado entre la gente, cada máquina y Armado
  const candidatos = [
    { id: "gente", nombre: "Gente", uso: disponibles > 0 ? necesarias / disponibles : (necesarias > 0 ? Infinity : 0), extra },
    ...maquinas.map((m) => ({ id: m.id, nombre: m.nombre, uso: m.uso, extra: m.extra })),
    ...(armado.activo ? [{ id: armado.id, nombre: armado.nombre, uso: armado.uso, extra: armado.extra }] : []),
  ];
  const cuello = candidatos.reduce((a, b) => (b.uso > a.uso ? b : a));
  const viable = candidatos.every((c) => c.extra <= 0.0001);
  // Qué parte de las horas de la gente usa el plan (0 a 1)
  const uso = disponibles > 0 ? necesarias / disponibles : null;
  return { necesarias, disponibles, extra, viable, uso, porEtapa, maquinas, armado, cuello: cuello.uso > 0 ? cuello : null, ots };
}

/** OT que vienen tildadas: las que tienen fecha objetivo hasta el fin del período (incluye las atrasadas); sin `hasta`, todas las que tienen. */
export function preseleccion(ots, hasta = null) {
  return new Set(ots.filter((p) => p.fecha_objetivo && (!hasta || p.fecha_objetivo <= hasta)).map((p) => p.id));
}

/** Gabinetes por OT según las etiquetas de módulo (módulos distintos de sus piezas). */
export function modulosPorOt(piezas) {
  const porOt = new Map();
  for (const p of piezas || []) {
    const m = String(p.modulo || "").trim();
    if (!m) continue;
    const k = String(p.ot);
    if (!porOt.has(k)) porOt.set(k, new Set());
    porOt.get(k).add(m.toLowerCase());
  }
  return new Map([...porOt].map(([k, s]) => [k, s.size]));
}

/** 12,5 → "12,5 h"; 0,04 → "0 h". */
export function fmtH(h) {
  if (!Number.isFinite(h)) return "—";
  return `${(Math.round(h * 10) / 10).toLocaleString("es-AR")} h`;
}

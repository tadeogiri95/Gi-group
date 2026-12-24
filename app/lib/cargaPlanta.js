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
// Con "Calcular por: Paneles" (Tadeo, 02/12) cada etapa = paneles que pasan
// por ella × min por panel (ver panelesOt).
// Placas, fondos y metros de canto: los del Plan de trabajo y, lo que falte, de
// las necesidades del MRP (app/lib/materialMrp.js, Tadeo 23/11).
// Capacidad = horario semanal de los operarios de la división que no son
// instaladores, sin los feriados ni las vacaciones o ausencias aprobadas; las
// máquinas paradas no suman (auditoría 12/11, parte 7). La eficiencia se aplica
// a las horas de trabajo: con 85 %, una hora de reloj rinde 51 minutos.
import { buscarDivision } from "./rutas";
import { ETAPAS_PLAN, MIN_PANEL, relacionesTipo } from "./planificacion";
import { tipoDeOt } from "./tipoProyecto";
import { materialProduccion } from "./materialMrp";
import { procesosDe, personasProceso, factorDosPersonas, aceleraConDos, aplicaATipo } from "./etapasProduccion";

const DIAS_KEY = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const DIA = 86400000;

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const ms = (fecha) => Date.parse(`${fecha}T00:00:00Z`);

/** Días ("AAAA-MM-DD") entre dos fechas, las dos incluidas. */
export function diasDelPeriodo(desde, hasta) {
  const out = [];
  // Hasta 2 años (el período "Entre fechas" puede ser largo)
  for (let t = ms(desde); t <= ms(hasta) && out.length < 731; t += DIA) out.push(iso(t));
  return out;
}

/** Los próximos `n` días desde una fecha, incluida (plan sin límite de semanas). */
export function diasDesde(desde, n) {
  const out = [];
  for (let i = 0, t = ms(desde); i < n; i++, t += DIA) out.push(iso(t));
  return out;
}

/** "AAAA-MM-DD" + n días. */
export const sumarDias = (fecha, n) => iso(ms(fecha) + n * DIA);

/**
 * Período elegido entre dos fechas (Tadeo, 02/12). Si vienen al revés se
 * dan vuelta; si falta una, va la de hoy. Como mucho 2 años.
 */
export function periodoEntreFechas(desde, hasta, hoy) {
  const ok = (f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f || "")) && Number.isFinite(ms(f));
  let a = ok(desde) ? desde : hoy, b = ok(hasta) ? hasta : hoy;
  if (a > b) [a, b] = [b, a];
  if (ms(b) - ms(a) > 730 * DIA) b = sumarDias(a, 730);
  return { tipo: "rango", desde: a, hasta: b };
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
/**
 * El puesto 1° de la persona es del catálogo (Puestos de trabajo) y no tiene
 * etapa de la planta (Chofer, Vendedor, Operario de puertas sin etapa…):
 * hace otra cosa. Cuenta en la línea solo con su 2° o 3° puesto si son de la
 * línea; si no, no cuenta (antes, sin puesto, se lo contaba en Armado).
 * Tadeo, 21/12 (migración 252).
 */
export const SIN_ETAPA = "sin_etapa";
/** Uno de los de siempre, una etapa configurada ("e" + código, 09/12; la 231 acepta cualquier id) o "sin etapa". */
export const esPuestoPlanta = (id) => id === SIN_ETAPA || PUESTOS_PLANTA.some((p) => p.id === id) || /^e\d{1,3}$/.test(String(id ?? ""));

/**
 * Puestos que se pueden elegir en la ficha del operario: con etapas
 * configuradas (params.procesos), uno por cada etapa de la línea; si no, los
 * de siempre. Siempre con "Otra línea" al final.
 */
export function puestosPlanta(procesos = null, etapasEmpresa = null) {
  const otra = PUESTOS_PLANTA.find((p) => p.id === "otra_linea");
  const base = Array.isArray(procesos) && procesos.length ? procesos.map((q) => ({ id: q.id, nombre: q.nombre })) : PUESTOS_PLANTA.filter((p) => p !== otra);
  if (!Array.isArray(etapasEmpresa) || !etapasEmpresa.length) return [...base, otra];
  // Tadeo, 11/12: también las etapas que no se planifican (Instalación,
  // Lustre…), para que los puestos coincidan con los procesos definidos
  const codigos = new Set((procesos || []).map((q) => q.codigo).filter((c) => c != null));
  const ids = new Set(base.map((p) => p.id));
  const otras = [...etapasEmpresa]
    .filter((e) => e?.codigo > 0 && e.activa !== false && !codigos.has(e.codigo) && !ids.has(`e${e.codigo}`))
    .sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99) || a.codigo - b.codigo)
    .map((e) => ({ id: `e${e.codigo}`, nombre: e.nombre, fuera: true }));
  return [...base, ...otras, otra];
}

/** La etapa de Instalación de la línea (por el nombre), o null si no se planifica. */
export function idInstalacion(params) {
  return procesosDe(params).find((q) => q.activo !== false && /instal/i.test(String(q.nombre || "")))?.id || null;
}

/**
 * Operarios que suman capacidad: activos, rol operativo, de la división y no
 * de otra línea. Sin params (como antes), sin los instaladores.
 * Con params (la línea que se planifica, Tadeo 11/12):
 * - el que tiene su puesto 1° en la línea cuenta ahí (instalador o no);
 * - el que tiene el 1° en una etapa que no se planifica cuenta con su 2° o
 *   3° puesto si está en la línea; si no, no cuenta (hace otra cosa);
 * - un instalador sin puesto de la línea va a la etapa de Instalación si se
 *   planifica; si no, no cuenta;
 * - los demás sin puesto hacen de todo (Armado), como siempre.
 */
/** Los puestos 2° y 3° de la persona que son de la línea. */
const deLaLinea = (e, linea) => [e.puesto_planta_2, e.puesto_planta_3].filter((id) => id && linea.has(id));

/**
 * Gente de otra división que puede venir a esta línea: operarios activos con
 * su 2° o 3° puesto en una etapa de la línea (Tadeo, 21/12). Cuentan solo si
 * en Parámetros → Personal está prendido "Contar gente de otras divisiones".
 * @returns {{ id: any, nombre: string, division: string, puestos: string[] }[]}
 */
export function refuerzosOtraDivision(empleados, divisiones, division, params) {
  if (!division || !params) return [];
  const linea = new Set(procesosDe(params).filter((q) => q.activo !== false).map((q) => q.id));
  const out = [];
  for (const e of empleados || []) {
    if (!(e?.rol === "operativo" && e?.activo !== false)) continue;
    const div = buscarDivision(divisiones, e.division);
    if (!div || div.id === division.id) continue;
    const puestos = deLaLinea(e, linea);
    if (puestos.length) out.push({ id: e.id, nombre: e.nombre || "Un operario", division: div.label || div.clave || "otra división", puestos });
  }
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export function operariosDePlanta(empleados, divisiones, division, params = null) {
  const linea = params ? new Set(procesosDe(params).filter((q) => q.activo !== false).map((q) => q.id)) : null;
  const inst = params ? idInstalacion(params) : null;
  const out = [];
  for (const e of empleados || []) {
    if (!(e?.rol === "operativo" && e?.activo !== false && e?.puesto_planta !== "otra_linea")) continue;
    if (division && buscarDivision(divisiones, e.division)?.id !== division.id) {
      // De otra división (Aluminio con 2° en Armado de Muebles, Tadeo 21/12): solo con
      // el interruptor de Parámetros y solo con su 2° o 3° puesto de esta línea
      const r = linea && params.refuerzo_otras ? deLaLinea(e, linea) : [];
      if (r.length) out.push({ ...e, puesto_planta: r[0], puesto_planta_2: r[1] ?? null, puesto_planta_3: null, refuerzo: true });
      continue;
    }
    if (!linea) {
      if (e.es_instalador) continue;
      // Puesto sin etapa: solo con un 2° o 3° de la planta
      if (e.puesto_planta === SIN_ETAPA) {
        const otros = [e.puesto_planta_2, e.puesto_planta_3].filter((id) => id && id !== SIN_ETAPA);
        if (otros.length) out.push({ ...e, puesto_planta: otros[0], puesto_planta_2: otros[1] ?? null, puesto_planta_3: null });
        continue;
      }
      out.push(e);
      continue;
    }
    if (e.puesto_planta && linea.has(e.puesto_planta)) { out.push(e); continue; }
    const enLinea = [e.puesto_planta_2, e.puesto_planta_3].filter((id) => id && linea.has(id));
    if (enLinea.length) {
      out.push({ ...e, puesto_planta: enLinea[0], puesto_planta_2: enLinea[1] ?? null, puesto_planta_3: null });
      continue;
    }
    if (e.es_instalador) { if (inst) out.push({ ...e, puesto_planta: inst }); continue; }
    // Una etapa de la empresa que no se planifica ("e" + código) o un puesto sin etapa: hace otra cosa
    if (e.puesto_planta === SIN_ETAPA || /^e\d{1,3}$/.test(String(e.puesto_planta ?? ""))) continue;
    out.push(e);
  }
  return out;
}

/**
 * Operarios que quedan fuera del cálculo de la planificación, o que cuentan
 * pero no suman horas, con el motivo (Tadeo, 13/12: "que avise quién no tiene
 * división cargada o queda fuera del cálculo"). Solo operarios activos. Los
 * de otra división no se listan (está bien que no cuenten): va la cantidad.
 * catalogo: los puestos de trabajo (opcional), para nombrar el puesto en el aviso.
 * @returns {{ lista: { id: any, nombre: string, motivo: string, grave: boolean }[], otraDivision: number, refuerzos: { id: any, nombre: string, division: string, puestos: string[] }[], vienen: boolean }}
 *   grave: probablemente un dato que falta cargar en la ficha
 */
export function fueraDelCalculo(empleados, divisiones, division, params = null, etapasEmpresa = null, catalogo = null) {
  // Con el catálogo de puestos (puestos en planta, parte 4) el aviso dice el
  // nombre del puesto ("Operario de garlopa"), no el de la etapa
  const delCatalogo = new Map((Array.isArray(catalogo) ? catalogo : []).map((p) => [p.id, p]));
  const nombreCat = (id) => (id && delCatalogo.get(id)?.nombre) || null;
  const cuentan = new Set(operariosDePlanta(empleados, divisiones, division, params).map((e) => e.id));
  const procesos = params ? procesosDe(params) : [];
  const etapasPuesto = new Map(puestosPlanta(params?.procesos, etapasEmpresa).map((p) => [p.id, p.nombre]));
  const lista = [];
  let otraDivision = 0;
  const conHorario = (e) => DIAS_KEY.some((k) => {
    const t = e?.diagrama?.[k];
    const a = minutos(t?.in), b = minutos(t?.out);
    return a != null && b != null && a !== b;
  });
  for (const e of empleados || []) {
    if (!(e?.rol === "operativo" && e?.activo !== false)) continue;
    const nombre = e.nombre || "Un operario";
    const add = (motivo, grave = false) => lista.push({ id: e.id, nombre, motivo, grave });
    if (cuentan.has(e.id)) {
      if (!conHorario(e)) add("no tiene horario cargado: cuenta, pero no suma horas (se carga en Equipo y horarios → Horarios)", true);
      continue;
    }
    if (division && !String(e.division ?? "").trim()) { add("no tiene división cargada", true); continue; }
    if (division && !buscarDivision(divisiones, e.division)) { add(`su división ("${e.division}") no coincide con ninguna`, true); continue; }
    if (division && buscarDivision(divisiones, e.division)?.id !== division.id) { otraDivision += 1; continue; }
    if (e.puesto_planta === "otra_linea") { add("es de Otra línea"); continue; }
    if (!params && e.es_instalador) { add("es instalador"); continue; }
    if (e.es_instalador && !procesos.some((q) => q.activo !== false && /instal/i.test(String(q.nombre || "")))) {
      add("es instalador y la etapa de Instalación no se planifica");
      continue;
    }
    const suPuesto = nombreCat(e.puesto_id);
    if (e.puesto_planta === SIN_ETAPA) { add(`su puesto${suPuesto ? ` (${suPuesto})` : ""} no tiene etapa de la planta (y su 2° o 3° tampoco es de esta línea)`); continue; }
    const etapa = etapasPuesto.get(e.puesto_planta) || e.puesto_planta;
    if (suPuesto && etapa) { add(`su puesto (${suPuesto}) es de una etapa que no se planifica (${etapa})`); continue; }
    add(etapa ? `su puesto (${etapa}) es una etapa que no se planifica` : "no cuenta para esta línea");
  }
  lista.sort((a, b) => Number(b.grave) - Number(a.grave) || a.nombre.localeCompare(b.nombre, "es"));
  const refuerzos = refuerzosOtraDivision(empleados, divisiones, division, params)
    .map((r) => {
      const e = (empleados || []).find((x) => x?.id === r.id);
      // Del catálogo: sus puestos 2° y 3° que tienen etapa en la planta
      const cat = [e?.puesto_2_id, e?.puesto_3_id].map((id) => delCatalogo.get(id)).filter((p) => p && p.etapa_codigo != null && p.etapa_codigo !== "").map((p) => p.nombre);
      return { ...r, puestos: cat.length ? cat : r.puestos.map((id) => etapasPuesto.get(id) || id) };
    });
  const vienen = params?.refuerzo_otras === true;
  // Con el interruptor prendido los refuerzos cuentan (no entran en otraDivision)
  return { lista, otraDivision, refuerzos, vienen };
}

/** Personas que necesita cada máquina: 1 por seccionadora, las de la canteadora y 1 por CNC. */
export function personasMaquinas(params) {
  // O2: una máquina de un proceso que la empresa no hace no necesita a nadie
  // Etapas configuradas (09/12): máquinas × personas por máquina de cada etapa de máquinas
  return Object.fromEntries(procesosDe(params).filter((q) => q.tipo_puesto === "maquina")
    .map((q) => [q.id, q.activo === false ? 0 : q.legacy && q.id === "canteado" ? params?.personas_canteadora || 1 : personasProceso(q)]));
}

/**
 * Operarios por puesto contra lo que necesitan las máquinas y los armadores.
 * Si nadie tiene puesto, los armadores son los que sobran de las máquinas
 * (todos hacen de todo). Los que no tienen puesto, cuando otros sí, arman.
 * avisos: textos para mostrar si algo no cierra.
 */
export function personalPlanta(operarios, params) {
  const total = (operarios || []).length;
  // Etapas configuradas (09/12): un puesto por etapa de la línea
  const lista = puestosPlanta(params?.procesos);
  const porPuesto = Object.fromEntries(lista.filter((p) => p.id !== "otra_linea").map((p) => [p.id, 0]));
  // La gente que no está en máquinas arma: Armado o la primera etapa de gente
  const deGente = procesosDe(params).filter((q) => q.tipo_puesto === "gente");
  const idArmado = (deGente.find((q) => q.id === "armado") || deGente[0])?.id || "armado";
  let sinPuesto = 0;
  const necesarios = personasMaquinas(params);
  // Puesto con que cuenta cada operario (null = sin puesto, hace de todo)
  const puestoDe = new Map();
  // Un puesto que no está en la línea (por ejemplo, una etapa que se sacó) cuenta como sin puesto
  const valido = (id) => Boolean(id) && id in porPuesto;
  const alternativas = (e) => [e.puesto_planta_2, e.puesto_planta_3].filter((id) => valido(id) && id !== e.puesto_planta);
  // Lugar de cada etapa (Tadeo, 11/12): las máquinas, las personas que
  // necesitan; las etapas de gente, lo que da la línea (personas por OT × OT a
  // la vez). En Armado los sin puesto ocupan lugar primero.
  const cupo = { ...necesarios };
  for (const q of deGente) cupo[q.id] = q.activo === false ? 0 : (q.max_por_ot || 1) * (q.ot_a_la_vez || 1);
  const ocupa = (id) => (porPuesto[id] || 0) + (id === idArmado ? sinPuesto : 0);
  const hayLugar = (id) => !(id in cupo) || ocupa(id) < cupo[id];
  const porPrimario = new Map(); // puesto → sus operarios de 1° puesto
  for (const e of operarios || []) {
    const id = e.puesto_planta;
    if (!valido(id)) { sinPuesto += 1; puestoDe.set(e, null); continue; }
    if (!porPrimario.has(id)) porPrimario.set(id, []);
    porPrimario.get(id).push(e);
  }
  // 2° y 3° puesto (Tadeo, 10/12 y 11/12): cada uno es de su puesto 1°. En
  // cada etapa se quedan los que entran (primero los que no tienen otro
  // puesto); solo los que sobran pasan a su 2° puesto y, si ahí no hay
  // lugar, al 3°. Sin lugar en otro lado, se quedan en el suyo. Por ejemplo,
  // Armado 1° e Instalación 2°: es armador, y pasa a Instalación solo si en
  // Armado sobra gente.
  const sobran = [];
  for (const [id, lista] of porPrimario) {
    const lugar = id in cupo ? Math.max(0, cupo[id] - (id === idArmado ? sinPuesto : 0)) : Infinity;
    const orden = [...lista].sort((a, b) => (alternativas(a).length ? 1 : 0) - (alternativas(b).length ? 1 : 0));
    orden.forEach((e, i) => { if (i < lugar || !alternativas(e).length) { porPuesto[id] += 1; puestoDe.set(e, id); } else sobran.push(e); });
  }
  const movidos = [];
  for (const e of sobran) {
    const destino = alternativas(e).find(hayLugar) || e.puesto_planta;
    porPuesto[destino] += 1;
    puestoDe.set(e, destino);
    if (destino !== e.puesto_planta) movidos.push({ operario: e, de: e.puesto_planta, a: destino });
  }
  const enMaquinas = Object.values(necesarios).reduce((t, n) => t + n, 0);
  const categorizados = total - sinPuesto > 0;
  const armadores = categorizados ? (porPuesto[idArmado] || 0) + sinPuesto : Math.max(0, total - enMaquinas);
  const avisos = [];
  if (categorizados) {
    // Solo los puestos que se pueden elegir en la ficha del operario (las etapas nuevas, desde la parte 5)
    for (const m of Object.keys(necesarios).filter((id) => id in porPuesto)) {
      if (porPuesto[m] < necesarios[m]) avisos.push(`${lista.find((p) => p.id === m).nombre}: hacen falta ${necesarios[m]} y hay ${porPuesto[m]}`);
    }
  }
  if (enMaquinas + (categorizados ? porPuesto[idArmado] || 0 : 0) > total) {
    avisos.push(`Las máquinas (${enMaquinas})${categorizados ? ` más los armadores (${porPuesto[idArmado] || 0})` : ""} suman más que los ${total} operarios de la grilla de horarios`);
  }
  if (!armadores) avisos.push("No queda nadie para Armado");
  // Etapas de gente sin nadie con ese puesto (Tadeo, 13/12): la hacen los sin
  // puesto fijo (que también arman); sin ellos, nadie la puede hacer
  const sinNadie = [];
  if (categorizados) {
    for (const q of deGente) {
      if (q.id === idArmado || q.activo === false || porPuesto[q.id] > 0) continue;
      sinNadie.push({ id: q.id, nombre: q.nombre, sinPuesto });
      avisos.push(sinPuesto > 0
        ? `${q.nombre}: nadie tiene este puesto; la ${sinPuesto === 1 ? "hace el único" : `hacen los ${sinPuesto}`} sin puesto fijo (que también ${sinPuesto === 1 ? "arma" : "arman"})`
        : `${q.nombre}: no hay nadie que la pueda hacer. Cargá ese puesto en la ficha de alguien (Personal → editar)`);
    }
  }
  return { total, porPuesto, sinPuesto, necesarios, enMaquinas, armadores, categorizados, avisos, idArmado, puestoDe, movidos, sinNadie };
}

/**
 * Personas que pueden hacer una etapa de gente (Tadeo, 10/12: solo la gente
 * que hay). Armado: los armadores (los de Armado y los sin puesto). Otra etapa
 * de gente (Embalaje…): los que tienen ese puesto o, sin nadie, los sin puesto
 * fijo. Sin puestos cargados, los que no están en máquinas.
 * @param {ReturnType<typeof personalPlanta>} p
 */
export function personasEtapaGente(p, id) {
  if (!p) return null;
  if (id === p.idArmado || !p.categorizados) return p.armadores;
  return p.porPuesto[id] > 0 ? p.porPuesto[id] : p.sinPuesto;
}

/**
 * Los parámetros con las máquinas que de verdad se pueden usar (Tadeo, 10/12):
 * con puestos cargados en las fichas, cada etapa de máquinas usa solo las
 * máquinas que alcanzan a manejar los operarios con ese puesto. Por ejemplo,
 * 2 CNC y 1 operario de CNC → 1 CNC; la canteadora de 2 personas con 1 → 1
 * persona. Sin nadie en el puesto queda 1 máquina (y el aviso de Parámetros),
 * para que el plan no se trabe. Sin puestos cargados, como antes.
 * operarios: los de operariosDePlanta (división del plan, sin otra línea).
 * carga: la de cargaDeHoras para decidir la 2ª persona de las máquinas que la
 * aceptan (conSegundaPersona); false = sin 2ª persona.
 */
export function conPersonalDisponible(params, operarios, carga = null) {
  if (!params || !operarios?.length) return params;
  const base = maquinasConSuGente(params, operarios);
  if (carga === false) return base; // sin decidir la 2ª persona (para calcular la carga con 1)
  // La 2ª persona en las máquinas que la aceptan (Tadeo, 13/12: la canteadora)
  const decidido = conSegundaPersona(params, operarios, carga);
  return decidido === params ? base : maquinasConSuGente(decidido, operarios);
}

/**
 * Horas que pide cada etapa a un grupo de OT (de horasOt, con 1 persona por
 * máquina): { [etapa]: { maquina, gente } }. Para decidir la 2ª persona.
 */
export function cargaDeHoras(lista) {
  const out = {};
  for (const h of lista || []) {
    for (const [id, e] of Object.entries(h?.etapas || {})) {
      if (!out[id]) out[id] = { maquina: 0, gente: 0 };
      out[id].maquina += e.maquina || 0;
      out[id].gente += e.gente || 0;
    }
  }
  return out;
}

/**
 * Horas de reloj que tarda cada etapa con la gente de `params` (la que hace
 * más lento a todo es el cuello). Sin carga de una etapa, 0.
 */
function relojPorEtapa(params, operarios, carga) {
  const p = personalPlanta(operarios, params);
  const out = {};
  for (const q of procesosDe(params)) {
    if (q.activo === false) continue;
    const c = carga?.[q.id];
    if (!c) { out[q.id] = 0; continue; }
    if (q.tipo_puesto === "maquina") {
      out[q.id] = (c.maquina * factorDosPersonas(q)) / (q.puestos || 1);
    } else {
      const tope = (q.max_por_ot || 1) * (q.ot_a_la_vez || 1);
      const hay = Math.min(tope, personasEtapaGente(p, q.id) || 0);
      out[q.id] = c.gente > 0 ? (hay > 0 ? c.gente / hay : Infinity) : 0;
    }
  }
  return out;
}

/**
 * La 2ª persona en las máquinas que tardan menos con 2 (Tadeo, 13/12: "la
 * pegadora de canto puede reducir el tiempo por panel a 50 % con 2 personas;
 * la de corte y el CNC no. Es una posibilidad, no un requisito"). La máquina
 * trabaja con 1 y suma la 2ª solo si la necesita: si con ella la línea
 * termina antes (el cuello baja), o si esa persona no tendría otra cosa que
 * hacer. La 2ª sale de quien tiene ese puesto (1°, o 2°/3° si en el suyo
 * sobra gente) o, sin puestos cargados, de los que arman.
 * carga: de cargaDeHoras (con 1 persona); sin carga, solo si estaría sin hacer nada.
 * @returns los parámetros con personas_maquina 2 en esas etapas (los mismos si ninguna)
 */
export function conSegundaPersona(params, operarios, carga = null) {
  if (!params || !operarios?.length || !Array.isArray(params.procesos)) return params;
  let actual = params;
  for (const q of params.procesos) {
    if (!aceleraConDos(q) || (q.personas_maquina || 1) !== 1 || q.activo === false) continue;
    const con2 = { ...actual, procesos: actual.procesos.map((x) => (x.id === q.id ? { ...x, personas_maquina: 2, segunda_persona: true } : x)) };
    const a = maquinasConSuGente(actual, operarios);
    const b = maquinasConSuGente(con2, operarios);
    // Sin alguien para la 2ª, nada que decidir
    if ((b.procesos.find((x) => x.id === q.id)?.personas_maquina || 1) < 2) continue;
    // Con 1, ¿la 2ª persona se quedaría en la máquina sin hacer nada?
    const pa = personalPlanta(operarios, a);
    const ociosa = pa.categorizados && (pa.porPuesto[q.id] || 0) > (pa.necesarios[q.id] || 0);
    let mejor = ociosa;
    if (!mejor && carga) {
      const cuello = (r) => Math.max(0, ...Object.values(r));
      const antes = cuello(relojPorEtapa(a, operarios, carga));
      const despues = cuello(relojPorEtapa(b, operarios, carga));
      mejor = despues < antes * 0.999;
    }
    if (mejor) actual = con2;
  }
  return actual;
}

function maquinasConSuGente(params, operarios) {
  const p = personalPlanta(operarios, params);
  if (!p.categorizados) return params;
  const ajuste = (q) => {
    if (q.tipo_puesto !== "maquina" || q.activo === false || !(q.id in p.porPuesto)) return null;
    const hay = p.porPuesto[q.id];
    const legacyCant = q.legacy && q.id === "canteado";
    const pm = legacyCant ? params.personas_canteadora || 1 : q.personas_maquina || 1;
    const maquinas = legacyCant ? 1 : q.puestos || 1;
    if (hay >= maquinas * pm) return null;
    const alcanzan = Math.floor(hay / pm);
    return alcanzan >= 1 ? { puestos: alcanzan, personas_maquina: pm } : { puestos: 1, personas_maquina: Math.max(1, Math.min(pm, hay)) };
  };
  if (Array.isArray(params.procesos) && params.procesos.length) {
    let cambio = false;
    const procesos = params.procesos.map((q) => {
      const a = ajuste(q);
      if (!a) return q;
      cambio = true;
      return { ...q, ...a };
    });
    return cambio ? { ...params, procesos } : params;
  }
  // Las 4 de siempre: se ajustan las claves de ⚙ Parámetros
  const out = { ...params };
  let cambio = false;
  for (const q of procesosDe(params)) {
    const a = ajuste(q);
    if (!a) continue;
    cambio = true;
    if (q.id === "corte") out.maquinas_corte = a.puestos;
    else if (q.id === "mecanizado") out.maquinas_cnc = a.puestos;
    else if (q.id === "canteado") out.personas_canteadora = a.personas_maquina;
  }
  return cambio ? out : params;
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
 * @returns {{ ot, tipo: string|null, sinDatos: boolean, paneles: ReturnType<typeof panelesOt>|null, delMrp: { placas: boolean, fondos: boolean, metros: boolean }, algunoDelMrp: boolean, placas, metros, mecanizados, origenMecanizados, gabinetes, origenGabinetes, etapas: Record<string,{gente:number, maquina:number, pendiente:number}>, total: number, completo: number }}
 */
/**
 * Piezas del despiece de cada OT para la equivalencia por paneles: cuántas
 * hay, cuántas van en un módulo, cuántas tienen lados con canto y, para cada
 * combinación de etapas (códigos de la empresa) y módulo sí/no, cuántas
 * piezas. `codigos` son las etapas que aparecen en alguna pieza de la
 * empresa: si una etapa no aparece en ninguna, no se escanea por pieza y ese
 * proceso se estima con la mezcla.
 * @param {{ ot: string, modulo?: string|null, etapas?: (string|number)[]|null, lados?: number|null }[]} piezas
 * @param {Record<string, number|null>|null} [etapasCodigo]  proceso → código de etapa (si no, los de params.etapas)
 * @returns {{ porOt: Map<string, { total: number, modulo: number, lados: number, grupos: { etapas: string[], modulo: boolean, n: number }[] }>, codigos: Set<string>, hayLados: boolean, etapasCodigo: Record<string, number|null>|null }}
 */
export function panelesPorOt(piezas, etapasCodigo = null) {
  const acum = new Map();
  const codigos = new Set();
  let hayLados = false;
  for (const p of piezas || []) {
    const k = String(p.ot);
    if (!acum.has(k)) acum.set(k, { total: 0, modulo: 0, lados: 0, grupos: new Map() });
    const o = acum.get(k);
    // Fila del resumen (piezas_plan_resumen, migración 260): ya viene sumada.
    const resumen = p.n != null;
    const n = resumen ? Number(p.n) || 0 : 1;
    const enModulo = resumen ? !!p.en_modulo : !!String(p.modulo || "").trim();
    const etapas = [...new Set((Array.isArray(p.etapas) ? p.etapas : []).map(String))].sort();
    for (const e of etapas) codigos.add(e);
    o.total += n;
    if (enModulo) o.modulo += n;
    if (resumen ? Number(p.con_lados) > 0 : p.lados != null) hayLados = true;
    o.lados += resumen ? Number(p.n_lados) || 0 : Number(p.lados) > 0 ? 1 : 0;
    const g = `${etapas.join(",")}|${enModulo ? 1 : 0}`;
    if (!o.grupos.has(g)) o.grupos.set(g, { etapas, modulo: enModulo, n: 0 });
    o.grupos.get(g).n += n;
  }
  const porOt = new Map([...acum].map(([k, o]) => [k, { ...o, grupos: [...o.grupos.values()] }]));
  return { porOt, codigos, hayLados, etapasCodigo };
}

const pctDe = (v) => Math.max(0, Math.min(100, Number(v) || 0)) / 100;

/**
 * Paneles que pasan por cada proceso (Tadeo, 02/12, como su archivo de
 * capacidad). Con despiece cargado se cuentan sus piezas; sin despiece,
 * paneles = (placas + fondos) × paneles por placa, y cada proceso el % de la
 * mezcla. Un proceso que no se escanea por pieza también va con el %.
 * Mecanizado = piezas con una etapa que no es corte ni canto (CNC o especial);
 * con el tilde de perforado de ensamble, también las que van en un módulo.
 * @returns {{ total: number, corte: number, canteado: number, mecanizado: number, armado: number, origen: "despiece"|"estimado" }}
 */
export function panelesOt(proyecto, params, paneles = null) {
  const d = paneles?.porOt?.get(String(proyecto?.ot));
  // Las etapas del plan (las elegidas o las que se reconocen por el nombre)
  const codigos = paneles?.etapasCodigo || params?.etapas || {};
  const codigo = (id) => (codigos[id] != null ? String(codigos[id]) : null);
  const seEscanea = (id) => codigo(id) != null && paneles.codigos.has(codigo(id));
  const perforado = params?.perforado_ensamble !== false;
  if (d && d.total > 0) {
    const total = d.total;
    const sumar = (cond) => d.grupos.reduce((s, g) => s + (cond(g) ? g.n : 0), 0);
    // Canto: la etapa de canteado, o los lados con canto (209) si no se escanea por pieza
    const canteado = seEscanea("canteado") ? sumar((g) => g.etapas.includes(codigo("canteado")))
      : paneles.hayLados ? d.lados : total * pctDe(params?.pct_paneles_canto);
    const fijas = new Set([codigo("corte"), codigo("canteado")].filter((c) => c != null));
    const otraEtapa = (g) => g.etapas.some((c) => !fijas.has(c));
    const mecanizado = seEscanea("mecanizado") ? sumar((g) => otraEtapa(g) || (perforado && g.modulo))
      : total * pctDe(params?.pct_paneles_mecanizado);
    const armado = d.modulo > 0 ? d.modulo : total * pctDe(params?.pct_paneles_armado);
    return { total, corte: total, canteado, mecanizado, armado, origen: "despiece" };
  }
  const mat = materialProduccion(proyecto);
  const total = ((mat.placas || 0) + (mat.fondos || 0)) * (Number(params?.paneles_por_placa) || 0);
  return {
    total,
    corte: total,
    canteado: total * pctDe(params?.pct_paneles_canto),
    mecanizado: total * pctDe(params?.pct_paneles_mecanizado),
    armado: total * pctDe(params?.pct_paneles_armado),
    origen: "estimado",
  };
}

export function horasOt(proyecto, params, { modulosEtiquetas = null, avance = [], piezas = [], paneles = null } = {}) {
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

  const procesos = procesosDe(params);
  const configuradas = !procesos[0]?.legacy;
  const pend = (q) => pendienteEtapa({ ot: proyecto.ot, codigo: q.codigo ?? params.etapas?.[q.id], avance, piezas });
  const doble = params.personas_canteadora === 2;
  const factorCanteadora = doble ? (params.pct_tiempo_canteadora_2 || 100) / 100 : 1;

  // Paneles (02/12): con "Calcular por: Paneles" o si alguna etapa configurada se calcula por paneles
  const porPaneles = usaPaneles(params) ? panelesOt(proyecto, params, paneles) : null;
  // Minutos de cada proceso (de máquina o de puesto), lo hecho y lo que falta
  let base;
  if (configuradas) {
    // Etapas configuradas (09/12): unidades × minutos por unidad de cada etapa
    const DE_PANELES = { todos: "corte", con_canto: "canteado", con_mecanizado: "mecanizado", modulo: "armado" };
    const unidades = (q) => {
      // Una etapa solo de algunos tipos de OT (garlopa solo en Puertas, Tadeo 21/12)
      if (!aplicaATipo(q, tipo)) return 0;
      // Puertas: cada puerta con su marco es un panel (los módulos de la OT)
      if (q.calculo === "paneles" && q.paneles === "puertas") return gabinetes;
      if (q.calculo === "paneles") return porPaneles?.[DE_PANELES[q.paneles] || "corte"] || 0;
      if (q.calculo === "placas") return placas;
      if (q.calculo === "metros_canto") return metros;
      if (q.calculo === "mecanizados") return mecanizados;
      if (q.calculo === "gabinetes") return gabinetes;
      return 1; // tiempo fijo por OT
    };
    base = Object.fromEntries(procesos.map((q) => [q.id, unidades(q) * (q.min_unidad || 0)]));
  } else {
    base = params.modo_calculo === "paneles"
      ? Object.fromEntries(ETAPAS_PLAN.map(({ id }) => [id, (porPaneles[id] || 0) * (params[MIN_PANEL[id]] || 0)]))
      : {
        corte: placas * (params.min_placa || 0),
        canteado: metros * (params.min_metro_canto || 0),
        mecanizado: mecanizados * (params.min_mecanizado || 0),
        armado: gabinetes * (params.min_armado_gabinete || 0),
      };
  }
  const etapas = {};
  let completo = 0; // horas de gente de toda la OT, lo hecho y lo que falta (valorización, 142)
  for (const q of procesos) {
    // O2: lo que la empresa no hace no suma horas (y el plan lo saltea)
    // La canteadora con 2 personas tarda menos (13/12: en cualquier etapa de máquina con "Con 2 personas tarda")
    const b = q.activo === false ? 0 : (base[q.id] || 0) * (q.legacy && q.id === "canteado" ? factorCanteadora : factorDosPersonas(q));
    // Las máquinas ocupan a sus personas (la canteadora con 2 personas: el doble de horas de gente)
    const personas = q.tipo_puesto === "maquina" ? q.personas_maquina || 1 : 1;
    const pendiente = pend(q);
    completo += (b * personas) / 60;
    const maquina = b * pendiente;
    etapas[q.id] = { gente: (maquina * personas) / 60, maquina: maquina / 60, pendiente };
  }
  const total = Object.values(etapas).reduce((s, e) => s + e.gente, 0);
  return { ot: proyecto.ot, tipo, sinDatos: sinDatos && porPaneles?.origen !== "despiece", delMrp: mat.delMrp, algunoDelMrp: mat.algunoDelMrp, placas, metros, mecanizados, origenMecanizados, gabinetes, origenGabinetes, paneles: porPaneles, etapas, total, completo };
}

/** Si el cálculo cuenta paneles: "Calcular por: Paneles" o alguna etapa configurada por paneles. */
export const usaPaneles = (params) => params?.modo_calculo === "paneles" || procesosDe(params).some((q) => !q.legacy && q.calculo === "paneles");

const NOMBRE_MAQUINA = { corte: "Seccionadora", canteado: "Canteadora", mecanizado: "CNC" };

/** Procesos de máquinas que la empresa hace: { id, nombre, cantidad (máquinas) }. */
function maquinasDe(params) {
  return procesosDe(params).filter((q) => q.tipo_puesto === "maquina" && q.activo !== false)
    .map((q) => ({ id: q.id, nombre: q.legacy ? NOMBRE_MAQUINA[q.id] : q.nombre, cantidad: q.puestos || 1 }));
}

/**
 * Procesos que hace la gente (Armado y los que se configuren así), con cuántos pueden trabajar a la vez.
 * personas: un número (todos los operarios, como antes) o, mejor, las
 * personas de cada etapa ({ armado: 5, … }, de personasPorEtapaGente).
 */
function gentesDe(params, personas) {
  const deEtapa = personas && typeof personas === "object" ? personas : null;
  return procesosDe(params).filter((q) => q.tipo_puesto === "gente").map((q) => {
    const tope = (q.max_por_ot || 1) * (q.ot_a_la_vez || 1);
    const hay = deEtapa ? deEtapa[q.id] ?? tope : personas || 1;
    return { q, puestos: Math.max(1, Math.min(tope, hay)) };
  });
}

/**
 * Personas que de verdad tiene cada etapa de gente (Tadeo, 13/12): Armado,
 * los armadores (los de Armado y los sin puesto), no todos los operarios; las
 * otras etapas de gente, los de su puesto. Lo mismo que usan el Gantt y el
 * Balanceo, para que ③, "Qué frena" y el Panel no cuenten gente que no hay.
 * @returns {Record<string, number>|null}  null sin operarios
 */
export function personasPorEtapaGente(operarios, params) {
  if (!operarios?.length) return null;
  const p = personalPlanta(operarios, params);
  return Object.fromEntries(procesosDe(params).filter((q) => q.tipo_puesto === "gente").map((q) => [q.id, personasEtapaGente(p, q.id) || 0]));
}

/**
 * Carga del período contra la capacidad, todo en horas de reloj.
 * nombres (O2): proceso → nombre de la etapa de la empresa (procesosDeEmpresa).
 * @returns {{ necesarias, disponibles, extra, viable, porEtapa, maquinas, cuello, ots }}
 */
export function cargaPeriodo({ ots, params, capacidad, nombres = null }) {
  const ef = (params.eficiencia || 100) / 100;
  const reloj = (h) => h / ef;
  const porEtapa = Object.fromEntries(procesosDe(params).map((q) => [q.id, {
    id: q.id, nombre: nombres?.[q.id] || q.nombre, activo: q.activo !== false,
    gente: reloj(ots.reduce((s, o) => s + (o.etapas[q.id]?.gente || 0), 0)),
    maquina: reloj(ots.reduce((s, o) => s + (o.etapas[q.id]?.maquina || 0), 0)),
  }]));
  const necesarias = Object.values(porEtapa).reduce((s, e) => s + e.gente, 0);
  const disponibles = capacidad.gente;
  const extra = Math.max(0, necesarias - disponibles);

  const maquinas = maquinasDe(params).map((m) => {
    // Las máquinas paradas o fuera de servicio no trabajan (12/11, parte 7)
    const paradas = Math.min(m.cantidad, capacidad.paradas?.[m.id] || 0);
    const cantidad = m.cantidad - paradas;
    const disp = capacidad.maquina * cantidad;
    const nec = porEtapa[m.id].maquina;
    return { id: m.id, nombre: m.nombre, cantidad, paradas, necesarias: nec, disponibles: disp, extra: Math.max(0, nec - disp), uso: disp > 0 ? nec / disp : (nec > 0 ? Infinity : 0) };
  });

  // Armado (Tadeo, 24/11): va de a "OT a la vez en Armado" OT con hasta
  // "máximo de armadores por OT" cada una, así que a la vez arman como mucho
  // esos (o los operarios que haya, si son menos), aunque sobre gente.
  // Lo mismo cada etapa que hace la gente (09/12).
  const gentes = gentesDe(params, capacidad.personasEtapa || capacidad.personas).map(({ q, puestos }) => {
    const disp = capacidad.maquina * puestos;
    const nec = porEtapa[q.id].gente;
    return { id: q.id, nombre: porEtapa[q.id].nombre, activo: porEtapa[q.id].activo, personas: puestos, ots: q.ot_a_la_vez || 1, necesarias: nec, disponibles: disp,
      extra: Math.max(0, nec - disp), uso: disp > 0 ? nec / disp : (nec > 0 ? Infinity : 0) };
  });
  // El de Armado (o la primera etapa de gente): lo que muestran las pantallas de siempre
  const armado = gentes.find((g) => g.id === "armado") || gentes[0]
    || { id: "armado", nombre: "Armado", activo: false, personas: 0, ots: 1, necesarias: 0, disponibles: 0, extra: 0, uso: 0 };

  // Cuello de botella: lo más cargado entre la gente, cada máquina y cada etapa de gente
  const candidatos = [
    { id: "gente", nombre: "Gente", uso: disponibles > 0 ? necesarias / disponibles : (necesarias > 0 ? Infinity : 0), extra },
    ...maquinas.map((m) => ({ id: m.id, nombre: m.nombre, uso: m.uso, extra: m.extra })),
    ...gentes.filter((g) => g.activo).map((g) => ({ id: g.id, nombre: g.nombre, uso: g.uso, extra: g.extra })),
  ];
  const cuello = candidatos.reduce((a, b) => (b.uso > a.uso ? b : a));
  const viable = candidatos.every((c) => c.extra <= 0.0001);
  // Qué parte de las horas de la gente usa el plan (0 a 1)
  const uso = disponibles > 0 ? necesarias / disponibles : null;
  return { necesarias, disponibles, extra, viable, uso, porEtapa, maquinas, armado, gentes, cuello: cuello.uso > 0 ? cuello : null, ots };
}

/**
 * Qué frena toda la carga (Tadeo, 02/12, como su archivo de capacidad): con
 * TODAS las OT tildadas, no solo lo del período en pantalla. Para cada
 * máquina, sus horas de reloj ÷ las máquinas que trabajan; para Armado, las
 * horas ÷ los armadores que pueden trabajar a la vez. Lo que más semanas
 * tarda es el cuello de botella.
 * @param {{ ots: { etapas: Record<string,{gente:number, maquina:number}> }[], params: object, horasSemana: number, personas?: number|Record<string, number>, paradas?: Record<string, number>, nombres?: Record<string,string>|null }} p
 *   horasSemana: horas de reloj de una máquina (o un puesto) en una semana normal
 * @returns {{ procesos: { id, nombre, horas: number, puestos: number, semanas: number }[], cuello: object|null }}
 */
export function cuelloTodaLaCarga({ ots, params, horasSemana, personas = 1, paradas = {}, nombres = null }) {
  const ef = (params.eficiencia || 100) / 100;
  const suma = (id, k) => (ots || []).reduce((s, o) => s + (o?.etapas?.[id]?.[k] || 0), 0) / ef;
  const procesos = maquinasDe(params).map((m) => {
    const puestos = Math.max(0, m.cantidad - Math.min(m.cantidad, paradas?.[m.id] || 0));
    return { id: m.id, nombre: m.nombre, horas: suma(m.id, "maquina"), puestos };
  });
  for (const { q, puestos } of gentesDe(params, personas)) {
    if (q.activo === false) continue;
    procesos.push({ id: q.id, nombre: nombres?.[q.id] || q.nombre, horas: suma(q.id, "gente"), puestos, gente: true });
  }
  for (const p of procesos) {
    const porSemana = horasSemana * p.puestos;
    p.semanas = p.horas <= 0 ? 0 : porSemana > 0 ? p.horas / porSemana : Infinity;
  }
  const cuello = procesos.reduce((a, b) => (!a || b.semanas > a.semanas ? b : a), null);
  return { procesos, cuello: cuello && cuello.semanas > 0 ? cuello : null };
}

/** OT que vienen tildadas: las que tienen fecha objetivo hasta el fin del período (incluye las atrasadas); sin `hasta`, todas las que tienen. */
export function preseleccion(ots, hasta = null) {
  return new Set(ots.filter((p) => p.fecha_objetivo && (!hasta || p.fecha_objetivo <= hasta)).map((p) => p.id));
}

/**
 * Resumen de piezas para el plan (piezas_plan_resumen, migración 260): una
 * fila por OT, juego de etapas y módulo sí/no, ya sumada por la base. Son
 * ~3.000 filas en vez de ~89.000 piezas. Cada fila trae `n` (piezas),
 * `n_lados`, `con_lados` y `modulos` (módulos distintos de la OT);
 * panelesPorOt y modulosPorOt entienden las dos formas.
 * Sin la migración (o si falla la lectura) devuelve null y se leen las piezas.
 * @returns {Promise<object[]|null>}
 */
export async function leerResumenPiezasPlan(leer, filtro, opts = {}) {
  try {
    const r = await leer(`piezas_plan_resumen?${filtro}select=ot,etapas_k,en_modulo,n,n_lados,con_lados,modulos&order=ot.asc,etapas_k.asc,en_modulo.asc`, { ...opts, maxFilas: 50000 });
    if (!r || r.truncado || !Array.isArray(r.data)) return null;
    return r.data.map((f) => ({ ...f, etapas: f.etapas_k ? String(f.etapas_k).split(",") : [] }));
  } catch {
    return null;
  }
}

/**
 * Piezas para el plan: con "Calcular por: Paneles" hacen falta todas las
 * piezas (etapas y lados); si no, alcanza con las que tienen módulo. Sin la
 * migración 209 (lados) se leen sin lados. Nunca falla: sin piezas, vacío.
 * @param {(url: string, o?: object) => Promise<{ data: object[] }>} leer  sbGetAll del cliente o del servidor
 * @param {string} filtro  "empresa_id=eq.X&" o vacío
 * @returns {Promise<object[]>}
 */
export async function leerPiezasPlan(leer, filtro, params, opts = {}) {
  const resumen = await leerResumenPiezasPlan(leer, filtro, opts);
  if (resumen) return resumen;
  const conPaneles = usaPaneles(params);
  const o = { ...opts, maxFilas: conPaneles ? 100000 : 50000 };
  const vacio = () => ({ data: [] });
  if (!conPaneles) return ((await leer(`piezas_ot?${filtro}modulo=not.is.null&select=ot,modulo`, o).catch(vacio)).data) || [];
  const r = await leer(`piezas_ot?${filtro}select=ot,modulo,etapas,lados`, o)
    .catch(() => leer(`piezas_ot?${filtro}select=ot,modulo,etapas`, o))
    .catch(vacio);
  return r.data || [];
}

/** Gabinetes por OT según las etiquetas de módulo (módulos distintos de sus piezas). */
export function modulosPorOt(piezas) {
  const porOt = new Map();
  const yaSumados = new Map();
  for (const p of piezas || []) {
    if (p.modulos != null) { // fila del resumen (migración 260): la base ya contó los módulos distintos
      if (Number(p.modulos) > 0) yaSumados.set(String(p.ot), Number(p.modulos));
      continue;
    }
    const m = String(p.modulo || "").trim();
    if (!m) continue;
    const k = String(p.ot);
    if (!porOt.has(k)) porOt.set(k, new Set());
    porOt.get(k).add(m.toLowerCase());
  }
  return new Map([...[...porOt].map(([k, s]) => [k, s.size]), ...yaSumados]);
}

/** 12,5 → "12,5 h"; 0,04 → "0 h". */
export function fmtH(h) {
  if (!Number.isFinite(h)) return "—";
  return `${(Math.round(h * 10) / 10).toLocaleString("es-AR")} h`;
}

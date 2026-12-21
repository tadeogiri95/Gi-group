// app/lib/planificacion.js — Planificación de la producción de Muebles
// (parte 38; diseño en notes/diseno-planificacion-produccion.md).
// Parámetros de la planta (config_sistema clave "planificacion", uno por
// empresa) y prioridad manual de las OT (proyectos.prioridad, migración 137),
// que gerencia arma arrastrando las OT en una lista. Los mecanizados y los
// gabinetes por placa van por tipo de proyecto (app/lib/tipoProyecto.js).
import { buscarDivision, normalizar, rutaDe } from "./rutas";
import { TIPOS_PROYECTO, TIPO_GLOBAL } from "./tipoProyecto";

export const CLAVE_PLANIFICACION = "planificacion";

/** Etapas que compiten por horas (pinto y lustre no cuentan; el embalaje va en Armado). */
export const ETAPAS_PLAN = [
  { id: "corte", nombre: "Corte", palabras: ["corte", "seccion", "escuadr"] },
  { id: "canteado", nombre: "Canteado", palabras: ["cante", "canto", "enchap"] },
  { id: "mecanizado", nombre: "Mecanizado", palabras: ["mecaniz", "cnc", "perfor"] },
  { id: "armado", nombre: "Armado", palabras: ["armad", "embal"] },
];

/** Con qué se calculan las horas de cada proceso (O2: lo mismo para toda empresa). */
export const CALCULO_PROCESO = { corte: "por placa", canteado: "por metro de canto", mecanizado: "por mecanizado", armado: "por gabinete" };

/**
 * Equivalencia por paneles (Tadeo, 02/12, como su archivo "Capacidad de
 * producción 2026"): cada proceso cuenta los paneles que pasan por él. Corte
 * = todos; Canto = los que llevan canto; Mecanizado = los que llevan CNC o un
 * proceso especial (y, con el tilde, el perforado de ensamble: los que van en
 * un módulo); Armado = los que van en un módulo.
 */
export const CALCULO_PANELES = { corte: "por panel (todos)", canteado: "por panel con canto", mecanizado: "por panel con mecanizado", armado: "por panel que va a un módulo" };

/** Cómo se calculan las horas de las OT. */
export const MODOS_CALCULO = [
  { id: "medidas", label: "Placas, metros y gabinetes", ayuda: "Corte por placa, canto por metro, mecanizado por mecanizado y armado por gabinete." },
  { id: "paneles", label: "Paneles", ayuda: "Cada proceso cuenta los paneles que pasan por él. Si la OT tiene el despiece cargado se cuentan sus piezas; si no, se estima con las placas y la mezcla de abajo." },
];

/** En qué unidad se cargan los tiempos por panel (se guardan siempre en minutos por panel). */
export const UNIDADES_PANEL = [
  { id: "min", label: "Minutos por panel" },
  { id: "hora", label: "Paneles por hora" },
];

/** Parámetro de minutos por panel de cada proceso. */
export const MIN_PANEL = { corte: "min_panel_corte", canteado: "min_panel_canto", mecanizado: "min_panel_mecanizado", armado: "min_panel_armado" };

/** Con qué se calculan las horas de cada proceso según el modo elegido. */
export const calculoProceso = (params, id) => (params?.modo_calculo === "paneles" ? CALCULO_PANELES : CALCULO_PROCESO)[id];

/**
 * Cada parámetro: tipo número con mínimo y máximo. Los tiempos y relaciones
 * arrancan vacíos (los carga Tadeo); las máquinas vienen con lo que hay hoy en
 * la planta (1 seccionadora, 2 CNC, canteadora con 2 personas que tarda la mitad).
 */
export const PARAMETROS = [
  { id: "min_placa", grupo: "tiempos", label: "Tiempo de corte por placa", unidad: "min", ayuda: "Se suman placas y fondos.", min: 0, max: 600 },
  { id: "min_metro_canto", grupo: "tiempos", label: "Tiempo por metro de canto", unidad: "min", ayuda: "Con 1 persona en la canteadora.", min: 0, max: 120 },
  { id: "min_mecanizado", grupo: "tiempos", label: "Tiempo promedio por mecanizado", unidad: "min", ayuda: "Cada proceso de CNC de una placa.", min: 0, max: 600 },
  { id: "min_armado_gabinete", grupo: "tiempos", label: "Tiempo de armado por gabinete", unidad: "min", ayuda: "Incluye el embalaje.", min: 0, max: 1440 },
  // Equivalencia por paneles (02/12): ejemplo del archivo de Tadeo 1,5 / 1,2 / 2 / 3 min por panel
  { id: "min_panel_corte", grupo: "paneles", label: "Corte", unidad: "min por panel", ayuda: "Todos los paneles de la OT.", min: 0, max: 120, panel: true },
  { id: "min_panel_canto", grupo: "paneles", label: "Canto", unidad: "min por panel", ayuda: "Los paneles que llevan canto, con 1 persona en la canteadora.", min: 0, max: 120, panel: true },
  { id: "min_panel_mecanizado", grupo: "paneles", label: "Mecanizado", unidad: "min por panel", ayuda: "Los paneles que llevan CNC o un proceso especial.", min: 0, max: 120, panel: true },
  { id: "min_panel_armado", grupo: "paneles", label: "Armado", unidad: "min por panel", ayuda: "Los paneles que van en un módulo. Incluye el embalaje.", min: 0, max: 120, panel: true },
  // Mezcla de trabajo sep–nov 2026 (archivo de Tadeo): para las OT sin despiece cargado
  { id: "paneles_por_placa", grupo: "paneles", label: "Paneles por placa", unidad: "paneles", ayuda: "Para las OT sin despiece: paneles = (placas + fondos) × este número.", min: 0.1, max: 200, defecto: 14.9 },
  { id: "pct_paneles_canto", grupo: "paneles", label: "Paneles con canto", unidad: "% de los paneles", ayuda: "Para las OT sin despiece (o si el canto no se escanea por pieza).", min: 0, max: 100, defecto: 76 },
  { id: "pct_paneles_mecanizado", grupo: "paneles", label: "Paneles con mecanizado", unidad: "% de los paneles", ayuda: "Para las OT sin despiece (o si el mecanizado no se escanea por pieza). Con el perforado de ensamble incluido.", min: 0, max: 100, defecto: 67 },
  { id: "pct_paneles_armado", grupo: "paneles", label: "Paneles que van a un módulo", unidad: "% de los paneles", ayuda: "Para las OT sin despiece.", min: 0, max: 100, defecto: 67 },
  { id: "eficiencia", grupo: "tiempos", label: "Factor de eficiencia", unidad: "%", ayuda: "Qué parte de la jornada se trabaja de verdad. Uno solo para toda la planta.", min: 1, max: 100 },
  { id: "pct_mecanizado", grupo: "relaciones", label: "Placas que se mecanizan", unidad: "% del total de placas", ayuda: "Solo se usa con el cálculo \"% de placas × mecanizados por placa\".", min: 0, max: 100 },
  // 26/11 (Tadeo): se suma al canto usado de los escaneos al asentarlo en el MRP
  { id: "pct_desperdicio_canto", grupo: "relaciones", label: "Desperdicio de canto", unidad: "%", ayuda: "Se suma a los metros de canto de los escaneos (Materiales → Canto usado).", min: 0, max: 100, defecto: 5 },
  { id: "maquinas_corte", grupo: "maquinas", label: "Seccionadoras", unidad: "máquinas", min: 1, max: 20, entero: true, defecto: 1 },
  { id: "maquinas_cnc", grupo: "maquinas", label: "CNC", unidad: "máquinas", min: 1, max: 20, entero: true, defecto: 2 },
  { id: "personas_canteadora", grupo: "maquinas", label: "Personas en la canteadora", unidad: "personas", min: 1, max: 2, entero: true, defecto: 2 },
  { id: "pct_tiempo_canteadora_2", grupo: "maquinas", label: "Tiempo con 2 personas en la canteadora", unidad: "% del tiempo con 1", ayuda: "50 = tarda la mitad.", min: 10, max: 100, defecto: 50 },
  { id: "max_armadores_ot", grupo: "personal", label: "Máximo de armadores por OT", unidad: "personas", ayuda: "Más que esto en una misma OT se estorban. Los que sobran pueden armar otra OT al mismo tiempo (ver OT a la vez en Armado).", min: 1, max: 20, entero: true, defecto: 4 },
  { id: "ots_armado_paralelo", grupo: "personal", label: "OT a la vez en Armado", unidad: "OT", ayuda: "Si sobran armadores después de llenar una OT, arrancan otra al mismo tiempo. 1 = de a una OT.", min: 1, max: 4, entero: true, defecto: 2 },
];

/** Cómo se cuentan los mecanizados de una OT cuando la planilla no trae MECANIZADOS. */
export const MODOS_MECANIZADO = [
  { id: "tipo", label: "Placas × mecanizados por placa", ayuda: "Todas las placas de la OT llevan los mecanizados por placa de su tipo." },
  { id: "porcentaje", label: "% de placas × mecanizados por placa", ayuda: "Solo el % de placas que se mecanizan lleva los mecanizados por placa de su tipo." },
];

/** Relaciones por tipo de proyecto: mecanizados por placa y gabinetes por placa. */
export const RELACIONES_TIPO = [
  { id: "mec", label: "Mecanizados por placa", min: 0, max: 100 },
  { id: "gab", label: "Gabinetes por placa", min: 0, max: 50 },
];
const TIPOS_CON_GLOBAL = [...TIPOS_PROYECTO, TIPO_GLOBAL];

export const GRUPOS_PARAMETROS = [
  { id: "tiempos", titulo: "⏱ Tiempos de trabajo" },
  { id: "paneles", titulo: "🧩 Tiempos por panel" },
  { id: "relaciones", titulo: "🔗 Relaciones" },
  { id: "maquinas", titulo: "🏭 Máquinas" },
  { id: "personal", titulo: "👷 Operarios por puesto" },
];

/** "0,5" → 0.5; "1.200" → 1200; vacío o texto → null. */
export function leerNumero(texto) {
  let s = String(texto ?? "").replace(/\s/g, "").slice(0, 20);
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** null si el valor sirve; si no, el motivo. Vacío sirve (todavía no cargado). */
export function errorParametro(p, valor) {
  if (valor == null) return null;
  if (!Number.isFinite(valor) || valor < p.min || valor > p.max) return `Entre ${String(p.min).replace(".", ",")} y ${String(p.max).replace(".", ",")}`;
  if (p.entero && !Number.isInteger(valor)) return "Sin decimales";
  return null;
}

/** División que se planifica: la elegida, o la que se llama Muebles. */
export function divisionPlan(divisiones, divisionId) {
  const lista = divisiones || [];
  return lista.find((d) => d.id === divisionId)
    || buscarDivision(lista, "muebles")
    || lista.find((d) => normalizar(d.label).includes("mueble"))
    || null;
}

/**
 * O2 (auditoría 28/11): cada empresa dice qué procesos del plan hace. Los
 * cuatro cálculos son los de GI (placas, metros de canto, mecanizados,
 * gabinetes); uno marcado "no lo hacemos" no suma horas ni ocupa máquinas.
 * Sin marcar nada, como antes: los cuatro.
 */
export const procesoActivo = (params, id) => !(Array.isArray(params?.sin_proceso) && params.sin_proceso.includes(id));

/**
 * Los procesos que hace la empresa, cada uno con el nombre de SU etapa (la
 * elegida en Parámetros, por ejemplo "Seccionado" en vez de "Corte"); si no
 * eligió etapa, el nombre del cálculo.
 * @param {object[]} etapas etapas de la empresa ({ codigo, nombre })
 * @param {Record<string, number|null>} codigos proceso → código de etapa (etapasPlanDe)
 */
export function procesosDeEmpresa(etapas, codigos = {}, params = null) {
  // Etapas configuradas (09/12): cada una con su nombre, en el orden de la línea
  if (Array.isArray(params?.procesos) && params.procesos.length) return params.procesos.map((q) => ({ id: q.id, nombre: q.nombre, calculo: q.nombre }));
  const porCodigo = new Map((etapas || []).map((e) => [Number(e.codigo), e]));
  return ETAPAS_PLAN.filter((ep) => procesoActivo(params, ep.id)).map((ep) => {
    const e = porCodigo.get(Number(codigos?.[ep.id]));
    return { id: ep.id, nombre: e?.nombre || ep.nombre, calculo: ep.nombre };
  });
}

/** Etapa de Gypi para cada etapa del plan: la elegida o la que se le parece por nombre (dentro de la ruta). */
export function etapasPlanDe(etapas, division, elegidas = {}) {
  const productivas = (etapas || []).filter((e) => e.codigo > 0);
  const ruta = rutaDe(division);
  const candidatas = ruta.length ? productivas.filter((e) => ruta.includes(e.codigo)) : productivas;
  const usadas = new Set();
  const out = {};
  for (const ep of ETAPAS_PLAN) {
    const elegida = productivas.find((e) => e.codigo === Number(elegidas?.[ep.id]));
    const parecida = candidatas.find((e) => !usadas.has(e.codigo) && ep.palabras.some((w) => normalizar(e.nombre).includes(w)));
    const etapa = elegida || parecida || null;
    if (etapa) usadas.add(etapa.codigo);
    out[ep.id] = etapa ? etapa.codigo : null;
  }
  return out;
}

/** Lo guardado en config_sistema, completo y limpio (lo inválido queda vacío). */
export function normalizarParametros(valor) {
  const v = valor && typeof valor === "object" ? valor : {};
  const out = {};
  for (const p of PARAMETROS) {
    const n = typeof v[p.id] === "number" ? v[p.id] : leerNumero(v[p.id]);
    out[p.id] = n != null && !errorParametro(p, n) ? n : (p.defecto ?? null);
  }
  out.modo_calculo = MODOS_CALCULO.some((m) => m.id === v.modo_calculo) ? v.modo_calculo : "medidas";
  out.unidad_panel = UNIDADES_PANEL.some((u) => u.id === v.unidad_panel) ? v.unidad_panel : "min";
  // Sin tocar, como en el archivo: el perforado de ensamble cuenta como mecanizado
  out.perforado_ensamble = v.perforado_ensamble !== false;
  out.modo_mecanizado = MODOS_MECANIZADO.some((m) => m.id === v.modo_mecanizado) ? v.modo_mecanizado : "tipo";
  // Sin cargar, cada tipo arranca con los valores del estudio de la planta
  out.por_tipo = Object.fromEntries(TIPOS_CON_GLOBAL.map((t) => [t.id, Object.fromEntries(RELACIONES_TIPO.map((r) => {
    const raw = v.por_tipo?.[t.id]?.[r.id];
    const n = typeof raw === "number" ? raw : leerNumero(raw);
    return [r.id, n != null && !errorParametro(r, n) ? n : t[r.id]];
  }))]));
  out.division_id = typeof v.division_id === "string" ? v.division_id : null;
  // Tadeo, 21/12: gente de otra división con 2° o 3° puesto en esta línea (apagado = no cuenta, como antes)
  out.refuerzo_otras = v.refuerzo_otras === true;
  out.feriados = normalizarFeriados(v.feriados);
  out.instalacion = normalizarInstalacion(v.instalacion);
  out.diseno_tecnica = normalizarDisenoTecnica(v.diseno_tecnica);
  out.sin_proceso = ETAPAS_PLAN.map((ep) => ep.id).filter((id) => Array.isArray(v.sin_proceso) && v.sin_proceso.includes(id));
  out.etapas = Object.fromEntries(ETAPAS_PLAN.map((ep) => {
    const c = Number(v.etapas?.[ep.id]);
    return [ep.id, Number.isInteger(c) && c > 0 ? c : null];
  }));
  return out;
}

// ─── Instalación (parte 42; app/lib/instalacionPlan.js) ─────────────────────

export const PERSONAS_POR_DEFECTO = 2;
export const LIMITES_INSTALACION = {
  gab_por_dia: { min: 0.1, max: 100 },
  personas: { min: 1, max: 20 },
  dias: { min: 0.5, max: 200 },
};

const numeroInst = (v) => (typeof v === "number" ? v : leerNumero(v));
const dentroInst = (n, { min, max }) => n != null && Number.isFinite(n) && n >= min && n <= max;

/** valor.instalacion de la config, limpio: { personas_por_ot, gab_por_dia: { tipo: n|null } }. Sin cargar = vacío. */
export function normalizarInstalacion(valor) {
  const v = valor && typeof valor === "object" ? valor : {};
  const personas = numeroInst(v.personas_por_ot);
  return {
    personas_por_ot: dentroInst(personas, LIMITES_INSTALACION.personas) && Number.isInteger(personas) ? personas : PERSONAS_POR_DEFECTO,
    gab_por_dia: Object.fromEntries(TIPOS_CON_GLOBAL.map((t) => {
      const n = numeroInst(v.gab_por_dia?.[t.id]);
      return [t.id, dentroInst(n, LIMITES_INSTALACION.gab_por_dia) ? n : null];
    })),
  };
}

// ─── Diseño y Técnica (parte 47; app/lib/disenoTecnicaPlan.js) ─────────────

/** Días hábiles de Diseño de cada OT si no se cargó otra cosa (Tadeo, 05/11). */
export const DIAS_DISENO_DEFECTO = 10;
/** Jornada de las arquitectas: lunes a viernes de 8:30 a 17:30. */
export const HORAS_DIA_DEFECTO = 9;
export const CLASES_DT = ["A", "B", "C"];
export const LIMITES_DT = {
  dias_diseno: { min: 0.5, max: 200 },
  horas_tecnica: { min: 0.5, max: 1000 },
  horas_dia: { min: 1, max: 24 },
  pct_tecnica: { min: 0, max: 100 },
};
export const MAX_ARQUITECTAS = 20;

/**
 * valor.diseno_tecnica de la config, limpio:
 * { dias_diseno, horas_dia, horas: { tipo: { A, B, C } }, arquitectas: [{ id, pct_tecnica }] }.
 * Las horas de Técnica arrancan vacías (Tadeo no tiene valores de arranque).
 * pct_tecnica: qué parte de su tiempo hace Técnica; el resto, Diseño.
 */
export function normalizarDisenoTecnica(valor) {
  const v = valor && typeof valor === "object" ? valor : {};
  const dias = numeroInst(v.dias_diseno);
  const horasDia = numeroInst(v.horas_dia);
  const vistas = new Set();
  const arquitectas = [];
  for (const a of Array.isArray(v.arquitectas) ? v.arquitectas : []) {
    const id = String(a?.id ?? "").trim().slice(0, 64);
    const pct = numeroInst(a?.pct_tecnica);
    if (!id || vistas.has(id) || !dentroInst(pct, LIMITES_DT.pct_tecnica) || !Number.isInteger(pct)) continue;
    vistas.add(id);
    arquitectas.push({ id, pct_tecnica: pct });
    if (arquitectas.length >= MAX_ARQUITECTAS) break;
  }
  return {
    dias_diseno: dentroInst(dias, LIMITES_DT.dias_diseno) && Number.isInteger(dias * 2) ? dias : DIAS_DISENO_DEFECTO,
    horas_dia: dentroInst(horasDia, LIMITES_DT.horas_dia) && Number.isInteger(horasDia * 2) ? horasDia : HORAS_DIA_DEFECTO,
    horas: Object.fromEntries(TIPOS_CON_GLOBAL.map((t) => [t.id, Object.fromEntries(CLASES_DT.map((c) => {
      const n = numeroInst(v.horas?.[t.id]?.[c]);
      return [c, dentroInst(n, LIMITES_DT.horas_tecnica) && Number.isInteger(n * 2) ? n : null];
    }))])),
    arquitectas,
  };
}

/**
 * Feriados de la empresa (Tadeo, 01/11): [{ fecha: "AAAA-MM-DD", nombre }],
 * sin repetir y por fecha. Ese día no se planifica aunque la grilla tenga horas.
 */
export function normalizarFeriados(lista) {
  const m = new Map();
  for (const f of Array.isArray(lista) ? lista : []) {
    const fecha = String(f?.fecha || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) continue;
    m.set(fecha, { fecha, nombre: String(f?.nombre || "").trim().slice(0, 60) });
  }
  return [...m.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Parámetros que todavía faltan para poder calcular la carga. */
/** O2: de qué proceso es cada parámetro (si la empresa no lo hace, no hace falta). */
const PROCESO_DE_PARAMETRO = {
  min_placa: "corte", min_metro_canto: "canteado", min_mecanizado: "mecanizado", pct_mecanizado: "mecanizado", min_armado_gabinete: "armado",
  min_panel_corte: "corte", min_panel_canto: "canteado", min_panel_mecanizado: "mecanizado", min_panel_armado: "armado",
};
/** Los tiempos que usa solo un modo de cálculo (el otro no los necesita). */
const SOLO_MEDIDAS = new Set(["min_placa", "min_metro_canto", "min_mecanizado", "min_armado_gabinete", "pct_mecanizado"]);

export function parametrosFaltantes(params) {
  const paneles = params?.modo_calculo === "paneles";
  return PARAMETROS
    .filter((p) => (paneles ? !SOLO_MEDIDAS.has(p.id) : !p.panel))
    .filter((p) => !PROCESO_DE_PARAMETRO[p.id] || procesoActivo(params, PROCESO_DE_PARAMETRO[p.id]))
    .filter((p) => params?.[p.id] == null && (p.id !== "pct_mecanizado" || params?.modo_mecanizado === "porcentaje"))
    .map((p) => (p.panel ? `Tiempo por panel de ${p.label}` : p.label));
}

/** Mecanizados y gabinetes por placa del tipo (o del promedio si la OT no tiene tipo). */
export function relacionesTipo(params, tipoId) {
  return params?.por_tipo?.[tipoId] || params?.por_tipo?.global || { mec: TIPO_GLOBAL.mec, gab: TIPO_GLOBAL.gab };
}

// ─── Prioridad ──────────────────────────────────────────────────────────────

const conPrioridad = (p) => Number.isInteger(p?.prioridad) && p.prioridad > 0;

/** OT de la división que se pueden planificar: abiertas y sin terminar en la planilla. */
export function otsPlanificables(proyectos, divisiones, division) {
  return (proyectos || []).filter((p) => {
    if (p.estado === "cerrado" || p.terminado_planilla === true) return false;
    if (!division) return true;
    const d = buscarDivision(divisiones, p.division);
    return d ? d.id === division.id : false;
  });
}

const numeroOt = (ot) => Number(String(ot).replace(/\D/g, "")) || 0;

/** OT que coinciden con lo buscado (número, cliente, proyecto o descripción; sin importar tildes ni mayúsculas). Vacío = todas. */
export function buscarOts(ots, texto) {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return ots || [];
  return (ots || []).filter((p) => {
    const t = normalizar([p.ot, p.cliente, p.proyecto, p.obra, p.descripcion].filter(Boolean).join(" "));
    return palabras.every((w) => t.includes(w));
  });
}

/** Las OT tildadas arriba (Tadeo, 27/10: "para poder verlas rápidamente"); dentro de cada grupo, el orden de antes. */
export function tildadasPrimero(ots, elegidas) {
  const lista = ots || [];
  return [...lista.filter((p) => elegidas.has(p.id)), ...lista.filter((p) => !elegidas.has(p.id))];
}

/** Tilda todas las OT de la lista, o las destilda si ya estaban todas tildadas. El resto queda como estaba. */
export function tildarTodas(elegidas, lista) {
  const n = new Set(elegidas);
  const todas = lista.length > 0 && lista.every((p) => n.has(p.id));
  for (const p of lista) { if (todas) n.delete(p.id); else n.add(p.id); }
  return n;
}

/** Primero las que tienen prioridad manual (1 arriba), después por semana objetivo y número de OT. */
export function ordenarPorPrioridad(ots) {
  return [...(ots || [])].sort((a, b) => {
    const pa = conPrioridad(a), pb = conPrioridad(b);
    if (pa !== pb) return pa ? -1 : 1;
    if (pa && a.prioridad !== b.prioridad) return a.prioridad - b.prioridad;
    const fa = a.fecha_objetivo || "9999", fb = b.fecha_objetivo || "9999";
    if (fa !== fb) return fa < fb ? -1 : 1;
    return numeroOt(a.ot) - numeroOt(b.ot);
  });
}

/**
 * Mueve una OT de un lugar a otro de la lista ordenada. Quedan con prioridad
 * las de arriba hasta donde cayó (o hasta la última que ya tenía); las de más
 * abajo siguen por semana. Devuelve la lista nueva con su prioridad.
 */
export function moverOt(lista, desde, hasta) {
  if (desde === hasta || desde < 0 || desde >= lista.length) return lista;
  const destino = Math.max(0, Math.min(lista.length - 1, hasta));
  const nueva = [...lista];
  const [movida] = nueva.splice(desde, 1);
  nueva.splice(destino, 0, movida);
  const antes = lista.filter(conPrioridad).length + (conPrioridad(movida) ? 0 : 1);
  const largo = Math.min(nueva.length, Math.max(antes, destino + 1));
  return nueva.map((p, i) => ({ ...p, prioridad: i < largo ? i + 1 : null }));
}

/** Saca la prioridad manual de una OT: las de abajo suben un lugar. */
export function quitarPrioridad(lista, id) {
  const resto = lista.filter((p) => p.id !== id);
  let n = 0;
  const conNumero = resto.map((p) => (conPrioridad(p) ? { ...p, prioridad: ++n } : { ...p, prioridad: null }));
  const quitada = lista.find((p) => p.id === id);
  return ordenarPorPrioridad([...conNumero, ...(quitada ? [{ ...quitada, prioridad: null }] : [])]);
}

/** Las OT cuya prioridad cambió: [{ id, prioridad }]. */
export function cambiosPrioridad(antes, despues) {
  const previa = new Map((antes || []).map((p) => [p.id, conPrioridad(p) ? p.prioridad : null]));
  return (despues || [])
    .map((p) => ({ id: p.id, prioridad: conPrioridad(p) ? p.prioridad : null }))
    .filter((c) => previa.get(c.id) !== c.prioridad);
}

/**
 * Número escrito a mano en una OT (Tadeo, 29/10: los números los pone solo
 * quien los escribe o ⚡). La OT queda en ese lugar entre las que ya tenían
 * número, que se renumeran seguidas; las sin número siguen sin número.
 */
export function numerarOt(lista, id, n) {
  const numeradas = (lista || []).filter((p) => conPrioridad(p) && p.id !== id);
  const movida = (lista || []).find((p) => p.id === id);
  if (!movida) return lista;
  numeradas.splice(Math.max(0, Math.min(numeradas.length, n - 1)), 0, movida);
  const nuevo = new Map(numeradas.map((p, i) => [p.id, i + 1]));
  return ordenarPorPrioridad(lista.map((p) => ({ ...p, prioridad: nuevo.get(p.id) ?? null })));
}

/**
 * La lista con el orden armado a mano (arrastrando en ② o en el Gantt), sin
 * números: las OT de `ids` toman, en ese orden, los lugares que ocupaban en la
 * lista; las demás (OT nuevas) se quedan donde las pone la prioridad y la semana.
 */
export function conOrdenManual(lista, ids) {
  if (!ids?.length) return lista || [];
  const pos = new Map(ids.map((id, i) => [String(id), i]));
  const enManual = (lista || []).filter((p) => pos.has(String(p.id))).sort((a, b) => pos.get(String(a.id)) - pos.get(String(b.id)));
  let k = 0;
  return (lista || []).map((p) => (pos.has(String(p.id)) ? enManual[k++] : p));
}

/** Números de OT en el orden de un plan guardado (el lugar de su primer renglón). */
export function ordenDelPlan(items) {
  const lugar = new Map();
  for (const i of items || []) {
    const ot = String(i.ot), o = Number(i.orden) || 0;
    const previo = lugar.get(ot);
    if (!previo || o < previo.o || (o === previo.o && i.fecha < previo.f)) lugar.set(ot, { o, f: i.fecha });
  }
  return [...lugar].sort((a, b) => a[1].o - b[1].o || a[1].f.localeCompare(b[1].f)).map(([ot]) => ot);
}

/** La semana objetivo ya terminó (su último día es anterior a hoy). */
export const semanaVencida = (p, hoy) => !!p?.fecha_objetivo && p.fecha_objetivo < hoy;

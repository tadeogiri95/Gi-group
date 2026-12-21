// app/lib/puestosTrabajo.js — 🪪 Puestos de trabajo por área y nivel (pedido
// de Tadeo, 21/12; migración 249; /api/puestos; Más → Configuración →
// Puestos). Cada empresa arma su catálogo: áreas, niveles y puestos con su
// ficha. Arranca con una plantilla sugerida que después se edita.
//
// Parte 1 del plan: solo el catálogo. La ficha de las personas, la matriz de
// polivalencia con grados y el organigrama vienen en las partes 2 a 4.

import { normalizarPlanEtapa } from "./etapasProduccion";
import { SIN_ETAPA } from "./cargaPlanta";

/** Roles de Gypi que un nivel puede sugerir (el permiso se sigue eligiendo aparte). */
export const ROLES_SUGERIDOS = {
  operativo: "Operario",
  administrativo: "Administración",
  supervisor: "Supervisor",
  gerencial: "Dueño",
};

/** Los campos de la ficha que son listas (un renglón por cosa). */
export const LISTAS_PUESTO = [
  { campo: "tareas", nombre: "Tareas principales" },
  { campo: "requisitos", nombre: "Requisitos" },
  { campo: "competencias", nombre: "Competencias" },
  { campo: "seguridad", nombre: "Seguridad y protección" },
  { campo: "induccion", nombre: "Inducción (lo que aprende al entrar)" },
];

const MAX_ITEMS = 20;
const MAX_ITEM = 200;

// ─── Plantilla sugerida ─────────────────────────────────────────────────────

export const PLANTILLA_AREAS = [
  { clave: "direccion", nombre: "Dirección", icono: "🏛️", descripcion: "Rumbo de la empresa y decisiones grandes" },
  { clave: "comercial", nombre: "Comercial", icono: "🤝", descripcion: "Ventas, presupuestos y atención al cliente" },
  { clave: "dyt", nombre: "Diseño y Técnica", icono: "📐", descripcion: "Diseño, relevamiento, planos, despiece y necesidades" },
  { clave: "compras", nombre: "Compras", icono: "🛒", descripcion: "Pedidos, proveedores y recepción" },
  { clave: "produccion", nombre: "Producción", icono: "🏭", descripcion: "La planta: cada etapa de la línea" },
  { clave: "logistica", nombre: "Logística", icono: "🚚", descripcion: "Depósito, carga, viajes y choferes" },
  { clave: "instalacion", nombre: "Instalación", icono: "🔧", descripcion: "Montaje en obra, actas y pendientes" },
  { clave: "mantenimiento", nombre: "Mantenimiento", icono: "🛠️", descripcion: "Máquinas, vehículos y edificio" },
  { clave: "administracion", nombre: "Administración y Finanzas", icono: "💼", descripcion: "Pagos, cobros, caja, contabilidad y sueldos" },
  { clave: "rrhh", nombre: "Recursos Humanos", icono: "👥", descripcion: "Personal, legajos, inducción y capacitación" },
];

export const PLANTILLA_NIVELES = [
  { clave: "n1", orden: 1, nombre: "Ayudante / Aprendiz", rol_sugerido: "operativo", descripcion: "Aprende el puesto y trabaja con ayuda" },
  { clave: "n2", orden: 2, nombre: "Operativo / Oficial", rol_sugerido: "operativo", descripcion: "Hace el puesto solo, con buena calidad" },
  { clave: "n3", orden: 3, nombre: "Oficial especializado / Referente", rol_sugerido: "operativo", descripcion: "Domina el puesto, resuelve problemas y enseña" },
  { clave: "n4", orden: 4, nombre: "Supervisor / Jefe de sector", rol_sugerido: "supervisor", descripcion: "Organiza a un equipo y responde por su sector" },
  { clave: "n5", orden: 5, nombre: "Gerente / Responsable de área", rol_sugerido: "supervisor", descripcion: "Responde por los resultados de un área" },
  { clave: "n6", orden: 6, nombre: "Dirección", rol_sugerido: "gerencial", descripcion: "Conduce la empresa" },
];

const P = (clave, nombre, area, nivel, reporta, mision, tareas = []) => ({ clave, nombre, area, nivel, reporta, mision, tareas });

export const PLANTILLA_PUESTOS = [
  P("dueno", "Dueño / Director", "direccion", "n6", null, "Fijar el rumbo de la empresa y tomar las decisiones grandes.",
    ["Definir objetivos y presupuesto anual", "Aprobar pagos e inversiones", "Seguir los números del mes", "Conducir a los responsables de área"]),
  P("com_gerente", "Gerente Comercial", "comercial", "n5", "dueno", "Conseguir ventas rentables y clientes conformes.",
    ["Fijar precios y condiciones", "Seguir presupuestos enviados y cerrados", "Atender a los clientes grandes"]),
  P("com_vendedor", "Vendedor/a", "comercial", "n2", "com_gerente", "Atender a los clientes y convertir consultas en ventas.",
    ["Atender consultas y visitas", "Pasar el pedido a Diseño y Técnica", "Hacer el seguimiento de cada presupuesto"]),
  P("com_presupuestista", "Presupuestista", "comercial", "n2", "com_gerente", "Armar presupuestos correctos y a tiempo.",
    ["Computar materiales y horas en el Presupuestero", "Revisar márgenes antes de enviar", "Actualizar precios de referencia"]),
  P("dyt_jefe", "Jefe/a de Diseño y Técnica", "dyt", "n4", "dueno", "Que cada OT llegue a la planta bien definida y a tiempo.",
    ["Repartir y priorizar los proyectos", "Revisar planos y despieces", "Seguir el Gantt de Diseño y Técnica"]),
  P("dyt_disenador", "Diseñador/a", "dyt", "n2", "dyt_jefe", "Diseñar el proyecto que pidió el cliente.",
    ["Relevar o recibir medidas", "Dibujar el proyecto (SketchUp)", "Presentar el diseño al cliente"]),
  P("dyt_relevador", "Relevador/a", "dyt", "n2", "dyt_jefe", "Tomar medidas de obra exactas.",
    ["Ir a obra y medir", "Registrar fotos y observaciones", "Avisar desvíos de la obra"]),
  P("dyt_tecnico", "Proyectista técnico/a (despiece)", "dyt", "n3", "dyt_jefe", "Pasar el diseño a piezas fabricables.",
    ["Armar la planilla de despiece", "Cargar las necesidades de material", "Pasar las piezas a Gypi"]),
  P("compras_resp", "Responsable de Compras", "compras", "n4", "dueno", "Que el material llegue a tiempo, al mejor precio.",
    ["Aprobar órdenes de compra", "Negociar con proveedores", "Controlar facturas contra lo recibido"]),
  P("compras_comprador", "Comprador/a", "compras", "n2", "compras_resp", "Comprar lo que pide la planta y la obra.",
    ["Pedir cotizaciones", "Armar las órdenes de compra", "Seguir las entregas"]),
  P("prod_gerente", "Gerente de Producción", "produccion", "n5", "dueno", "Cumplir el plan de producción con calidad y costo.",
    ["Aprobar la planificación semanal", "Seguir el Panel de control", "Decidir horas extra y prioridades"]),
  P("prod_jefe", "Jefe de planta", "produccion", "n4", "prod_gerente", "Que la línea trabaje ordenada y sin paradas.",
    ["Repartir la gente por etapa cada día", "Resolver problemas en la línea", "Controlar avance y calidad de las OT"]),
  P("prod_cnc", "Programador CNC", "produccion", "n3", "prod_jefe", "Preparar los programas del CNC sin errores.",
    ["Programar el mecanizado de cada OT", "Ajustar herramientas y parámetros", "Enseñar a los operarios CNC"]),
  P("prod_ayudante", "Ayudante de planta", "produccion", "n1", "prod_jefe", "Ayudar en la etapa que haga falta mientras aprende.",
    ["Mover piezas entre etapas", "Ayudar al operario de cada máquina", "Mantener limpio el puesto"]),
  P("log_resp", "Responsable de Logística", "logistica", "n4", "dueno", "Que cada entrega llegue completa y a tiempo.",
    ["Armar los viajes", "Controlar remitos firmados", "Seguir el estado de los vehículos"]),
  P("log_chofer", "Chofer", "logistica", "n2", "log_resp", "Llevar la carga sana y a tiempo.",
    ["Cargar según la hoja de carga", "Hacer firmar el remito", "Avisar fallas del vehículo"]),
  P("log_deposito", "Pañolero / Depósito", "logistica", "n2", "log_resp", "Tener el material ordenado y el stock al día.",
    ["Recibir el material", "Entregar material con OT", "Contar el stock"]),
  P("inst_jefe", "Jefe de instalaciones", "instalacion", "n4", "dueno", "Que cada obra se termine bien y sin pendientes.",
    ["Organizar las cuadrillas", "Seguir los pendientes de obra", "Hacer firmar las actas"]),
  P("inst_lider", "Instalador líder", "instalacion", "n3", "inst_jefe", "Conducir la cuadrilla en la obra.",
    ["Organizar el trabajo del día en obra", "Resolver problemas con el cliente", "Cargar avance y fotos"]),
  P("inst_instalador", "Instalador", "instalacion", "n2", "inst_jefe", "Montar los muebles en obra con calidad.",
    ["Descargar y controlar bultos", "Montar y regular", "Anotar lo que quedó pendiente"]),
  P("inst_ayudante", "Ayudante de instalación", "instalacion", "n1", "inst_lider", "Ayudar en el montaje mientras aprende.",
    ["Descargar y mover bultos", "Ayudar en el montaje", "Dejar la obra limpia"]),
  P("mant_tecnico", "Técnico de máquinas", "mantenimiento", "n3", "prod_jefe", "Que las máquinas no se paren.",
    ["Cumplir el plan preventivo", "Arreglar fallas", "Pedir repuestos a tiempo"]),
  P("mant_general", "Mantenimiento general", "mantenimiento", "n2", "mant_tecnico", "Mantener edificio e instalaciones en condiciones.",
    ["Arreglos de edificio", "Ayudar en el preventivo", "Registrar cada arreglo"]),
  P("adm_resp", "Responsable de Administración", "administracion", "n5", "dueno", "Tener los números en orden y al día.",
    ["Cerrar el mes", "Controlar pagos y cobros", "Preparar los informes para Dirección"]),
  P("adm_contable", "Administración contable", "administracion", "n3", "adm_resp", "Cargar y ordenar la información contable.",
    ["Cargar facturas y extractos", "Armar órdenes de pago", "Conciliar bancos"]),
  P("adm_administrativo", "Administrativo/a", "administracion", "n2", "adm_resp", "Hacer las tareas de oficina del día a día.",
    ["Atender proveedores y clientes", "Ordenar comprobantes", "Cargar datos en Gypi"]),
  P("adm_caja", "Responsable de caja", "administracion", "n2", "adm_resp", "Que la caja chica cierre sin diferencias.",
    ["Cargar cada gasto con su ticket", "Registrar la plata que entra", "Rendir la caja"]),
  P("rrhh_resp", "Responsable de RR HH", "rrhh", "n4", "dueno", "Que cada puesto tenga a la persona indicada y capacitada.",
    ["Búsqueda e ingreso de personal", "Inducción y capacitación", "Legajos, vacaciones e indicadores"]),
];

// ─── Producción: un puesto por etapa ────────────────────────────────────────

const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Nombre del puesto según la etapa (si no coincide con ninguno, "Operario de …")
const NOMBRES_ETAPA = [
  [/seccion|corte/, "Operario de seccionadora"],
  [/cante|canto/, "Canteador/a"],
  [/mecaniz|cnc|router/, "Operario CNC"],
  [/armad/, "Armador/a"],
  [/lustr|pintur|laca/, "Lustrador/a"],
  [/control|calidad/, "Control de calidad"],
  [/embal/, "Embalador/a"],
  [/instala/, "Instalador"],
];

/** "Operario de seccionadora" para la etapa Corte, etc. */
export function nombrePuestoDeEtapa(etapa) {
  const n = sinTildes(etapa?.nombre);
  const hallado = NOMBRES_ETAPA.find(([re]) => re.test(n));
  if (hallado) return hallado[1];
  const nombre = String(etapa?.nombre || etapa?.codigo || "la etapa").trim();
  return `Operario de ${nombre.charAt(0).toLowerCase()}${nombre.slice(1)}`;
}

/**
 * Cuántas personas usa la planificación en la etapa (Configuración → Etapas):
 * máquinas × personas por máquina, o personas por OT × OT a la vez. Una etapa
 * puede tener varios lugares del mismo puesto (Tadeo, 21/12: 2 en la pegadora
 * de canto, 4 en Armado): eso es la dotación. null si la etapa no se planifica.
 */
export function dotacionDeEtapa(etapa) {
  const p = normalizarPlanEtapa(etapa?.plan);
  if (!p.planifica) return null;
  return p.tipo_puesto === "maquina" ? p.puestos * p.personas_maquina : p.max_por_ot * p.ot_a_la_vez;
}

/** Etapas de planta que todavía no tienen un puesto ligado. */
export function etapasSinPuesto(etapas = [], puestos = []) {
  // etapas.codigo es un número y puestos_trabajo.etapa_codigo, texto
  const ligadas = new Set(puestos.map((p) => p.etapa_codigo).filter(Boolean).map(String));
  return etapas
    .filter((e) => e?.codigo != null && e.codigo !== "" && e.activa !== false && !ligadas.has(String(e.codigo)))
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
}

/** Puestos nuevos (sin id) para las etapas que no tienen uno. */
export function puestosDesdeEtapas(etapas = [], puestos = [], { area_id = null, nivel_id = null, reporta_a = null } = {}) {
  return etapasSinPuesto(etapas, puestos).map((e, i) => ({
    nombre: nombrePuestoDeEtapa(e),
    area_id, nivel_id, reporta_a,
    etapa_codigo: String(e.codigo),
    dotacion: dotacionDeEtapa(e),
    mision: `Hacer la etapa ${e.nombre || e.codigo} de cada OT con la calidad y el tiempo previstos.`,
    tareas: [`Hacer ${e.nombre || e.codigo} según la OT y el plano`, "Escanear o registrar lo que pasa por su puesto", "Avisar fallas de máquina y defectos", "Mantener el puesto limpio y ordenado"],
    seguridad: ["Usar los elementos de protección del puesto"],
    orden: 100 + i,
  }));
}

/** Dónde se cuelgan los puestos de etapa: el área de Producción, nivel 2 y el Jefe de planta. */
export function destinoEtapas({ areas = [], niveles = [], puestos = [] } = {}) {
  const area = areas.find((a) => /producci/.test(sinTildes(a.nombre)) && a.activa !== false) || null;
  const ordenados = [...niveles].filter((n) => n.activo !== false).sort((a, b) => a.orden - b.orden);
  const nivel = ordenados.find((n) => n.orden === 2) || ordenados[1] || ordenados[0] || null;
  const jefe = puestos.find((p) => /jefe de planta|jefe de produccion/.test(sinTildes(p.nombre))) || null;
  return { area_id: area?.id ?? null, nivel_id: nivel?.id ?? null, reporta_a: jefe?.id ?? null };
}

/**
 * La plantilla completa con ids ya puestos (para insertar de una vez):
 * áreas, niveles y puestos, más los de cada etapa de la planta.
 * @param {() => string} nuevoId  p. ej. crypto.randomUUID
 */
export function armarPlantilla(etapas = [], nuevoId) {
  const idArea = {}; const idNivel = {}; const idPuesto = {};
  const areas = PLANTILLA_AREAS.map((a, i) => {
    idArea[a.clave] = nuevoId();
    return { id: idArea[a.clave], nombre: a.nombre, icono: a.icono, descripcion: a.descripcion, orden: i + 1 };
  });
  const niveles = PLANTILLA_NIVELES.map((n) => {
    idNivel[n.clave] = nuevoId();
    return { id: idNivel[n.clave], nombre: n.nombre, descripcion: n.descripcion, orden: n.orden, rol_sugerido: n.rol_sugerido };
  });
  for (const p of PLANTILLA_PUESTOS) idPuesto[p.clave] = nuevoId();
  const puestos = PLANTILLA_PUESTOS.map((p, i) => ({
    id: idPuesto[p.clave], nombre: p.nombre, area_id: idArea[p.area], nivel_id: idNivel[p.nivel],
    reporta_a: p.reporta ? idPuesto[p.reporta] : null, mision: p.mision, tareas: p.tareas, orden: i + 1,
  }));
  // Si la empresa no cargó etapas, van los puestos típicos de una línea de muebles
  const lineas = etapas.some((e) => e?.codigo && e.activa !== false) ? etapas
    : ["Corte", "Canteado", "Mecanizado", "Armado", "Lustre", "Embalaje"].map((nombre, i) => ({ nombre, orden: i, codigo: `_${i}` }));
  const deEtapas = puestosDesdeEtapas(lineas, [], { area_id: idArea.produccion, nivel_id: idNivel.n2, reporta_a: idPuesto.prod_jefe })
    .map((p) => ({ ...p, id: nuevoId(), etapa_codigo: p.etapa_codigo.startsWith("_") ? null : p.etapa_codigo }));
  return { areas, niveles, puestos: [...puestos, ...deEtapas] };
}

// ─── Validación (servidor y pantalla) ──────────────────────────────────────

const texto = (v, max) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
};
const entero = (v, min, max) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** Lista de renglones: acepta un array o un texto con un renglón por cosa. */
export function lista(v) {
  const items = Array.isArray(v) ? v : String(v ?? "").split(/\r?\n/);
  return items.map((x) => String(x ?? "").replace(/^\s*[-•·*]\s*/, "").trim().slice(0, MAX_ITEM)).filter(Boolean).slice(0, MAX_ITEMS);
}

/** Campos que se guardan de cada tipo, limpios. Devuelve { fila } o { error }. */
export function limpiar(tipo, d = {}) {
  const nombre = texto(d.nombre, tipo === "puesto" ? 100 : 80);
  if (!nombre) return { error: "Poné un nombre" };
  if (tipo === "area") {
    return { fila: { nombre, icono: texto(d.icono, 16), color: texto(d.color, 40), descripcion: texto(d.descripcion, 300),
      orden: entero(d.orden, -999, 9999) ?? 0, responsable_id: d.responsable_id || null, activa: d.activa !== false } };
  }
  if (tipo === "nivel") {
    const rol = d.rol_sugerido && ROLES_SUGERIDOS[d.rol_sugerido] ? d.rol_sugerido : null;
    return { fila: { nombre, descripcion: texto(d.descripcion, 300), orden: entero(d.orden, -999, 9999) ?? 0, rol_sugerido: rol, activo: d.activo !== false } };
  }
  if (tipo === "puesto") {
    const fila = {
      nombre, area_id: d.area_id || null, nivel_id: d.nivel_id || null, reporta_a: d.reporta_a || null,
      mision: texto(d.mision, 500), dotacion: entero(d.dotacion, 0, 999),
      etapa_codigo: texto(d.etapa_codigo, 40), maquina_id: entero(d.maquina_id, 1, Number.MAX_SAFE_INTEGER),
      orden: entero(d.orden, -999, 9999) ?? 0, activo: d.activo !== false,
    };
    for (const { campo } of LISTAS_PUESTO) fila[campo] = lista(d[campo]);
    return { fila };
  }
  return { error: "Tipo desconocido" };
}

/** ¿Poner a `jefe` como jefe de `id` arma una vuelta (A reporta a B y B a A)? */
export function armaCiclo(puestos = [], id, jefe) {
  if (!id || !jefe) return false;
  const porId = new Map(puestos.map((p) => [p.id, p]));
  let actual = jefe;
  for (let i = 0; actual && i <= puestos.length; i++) {
    if (actual === id) return true;
    actual = porId.get(actual)?.reporta_a || null;
  }
  return false;
}

// ─── Para mostrar ──────────────────────────────────────────────────────────

/**
 * Los puestos agrupados por área (en el orden de las áreas) y, dentro de cada
 * una, del nivel más alto al más bajo. Al final, los que no tienen área.
 */
export function catalogoPorArea({ areas = [], niveles = [], puestos = [] } = {}) {
  const ordenNivel = new Map(niveles.map((n) => [n.id, n.orden ?? 0]));
  const nivel = new Map(niveles.map((n) => [n.id, n]));
  const conNivel = (p) => ({ ...p, nivel: nivel.get(p.nivel_id) || null });
  const orden = (a, b) => (ordenNivel.get(b.nivel_id) ?? -1) - (ordenNivel.get(a.nivel_id) ?? -1) || (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre, "es");
  const ids = new Set(areas.map((a) => a.id));
  const grupos = [...areas]
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre, "es"))
    .map((area) => ({ area, puestos: puestos.filter((p) => p.area_id === area.id).sort(orden).map(conNivel) }));
  const sueltos = puestos.filter((p) => !p.area_id || !ids.has(p.area_id)).sort(orden).map(conNivel);
  if (sueltos.length) grupos.push({ area: null, puestos: sueltos });
  return grupos;
}

/** "Nivel 2 · Operativo / Oficial" */
export const textoNivel = (n) => (n ? `Nivel ${n.orden} · ${n.nombre}` : "Sin nivel");

// ─── La persona y su puesto (parte 2, migración 250) ───────────────────────

// Las 4 áreas fijas de antes (empleados.area); se siguen leyendo
const AREA_VIEJA = {
  produccion: { nombre: "Producción", busca: /^producci/ },
  administracion: { nombre: "Administración", busca: /^administraci/ },
  "administración": { nombre: "Administración", busca: /^administraci/ },
  logistica: { nombre: "Logística", busca: /^logistic/ },
  "diseño": { nombre: "Diseño", busca: /^disen/ },
  diseno: { nombre: "Diseño", busca: /^disen/ },
};
export const AREAS_VIEJAS = ["produccion", "administracion", "logistica", "diseño"];

/** Nombre del área de una persona para mostrar ("produccion" → "Producción"; las nuevas, tal cual). */
export function nombreArea(area) {
  const a = String(area || "").trim();
  return AREA_VIEJA[a.toLowerCase()]?.nombre || a || "Sin área";
}

/** El área del catálogo que corresponde a un área vieja ("diseño" → "Diseño y Técnica"), o null. */
export function areaNuevaDe(areaVieja, areas = []) {
  const vieja = AREA_VIEJA[String(areaVieja || "").trim().toLowerCase()];
  if (!vieja) return null;
  return areas.find((a) => a.activa !== false && vieja.busca.test(sinTildes(a.nombre))) || null;
}

/** ¿El área de la persona es una de las 4 de antes y hay una nueva para pasarla? */
export const tieneAreaVieja = (emp, areas = []) => !!areaNuevaDe(emp?.area, areas) && areaNuevaDe(emp.area, areas).nombre !== emp.area;

/**
 * El puesto de la planta (1°) que sale de la etapa del puesto: el id de la
 * línea (corte, canteado… o e<código>) si está entre los puestos de la ficha.
 * @param {{ id: string, codigo?: any }[]} procesos  la línea (etapasDePlanta)
 * @param {{ id: string }[]} lista  los puestos de la ficha (puestosPlanta)
 */
export function puestoPlantaDeEtapa(etapaCodigo, procesos = [], lista = []) {
  if (etapaCodigo == null || etapaCodigo === "") return null;
  const cod = String(etapaCodigo);
  const proc = procesos.find((q) => q.codigo != null && String(q.codigo) === cod);
  const id = proc?.id || `e${cod}`;
  return lista.some((p) => p.id === id) ? id : null;
}

/**
 * Lo que cambia en la ficha al elegir un puesto: el área (su nombre), el
 * puesto de la planta si el puesto es de una etapa, y las marcas de
 * instalador y mantenimiento si el área es esa (solo se prenden: una persona
 * puede ser armador y además responsable de mantenimiento).
 */
export function datosDelPuesto(puesto, { areas = [], procesos = [], puestosPlanta = [] } = {}) {
  if (!puesto) return {};
  const area = areas.find((a) => a.id === puesto.area_id) || null;
  const out = {};
  if (area) out.area = area.nombre;
  const planta = puestoPlantaDeEtapa(puesto.etapa_codigo, procesos, puestosPlanta);
  if (planta) out.puesto_planta = planta;
  const n = sinTildes(area?.nombre);
  if (/^instala/.test(n) || /instalador/.test(sinTildes(puesto.nombre))) out.es_instalador = true;
  if (/^mantenim/.test(n)) out.es_mantenimiento = true;
  return out;
}

/** El puesto del catálogo con ese nombre (sin importar mayúsculas ni tildes), para el CSV. */
export function puestoPorNombre(nombre, puestos = []) {
  const n = sinTildes(nombre).trim();
  if (!n) return null;
  return puestos.find((p) => p.activo !== false && sinTildes(p.nombre).trim() === n) || null;
}

// ─── Puesto 1°, 2° y 3° del catálogo en la planta (migración 252) ──────────

/** Los tres puestos de la persona y el campo de la planta que sale de cada uno. */
export const PUESTOS_PERSONA = [
  { campo: "puesto_id", planta: "puesto_planta", nombre: "Puesto principal" },
  { campo: "puesto_2_id", planta: "puesto_planta_2", nombre: "Puesto secundario" },
  { campo: "puesto_3_id", planta: "puesto_planta_3", nombre: "Puesto terciario" },
];

/**
 * El puesto 1°, 2° y 3° de la planta (lo que leen Gantt, Trello,
 * Planificación y Balanceo) sale de los puestos del catálogo de la persona
 * (Tadeo, 21/12: "tomar el dato del mismo lugar"). El 1° sin etapa queda
 * "sin_etapa" (hace otra cosa: no cuenta en Armado). Un 2° o 3° sin etapa, o
 * con la misma etapa que otro, no cuenta para la planta. Sin puesto 1° del
 * catálogo devuelve null: la planta queda como estaba.
 * @param {{ puesto_id?: any, puesto_2_id?: any, puesto_3_id?: any }} emp
 * @param {any[]} puestos  el catálogo
 * @param {{ id: string, codigo?: any }[]} procesos  la línea (etapasDePlanta)
 * @param {{ id: string }[]} lista  los puestos de la planta (puestosPlanta)
 */
export function plantaDePuestos(emp, puestos = [], procesos = [], lista = []) {
  if (!emp?.puesto_id) return null;
  const porId = new Map(puestos.map((p) => [p.id, p]));
  const planta = (id) => (id && porId.has(id) ? puestoPlantaDeEtapa(porId.get(id).etapa_codigo, procesos, lista) : null);
  const uno = planta(emp.puesto_id) || SIN_ETAPA;
  const usados = new Set([uno]);
  const otro = (id) => {
    const x = planta(id);
    if (!x || usados.has(x)) return null;
    usados.add(x);
    return x;
  };
  return { puesto_planta: uno, puesto_planta_2: otro(emp.puesto_2_id), puesto_planta_3: otro(emp.puesto_3_id) };
}

/** El puesto del catálogo que corresponde a un puesto de la planta (para pasar lo ya cargado). */
export function puestoDePlanta(plantaId, puestos = [], procesos = [], lista = []) {
  if (!plantaId || plantaId === "otra_linea" || plantaId === SIN_ETAPA) return null;
  const candidatos = puestos.filter((p) => p.activo !== false && p.etapa_codigo != null && p.etapa_codigo !== ""
    && puestoPlantaDeEtapa(p.etapa_codigo, procesos, lista) === plantaId);
  // Primero el de la etapa en general (sin máquina), después por orden y nombre
  candidatos.sort((a, b) => Number(!!a.maquina_id) - Number(!!b.maquina_id) || (a.orden ?? 0) - (b.orden ?? 0) || String(a.nombre).localeCompare(String(b.nombre), "es"));
  return candidatos[0] || null;
}

/**
 * Lo que se le completa a una persona con el puesto de la planta que ya tenía
 * (1°, 2° y 3°): solo los puestos del catálogo que tiene vacíos y sin repetir.
 * @returns {Record<string, string>} { puesto_id?, puesto_2_id?, puesto_3_id? }
 */
export function pasarPlantaACatalogo(emp, puestos = [], procesos = [], lista = []) {
  const out = {};
  const usados = new Set(PUESTOS_PERSONA.map(({ campo }) => emp?.[campo]).filter(Boolean));
  for (const { campo, planta } of PUESTOS_PERSONA) {
    if (emp?.[campo] || !(campo in (emp || {}))) continue;
    const p = puestoDePlanta(emp[planta], puestos, procesos, lista);
    if (!p || usados.has(p.id)) continue;
    usados.add(p.id);
    out[campo] = p.id;
  }
  return out;
}

/** El texto de la planta para la ficha: "Armado (1°) · Canteado (2°)". */
export function textoPlanta(planta, lista = []) {
  if (!planta) return "";
  if (planta.puesto_planta === SIN_ETAPA && !planta.puesto_planta_2 && !planta.puesto_planta_3) {
    return "Su puesto no tiene etapa de la planta: no cuenta en Planificación ni Balanceo.";
  }
  const nombre = (id) => lista.find((p) => p.id === id)?.nombre || id;
  const partes = [["puesto_planta", "1°"], ["puesto_planta_2", "2°"], ["puesto_planta_3", "3°"]]
    .filter(([k]) => planta[k] && planta[k] !== SIN_ETAPA).map(([k, n]) => `${nombre(planta[k])} (${n})`);
  return `En la planta: ${partes.join(" · ")}.${planta.puesto_planta === SIN_ETAPA ? " Su puesto principal no tiene etapa: cuenta solo con los otros." : ""}`;
}

/**
 * Lo que la matriz de polivalencia sugiere para el 2° y 3° puesto (puestos en
 * planta, parte 4): los puestos donde la persona tiene grado 2 o 3 y que
 * todavía no son su 1°, 2° ni 3°. Primero el grado más alto.
 * @param {Record<string, any>} emp  con puesto_id, puesto_2_id, puesto_3_id
 * @param {Map<string, number> | null} grados  puesto_id → grado de la persona
 * @param {any[]} puestos  el catálogo
 * @returns {{ puesto: any, grado: number }[]}
 */
export function sugeridosPorMatriz(emp, grados, puestos = []) {
  if (!grados?.size) return [];
  const tiene = new Set(PUESTOS_PERSONA.map(({ campo }) => emp?.[campo]).filter(Boolean));
  return puestos
    .filter((p) => p.activo !== false && !tiene.has(p.id) && (Number(grados.get(p.id)) || 0) >= 2)
    .map((p) => ({ puesto: p, grado: Number(grados.get(p.id)) }))
    .sort((a, b) => b.grado - a.grado || String(a.puesto.nombre).localeCompare(String(b.puesto.nombre), "es"));
}

/** El primer lugar libre (2° o 3°) para un puesto sugerido; null si los dos están ocupados. */
export function lugarLibre(emp) {
  if (!emp?.puesto_id) return null;
  if (!emp.puesto_2_id) return "puesto_2_id";
  if (!emp.puesto_3_id) return "puesto_3_id";
  return null;
}

/** "Armador · 2° Chofer · 3° Garlopa": los puestos del catálogo de una persona, para listas. */
export function textoPuestos(emp, puestos = []) {
  const nombre = (id) => (id ? puestos.find((p) => p.id === id)?.nombre || null : null);
  const uno = nombre(emp?.puesto_id);
  if (!uno) return "";
  return [uno, ...[["puesto_2_id", "2°"], ["puesto_3_id", "3°"]].map(([k, n]) => (nombre(emp[k]) ? `${n} ${nombre(emp[k])}` : null)).filter(Boolean)].join(" · ");
}

// ─── Organigrama (parte 4) ─────────────────────────────────────────────────

/**
 * El organigrama sale de "Reporta a": cada puesto cuelga de su jefe. Los que
 * no reportan a nadie (o a un puesto que no está) son cabezas. Cada nodo trae
 * las personas que tienen ese puesto como principal y la dotación: "3 de 4".
 * Un ciclo (A reporta a B y B a A) no debería pasar (la API lo frena), pero si
 * pasa, el puesto aparece una sola vez.
 * @param {{ areas?: any[], niveles?: any[], puestos?: any[] }} cat
 * @param {any[]} empleados  con puesto_id
 * Los que lo tienen de 2° o 3°: en un puesto sin etapa lo ocupan (van en
 * personas); en uno de la planta lo cubren si hace falta (cubren, no suman a
 * la dotación).
 * @returns {{ puesto: any, personas: any[], cubren: any[], faltan: number, hijos: any[] }[]}
 */
export function organigrama({ areas = [], niveles = [], puestos = [] } = {}, empleados = []) {
  const activos = puestos.filter((p) => p.activo !== false);
  const ids = new Set(activos.map((p) => p.id));
  const area = new Map(areas.map((a) => [a.id, a]));
  const nivel = new Map(niveles.map((n) => [n.id, n]));
  const personas = new Map();
  // Los que lo tienen de 2° o 3° (puestos en planta, parte 4): "lo cubren"
  const cubren = new Map();
  const sumar = (m, id, e) => {
    if (!m.has(id)) m.set(id, []);
    m.get(id).push(e);
  };
  for (const e of empleados) {
    if (!e?.puesto_id || e.activo === false) continue;
    sumar(personas, e.puesto_id, e);
    for (const k of ["puesto_2_id", "puesto_3_id"]) if (e[k] && e[k] !== e.puesto_id) sumar(cubren, e[k], e);
  }
  const hijosDe = new Map();
  for (const p of activos) {
    const jefe = p.reporta_a && ids.has(p.reporta_a) && p.reporta_a !== p.id ? p.reporta_a : null;
    if (!hijosDe.has(jefe)) hijosDe.set(jefe, []);
    hijosDe.get(jefe).push(p);
  }
  // Entre hermanos manda el orden que se elige en el organigrama (↑ ↓, Tadeo
  // 21/12); después el nivel (el más alto primero), el área y el nombre
  const orden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0)
    || (nivel.get(b.nivel_id)?.orden ?? -1) - (nivel.get(a.nivel_id)?.orden ?? -1)
    || (area.get(a.area_id)?.orden ?? 99) - (area.get(b.area_id)?.orden ?? 99)
    || String(a.nombre).localeCompare(String(b.nombre), "es");
  const vistos = new Set();
  const nodo = (p) => {
    vistos.add(p.id);
    // Un puesto sin etapa (Gerente, Asamblea de Socios) se ocupa también de 2°
    // o 3° (Tadeo, 21/12: una persona en varios puestos a la vez); en uno de la
    // planta, el 2° y el 3° lo cubren si hace falta y van aparte
    const deOficina = p.etapa_codigo == null || p.etapa_codigo === "";
    const otros = cubren.get(p.id) || [];
    const gente = [...(personas.get(p.id) || []), ...(deOficina ? otros : [])].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
    const dot = Number(p.dotacion) || 0;
    return {
      puesto: { ...p, area: area.get(p.area_id) || null, nivel: nivel.get(p.nivel_id) || null },
      personas: gente,
      cubren: (deOficina ? [] : otros).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es")),
      faltan: Math.max(0, dot - gente.length),
      hijos: (hijosDe.get(p.id) || []).filter((h) => !vistos.has(h.id)).sort(orden).map(nodo),
    };
  };
  const raices = (hijosDe.get(null) || []).sort(orden).map(nodo);
  // Lo que quedó afuera por un ciclo va como cabeza
  for (const p of activos.filter((x) => !vistos.has(x.id)).sort(orden)) if (!vistos.has(p.id)) raices.push(nodo(p));
  return raices;
}

/** "3 de 4" / "2" (sin dotación) / "0 de 2". */
export function textoOcupacion(nodo) {
  const dot = Number(nodo?.puesto?.dotacion) || 0;
  const hay = nodo?.personas?.length || 0;
  return dot ? `${hay} de ${dot}` : String(hay);
}

/** "Zacarías" o "Zacarías (2°)" si lo tiene de 2° o 3° (en el organigrama). */
export function nombreEnPuesto(e, puestoId) {
  const n = e?.puesto_id === puestoId ? "" : e?.puesto_2_id === puestoId ? " (2°)" : e?.puesto_3_id === puestoId ? " (3°)" : "";
  return `${e?.nombre || ""}${n}`;
}

/** "lo cubren 2" / "lo cubre 1" / "" (los que lo tienen de 2° o 3°). */
export function textoCubren(nodo) {
  const n = nodo?.cubren?.length || 0;
  return n ? `lo ${n === 1 ? "cubre" : "cubren"} ${n}` : "";
}

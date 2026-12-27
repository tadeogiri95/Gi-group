// ═══════════════════════════════════════════════════════════
// app/lib/dataPolicy.js — Permisos por rol del gateway /api/data
//
// Deny-by-default: una tabla o método que no figura acá se rechaza.
// Reglas posibles por método:
//   "all"     → cualquier usuario logueado de la empresa
//   "gestion" → gerencial o administrativo
//   "dueno"   → solo gerencial
//   "own"     → gestión sin restricción; operativo solo sus propias filas
//               (se agrega un filtro por la columna `own` con el valor de su sesión)
//   "self"    → todos los roles, siempre restringidos a sus propias filas
//   (sin regla) → prohibido
//
// En POST, las reglas "own"/"self" además fuerzan en el body las columnas
// de identidad (empleado_id / legajo) con los valores de la sesión.
//
// Auditoría: F2-01 (sin control de rol) y F2-07 (datos de compañeros
// legibles por cualquier rol).
// ═══════════════════════════════════════════════════════════

import { validarAjuste } from "./ajustesTiempo";
import { validarRetrabajo, validarFinRetrabajo } from "./retrabajo";
import { validarPausa, validarReanudar } from "./pausaOt";
import { validarLustrado, validarCambioLustrado, DIAS_PREVISTOS_LUSTRADO } from "./lustradoOt";
import { ERROR_USAR_BOTON } from "./cerrarOt";

export const ROLES_GESTION = new Set(["gerencial", "administrativo"]);

// Tipos de solicitud que acepta /api/data. hora_extra (F1-06) y
// salida_anticipada (D22) los crea el chat y antes se rechazaban con 400.
export const TIPOS_SOLICITUD = ["permiso", "vacaciones", "justificacion", "tardanza", "ausencia", "cambio_horario", "hora_extra", "salida_anticipada", "otro"];

// own: columna que identifica al dueño de la fila y de qué dato de la sesión sale.
const OWN_EMPLEADO = { col: "empleado_id", from: "empleado_id" };
const OWN_LEGAJO = { col: "legajo", from: "legajo" };
const OWN_DESTINATARIO = { col: "destinatario_rol", from: "legajo" };
const OWN_ID = { col: "id", from: "empleado_id" };

export const POLICY = {
  empleados:                    { own: OWN_ID,           GET: "own",     PATCH: "gestion" },
  fichadas:                     { own: OWN_LEGAJO,       GET: "own",     POST: "gestion", PATCH: "gestion" },
  solicitudes:                  { own: OWN_LEGAJO,       GET: "own",     POST: "own",     PATCH: "gestion" },
  notificaciones:               { own: OWN_DESTINATARIO, GET: "own",     POST: "all",     PATCH: "own" },
  registro_actividades:         { own: OWN_EMPLEADO,     GET: "own",     POST: "own",     PATCH: "own" },
  reportes_obra:                { own: OWN_LEGAJO,       GET: "own",     POST: "own",     PATCH: "gestion" },
  mensajes_chat:                { own: OWN_EMPLEADO,     GET: "own",     POST: "self" },
  push_tokens:                  { own: OWN_LEGAJO,       GET: "self",    POST: "self",    PATCH: "self", DELETE: "self" },
  turnos_planificados:          { own: OWN_EMPLEADO,     GET: "own",     POST: "gestion", PATCH: "gestion", DELETE: "gestion" },
  documentos_exigidos_empleado: { own: OWN_EMPLEADO,     GET: "own",     POST: "gestion", DELETE: "gestion" },
  documentos_empleado:          { own: OWN_EMPLEADO,     GET: "own" },

  // Catálogos de la empresa: lectura para todos, escritura de gestión.
  proyectos:                    { GET: "all",     POST: "gestion", PATCH: "gestion", DELETE: "gestion" },
  geo_zonas:                    { GET: "all",     POST: "gestion", PATCH: "gestion", DELETE: "gestion" },
  reglas_bot:                   { GET: "all",     POST: "gestion", PATCH: "gestion", DELETE: "gestion" },
  tipos_documento_requerido:    { GET: "all",     POST: "gestion", PATCH: "gestion" },
  etapas:                       { GET: "all" },   // se editan por /api/config-empresa
  divisiones:                   { GET: "all" },   // se editan por /api/config-empresa
  plantas:                      { GET: "all" },   // se editan por /api/config-empresa
  avance_etapas:                { GET: "all" },   // se escribe por /api/avance (OP parte 5)
  no_conformidades:             { GET: "all" },   // se escribe por /api/no-conformidades (OP parte 6)
  pasos_pieza:                  { GET: "all" },   // se escribe por /api/piezas/paso (OP parte 18)
  lados_pieza:                  { GET: "all" },   // canto por lados (209); se escribe por /api/piezas/paso
  piezas_ot:                    { GET: "all" },   // se escribe por /api/piezas (OP parte 17)
  precios_ot:                   { GET: "gestion" }, // precio de cada OT (142); lo escribe la sincronización
  precios_articulos:            { GET: "gestion" }, // precios con fecha (164); los copia la sincronización de Stock
  v_precios_articulos:          { GET: "gestion" }, // precios con fecha + facturas de OC (164, vista)
  v_avance_piezas:              { GET: "all" },   // vista: % de avance por escaneo (parte 25, migración 118)
  piezas_plan_resumen:          { GET: "all" },   // piezas para planificar ya sumadas (R3, migración 260); la escriben disparadores
  sueltos_ot:                   { GET: "all" },   // se escribe por /api/sueltos (OP parte 9)
  destinos_ot:                  { GET: "all" },   // se escribe por /api/piezas (destinos, 163)
  articulos_stock:              { GET: "all" },   // lo escribe la sincronización con la planilla MRP (Stock parte 13)
  movimientos_stock:            { GET: "all" },   // se escribe por /api/stock/movimientos (Stock parte 14)
  proveedores:                  { GET: "gestion" }, // se escribe por /api/compras (Compras parte 20)
  pedidos_compra:               { GET: "gestion" }, // se escribe por /api/compras (Compras parte 20)
  pedidos_compra_cambios:       { GET: "gestion" }, // correcciones de pedidos (121); se escribe por /api/compras
  ordenes_compra:               { GET: "gestion" }, // se escribe por /api/compras (Compras parte 21)
  ordenes_compra_items:         { GET: "gestion" }, // se escribe por /api/compras (Compras parte 21)
  ordenes_compra_cotizaciones:  { GET: "gestion" }, // se escribe por /api/compras (pedidos de cotización, 125)
  ordenes_compra_facturas:      { GET: "gestion" }, // se escribe por /api/compras (otras facturas de una OC, 173)
  recepciones_compra:           { GET: "gestion" }, // se escribe por /api/compras (Compras parte 22)
  recepciones_compra_items:     { GET: "gestion" }, // se escribe por /api/compras (Compras parte 22)
  vehiculos:                    { GET: "all" },   // se escribe por /api/flota (Mantenimiento parte 28)
  vehiculo_papeles:             { GET: "all" },   // se escribe por /api/flota (Mantenimiento parte 28)
  vehiculo_checklists:          { GET: "all" },   // se escribe por /api/flota (Mantenimiento parte 29)
  flota_config:                 { GET: "all" },   // plantilla del checklist; se escribe por /api/flota (parte 29)
  vehiculo_arreglos:            { GET: "all" },   // el chofer ve los de su vehículo; se escribe por /api/flota (parte 31)
  vehiculo_mantenimientos:      { GET: "gestion" }, // con costos; se escribe por /api/flota (parte 31)
  maquinas:                     { GET: "all" },   // se escribe por /api/maquinaria (Mantenimiento parte 33)
  maquina_tareas:               { GET: "all" },   // plan de cada máquina; se escribe por /api/maquinaria (parte 33)
  maquina_registros:            { GET: "all" },   // tareas hechas; se escribe por /api/maquinaria (parte 33)
  maquina_fallas:               { GET: "all" },   // el responsable ve las de sus máquinas; se escribe por /api/maquinaria (parte 35)
  logistica_lugares:            { GET: "all" },   // Logística parte 1 (203): se escribe por /api/logistica
  logistica_viajes:             { GET: "all" },   // Logística parte 2 (204): el chofer va a ver los suyos; se escribe por /api/logistica
  logistica_paradas:            { GET: "all" },   // Logística parte 2 (204): ídem
  reparto_cuadrillas:           { GET: "all" },   // Reparto del día (263): cada instalador ve el suyo; se escribe por /api/reparto
  necesidades_stock:            { GET: "all" },   // la copia la sincronización de la planilla MRP (Stock parte 16)
  necesidades_cambios:          { GET: "all" },   // cambios de necesidad con quién y cuándo (213); se escribe por /api/stock/movimientos
  bultos_ot:                    { GET: "all" },   // se escribe por /api/carga (OP parte 10)
  cargas_ot:                    { GET: "all" },   // se escribe por /api/carga (OP parte 10)
  actas_ot:                     { GET: "all" },   // se escribe por /api/acta (OP parte 11)
  pendientes_obra:              { GET: "all" },   // se escribe por /api/acta (OP parte 11)
  empresa:                      { GET: "all",     PATCH: "gestion" },
  // Cambios de tiempo de los procesos de una OT, con motivo (145): los cargan
  // gerencia, supervisores y administración; no se editan ni se borran.
  ajustes_tiempo_ot:            { GET: "gestion", POST: "gestion" },
  // Retrabajo de un proceso (147): lo cargan los mismos; solo se marca terminado
  retrabajos_ot:                { GET: "gestion", POST: "gestion", PATCH: "gestion" },
  // OT en pausa (151): la ponen y la sacan los mismos; no se borra. La lee
  // cualquiera (la lista de OT y el Tablero muestran "⏸ En pausa").
  pausas_ot:                    { GET: "all", POST: "gestion", PATCH: "gestion" },
  // Lustrado tercerizado (221): lo marcan los mismos; no se borra (se anula).
  // Lo lee cualquiera (la lista de OT y el Tablero muestran "🎨 En el lustrador").
  lustrados_ot:                 { GET: "all", POST: "gestion", PATCH: "gestion" },
  // Informe de producción (146): los guarda el cron; historial del checkeo manual
  informes_produccion:          { GET: "gestion" },
  avance_manual_historial:      { GET: "gestion", POST: "gestion" },

  // Solo gestión.
  config_sistema:               { GET: "gestion", POST: "gestion", PATCH: "gestion" },
  notas_calendario:             { GET: "gestion", POST: "gestion", PATCH: "gestion", DELETE: "gestion" },
  geo_registros:                { GET: "gestion" },
  v_resumen_diario:             { GET: "gestion" },
  v_scores_empleados:           { GET: "gestion" },
  // Facturación: solo el dueño (D2)
  suscripciones:                { GET: "dueno" },
  pagos:                        { GET: "dueno" },

  // invitaciones_empresa: sin uso en la app → todo prohibido (no figura).
};

// Campos de empresa que definen el comportamiento de la IA: solo el dueño.
// Tablas de configuración (Más → Cómo trabaja la planta y Empresa): las
// cambia solo el titular de la cuenta o quien él designe (181, Más → Accesos).
// config_sistema guarda planillas conectadas, parámetros de planificación y
// la configuración de la Minuta; geo_zonas son las ubicaciones; reglas_bot,
// las del asistente.
export const TABLAS_CONFIGURACION = new Set(["empresa", "config_sistema", "geo_zonas", "reglas_bot"]);

export const CAMPOS_EMPRESA_SOLO_DUENO = ["prompt_ia_obra", "prompt_ia_chat", "reglas_asistencia"];

function valorSesion(sesion, from) {
  const v = sesion?.[from];
  return v === undefined || v === null ? null : String(v);
}

/**
 * Decide si la sesión puede ejecutar `method` sobre `tabla`.
 * @returns {{ ok: true, ownFilter: null | { col: string, value: string } }
 *          | { ok: false, status: number, error: string }}
 */
export function autorizar(tabla, method, sesion) {
  const m = method || "GET";
  const pol = POLICY[tabla];
  const regla = pol?.[m];
  if (!regla) {
    return { ok: false, status: 403, error: `Operación no permitida sobre "${tabla}"` };
  }
  const esGestion = ROLES_GESTION.has(sesion?.rol);
  const esDueno = sesion?.rol === "gerencial";

  if (regla === "all") return { ok: true, ownFilter: null };
  if (regla === "gestion") {
    return esGestion
      ? { ok: true, ownFilter: null }
      : { ok: false, status: 403, error: "Tu rol no tiene permiso para esta acción" };
  }
  if (regla === "dueno") {
    return esDueno
      ? { ok: true, ownFilter: null }
      : { ok: false, status: 403, error: "Solo el dueño de la cuenta puede hacer esta acción" };
  }
  if (regla === "own" || regla === "self") {
    if (regla === "own" && esGestion) return { ok: true, ownFilter: null };
    const value = valorSesion(sesion, pol.own.from);
    if (!value) return { ok: false, status: 403, error: "Sesión sin identidad de empleado" };
    return { ok: true, ownFilter: { col: pol.own.col, value } };
  }
  return { ok: false, status: 403, error: "Operación no permitida" };
}

/** Agrega el filtro de filas propias a un path de PostgREST. */
export function aplicarFiltroPropio(path, ownFilter) {
  if (!ownFilter) return path;
  const filtro = `${ownFilter.col}=eq.${encodeURIComponent(ownFilter.value)}`;
  return path + (path.includes("?") ? "&" : "?") + filtro;
}

/**
 * Fuerza en el body de un POST las columnas de identidad del operativo y
 * aplica reglas de negocio mínimas. Devuelve { body } o { error, status }.
 */
export function prepararBodyPost(tabla, body, sesion, ownFilter) {
  const out = { ...body };
  if (tabla === "avance_manual_historial") {
    const ok = typeof out.ot === "string" && out.ot.trim() && out.ot.length <= 40
      && Number.isInteger(out.etapa) && out.etapa > 0 && Number.isInteger(out.pct) && out.pct >= 0 && out.pct <= 100;
    if (!ok) return { status: 400, error: "Historial de avance inválido" };
    out.creado_por = sesion?.empleado_id || null; // quién lo cargó sale de la sesión
  }
  if (tabla === "retrabajos_ot") {
    const err = validarRetrabajo(out);
    if (err) return { status: 400, error: err };
    out.creado_por = sesion?.empleado_id || null; // quién lo cargó sale de la sesión
    out.detalle = typeof out.detalle === "string" && out.detalle.trim() ? out.detalle.trim() : null;
  }
  if (tabla === "pausas_ot") {
    const err = validarPausa(out);
    if (err) return { status: 400, error: err };
    out.creado_por = sesion?.empleado_id || null; // quién la puso sale de la sesión
    out.detalle = typeof out.detalle === "string" && out.detalle.trim() ? out.detalle.trim() : null;
    out.desde = new Date().toISOString(); // empieza ahora (no se carga una pausa vieja)
    delete out.hasta;
  }
  if (tabla === "lustrados_ot") {
    const err = validarLustrado(out);
    if (err) return { status: 400, error: err };
    out.creado_por = sesion?.empleado_id || null; // quién lo marcó sale de la sesión
    out.que = typeof out.que === "string" && out.que.trim() ? out.que.trim() : null;
    out.dias_previstos = out.dias_previstos ?? DIAS_PREVISTOS_LUSTRADO;
  }
  if (tabla === "ajustes_tiempo_ot") {
    const err = validarAjuste(out);
    if (err) return { status: 400, error: err };
    out.creado_por = sesion?.empleado_id || null; // quién lo cargó sale de la sesión
    out.detalle = typeof out.detalle === "string" && out.detalle.trim() ? out.detalle.trim() : null;
  }
  // Superadmin entrando como otra persona: su celular no recibe los avisos de ella
  if (tabla === "push_tokens" && sesion?.imp) {
    return { status: 403, error: "En una sesión de soporte no se anotan celulares" };
  }
  if (ownFilter) {
    if (tabla === "registro_actividades" || tabla === "mensajes_chat") {
      out.empleado_id = sesion.empleado_id;
    }
    if (tabla === "registro_actividades" || tabla === "solicitudes" || tabla === "reportes_obra" || tabla === "push_tokens") {
      out.legajo = Number(sesion.legajo);
    }
    if (tabla === "solicitudes") {
      out.empleado_id = sesion.empleado_id;
      out.estado = "pendiente"; // nadie se autoaprueba al crear
    }
  }
  if (tabla === "registro_actividades") {
    const err = validarActividad(out);
    if (err) return { status: 400, error: err };
  }
  if (tabla === "notificaciones" && !ROLES_GESTION.has(sesion?.rol) && out.destinatario_rol !== "gerencial") {
    return { status: 403, error: "Solo podés enviar avisos a gerencia" };
  }
  return { body: out };
}

// Valores que entiende la pantalla de gerencia (gerencia_actividad_screen.jsx)
export const TIPOS_ACTIVIDAD = new Set(["N", "R", "E", "C"]); // normal, retrabajo, error, cambio
// Causas de parada: cada empresa arma su lista (099); acá solo se controla el formato
export const RE_CAUSA = /^[A-Z0-9]{1,4}$/;

/** Normaliza y valida tipo/causa/division de un registro de actividad (F1-02). Muta `body`. */
function validarActividad(body) {
  if (body.tipo === undefined || body.tipo === null) body.tipo = "N";
  if (!TIPOS_ACTIVIDAD.has(body.tipo)) return "Tipo de actividad inválido";
  if (body.causa === undefined || body.causa === "") body.causa = null;
  if (body.causa !== null) {
    if (typeof body.causa !== "string" || !RE_CAUSA.test(body.causa)) return "Causa inválida";
    if (Number(body.etapa) !== 0) return "La causa solo aplica al tiempo improductivo";
  }
  if (body.division !== undefined && body.division !== null && (typeof body.division !== "string" || body.division.length > 50)) {
    return "División inválida";
  }
  return null;
}

/** Restricciones de campos por rol en PATCH. Devuelve null si está OK, o { status, error }. */
// comoDueno: Dueño o Supervisor (lo calcula la ruta, la sesión no trae la casilla).
export function validarPatch(tabla, body, sesion, { comoDueno = sesion?.rol === "gerencial" } = {}) {
  // Cantidad hecha en una tarea (099): número >= 0, o null para borrarla
  if (tabla === "registro_actividades" && body && body.cantidad !== undefined && body.cantidad !== null) {
    const n = body.cantidad;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 99999999) return { status: 400, error: "Cantidad inválida" };
  }
  // Cerrar una OT (03/12): solo por /api/proyectos/cerrar, que pide el acta
  // de instalación firmada y deja el motivo
  if (tabla === "proyectos" && body && body.estado === "cerrado") {
    return { status: 409, error: ERROR_USAR_BOTON };
  }
  // Total de módulos de la OT (101): entero de 0 a 9999, o null
  if (tabla === "proyectos" && body && body.total_modulos !== undefined && body.total_modulos !== null) {
    const n = body.total_modulos;
    if (!Number.isInteger(n) || n < 0 || n > 9999) return { status: 400, error: "Total de módulos inválido" };
  }
  // Checkeo manual de OT (141): { activo, etapas: { código: 0-100 }, por, at }, o null
  if (tabla === "proyectos" && body && body.avance_manual !== undefined && body.avance_manual !== null) {
    const v = body.avance_manual;
    const etapas = v && typeof v === "object" && !Array.isArray(v) ? v.etapas : null;
    const ok = etapas && typeof etapas === "object" && !Array.isArray(etapas) && typeof v.activo === "boolean"
      && Object.entries(etapas).length <= 50
      && Object.entries(etapas).every(([c, n]) => /^\d{1,4}$/.test(c) && typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100);
    if (!ok) return { status: 400, error: "Avance manual inválido" };
  }
  // Instalación de la OT (153): días de a medio día (0,5 a 200), instaladores y prioridad enteros, o null
  if (tabla === "proyectos" && body) {
    const d = body.dias_instalacion, p = body.personas_instalacion, pr = body.prioridad_instalacion;
    if (d !== undefined && d !== null && !(typeof d === "number" && d >= 0.5 && d <= 200 && Number.isInteger(d * 2))) return { status: 400, error: "Días de instalación inválidos" };
    if (p !== undefined && p !== null && !(Number.isInteger(p) && p >= 1 && p <= 20)) return { status: 400, error: "Instaladores inválidos" };
    if (pr !== undefined && pr !== null && !(Number.isInteger(pr) && pr >= 1 && pr <= 99999)) return { status: 400, error: "Prioridad de instalación inválida" };
    // 157: fecha elegida a mano en el Gantt de instalación ("AAAA-MM-DD"), o null
    const f = body.instalacion_desde;
    if (f !== undefined && f !== null && !(typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T00:00:00Z`)))) return { status: 400, error: "Fecha de instalación inválida" };
  }
  // SEMANA editada en Gypi (SelectorSemana, semanaEditable.js): semana 1 a 160 (pasado diciembre sigue contando: 56 = fines de enero), fecha "AAAA-MM-DD" y cuándo se cambió
  if (tabla === "proyectos" && body) {
    const fechaOk = (f) => typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T00:00:00Z`));
    const semanaOk = (n) => Number.isInteger(n) && n >= 1 && n <= 160;
    const { semana_objetivo: so, fecha_objetivo: fo, semana_app: sa, semana_app_at: at } = body;
    if (so !== undefined && so !== null && !semanaOk(so)) return { status: 400, error: "Semana inválida" };
    if (sa !== undefined && sa !== null && !semanaOk(sa)) return { status: 400, error: "Semana inválida" };
    if (fo !== undefined && fo !== null && !fechaOk(fo)) return { status: 400, error: "Fecha de la semana inválida" };
    if (at !== undefined && at !== null && !(typeof at === "string" && at.length <= 40 && !Number.isNaN(Date.parse(at)))) return { status: 400, error: "Fecha del cambio de semana inválida" };
  }
  // La OT lleva IVA (201): true o false
  if (tabla === "proyectos" && body && body.lleva_iva !== undefined && typeof body.lleva_iva !== "boolean") {
    return { status: 400, error: "\"Lleva IVA\" inválido" };
  }
  // Clase de complejidad elegida a mano (159): A, B, C, o null (automática)
  if (tabla === "proyectos" && body && body.clase_complejidad !== undefined && body.clase_complejidad !== null && !["A", "B", "C"].includes(body.clase_complejidad)) {
    return { status: 400, error: "Clase inválida" };
  }
  // Tiempos de Diseño y Técnica a mano (160): de a medio día / media hora, o null
  if (tabla === "proyectos" && body) {
    const d = body.dias_diseno, h = body.horas_tecnica;
    if (d !== undefined && d !== null && !(typeof d === "number" && d >= 0.5 && d <= 200 && Number.isInteger(d * 2))) return { status: 400, error: "Días de Diseño inválidos" };
    if (h !== undefined && h !== null && !(typeof h === "number" && h >= 0.5 && h <= 1000 && Number.isInteger(h * 2))) return { status: 400, error: "Horas de Técnica inválidas" };
  }
  // Plan de Diseño y Técnica confirmado (161): orden entero, id de arquitecta y fecha de fin, o null
  if (tabla === "proyectos" && body) {
    const o = body.orden_tecnica, a = body.arquitecta_tecnica, f = body.tecnica_fin_confirmado;
    if (o !== undefined && o !== null && !(Number.isInteger(o) && o >= 1 && o <= 99999)) return { status: 400, error: "Orden de Técnica inválido" };
    if (a !== undefined && a !== null && !(typeof a === "string" && a.length >= 1 && a.length <= 64)) return { status: 400, error: "Arquitecta inválida" };
    if (f !== undefined && f !== null && !(typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T00:00:00Z`)))) return { status: 400, error: "Fecha de fin de Técnica inválida" };
  }
  // Retrabajo (147): solo se marca terminado
  if (tabla === "retrabajos_ot") {
    const err = validarFinRetrabajo(body);
    if (err) return { status: 400, error: err };
  }
  // Pausa (151): solo se reanuda
  if (tabla === "pausas_ot") {
    const err = validarReanudar(body);
    if (err) return { status: 400, error: err };
  }
  // Lustrado (221): datos, salió, volvió o ya no lleva
  if (tabla === "lustrados_ot") {
    const err = validarCambioLustrado(body);
    if (err) return { status: 400, error: err };
  }
  if (tabla === "empresa" && !comoDueno) {
    const prohibido = CAMPOS_EMPRESA_SOLO_DUENO.find((c) => body && body[c] !== undefined);
    if (prohibido) return { status: 403, error: "Solo el dueño de la cuenta o un supervisor puede cambiar las instrucciones de la IA" };
  }
  return null;
}

// ═══ Consultas: columnas sensibles, embebidos y referencias (auditoría F2-02) ═══

// Columnas que nunca se pueden pedir, filtrar ni ordenar por el gateway
// (aunque se quiten de la respuesta, filtrar por ellas permitiría deducirlas).
const COLUMNAS_SENSIBLES = [
  "password", "password_reset_jti", "admin_password",
  "email_verify_token", "email_verify_expires",
  "token_hash", "jti", "refresh_jti", "activacion_codigo_hash",
  "pin_hash", "pin_intentos", "pin_bloqueado_hasta",
];
// eslint-disable-next-line security/detect-non-literal-regexp -- armada con constantes del código (o un id ya limpiado), no con texto del usuario
const RE_SENSIBLE = new RegExp(`(^|[^a-z0-9_])(${COLUMNAS_SENSIBLES.join("|")})([^a-z0-9_]|$)`, "i");

// Datos relacionados (embebidos de PostgREST) permitidos, por tabla:
// relación → columnas que se pueden traer de ella.
export const EMBEDS_PERMITIDOS = {
  fichadas: { empleados: new Set(["nombre", "division", "apodo"]) },
};

const RE_COLUMNA = /^(?:[a-z_][a-z0-9_]*:)?(?:\*|[a-z_][a-z0-9_]*)(?:::[a-z]+)?$/i;

function partirTopLevel(s) {
  const partes = [];
  let nivel = 0, actual = "";
  for (const ch of s) {
    if (ch === "(") nivel++;
    if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) { partes.push(actual); actual = ""; continue; }
    actual += ch;
  }
  partes.push(actual);
  return partes.map((p) => p.trim()).filter(Boolean);
}

function validarSelect(tabla, select) {
  for (const parte of partirTopLevel(select)) {
    if (RE_COLUMNA.test(parte)) continue;
    const m = parte.match(/^([a-z_][a-z0-9_]*)\(([^()]*)\)$/i);
    const permitidas = m && EMBEDS_PERMITIDOS[tabla]?.[m[1]];
    if (!permitidas) return `No se pueden consultar datos relacionados ("${parte}")`;
    const cols = m[2].split(",").map((c) => c.trim()).filter(Boolean);
    if (cols.length === 0 || cols.some((c) => !permitidas.has(c))) {
      return `Columnas no permitidas en "${m[1]}"`;
    }
  }
  return null;
}

/**
 * Valida el path de una consulta del gateway. Devuelve un mensaje de error o null.
 * - Ninguna columna sensible en select, filtros ni orden.
 * - Embebidos solo desde la lista permitida y con columnas permitidas.
 * - Sin filtros sobre tablas relacionadas (claves con punto).
 */
export function validarConsulta(tabla, path) {
  const q = path.includes("?") ? path.slice(path.indexOf("?") + 1) : "";
  if (!q) return null;
  let decoded;
  try { decoded = decodeURIComponent(q); } catch { return "Consulta mal formada"; }
  if (RE_SENSIBLE.test(decoded)) return "La consulta incluye columnas no permitidas";
  for (const par of q.split("&")) {
    if (!par) continue;
    const i = par.indexOf("=");
    let clave, valor;
    try {
      clave = decodeURIComponent(i === -1 ? par : par.slice(0, i));
      valor = i === -1 ? "" : decodeURIComponent(par.slice(i + 1));
    } catch { return "Consulta mal formada"; }
    if (clave.includes(".")) return "No se puede filtrar por datos relacionados";
    if (clave === "select") {
      const err = validarSelect(tabla, valor);
      if (err) return err;
    }
  }
  return null;
}

// Referencias (FK) que llegan en el body y deben pertenecer a la misma empresa.
export const REFERENCIAS = {
  empleado_id: "empleados",
  tipo_documento_id: "tipos_documento_requerido",
  planta_id: "plantas",
};

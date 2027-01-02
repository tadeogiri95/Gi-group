import { z } from "zod";

// ── Primitives ──────────────────────────────────────────────────────────────
export const uuid = z.string().regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/);
export const slug = z.string().min(1).max(50).regex(/^[a-z0-9-]+$/);
export const color = z.string().max(20).regex(/^#[0-9a-fA-F]{3,8}$/);
export const emoji = z.string().max(4);
// Ícono de etapa o división: un emoji (algunos ocupan más de 4 letras, como
// "🛠️" o "👷‍♂️") o, en etapas viejas, el nombre de un dibujo ("Hammer")
export const icono = z.string().trim().max(40);
export const safeString = z.string().max(500);
export const shortString = z.string().max(100);
export const url = z.string().url().max(2048);
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const legajoNum = z.number().int().positive();
export const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const hora = z.string().regex(/^\d{2}:\d{2}$/);

const rolesValidos = ["operativo", "gerencial", "administrativo"] as const;
export const rol = z.enum(rolesValidos);

// ── /api/data — Whitelist de campos por tabla y operación ────────────────
// Campos que el cliente puede enviar en POST/PATCH vía /api/data.
// Todo lo que NO esté aquí se descarta silenciosamente.
// empresa_id se inyecta desde la sesión y NO debe venir del body.
export const CAMPOS_PERMITIDOS: Record<string, Record<string, string[]>> = {
  fichadas: {
    POST: ["legajo", "fecha", "ingreso", "egreso", "empleado_id"],
    PATCH: ["egreso", "horas_trabajadas", "horas_extra"],
  },
  solicitudes: {
    POST: ["legajo", "tipo", "motivo", "fecha", "desde", "hasta", "nombre_empleado", "empleado_id", "estado", "destinatario_rol", "fecha_hasta", "etiqueta"],
    PATCH: ["estado", "aprobador", "resuelto_at", "notas_gerencia"], // notas_gerencia: comentario al aprobar o rechazar (F4-07)
  },
  notificaciones: {
    POST: ["destinatario_rol", "tipo", "asunto", "detalle", "empleado_id"],
    PATCH: ["leida"],
  },
  empleados: {
    // Sin "password" ni "rol": las altas pasan por POST /api/empleados (hashea
    // bcrypt server-side y limita qué roles puede asignar cada sesión). Dejarlos
    // acá permitía crear empleados con contraseña en texto plano y que un
    // administrativo creara gerenciales salteando esa regla.
    POST: ["legajo", "nombre", "apodo", "email", "area", "division", "diagrama", "activo", "debe_cambiar_password", "estado_activacion"],
    PATCH: ["nombre", "apodo", "email", "area", "division", "diagrama", "horas_semanales", "geo_config", "activo", "debe_cambiar_password"],
  },
  registro_actividades: {
    // tipo/causa/division: antes se descartaban en silencio (auditoría F1-02); se validan en dataPolicy
    POST: ["empleado_id", "legajo", "etapa", "codigo_proyecto", "hora_inicio", "hora_fin", "duracion_min", "observaciones", "fecha", "tipo", "causa", "division"],
    // cantidad (099): lo hecho en la tarea, en la unidad de su etapa
    PATCH: ["hora_fin", "duracion_min", "observaciones", "etapa", "cantidad"],
  },
  reportes_obra: {
    POST: ["nombre", "legajo", "fecha", "texto_original", "texto_formateado", "progreso", "fotos"],
    PATCH: ["texto_formateado", "progreso"],
  },
  proyectos: {
    POST: ["estado", "ot", "cliente", "obra", "proyecto", "division", "total_modulos"],
    // prioridad (137): gerencia ordena las OT en Proyectos → Planificación
    // 10/12: faltaban campos que la app ya cambiaba; se descartaban sin aviso
    // (la casilla "Lleva IVA" se destildaba al volver a entrar). Cada uno se
    // valida en validarPatch (dataPolicy.js).
    PATCH: [
      "estado", "ot", "cliente", "obra", "proyecto", "division", "total_modulos", "prioridad", "tipo_proyecto", "avance_manual",
      "dias_instalacion", "personas_instalacion", "prioridad_instalacion", "instalacion_desde",
      "lleva_iva", // 201: Detalle OT y Cuenta por OT (IvaOt.jsx)
      "semana_objetivo", "fecha_objetivo", "semana_app", "semana_app_at", // SEMANA editable (SelectorSemana.jsx)
      "clase_complejidad", "dias_diseno", "horas_tecnica", // 159-160: Diseño y Técnica de la OT (DisenoTecnicaOt.jsx)
      "orden_tecnica", "arquitecta_tecnica", "tecnica_fin_confirmado", // 161: Gantt de Diseño y Técnica (GanttDisenoTecnica.jsx)
    ],
  },
  push_tokens: {
    POST: ["legajo", "token", "plataforma"],
    PATCH: ["updated_at"],
  },
  geo_zonas: {
    POST: ["nombre", "lat", "lng", "radio", "planta_id"],
    PATCH: ["nombre", "lat", "lng", "radio", "planta_id"],
  },
  geo_registros: {
    POST: ["empleado_id", "lat", "lng", "accion"],
    PATCH: [],
  },
  config_sistema: {
    POST: ["clave", "valor"],
    PATCH: ["valor"],
  },
  notas_calendario: {
    // color: el nombre ("verde"); sin él toda nota quedaba naranja aunque se eligiera otro (R11)
    POST: ["fecha", "texto", "empleado_id", "color"],
    PATCH: ["texto"],
  },
  mensajes_chat: {
    POST: ["empleado_id", "role", "content"],
    PATCH: [],
  },
  turnos_planificados: {
    POST: ["empleado_id", "fecha", "hora_inicio", "hora_fin", "tipo"],
    PATCH: ["hora_inicio", "hora_fin", "tipo"],
  },
  etapas: {
    POST: ["codigo", "nombre", "icon", "color", "orden"],
    PATCH: ["nombre", "icon", "color", "codigo", "orden", "activa"],
  },
  divisiones: {
    POST: ["clave", "label", "icon", "color", "orden"],
    PATCH: ["label", "icon", "color", "orden", "activa"],
  },
  empresa: {
    PATCH: ["nombre", "nombre_corto", "rubro", "color_primario", "color_secundario", "color_fondo", "color_texto", "typography", "theme_preset", "logo_url", "prompt_ia_obra", "prompt_ia_chat", "timezone", "onboarding_completado"],
  },
  reglas_bot: {
    POST: ["regla", "orden"],
    PATCH: ["regla", "orden", "activa"],
  },
  invitaciones_empresa: {
    POST: ["email", "rol"],
    PATCH: ["usada"],
  },
  tipos_documento_requerido: {
    // vence: 20/12 (H2 del manual, migración 246)
    POST: ["nombre", "formatos_aceptados", "admite_multiples", "tipo_carga", "orden", "vence"],
    PATCH: ["nombre", "formatos_aceptados", "admite_multiples", "tipo_carga", "activo", "orden", "vence"],
  },
  documentos_exigidos_empleado: {
    POST: ["empleado_id", "tipo_documento_id"],
    PATCH: [],
  },
  // documentos_empleado no tiene entrada: es TABLAS_SOLO_LECTURA en /api/data,
  // los inserts pasan siempre por /api/documentos/upload.
  // Cambios de tiempo con motivo (145); creado_por sale de la sesión
  ajustes_tiempo_ot: {
    POST: ["ot", "etapa", "tipo", "horas", "pendiente", "dias", "motivo", "detalle", "creado_nombre"],
  },
  // Retrabajo (147); creado_por sale de la sesión; después solo se marca terminado o se elimina (148)
  retrabajos_ot: {
    POST: ["ot", "etapa", "horas", "motivo", "detalle", "creado_nombre"],
    PATCH: ["terminado_at", "terminado_nombre", "anulado_at", "anulado_nombre"],
  },
  // OT en pausa (151); creado_por y desde salen de la sesión; después solo se reanuda
  pausas_ot: {
    POST: ["ot", "motivo", "detalle", "creado_nombre"],
    PATCH: ["hasta", "reanudada_nombre"],
  },
  // Lustrado tercerizado (221); creado_por sale de la sesión; después datos, salió, volvió o anulado
  lustrados_ot: {
    POST: ["ot", "momento", "que", "dias_previstos", "creado_nombre"],
    PATCH: ["momento", "que", "dias_previstos", "enviado_at", "enviado_nombre", "vuelto_at", "vuelto_nombre", "anulado_at", "anulado_nombre"],
  },
  // Historial del checkeo manual (146); creado_por sale de la sesión
  avance_manual_historial: {
    POST: ["ot", "etapa", "pct"],
  },
};

// ── Schemas Zod por endpoint ────────────────────────────────────────────────

export const fichadaPost = z.object({
  legajo: z.union([z.number(), z.string()]),
  fecha: fecha,
  ingreso: hora.optional(),
  egreso: hora.optional(),
  empleado_id: uuid.optional(),
}).strict();

export const solicitudPost = z.object({
  legajo: z.union([z.number(), z.string()]),
  tipo: z.enum(["permiso", "vacaciones", "justificacion", "tardanza", "ausencia", "cambio_horario", "hora_extra", "salida_anticipada", "otro"]),
  motivo: safeString.optional(),
  fecha: fecha.optional(),
  fecha_inicio: fecha.optional(),
  fecha_fin: fecha.optional(),
  nombre_empleado: shortString.optional(),
  empleado_id: uuid.optional(),
  destinatario_rol: z.string().max(50).optional(),
}).strict();

export const notificacionPost = z.object({
  destinatario_rol: z.string().max(50),
  tipo: z.string().max(50),
  asunto: safeString,
  detalle: z.string().max(2000).optional(),
  empleado_id: uuid.optional(),
}).strict();

export const empleadoPost = z.object({
  legajo: z.union([z.number(), z.string()]),
  nombre: shortString,
  apodo: shortString.optional(),
  email: z.string().email().max(254).optional().nullable(),
  area: shortString.optional(),
  division: shortString.optional().nullable(),
  rol: rol.optional(),
  diagrama: z.record(z.string(), z.any()).optional(),
  activo: z.boolean().optional(),
  password: z.string().max(200).optional(),
  debe_cambiar_password: z.boolean().optional(),
  estado_activacion: z.string().max(50).optional(),
}).strict();

export const turnoPost = z.object({
  empleado_id: uuid,
  fecha: fecha,
  hora_inicio: hora,
  hora_fin: hora,
  tipo: z.string().max(50).optional(),
}).strict();

export const actividadPost = z.object({
  empleado_id: uuid,
  legajo: z.union([z.number(), z.string()]).optional(),
  etapa: z.number(),
  codigo_proyecto: z.string().max(50).optional(),
  hora_inicio: z.string().max(30).optional(),
  hora_fin: z.string().max(30).optional().nullable(),
  duracion_min: z.number().optional(),
  observaciones: z.string().max(2000).optional().nullable(),
  fecha: fecha.optional(),
}).strict();

// ── /api/fichar ─────────────────────────────────────────────────────────────
export const ficharBody = z.object({
  accion: z.enum(["ingreso", "egreso"]),
  geo_lat: latitude.optional().nullable(),
  geo_lng: longitude.optional().nullable(),
  geo_precision: z.number().min(0).max(100000).optional().nullable(), // metros, coords.accuracy del teléfono
  forzar_cierre_tarea: z.boolean().optional(),
  // Sin conexión (F4-05, ítem 21): id de la operación (idempotencia) y cuándo se hizo
  op_id: z.string().uuid().optional(),
  momento: z.string().datetime({ offset: true }).optional(),
}).strip();

// ── /api/actividad (ítem 21): iniciar o finalizar una tarea ────────────────
export const actividadBody = z.object({
  // P1 (07/12): "cantidad" = la cantidad hecha en una tarea (antes iba desde el navegador por /api/data)
  accion: z.enum(["iniciar", "finalizar", "cantidad"]),
  id: z.number().int().positive().optional(),
  cantidad: z.number().min(0).max(1e9).nullable().optional(),
  etapa: z.number().int().min(0).max(999).optional(),
  codigo_proyecto: z.union([z.string().trim().max(40), z.number()]).optional().nullable(),
  tipo: z.enum(["N", "R", "E", "C"]).optional(),
  // Código de la lista de causas de la empresa (099): hasta 4 letras o números
  causa: z.string().regex(/^[A-Z0-9]{1,4}$/).optional().nullable(),
  observaciones: z.string().trim().max(500).optional().nullable(),
  op_id: z.string().uuid().optional(),
  momento: z.string().datetime({ offset: true }).optional(),
}).strict().refine((b) => b.accion !== "iniciar" || b.etapa != null, { message: "Falta la etapa" })
  .refine((b) => b.accion !== "iniciar" || b.etapa !== 0 || !!b.causa, { message: "Una espera necesita la causa" })
  .refine((b) => b.accion !== "iniciar" || b.etapa === 0 || (b.codigo_proyecto != null && String(b.codigo_proyecto) !== ""), { message: "Falta la OT" })
  .refine((b) => b.accion !== "cantidad" || (b.id != null && b.cantidad !== undefined), { message: "Falta la tarea o la cantidad" });

// ── /api/avance (100): avance de etapas por OT y liberación ───────────────
// P1 (07/12, registro único de avance): "manual" = ✍ Checkeo manual de la OT
// (proyectos.avance_manual) con "Completar a mano"; antes iba desde el
// navegador por /api/data.
const codigoEtapa = z.number().int().min(1).max(999);
export const avanceBody = z.object({
  accion: z.enum(["terminar", "aprobar", "reabrir", "no_aplica", "liberar", "desliberar", "puntos", "manual"]),
  ot: z.union([z.string().trim().min(1).max(40), z.number()]).transform(String),
  etapa: codigoEtapa.optional(),
  liberacion: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  puntos_criticos: z.string().trim().max(2000).nullable().optional(),
  activo: z.boolean().optional(),
  etapas: z.record(z.string().regex(/^\d{1,3}$/), z.number().min(0).max(100)).optional(),
  terminar: z.array(codigoEtapa).max(50).optional(),
  reabrir: z.array(codigoEtapa).max(50).optional(),
}).strict()
  .refine((b) => !["terminar", "aprobar", "reabrir", "no_aplica"].includes(b.accion) || b.etapa != null, { message: "Falta la etapa" })
  .refine((b) => b.accion !== "manual" || typeof b.activo === "boolean", { message: "Falta si el checkeo manual está activo" });

// ── /api/no-conformidades (101): piezas con defecto por OT ────────────────
const etapaNc = z.number().int().min(1).max(999).nullable().optional();
export const noConformidadBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("crear"),
    ot: z.union([z.string().trim().min(1).max(40), z.number()]).transform(String),
    defecto: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/),
    pieza: z.string().trim().max(80).nullable().optional().transform((v) => v || null),
    cantidad: z.number().int().min(1).max(9999).optional(),
    etapa_detecta: etapaNc,
    etapa_origen: etapaNc,
    nota: z.string().trim().max(300).nullable().optional().transform((v) => v || null),
  }).strict(),
  z.object({
    accion: z.literal("decidir"),
    id: z.number().int().positive(),
    decision: z.enum(["reprocesar", "rehacer", "usar_igual", "descartar"]).nullable(),
    minutos_retrabajo: z.number().int().min(0).max(99999).nullable().optional(),
    etapa_origen: etapaNc,
  }).strict(),
  z.object({
    accion: z.literal("borrar"),
    id: z.number().int().positive(),
  }).strict(),
]);

// ── /api/sueltos (103): hoja de sueltos y herrajes por OT ─────────────────
const textoSuelto = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => v || null);
const camposSuelto = {
  tipo: textoSuelto(30),
  codigo: textoSuelto(40),
  descripcion: textoSuelto(200),
  medida: textoSuelto(40),
  cantidad: z.number().positive().max(99999).optional(),
  va_con: textoSuelto(80),
};
const otSuelto = z.union([z.string().trim().min(1).max(40), z.number()]).transform(String);
export const sueltosBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("agregar"),
    ot: otSuelto,
    items: z.array(z.object(camposSuelto).strict().refine((i) => !!(i.codigo || i.descripcion), { message: "Cada ítem necesita código o descripción" })).min(1).max(300),
  }).strict(),
  z.object({ accion: z.literal("tildar"), id: z.number().int().positive(), columna: z.enum(["acopio", "carga"]), valor: z.boolean() }).strict(),
  z.object({ accion: z.literal("borrar"), id: z.number().int().positive() }).strict(),
  z.object({ accion: z.literal("vaciar"), ot: otSuelto }).strict(),
  // 📍 Destinos (163): módulo "Van sueltas", pieza sin módulo a un módulo o
  // suelta, herraje suelto o dentro del mueble. null = volver a lo de la planilla.
  z.object({
    accion: z.literal("destino"),
    ot: otSuelto,
    cambios: z.array(z.object({
      tipo: z.enum(["modulo", "pieza", "herraje"]),
      clave: z.string().trim().min(1).max(300),
      suelto: z.boolean().nullable(),
      modulo: textoSuelto(40),
    }).strict()).min(1).max(500),
  }).strict(),
]);

// ── /api/piezas (109): piezas de la OT con etiqueta QR (OP parte 17) ────────
// Códigos de las etapas de la empresa por las que pasa la pieza (112), en orden
const codigoEtapaPieza = z.number().int().min(1).max(9999);
const etapasPieza = z.array(codigoEtapaPieza).max(40).transform((l) => [...new Set(l)]);
const nombrePieza = z.string().trim().min(1).max(80);
const medidaPieza = z.number().positive().max(99999).nullable().optional().transform((v) => v ?? null);
export const piezasBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("cargar"),
    ot: otSuelto,
    renglones: z.array(z.object({
      nombre: nombrePieza,
      modulo: textoSuelto(40),
      material: textoSuelto(120),
      l1: medidaPieza,
      l2: medidaPieza,
      cantidad: z.number().int().min(1).max(500),
      etapas: etapasPieza,
      // Lados con canto (L1A…L2B con E y COLOR, 25/11); null = la planilla no los trae
      lados: z.number().int().min(0).max(4).nullable().optional(),
      // Canto de cada lado (26/11, migración 210): espesor, color y largo en mm
      cantos: z.array(z.object({
        l: z.enum(["l1a", "l1b", "l2a", "l2b"]),
        e: z.number().positive().max(10),
        c: z.string().trim().min(1).max(60),
        mm: z.number().positive().max(99999),
      }).strict()).max(4).nullable().optional(),
    }).strict()).min(1).max(1000)
      .refine((l) => l.reduce((n, r) => n + r.cantidad, 0) <= 3000, { message: "Una OT puede tener hasta 3000 piezas" })
      .refine((l) => new Set(l.map((r) => r.nombre)).size === l.length, { message: "Hay renglones con el mismo nombre" }),
  }).strict(),
  z.object({ accion: z.literal("etapas"), ot: otSuelto, nombre: nombrePieza, etapas: etapasPieza }).strict(),
  z.object({ accion: z.literal("vaciar"), ot: otSuelto }).strict(),
  // 📍 Destinos (163): módulo "Van sueltas", pieza sin módulo a un módulo o
  // suelta, herraje suelto o dentro del mueble. null = volver a lo de la planilla.
  z.object({
    accion: z.literal("destino"),
    ot: otSuelto,
    cambios: z.array(z.object({
      tipo: z.enum(["modulo", "pieza", "herraje"]),
      clave: z.string().trim().min(1).max(300),
      suelto: z.boolean().nullable(),
      modulo: textoSuelto(40),
    }).strict()).min(1).max(500),
  }).strict(),
]);

// ── /api/piezas/paso (110): escaneo de piezas en cada etapa (OP parte 18) ──
const etapaPieza = codigoEtapaPieza;
export const pasoPiezaBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("escanear"),
    // El texto del QR, o el link de Gypi que lo trae adentro (?qr=)
    codigo: z.string().trim().min(1).max(1000),
    etapa: etapaPieza,
    // Desde la cola sin señal (colaOffline): id de la operación y cuándo se escaneó
    op_id: z.string().uuid().optional(),
    momento: z.string().datetime({ offset: true }).optional(),
    // Canto por espesor y color (27/11, 214): el canto que el operario tiene en la máquina ("2|GRAFITO")
    canto: z.string().trim().max(80).regex(/^\d+(\.\d+)?\|[^|]{1,60}$/, "Canto inválido").nullable().optional(),
    // 02/01: la etiqueta dice lo mismo para una pieza y un módulo de igual nombre; el operario eligió
    como: z.enum(["pieza", "modulo"]).optional(),
  }).strict(),
  z.object({ accion: z.literal("deshacer"), pieza_id: z.number().int().positive(), etapa: etapaPieza }).strict(),
  // Deshacer el escaneo de una etiqueta de módulo: todas sus piezas en esa etapa
  z.object({ accion: z.literal("deshacer_modulo"), ot: z.string().trim().min(1).max(40), modulo: z.string().trim().min(1).max(40), etapa: etapaPieza }).strict(),
]);

// ── /api/stock/movimientos (107): retiros, ingresos, ajustes y devoluciones ──
// 22/11: una tanda entera de un día (carga por tanda)
export const MAX_RENGLONES_MOVIMIENTO = 200;
const skuMovimiento = z.string().trim().min(1).max(60).regex(/^[\w.-]+$/, "Código de artículo inválido");
const fechaMovimiento = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida").nullable().optional().transform((v) => v || null);
const cantidadMovimiento = z.number().finite().refine((n) => n !== 0 && Math.abs(n) < 1e10, { message: "Cantidad inválida" });
// Canto usado (26/11, migración 210): asentar en el MRP el canto de los
// escaneos, o elegir qué artículo es un tipo de canto
const claveCanto = z.string().trim().min(3).max(100).regex(/^\d+(\.\d+)?\|[^|]{1,60}\|(\d+(\.\d+)?)?$/, "Tipo de canto inválido");
// 03/12 (Tadeo): Materiales → Placas por asignar (app/api/stock/placas)
export const placasPorAsignarBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("asignar"),
    sku: skuMovimiento,
    renglones: z.array(z.object({
      ot: otSuelto,
      cantidad: z.number().finite().positive().max(100000),
    }).strict()).min(1).max(100),
  }).strict(),
  z.object({ accion: z.literal("elegir"), material: z.string().trim().min(1).max(120), sku: skuMovimiento }).strict(),
]);

export const cantoUsadoBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("asentar"),
    ot: otSuelto,
    renglones: z.array(z.object({
      clave: claveCanto,
      sku: skuMovimiento,
      metros: z.number().finite().positive().max(100000),
    }).strict()).min(1).max(50),
  }).strict(),
  z.object({ accion: z.literal("elegir"), clave: claveCanto, sku: skuMovimiento }).strict(),
]);

export const movimientoStockBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("registrar"),
    tipo: z.enum(["consumo", "devolucion", "ingreso", "ajuste"]),
    sku: skuMovimiento,
    cantidad: cantidadMovimiento,
    ot: otSuelto.nullable().optional().transform((v) => v || null),
    proveedor: textoSuelto(120),
    proveedor_id: z.number().int().positive().optional(),
    comprobante: textoSuelto(60),
    precio_unitario: z.number().finite().min(0).max(1e11).nullable().optional().transform((v) => v ?? null),
    notas: textoSuelto(300),
    // 30/11 (A2): por qué un retiro no lleva OT (MOTIVOS_SIN_OT)
    motivo_sin_ot: textoSuelto(60),
    // 11/11 (parte 6): cargar igual un ingreso cuyo comprobante ya entró
    forzar: z.boolean().optional(),
    // 19/11 (197): el día en que pasó; sin fecha, hoy (la revisa fechaDelMovimiento)
    fecha: fechaMovimiento,
    // B3 (auditoría 04/12, 227): número de operación del celular; si llega dos veces, se graba una
    op_id: z.string().uuid().optional(),
    // E3 (auditoría 04/12): la hora en que se hizo, si quedó guardado sin señal (no se usa: va la fecha)
    momento: z.string().max(40).optional(),
  }).strict().refine((m) => m.tipo === "ajuste" || m.cantidad > 0, { message: "La cantidad tiene que ser mayor a cero", path: ["cantidad"] }),
  z.object({ accion: z.literal("anular"), id: z.number().int().positive() }).strict(),
  // 19/11 (punto 12, 199): corregir la fecha, la cantidad, la OT, las notas o el
  // precio; lo que no viene queda como estaba (null en ot o notas = sin)
  z.object({
    accion: z.literal("corregir"),
    id: z.number().int().positive(),
    cambios: z.object({
      fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida").optional(),
      cantidad: cantidadMovimiento.optional(),
      ot: z.union([z.string().trim().max(40), z.number()]).transform((v) => String(v).trim() || null).nullable().optional(),
      notas: z.string().trim().max(300).transform((v) => v || null).nullable().optional(),
      precio_unitario: z.number().finite().min(0).max(1e11).nullable().optional(),
    }).strict(),
  }).strict(),
  // 11/11 (parte 5): varios retiros o devoluciones juntos, cada uno con su OT.
  // 22/11 (carga por tanda): también ingresos, cada renglón con su proveedor,
  // comprobante y precio; el mismo artículo puede ir en más de un renglón.
  z.object({
    accion: z.literal("registrar_varios"),
    tipo: z.enum(["consumo", "devolucion", "ingreso"]),
    renglones: z.array(z.object({
      sku: skuMovimiento,
      cantidad: cantidadMovimiento.refine((n) => n > 0, { message: "La cantidad tiene que ser mayor a cero" }),
      ot: otSuelto.nullable().optional().transform((v) => v || null),
      proveedor: textoSuelto(120),
      comprobante: textoSuelto(60),
      precio_unitario: z.number().finite().min(0).max(1e11).nullable().optional().transform((v) => v ?? null),
      // 16/12 (parte 8): cómo se compró, si se cargó en otra unidad ("3 tira × 6 MT")
      compra: textoSuelto(60),
    }).strict()).min(1, "Agregá al menos un artículo").max(MAX_RENGLONES_MOVIMIENTO, `Son muchos: cargá hasta ${MAX_RENGLONES_MOVIMIENTO} por vez`),
    notas: textoSuelto(300),
    // 30/11 (A2): el motivo de los renglones de retiro que van sin OT
    motivo_sin_ot: textoSuelto(60),
    fecha: fechaMovimiento,
    // 25/12 (I2): los pedidos de compra que llegaron con esta factura ("p12" pedido, "i5" renglón de una orden)
    cierra_pedidos: z.array(z.string().regex(/^[pi]\d{1,15}$/)).max(500).optional(),
    // Cargar igual los ingresos cuyo comprobante ya entró
    forzar: z.boolean().optional(),
    // B3 (auditoría 04/12, 227): número de operación del celular; si llega dos veces, se graba una
    op_id: z.string().uuid().optional(),
    // E3 (auditoría 04/12): la hora en que se hizo, si quedó guardado sin señal (no se usa: va la fecha)
    momento: z.string().max(40).optional(),
  }).strict(),
  // 27/11 (213): consumir en tanda los herrajes y accesorios de una OT y, si
  // hace falta, cambiar su necesidad (queda quién y cuándo)
  z.object({
    accion: z.literal("consumir_ot"),
    ot: otSuelto,
    renglones: z.array(z.object({
      sku: skuMovimiento,
      cantidad: cantidadMovimiento.refine((n) => n > 0, { message: "La cantidad tiene que ser mayor a cero" }),
    }).strict()).max(MAX_RENGLONES_MOVIMIENTO, `Son muchos: cargá hasta ${MAX_RENGLONES_MOVIMIENTO} por vez`).default([]),
    necesidades: z.array(z.object({
      sku: skuMovimiento,
      cantidad: z.number().finite().min(0, "La necesidad no puede ser negativa").max(1e10),
    }).strict()).max(MAX_RENGLONES_MOVIMIENTO).default([]),
    motivo: textoSuelto(300),
    notas: textoSuelto(300),
    fecha: fechaMovimiento,
    // D3 (auditoría 12/12): el mismo número en los reintentos (columna de la 227)
    op_id: z.string().uuid().optional(),
  }).strict().refine((m) => m.renglones.length > 0 || m.necesidades.length > 0, { message: "Marcá al menos un artículo", path: ["renglones"] }),
]);

// ── /api/stock/revisar (15/12, plan de inventario parte 1): antes de un
// retiro, cuánto hay de cada artículo y su último ingreso; no graba nada.
// Cantidad 0 = solo mirar. ──
export const revisarStockBody = z.object({
  renglones: z.array(z.object({
    sku: skuMovimiento,
    cantidad: z.number().finite().min(0).max(1e10).default(0),
  }).strict()).min(1, "Agregá al menos un artículo").max(MAX_RENGLONES_MOVIMIENTO),
}).strict();

// ── /api/stock/articulos PATCH (211): la foto del artículo, para el rótulo ──
export const fotoArticuloBody = z.object({
  sku: z.string().trim().regex(/^[\w.-]{1,60}$/, "SKU inválido"),
  foto_url: z.string().trim().url().max(500).refine((u) => u.startsWith("https://"), "La foto tiene que ser https").nullable(),
}).strict();

// ── /api/stock/articulos/corregir (229): datos del artículo corregidos en Gypi ──
const datoArticulo = z.string().max(200).nullable().optional();
export const corregirArticuloBody = z.object({
  sku: z.string().trim().regex(/^[\w.-]{1,60}$/, "SKU inválido"),
  cambios: z.object({ nombre: datoArticulo, familia: datoArticulo, tipo: datoArticulo, unidad: datoArticulo, marca: datoArticulo, color: datoArticulo }).strict().optional(),
  volver: z.enum(["nombre", "familia", "tipo", "unidad", "marca", "color"]).optional(),
}).strict().refine((b) => !!b.cambios !== !!b.volver, "Mandá los cambios o el dato a volver a la planilla");

// ── /api/stock/articulos (124): artículo nuevo con los campos de ARTICULOS ──
const listaTablas = (max: number) => z.string().trim().min(1, "Falta completar").max(max);
const numeroOpcional = (min: number, max: number) => z.number().finite().min(min).max(max).nullable().optional().transform((v) => v ?? null);
export const articuloNuevoBody = z.object({
  nombre_articulo: z.string().trim().min(2, "Escribí el nombre del artículo").max(150).transform((v) => v.replace(/\s+/g, " ")),
  division: listaTablas(60),
  familia: listaTablas(80),
  tipo: listaTablas(60),
  marca: listaTablas(80),
  color: listaTablas(80),
  unidad: listaTablas(20),
  pack: listaTablas(40),
  categoria: z.enum(["A", "B", "C"]).optional().default("C"),
  stock_seguridad: numeroOpcional(0, 1e9),
  factor_tiempo: z.number().int().min(0).max(3650).nullable().optional().transform((v) => v ?? null),
  proveedor_principal: textoSuelto(120),
  lote_minimo: numeroOpcional(0.001, 1e9),
}).strict();

// ── /api/compras (113): proveedores y pedidos de material (Compras parte 20) ──
const idCompras = z.number().int().positive();
const datosProveedor = {
  nombre: z.string().trim().min(1).max(120),
  cuit: textoSuelto(20),
  contacto: textoSuelto(120),
  whatsapp: textoSuelto(30),
  email: z.string().trim().max(160).email("Email inválido").nullable().optional().or(z.literal("")).transform((v) => v || null),
  plazo_dias: z.number().int().min(0).max(365).nullable().optional().transform((v) => v ?? null),
  condicion_pago: textoSuelto(120),
  notas: textoSuelto(300),
};
// Link del producto (224): lo que se pega del navegador, con o sin https://.
// Vacío = sin link; solo http o https (nada de javascript: ni archivos).
const linkProducto = z.string().trim().max(500, "El link es muy largo").nullable().optional()
  .transform((v) => (!v ? null : /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`))
  .refine((v) => {
    if (v === null) return true;
    try {
      const u = new URL(v);
      return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".");
    } catch {
      return false;
    }
  }, { message: "Ese link no parece una página web. Copialo de la barra del navegador." });
const datosPedido = {
  sku: skuMovimiento.nullable().optional().transform((v) => v || null),
  descripcion: textoSuelto(200),
  unidad: textoSuelto(20),
  cantidad: z.number().finite().positive().max(1e10),
  ot: otSuelto.nullable().optional().transform((v) => v || null),
  para_fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v || null),
  notas: textoSuelto(300),
  link: linkProducto,
};
const monedaOc = z.enum(["ARS", "USD"]);
const cantidadOc = z.number().finite().positive().max(1e10);
const factorOc = z.number().finite().positive().max(1e6);
const precioOc = z.number().finite().min(0).max(1e12).nullable().optional().transform((v) => v ?? null);
export const comprasBody = z.discriminatedUnion("accion", [
  // es_otro: el que lo carga confirma que no es ninguno de los parecidos (183)
  z.object({ accion: z.literal("proveedor_guardar"), id: idCompras.optional(), ...datosProveedor, es_otro: z.boolean().optional() }).strict(),
  // Unir un proveedor repetido al que queda (183)
  z.object({ accion: z.literal("proveedores_unir"), queda: idCompras, sale: idCompras }).strict().refine((p) => p.queda !== p.sale, { message: "Elegí dos proveedores distintos", path: ["sale"] }),
  z.object({ accion: z.literal("proveedor_baja"), id: idCompras, activo: z.boolean() }).strict(),
  z.object({ accion: z.literal("proveedores_importar"), nombres: z.array(z.string().trim().min(1).max(120)).min(1).max(500) }).strict(),
  z.object({
    accion: z.literal("pedido_crear"), ...datosPedido,
    // Desde un problema: pendiente de obra, falla de máquina o arreglo de vehículo (185)
    origen: z.enum(["pendiente_obra", "falla_maquina", "arreglo_vehiculo"]).optional(),
    origen_id: idCompras.optional(),
    // D2 (auditoría 12/12, migración 238): el mismo número en los reintentos
    op_id: z.string().uuid().optional(),
  }).strict().refine((p) => !p.origen === !p.origen_id, { message: "Falta de qué problema es el pedido", path: ["origen_id"] }).refine((p) => p.sku || p.descripcion, { message: "Elegí un artículo o escribí qué necesitás", path: ["descripcion"] }),
  // Varios pedidos de una vez, pegados de la hoja INVENTARIO: un pedido por artículo
  z.object({
    accion: z.literal("pedidos_crear"),
    items: z.array(z.object({ sku: skuMovimiento, cantidad: z.number().finite().positive().max(1e10) }).strict()).min(1).max(200),
    ot: datosPedido.ot,
    para_fecha: datosPedido.para_fecha,
    notas: datosPedido.notas,
    op_id: z.string().uuid().optional(),
  }).strict(),
  z.object({ accion: z.literal("pedido_anular"), id: idCompras }).strict(),
  // Corregir un pedido pendiente (121): los mismos datos que al pedir
  z.object({
    accion: z.literal("pedido_editar"),
    id: idCompras,
    ...datosPedido,
  }).strict().refine((p) => p.sku || p.descripcion, { message: "Elegí un artículo o escribí qué necesitás", path: ["descripcion"] }),
  // Órdenes de compra (parte 21, migración 114)
  z.object({
    accion: z.literal("oc_crear"),
    moneda: monedaOc.optional().default("ARS"),
    lineas: z.array(z.object({
      // Sin proveedor: el renglón va a la orden "A cotizar" (125)
      proveedor_id: idCompras.nullable().optional().transform((v) => v ?? null),
      sku: skuMovimiento.nullable().optional().transform((v) => v || null),
      descripcion: z.string().trim().min(1).max(200),
      unidad: textoSuelto(20),
      cantidad: cantidadOc,
      precio_unitario: precioOc,
      // Unidad de compra distinta de la del stock (152): cuántas de stock trae cada una
      factor: factorOc.optional().default(1),
      unidad_stock: textoSuelto(20),
      pedido_id: idCompras.nullable().optional().transform((v) => v ?? null),
      ot: otSuelto.nullable().optional().transform((v) => v || null),
    }).strict()).min(1).max(200),
    // D2 (auditoría 12/12, migración 238): el mismo número en los reintentos
    op_id: z.string().uuid().optional(),
  }).strict(),
  z.object({
    accion: z.literal("oc_guardar"),
    id: idCompras,
    moneda: monedaOc.optional(),
    fecha_prometida: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    notas: z.string().trim().max(500).nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
    items: z.array(z.object({
      id: idCompras, cantidad: cantidadOc, precio_unitario: precioOc,
      // Observación del renglón para el proveedor (120); undefined = no se toca
      observacion: z.string().trim().max(300).nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
      // Cambio de unidad de compra (152); undefined = no se toca
      unidad: z.string().trim().max(20).nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
      factor: factorOc.optional(),
      unidad_stock: z.string().trim().max(20).nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
    }).strict()).max(200).optional(),
    quitar: z.array(idCompras).max(200).optional(),
  }).strict(),
  z.object({ accion: z.literal("oc_enviar"), id: idCompras }).strict(),
  z.object({ accion: z.literal("oc_anular"), id: idCompras }).strict(),
  // Cerrar una OC recibida en parte: lo que falta no va a llegar (123)
  z.object({ accion: z.literal("oc_cerrar_faltantes"), id: idCompras, motivo: z.string().trim().min(1, "Escribí por qué se cierra").max(300) }).strict(),
  // Orden "A cotizar": pedir cotización a proveedores, anotar lo que contestaron y elegir (125)
  z.object({ accion: z.literal("oc_cotizacion_pedir"), id: idCompras, proveedores: z.array(idCompras).min(1).max(30) }).strict(),
  z.object({
    accion: z.literal("oc_cotizacion_guardar"),
    id: idCompras,
    total: z.number().finite().min(0).max(1e12).nullable().optional().transform((v) => v ?? null),
    plazo_dias: z.number().int().min(0).max(3650).nullable().optional().transform((v) => v ?? null),
    nota: textoSuelto(300),
  }).strict(),
  z.object({ accion: z.literal("oc_cotizacion_quitar"), id: idCompras }).strict(),
  z.object({ accion: z.literal("oc_adjudicar"), id: idCompras }).strict(),
  // Recepción con remito y factura (parte 22, migración 115)
  z.object({
    accion: z.literal("recepcion_crear"),
    orden_id: idCompras,
    // 12/11 (auditoría, parte 2): recibir igual una entrega cuyo remito ya entró
    forzar: z.boolean().optional(),
    remito: z.string().trim().min(1, "Poné el N° de remito").max(60),
    foto_url: z.string().trim().url().max(500).nullable().optional().transform((v) => v || null),
    notas: textoSuelto(300),
    items: z.array(z.object({ item_id: idCompras, cantidad: cantidadOc }).strict()).min(1).max(200),
    // D1 (auditoría 12/12, migración 237): el mismo número en los reintentos
    op_id: z.string().uuid().optional(),
  }).strict(),
  z.object({ accion: z.literal("recepcion_anular"), id: idCompras }).strict(),
  // Corregir una recepción (06/12): se anula y se vuelve a cargar con lo que llegó de verdad
  z.object({
    accion: z.literal("recepcion_corregir"),
    id: idCompras,
    remito: z.string().trim().min(1, "Poné el N° de remito").max(60),
    foto_url: z.string().trim().url().max(500).nullable().optional().transform((v) => v || null),
    notas: textoSuelto(300),
    items: z.array(z.object({ item_id: idCompras, cantidad: cantidadOc }).strict()).min(1).max(200),
  }).strict(),
  z.object({
    accion: z.literal("oc_factura"),
    id: idCompras,
    // 12/11 (auditoría, parte 1): guardar igual una factura cuyo número ya está cargado
    forzar: z.boolean().optional(),
    // P5 del manual (20/12): por qué se acepta una factura que cobra más que la OC o lo recibido
    motivo_diferencia: z.string().trim().min(1).max(300).optional(),
    diferencias: z.array(z.string().trim().min(1).max(300)).max(200).optional(),
    factura_numero: textoSuelto(60),
    factura_fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v || null),
    tipo_cambio: z.number().finite().positive().max(1e7).nullable().optional().transform((v) => v ?? null),
    // Otros impuestos de toda la factura (percepciones, internos); migración 122
    otros_impuestos: z.number().finite().min(0).max(1e12).nullable().optional(),
    // Solo los renglones que cambiaron, y en cada uno solo lo que cambió
    renglones: z.array(z.object({
      item_id: idCompras,
      precio_unitario: z.number().finite().min(0).max(1e12).nullable().optional(),
      cantidad_facturada: z.number().finite().min(0).max(1e10).nullable().optional(),
      iva_alicuota: z.number().refine((v) => [21, 10.5, 27, 0].includes(v), "IVA 21, 10,5, 27 o 0").optional(),
    }).strict()).max(200).optional(),
  }).strict(),
  // Otra factura de la OC, de otro proveedor (173). Sin factura_id es nueva.
  z.object({
    accion: z.literal("oc_otra_factura_guardar"),
    id: idCompras,
    forzar: z.boolean().optional(),
    factura_id: idCompras.nullable().optional().transform((v) => v ?? null),
    proveedor_id: idCompras,
    numero: textoSuelto(60),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Falta la fecha de la factura"),
    tipo_cambio: z.number().finite().positive().max(1e7).nullable().optional().transform((v) => v ?? null),
    otros_impuestos: z.number().finite().min(0).max(1e12).nullable().optional().transform((v) => v ?? 0),
    renglones: z.array(z.object({
      item_id: idCompras,
      cantidad: z.number().finite().positive().max(1e10),
      precio: z.number().finite().min(0).max(1e12),
      iva: z.number().refine((v) => [21, 10.5, 27, 0].includes(v), "IVA 21, 10,5, 27 o 0"),
    }).strict()).min(1, "Elegí al menos un renglón").max(200),
  }).strict(),
  z.object({ accion: z.literal("oc_otra_factura_anular"), factura_id: idCompras }).strict(),
]);

// ── /api/carga (104): acopio y carga de la OT ─────────────────────────────
const idCarga = z.number().int().positive();
export const cargaBody = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("bulto_agregar"), ot: otSuelto, contenido: textoSuelto(300) }).strict(),
  // Los bultos de la hoja CARGA de la planilla (columna ETIQUETA), en orden
  z.object({ accion: z.literal("bultos_pegar"), ot: otSuelto, contenidos: z.array(z.string().trim().min(1).max(300)).min(1).max(200) }).strict(),
  z.object({ accion: z.literal("bulto_borrar"), id: idCarga }).strict(),
  z.object({ accion: z.literal("bulto_tildar"), id: idCarga, valor: z.boolean() }).strict(),
  z.object({ accion: z.literal("checklist"), ot: otSuelto, items: z.array(z.string().trim().min(1).max(200)).max(20) }).strict(),
  z.object({
    accion: z.literal("faltantes"),
    ot: otSuelto,
    texto: textoSuelto(1000),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v || null),
  }).strict(),
  z.object({ accion: z.literal("foto"), ot: otSuelto, url: z.string().trim().url().max(500).nullable() }).strict(),
  z.object({ accion: z.literal("firmar"), ot: otSuelto, rol: z.enum(["carga", "instalacion"]) }).strict(),
  z.object({ accion: z.literal("desfirmar"), ot: otSuelto }).strict(),
]);

// ── /api/acta (105): acta de conformidad de instalación ──────────────────
const fechaActa = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v || null);
const urlActa = z.string().trim().url().max(500);
export const actaBody = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("descarga"), id: idCarga, valor: z.boolean() }).strict(),
  z.object({ accion: z.literal("checklist"), ot: otSuelto, items: z.array(z.string().trim().min(1).max(200)).max(20) }).strict(),
  z.object({ accion: z.literal("observaciones"), ot: otSuelto, texto: textoSuelto(1000) }).strict(),
  z.object({
    accion: z.literal("pendiente_agregar"),
    ot: otSuelto,
    descripcion: z.string().trim().min(1).max(300),
    fecha: fechaActa,
    foto_url: urlActa.nullable().optional().transform((v) => v || null),
  }).strict(),
  z.object({ accion: z.literal("pendiente_borrar"), id: idCarga }).strict(),
  z.object({ accion: z.literal("pendiente_resolver"), id: idCarga, valor: z.boolean() }).strict(),
  z.object({ accion: z.literal("firmar"), ot: otSuelto, cliente_nombre: z.string().trim().min(2).max(120), firma_url: urlActa }).strict(),
  z.object({ accion: z.literal("reabrir"), ot: otSuelto }).strict(),
]);

// ── /api/instalacion (117): reporte diario del jefe de instalaciones ──────
const moduloInstalacion = z.string().trim().min(1).max(40);
export const reporteInstalacionBody = z.object({
  ot: otSuelto,
  modulos: z.array(moduloInstalacion).max(300).default([]),
  pendientes: z.array(z.object({
    descripcion: z.string().trim().min(1).max(300),
    modulo: moduloInstalacion.nullable().optional().transform((v) => v || null),
    piezas: z.array(z.number().int().positive()).max(500).nullable().optional().transform((v) => (v?.length ? v : null)),
    porcentaje: z.number().min(0).max(100).nullable().optional().transform((v) => (v == null ? null : Math.round(v * 100) / 100)),
  }).strict()).max(30).default([]),
  comentario: textoSuelto(1000),
  fotos: z.array(urlActa).max(4).default([]),
}).strict();

// ── /api/planificacion (138): plan de producción guardado, solo gerencia ───
const horasPlan = z.number().min(0).max(100000).transform((n) => Math.round(n * 100) / 100);
export const planProduccionBody = z.object({
  tipo: z.enum(["semana", "mes", "horizonte"]),
  desde: fecha,
  hasta: fecha,
  estado: z.enum(["borrador", "confirmado"]),
  division_id: z.string().trim().max(60).nullable().optional().transform((v) => v || null),
  horas_necesarias: horasPlan,
  horas_disponibles: horasPlan,
  horas_extra: horasPlan,
  dias_extra: z.array(z.object({ fecha, horas: horasPlan }).strict()).max(400).default([]),
  pendientes: z.array(z.object({ ot: otSuelto, horas: horasPlan }).strict()).max(500).default([]),
  items: z.array(z.object({
    ot: otSuelto,
    // Las 4 de siempre o una etapa configurada ("e" + código, 231)
    etapa: z.string().regex(/^(corte|canteado|mecanizado|armado|e\d{1,3})$/),
    fecha,
    horas: horasPlan,
    orden: z.number().int().min(0).max(100000),
  }).strict()).max(20000),
}).strict();

// ── /api/plan-instalacion (154): plan de instalación confirmado ─────────
export const planInstalacionBody = z.object({
  division_id: z.string().trim().max(60).nullable().optional().transform((v) => v || null),
  items: z.array(z.object({
    obra: z.string().trim().min(1).max(300),
    ots: z.array(otSuelto).min(1).max(50),
    fecha,
    medio: z.union([z.literal(0), z.literal(1)]),
    empleado_id: z.string().uuid().nullable(),
    orden: z.number().int().min(0).max(100000),
  }).strict()).max(20000),
}).strict();

// ── /api/reparto (263): reparto del día, quién va a cada obra y en qué vehículo ─
export const repartoBody = z.object({
  fecha,
  cuadrillas: z.array(z.object({
    vehiculo_id: z.number().int().positive().nullable(),
    chofer_id: z.string().uuid().nullable(),
    personas: z.array(z.string().uuid()).max(30),
    ots: z.array(otSuelto).max(50),
    notas: z.string().trim().max(300).nullable().optional().transform((v) => v || null),
    orden: z.number().int().min(0).max(1000),
  }).strict()).max(200),
}).strict();

// ── /api/costo-hora (102): costo de la hora de mano de obra, solo el dueño ─
const pesosHora = z.number().min(0).max(99999999).transform((n) => Math.round(n * 100) / 100);
// Parte 10 de la auditoría del 12/11: la hora se carga en tres partes (la suma es el costo de la hora)
export const costoHoraBody = z.object({
  costo_hora: pesosHora.optional(),
  desglose: z.object({ mano_obra: pesosHora, burden: pesosHora, gac: pesosHora }).strict().optional(),
}).strict().refine((d) => d.costo_hora != null || d.desglose != null, { message: "Falta el costo de la hora" });

// ── /api/kiosco (D7, ítem 19) ──────────────────────────────────────────────
export const kioscoActivarBody = z.object({
  nombre: z.string().trim().min(1).max(60).optional(),
}).strict();

// ── /api/puesto (U9, 25/12): celular fijo de un puesto ──────────────────────
export const puestoActivarBody = z.object({ etapa: codigoEtapaPieza }).strict();

export const kioscoFicharBody = z.object({
  legajo: z.union([z.number().int().positive(), z.string().regex(/^\d{1,9}$/)]),
  pin: z.string().regex(/^\d{4}$/),
  geo_lat: latitude.optional().nullable(),
  geo_lng: longitude.optional().nullable(),
  geo_precision: z.number().min(0).max(100000).optional().nullable(),
  forzar_cierre_tarea: z.boolean().optional(),
}).strict();

// ── /api/unirse ─────────────────────────────────────────────────────────────
export const unirseBody = z.object({
  action: z.enum(["verificar", "activar"]),
  slug: z.string().min(1).max(50),
  codigo: z.string().min(4).max(20),
  password: z.string().max(200).optional(),
  pin: z.string().max(10).optional(),
}).strict();

// ── /api/chat ───────────────────────────────────────────────────────────────
// El cliente ya no manda el prompt de sistema: solo el tipo de uso y los
// mensajes. El prompt lo arma el servidor (app/lib/iaPrompts.js).
export const chatBody = z.object({
  tipo: z.enum(["chat", "reporte_obra"]),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(8000),
  }).strict()).min(1).max(30),
}).strict();

// ── /api/chat/query ─────────────────────────────────────────────────────────
const safeParam = z.string().max(200).regex(/^[a-zA-Z0-9áéíóúñÁÉÍÓÚÑ\s_.\-/]+$/);
export const chatQueryBody = z.object({
  query_type: z.string().max(50),
  params: z.record(z.string(), z.union([z.string().max(200), z.number()])).optional(),
}).strict();

// ── /api/config-empresa ─────────────────────────────────────────────────────
// Unidad en que se mide una etapa (099): "placas", "metros"…; vacío = sin unidad
const unidadEtapa = z.string().trim().max(20).nullable().optional().transform((v) => (v === "" ? null : v));
// Qué tiene que cumplirse para firmar el cierre de la etapa (100)
const condicionCierre = z.string().trim().max(300).nullable().optional().transform((v) => (v === "" ? null : v));
// Se escanea por pieza (112) y en qué columnas de la planilla se fija Gypi;
// vacío = pasan todas las piezas
const porPieza = z.boolean().optional();
const columnaPieza = z.string().trim().max(300).nullable().optional().transform((v) => (v === "" ? null : v));
// Cómo se planifica la etapa (231, etapas configurables 09/12); null = no se planifica
const planEtapa = z.object({
  planifica: z.boolean(),
  calculo: z.enum(["paneles", "placas", "metros_canto", "mecanizados", "gabinetes", "ot"]),
  paneles: z.enum(["todos", "con_canto", "con_mecanizado", "modulo", "puertas"]),
  min_unidad: z.number().min(0).max(1440).nullable(),
  tipo_puesto: z.enum(["maquina", "gente"]),
  puestos: z.number().int().min(1).max(30),
  personas_maquina: z.number().int().min(1).max(10),
  max_por_ot: z.number().int().min(1).max(30),
  ot_a_la_vez: z.number().int().min(1).max(10),
  id_plan: z.enum(["corte", "canteado", "mecanizado", "armado"]).nullable(),
  // 13/12: % del tiempo con una 2ª persona (la canteadora); null = no acelera
  pct_dos_personas: z.number().min(10).max(99).nullable().optional(),
  // 28/12: arranca cuando la etapa anterior hizo este lote de paneles; null = cuando termina
  lote_paneles: z.number().int().min(1).max(100000).nullable().optional(),
  // 21/12: en qué tipos de OT trabaja (garlopa solo en Puertas); sin tipos, en todas
  tipos_ot: z.array(z.string().max(30)).max(20).optional(),
  tipos_modo: z.enum(["solo", "menos"]).optional(),
}).strict().nullable().optional();

export const configPostBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add_division"),
    clave: z.string().min(1).max(50),
    label: shortString,
    icon: icono.optional(),
    color: color.optional(),
    orden: z.number().int().min(0).max(999).optional(),
  }),
  z.object({
    action: z.literal("add_etapa"),
    // Sin código, el servidor usa el siguiente libre (pantalla de Rutas)
    codigo: z.number().int().optional(),
    nombre: shortString,
    icon: icono.optional(),
    color: color.optional(),
    orden: z.number().int().min(0).max(999).optional(),
    unidad: unidadEtapa,
    condicion_cierre: condicionCierre,
    por_pieza: porPieza,
    columna_pieza: columnaPieza,
    plan: planEtapa,
  }),
  z.object({
    action: z.literal("save_logo"),
    logo_url: z.string().max(2048).nullable(),
  }),
  z.object({
    action: z.literal("add_planta"),
    nombre: z.string().trim().min(1).max(80),
    direccion: z.string().trim().max(200).optional().nullable(),
  }),
]);

export const configPatchBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_division"),
    id: uuid,
    label: shortString.optional(),
    icon: icono.optional(),
    color: color.optional(),
    orden: z.number().int().min(0).max(999).optional(),
    activa: z.boolean().optional(),
    // Ruta de etapas (098): códigos en orden; null o [] = sin ruta
    ruta_etapas: z.array(z.number().int().min(1).max(999)).max(40).nullable().optional(),
  }),
  z.object({
    action: z.literal("update_etapa"),
    id: uuid,
    nombre: shortString.optional(),
    icon: icono.optional(),
    color: color.optional(),
    codigo: z.number().int().optional(),
    orden: z.number().int().min(0).max(999).optional(),
    activa: z.boolean().optional(),
    unidad: unidadEtapa,
    condicion_cierre: condicionCierre,
    por_pieza: porPieza,
    columna_pieza: columnaPieza,
    plan: planEtapa,
  }),
  z.object({
    // Checklist de liberación de la OT (100); [] = sin checklist
    action: z.literal("update_checklist"),
    items: z.array(z.string().trim().min(1).max(200)).max(20),
  }),
  z.object({
    // Checklist de carga del camión (104); [] = sin checklist
    action: z.literal("update_checklist_carga"),
    items: z.array(z.string().trim().min(1).max(200)).max(20),
  }),
  z.object({
    // Checklist de instalación en obra (105); [] = sin checklist
    action: z.literal("update_checklist_instalacion"),
    items: z.array(z.string().trim().min(1).max(200)).max(20),
  }),
  z.object({
    // Defectos de la empresa (101); [] vuelve a los de siempre
    action: z.literal("update_defectos"),
    defectos: z.array(z.object({
      cod: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/),
      nombre: z.string().trim().min(1).max(60),
      origen: z.number().int().min(1).max(999).nullable().optional(),
    })).max(30),
  }),
  z.object({
    // Causas de parada de la empresa (099); [] vuelve a las de siempre
    action: z.literal("update_causas"),
    causas: z.array(z.object({
      cod: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/),
      nombre: z.string().trim().min(1).max(60),
      icon: emoji.optional(),
    })).max(20),
  }),
  z.object({
    action: z.literal("update_planta"),
    id: uuid,
    nombre: z.string().trim().min(1).max(80).optional(),
    direccion: z.string().trim().max(200).optional().nullable(),
  }),
]);

// ── /api/send-push ──────────────────────────────────────────────────────────
export const sendPushBody = z.object({
  // Solo dígitos: el valor se interpola en el filtro de PostgREST.
  legajo: z.union([z.number().int().positive(), z.string().regex(/^\d{1,20}$/)]).optional(),
  rol: rol.optional(),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(2000),
  data: z.record(z.string(), z.string().max(500)).optional(),
}).strict();

// ── /api/registro-empresa ───────────────────────────────────────────────────
export const registroEmpresaBody = z.object({
  nombre_empresa: shortString,
  nombre_admin: shortString,
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
  rubro: z.string().max(50).optional(),
}).strict();

// ── /api/contacto-enterprise ────────────────────────────────────────────────
export const contactoEnterpriseBody = z.object({
  nombre: shortString,
  email: z.string().email().max(254),
  empresa: shortString,
  telefono: z.string().max(30).optional(),
  mensaje: z.string().max(1000).optional(),
}).strict();

// ── /api/contacto ────────────────────────────────────────────────────────────
export const contactoBody = z.object({
  nombre: shortString,
  email: z.string().email().max(254),
  telefono: z.string().max(30).optional(),
  mensaje: z.string().min(1).max(1000),
  // Honeypot anti-bot: campo oculto en el form que un usuario real nunca completa.
  web: z.string().max(0).optional(),
}).strict();

// ── /api/empresa PATCH ──────────────────────────────────────────────────────
export const empresaPatchBody = z.object({
  nombre: shortString.optional(),
  nombre_corto: shortString.optional(),
  rubro: z.string().max(50).optional(),
  color_primario: color.optional(),
  color_secundario: color.optional(),
  color_fondo: color.optional(),
  color_texto: color.optional(),
  typography: z.string().max(50).optional(),
  theme_preset: z.string().max(50).optional(),
  logo_url: z.string().max(2048).optional().nullable(),
  prompt_ia_obra: z.string().max(5000).optional(),
  prompt_ia_chat: z.string().max(5000).optional(),
  // Escaneo de OT con la cámara al iniciar una tarea (D8, migración 074)
  escaner_ot: z.boolean().optional(),
  resumen_semanal: z.boolean().optional(),
  // Tipos de solicitud que ofrece la empresa (H9, migración 076). null = los de siempre
  tipos_solicitud: z.array(z.object({
    clave: z.string().max(40).optional(),
    nombre: z.string().trim().min(1).max(40),
    base: z.enum(["permiso", "vacaciones", "ausencia", "justificacion", "cambio_horario", "otro"]),
    multiDia: z.boolean().optional(),
  }).strict()).max(20).nullable().optional(),
  // Reglas de asistencia de la fábrica (D5). null = sin bloqueo.
  reglas_asistencia: z.object({
    tolerancia_min: z.number().int().min(0).max(120),
    bloqueo_min: z.number().int().min(1).max(600).nullable(),
    bloqueo_tardanzas_mes: z.number().int().min(1).max(31).nullable(),
    permiso_salida_anticipada: z.boolean().optional(),
  }).strict().optional(),
}).strict();

// ── /api/login-empresa ──────────────────────────────────────────────────────
export const loginBody = z.object({
  legajo: z.union([z.number(), z.string().max(254)]),
  password: z.string().min(1).max(200),
  empresa_id: uuid,
}).strict();

// Ingreso con PIN (F4-06): solo legajo numérico, nunca email
export const loginPinBody = z.object({
  legajo: z.union([z.number().int().positive(), z.string().regex(/^\d{1,9}$/)]),
  pin: z.string().regex(/^\d{4}$/),
  empresa_id: uuid,
}).strict();

export const crearPinBody = z.object({
  pin: z.string().regex(/^\d{4}$/),
}).strict();

export const cambiarPasswordBody = z.object({
  action: z.literal("cambiar_password"),
  userId: uuid,
  nuevaPassword: z.string().min(8).max(200),
}).strict();

// POST /api/solicitudes/resolver — aprobar o rechazar (ítem 38)
export const resolverSolicitudBody = z.object({
  id: z.number().int().positive(),
  estado: z.enum(["aprobado", "rechazado"]),
  nota: z.string().trim().max(500).optional().nullable(),
}).strict();

// ── /api/flota (126): vehículos y sus papeles (Mantenimiento parte 28) ──────
const idFlota = z.number().int().positive();
const fechaFlota = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v || null);
const idPlantilla = z.string().trim().regex(/^[a-z0-9_]{1,40}$/);
// Parte 30 (128): lo que la empresa cambió de cada cuánto se revisa cada aspecto
const ASPECTOS_FLOTA = ["limpieza", "fluidos", "neumaticos", "luces", "itv", "documentacion", "service"] as const;
const frecuenciaFlota = z.object({
  dias: z.number().int().min(1).max(3650).optional(),
  km: z.number().int().min(1).max(1000000).optional(),
}).strict();
const frecuenciasFlota = z.partialRecord(z.enum(ASPECTOS_FLOTA), frecuenciaFlota);
const urlFoto = z.string().trim().url().max(500).refine((u) => u.startsWith("https://"), "La foto tiene que ser https");
// 156: el PDF de un papel (la póliza), subido por /api/flota/poliza
const archivoPapel = {
  archivo_path: z.string().trim().max(300).nullable().optional().transform((v) => v || null),
  archivo_nombre: textoSuelto(200),
};
export const flotaBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("vehiculo_guardar"),
    id: idFlota.optional(),
    patente: z.string().trim().min(2, "Poné la patente").max(20),
    tipo: z.enum(["auto", "utilitario", "camioneta", "camion", "acoplado", "autoelevador", "otro"]),
    marca: textoSuelto(60),
    modelo: textoSuelto(80),
    anio: z.number().int().min(1950).max(2100).nullable().optional().transform((v) => v ?? null),
    color: textoSuelto(40),
    motor: textoSuelto(40),
    chasis: textoSuelto(40),
    km: z.number().int().min(0).max(9999999).nullable().optional().transform((v) => v ?? null),
    combustible: z.enum(["nafta", "gasoil", "gnc", "electrico", "otro"]).nullable().optional().transform((v) => v ?? null),
    foto_url: urlFoto.nullable().optional().transform((v) => v || null),
    // 156: hasta 6 fotos; la primera es foto_url
    fotos: z.array(urlFoto).max(6).optional(),
    // 156: al dar de alta, el seguro leído de la póliza
    seguro: z.object({
      numero: textoSuelto(60),
      fecha: fechaFlota,
      vencimiento: fechaFlota,
      compania: textoSuelto(80),
      cobertura: textoSuelto(120),
      ...archivoPapel,
    }).strict().optional(),
    division: textoSuelto(60),
    responsable_id: uuid.nullable().optional().transform((v) => v || null),
    notas: textoSuelto(500),
    service_fecha: fechaFlota,
    service_km: z.number().int().min(0).max(9999999).nullable().optional().transform((v) => v ?? null),
    frecuencias: frecuenciasFlota.optional(),
  }).strict(),
  z.object({ accion: z.literal("vehiculo_baja"), id: idFlota, activo: z.boolean() }).strict(),
  z.object({
    accion: z.literal("papel_guardar"),
    // Con id se corrige; sin id se agrega (renovar = agregar uno nuevo)
    id: idFlota.optional(),
    vehiculo_id: idFlota,
    tipo: z.enum(["seguro", "itv", "cedula", "titulo", "patente", "matafuego", "otro"]),
    nombre: textoSuelto(80),
    numero: textoSuelto(60),
    fecha: fechaFlota,
    vencimiento: fechaFlota,
    compania: textoSuelto(80),
    cobertura: textoSuelto(120),
    resultado: z.enum(["apto", "condicional", "rechazado"]).nullable().optional().transform((v) => v ?? null),
    detalle: textoSuelto(300),
    fotos: z.array(urlFoto).max(4).default([]),
    ...archivoPapel,
  }).strict().refine((p) => p.tipo !== "otro" || p.nombre, { message: "Poné el nombre del papel", path: ["nombre"] }),
  z.object({ accion: z.literal("papel_borrar"), id: idFlota }).strict(),
  // 156: link para descargar el PDF de un papel
  z.object({ accion: z.literal("papel_archivo"), id: idFlota }).strict(),
  z.object({
    accion: z.literal("licencia_guardar"),
    empleado_id: uuid,
    categoria: textoSuelto(30),
    vencimiento: fechaFlota,
  }).strict(),
  // Checklist de mantenimiento (parte 29, migración 127)
  z.object({
    accion: z.literal("checklist_crear"),
    vehiculo_id: idFlota,
    km: z.number().int().min(0).max(9999999),
    combustible: z.enum(["reserva", "1/4", "1/2", "3/4", "lleno"]).nullable().optional().transform((v) => v ?? null),
    secciones: z.array(idPlantilla).min(1).max(20),
    items: z.array(z.object({
      seccion: idPlantilla,
      seccion_nombre: z.string().trim().min(1).max(60),
      punto: idPlantilla,
      nombre: z.string().trim().min(1).max(120),
      estado: z.enum(["bien", "revisar", "mal", "na"]),
      valor: textoSuelto(20),
      unidad: textoSuelto(10),
      nota: textoSuelto(300),
      foto: urlFoto.nullable().optional().transform((v) => v || null),
      // Parte 31 (129): un punto en Mal que deja el vehículo sin poder circular
      no_circula: z.boolean().optional(),
    }).strict()).min(1).max(400),
    observaciones: textoSuelto(1000),
    fotos: z.array(urlFoto).max(4).default([]),
    firma_url: urlFoto.nullable().optional().transform((v) => v || null),
  }).strict(),
  z.object({
    accion: z.literal("checklist_plantilla_guardar"),
    // null = volver a la de fábrica
    checklist: z.array(z.object({
      id: idPlantilla,
      nombre: z.string().trim().min(1).max(60),
      emoji: z.string().trim().max(8).nullable().optional().transform((v) => v || null),
      puntos: z.array(z.object({
        id: idPlantilla,
        nombre: z.string().trim().min(1).max(120),
        valor: z.string().trim().max(10).nullable().optional().transform((v) => v || null),
        minimo: z.number().finite().min(0).max(100000).nullable().optional().transform((v) => v ?? null),
      }).strict()).min(1).max(40),
    }).strict()).min(1).max(20).nullable(),
  }).strict(),
  // Parte 31 (129): arreglos, services y reparaciones
  z.object({
    accion: z.literal("arreglo_crear"),
    vehiculo_id: idFlota,
    checklist_id: idFlota.nullable().optional().transform((v) => v ?? null),
    seccion_nombre: textoSuelto(60),
    punto_nombre: textoSuelto(120),
    descripcion: z.string().trim().min(1, "Escribí qué hay que arreglar").max(300),
    foto: urlFoto.nullable().optional().transform((v) => v || null),
    prioridad: z.enum(["no_circula", "pronto"]),
    responsable_id: uuid.nullable().optional().transform((v) => v || null),
  }).strict(),
  z.object({
    accion: z.literal("arreglo_editar"),
    id: idFlota,
    prioridad: z.enum(["no_circula", "pronto"]),
    responsable_id: uuid.nullable().optional().transform((v) => v || null),
  }).strict(),
  z.object({
    accion: z.literal("arreglo_descartar"),
    id: idFlota,
    motivo: z.string().trim().min(1, "Contá por qué se descarta").max(300),
  }).strict(),
  z.object({
    // Resolver un arreglo (arreglo_id) o cargar un service o reparación
    accion: z.literal("mantenimiento_crear"),
    vehiculo_id: idFlota,
    arreglo_id: idFlota.nullable().optional().transform((v) => v ?? null),
    tipo: z.enum(["service", "reparacion", "arreglo"]),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Poné la fecha"),
    km: z.number().int().min(0).max(9999999).nullable().optional().transform((v) => v ?? null),
    donde: z.enum(["taller", "interno"]).nullable().optional().transform((v) => v ?? null),
    taller: textoSuelto(120),
    // El taller de la lista de proveedores (183)
    proveedor_id: idFlota.nullable().optional().transform((v) => v ?? null),
    detalle: z.string().trim().min(1, "Escribí qué se hizo").max(1000),
    repuestos: textoSuelto(1000),
    costo: z.number().finite().min(0).max(999999999).nullable().optional().transform((v) => v ?? null),
    factura_url: urlFoto.nullable().optional().transform((v) => v || null),
    fotos: z.array(urlFoto).max(4).default([]),
  }).strict(),
  z.object({ accion: z.literal("mantenimiento_borrar"), id: idFlota }).strict(),
  // Parte 34 (133): responsable de mantenimiento y suplente de un vehículo
  z.object({
    accion: z.literal("mantenimiento_asignar"),
    vehiculo_id: idFlota,
    responsable_id: uuid.nullable().optional().transform((v) => v || null),
    suplente_id: uuid.nullable().optional().transform((v) => v || null),
  }).strict(),
]);
// ── /api/maquinaria (132): máquinas y su plan de mantenimiento (Mantenimiento parte 33) ──
const horasMaquina = z.number().int().min(0).max(9999999);
const puntoTarea = z.object({
  id: idPlantilla,
  nombre: z.string().trim().min(1).max(120),
  valor: z.string().trim().max(10).nullable().optional().transform((v) => v || null),
}).strict();
const camposTarea = {
  nombre: z.string().trim().min(1, "Poné el nombre de la tarea").max(80),
  cada_dias: z.number().int().min(1).max(3650).nullable().optional().transform((v) => v ?? null),
  cada_horas: z.number().int().min(1).max(100000).nullable().optional().transform((v) => v ?? null),
  aviso_dias: z.number().int().min(0).max(365).default(0),
  aviso_horas: z.number().int().min(0).max(100000).default(0),
  checklist: z.array(puntoTarea).min(1, "La tarea necesita al menos un punto para revisar").max(40),
  quien: z.enum(["interno", "externo"]).default("interno"),
  duracion_min: z.number().int().min(1).max(10000).nullable().optional().transform((v) => v ?? null),
  parar_maquina: z.boolean().default(true),
  seguridad: textoSuelto(300),
  insumos: textoSuelto(300),
};
const conFrecuencia = (t: { cada_dias: number | null; cada_horas: number | null }) => t.cada_dias != null || t.cada_horas != null;
const sinFrecuencia = { message: "Poné cada cuántos días o cada cuántas horas", path: ["cada_dias"] };
export const maquinariaBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("maquina_guardar"),
    id: idFlota.optional(),
    codigo: z.string().trim().min(1, "Poné el código").max(20),
    nombre: z.string().trim().min(1, "Poné el nombre").max(80),
    tipo: z.string().trim().regex(/^[a-z_]{1,30}$/),
    marca: textoSuelto(60),
    modelo: textoSuelto(80),
    serie: textoSuelto(60),
    anio: z.number().int().min(1950).max(2100).nullable().optional().transform((v) => v ?? null),
    ubicacion: textoSuelto(80),
    division: textoSuelto(60),
    foto_url: urlFoto.nullable().optional().transform((v) => v || null),
    manual_url: urlFoto.nullable().optional().transform((v) => v || null),
    criticidad: z.enum(["A", "B", "C"]),
    con_horometro: z.boolean().default(false),
    horas: horasMaquina.nullable().optional().transform((v) => v ?? null),
    servicio_tecnico: textoSuelto(80),
    servicio_telefono: textoSuelto(40),
    estado: z.enum(["en_servicio", "parada", "fuera_de_servicio"]).default("en_servicio"),
    notas: textoSuelto(500),
    // Solo en el alta: cargar las tareas de la plantilla de su tipo
    con_plantilla: z.boolean().optional(),
  }).strict(),
  z.object({ accion: z.literal("maquina_baja"), id: idFlota, activo: z.boolean() }).strict(),
  z.object({ accion: z.literal("horas_guardar"), id: idFlota, horas: horasMaquina }).strict(),
  z.object({
    accion: z.literal("tarea_guardar"),
    id: idFlota.optional(),
    maquina_id: idFlota,
    ...camposTarea,
    // La última vez que se hizo, si se sabe (sin registro se cuenta desde el alta)
    ultima_fecha: fechaFlota,
    ultima_horas: horasMaquina.nullable().optional().transform((v) => v ?? null),
  }).strict().refine(conFrecuencia, sinFrecuencia),
  z.object({ accion: z.literal("tarea_borrar"), id: idFlota }).strict(),
  z.object({
    accion: z.literal("registro_crear"),
    tarea_id: idFlota,
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    horas: horasMaquina.nullable().optional().transform((v) => v ?? null),
    seguridad_ok: z.boolean().default(false),
    items: z.array(z.object({
      punto: idPlantilla,
      nombre: z.string().trim().min(1).max(120),
      estado: z.enum(["bien", "revisar", "mal", "na"]),
      valor: textoSuelto(20),
      unidad: textoSuelto(10),
      nota: textoSuelto(300),
      foto: urlFoto.nullable().optional().transform((v) => v || null),
    }).strict()).min(1).max(40),
    observaciones: textoSuelto(1000),
    fotos: z.array(urlFoto).max(4).default([]),
    firma_url: urlFoto.nullable().optional().transform((v) => v || null),
  }).strict(),
  // Parte 34 (133): responsable de mantenimiento y suplente de una máquina
  z.object({
    accion: z.literal("responsables_guardar"),
    maquina_id: idFlota,
    responsable_id: uuid.nullable().optional().transform((v) => v || null),
    suplente_id: uuid.nullable().optional().transform((v) => v || null),
  }).strict(),
  // Parte 35 (134): fallas y arreglos
  z.object({
    accion: z.literal("falla_crear"),
    maquina_id: idFlota,
    descripcion: z.string().trim().min(1, "Contá qué le pasa").max(300),
    foto: urlFoto.nullable().optional().transform((v) => v || null),
    parada: z.boolean().default(false),
  }).strict(),
  z.object({
    accion: z.literal("falla_editar"),
    id: idFlota,
    responsable_id: uuid.nullable().optional().transform((v) => v || null),
    // Una falla que empeoró y dejó la máquina parada (volver atrás es arreglarla)
    parada: z.literal(true).optional(),
  }).strict(),
  z.object({
    accion: z.literal("falla_resolver"),
    id: idFlota,
    detalle: z.string().trim().min(1, "Escribí qué se hizo").max(1000),
    donde: z.enum(["interno", "externo"]).default("interno"),
    // Quién la arregló afuera, de la lista de proveedores (183)
    proveedor_id: idFlota.nullable().optional().transform((v) => v ?? null),
    repuestos: textoSuelto(1000),
    costo: z.number().finite().min(0).max(999999999).nullable().optional().transform((v) => v ?? null),
    factura_url: urlFoto.nullable().optional().transform((v) => v || null),
    fotos: z.array(urlFoto).max(4).default([]),
  }).strict(),
  z.object({ accion: z.literal("falla_descartar"), id: idFlota, motivo: z.string().trim().min(1, "Poné el motivo").max(300) }).strict(),
]);

// ── /api/minutas (150): minuta de la reunión de Buenos Días (Minuta, parte M1) ──
const fechaMinuta = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const horaMinuta = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional().transform((v) => v || null);
const textoMinuta = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => v || null);
const renglonMinuta = z.object({
  id: uuid,
  seccion: z.enum(["foco", "prod_terminada", "prod_en_curso", "prod_a_iniciar", "inst_terminada", "inst_en_curso", "inst_pendiente", "postventa", "dyt", "feedback", "compra", "movimiento", "estacionamiento", "revision"]),
  orden: z.number().int().min(0).max(1000).default(0),
  ot: textoMinuta(40),
  division: textoMinuta(60),
  proyecto: textoMinuta(200),
  cliente: textoMinuta(200),
  semaforo: z.enum(["verde", "amarillo", "rojo"]).nullable().optional().transform((v) => v || null),
  texto: textoMinuta(1000),
  responsable: textoMinuta(120),
  fecha_objetivo: fechaMinuta.nullable().optional().transform((v) => v || null),
  area: textoMinuta(40),
  tipo: textoMinuta(40),
  datos: z.record(z.string().max(30), z.union([z.string().max(300), z.number(), z.boolean(), z.null()])).default({})
    .refine((d) => Object.keys(d).length <= 20, "Demasiados datos en un renglón"),
  viene_de: uuid.nullable().optional().transform((v) => v || null),
}).strict();
export const minutasBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("guardar"),
    fecha: fechaMinuta,
    // Cerrar al guardar: anota el cierre y la deja firmada por el moderador
    cerrar: z.boolean().default(false),
    minuta: z.object({
      inicio: horaMinuta,
      cierre: horaMinuta,
      modera: textoMinuta(80),
      registra: textoMinuta(80),
      asistentes: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
      notas: textoMinuta(4000),
    }).strict(),
    items: z.array(renglonMinuta).max(300).default([]),
  }).strict(),
  z.object({ accion: z.literal("reabrir"), fecha: fechaMinuta }).strict(),
  // Seguimiento (parte M3): ✓ Resuelto de un renglón, o feedback revisado el jueves
  z.object({ accion: z.literal("resolver"), id: uuid, resuelto: z.boolean() }).strict(),
]);

// ─── Logística (pedido de Tadeo, 23/11) ─────────────────────────────────────
// Parte 1 (203): lugares con su dirección y pin, y la dirección de la obra de
// las OT. Sin pin se puede guardar solo la dirección (y al revés).
const latitud = z.number().min(-90).max(90).nullable().optional().transform((v) => v ?? null);
const longitud = z.number().min(-180).max(180).nullable().optional().transform((v) => v ?? null);
const conPinCompleto = (d: { lat: number | null; lng: number | null }) => (d.lat === null) === (d.lng === null);
const MENSAJE_PIN = { message: "El pin necesita latitud y longitud", path: ["lat"] };

// Una parada de un viaje: un lugar de la libreta o las OT de una obra
const paradaViajeBase = z.object({
  lugar_id: idFlota.nullable().optional().transform((v) => v ?? null),
  ot_ids: z.array(idFlota).max(50).default([]),
  accion: z.enum(["entregar", "retirar", "entregar_retirar"]).default("entregar"),
  notas: textoSuelto(500),
  // Parte 5 (207): la orden de compra que se retira (solo en un lugar, retirando)
  orden_compra_id: idFlota.nullable().optional().transform((v) => v ?? null),
}).strict();
const MENSAJE_PARADA = { message: "Cada parada es un lugar o las OT de una obra" };
// Un lugar lleva OT solo si es el lustrador (lo revisa el servidor, 222)
const paradaViaje = paradaViajeBase.refine((p) => p.lugar_id !== null || p.ot_ids.length > 0, MENSAJE_PARADA)
  .refine((p) => p.orden_compra_id === null || (p.lugar_id !== null && p.accion !== "entregar"), { message: "La orden de compra va en una parada donde se retira, en un lugar" });
// La del chofer: sin OC
const paradaPropia = paradaViajeBase.omit({ orden_compra_id: true }).strict()
  .refine((p) => p.lugar_id !== null || p.ot_ids.length > 0, MENSAJE_PARADA)
  .transform((p) => ({ ...p, orden_compra_id: null }));

export const logisticaBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("lugar_guardar"),
    id: idFlota.optional(),
    nombre: z.string().trim().min(1, "Poné el nombre").max(120),
    tipo: z.enum(["planta", "deposito", "proveedor", "cliente", "lustrador", "otro"]),
    direccion: textoSuelto(300),
    lat: latitud,
    lng: longitud,
    proveedor_id: idFlota.nullable().optional().transform((v) => v ?? null),
    contacto: textoSuelto(120),
    telefono: textoSuelto(40),
    horario: textoSuelto(120),
    notas: textoSuelto(500),
  }).strict().refine(conPinCompleto, MENSAJE_PIN),
  z.object({ accion: z.literal("lugar_baja"), id: idFlota, activo: z.boolean() }).strict(),
  // La dirección de la obra va en cada OT: la de una sola o la de todas las de la obra
  z.object({
    accion: z.literal("obra_direccion"),
    ot_ids: z.array(idFlota).min(1).max(200),
    direccion: textoSuelto(300),
    lat: latitud,
    lng: longitud,
  }).strict().refine(conPinCompleto, MENSAJE_PIN),
  // Parte 2 (204): un viaje con sus paradas en orden. Cada parada es un lugar
  // de la libreta o las OT de una obra; el servidor copia nombre, dirección y pin.
  z.object({
    accion: z.literal("viaje_guardar"),
    id: idFlota.optional(),
    tipo: z.enum(["distribucion", "abastecimiento", "interno", "devolucion"]),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida").refine((f) => !Number.isNaN(Date.parse(`${f}T00:00:00Z`)), "Fecha inválida"),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida").nullable().optional().transform((v) => v || null),
    vehiculo_id: idFlota.nullable().optional().transform((v) => v ?? null),
    chofer_id: uuid.nullable().optional().transform((v) => v ?? null),
    origen_id: idFlota.nullable().optional().transform((v) => v ?? null),
    vuelve: z.boolean().default(true),
    notas: textoSuelto(500),
    paradas: z.array(paradaViaje).min(1, "Agregá al menos una parada").max(15, "Hasta 15 paradas por viaje"),
    // D4 (auditoría 12/12, migración 239): el mismo número en los reintentos (solo al crear)
    op_id: z.string().uuid().optional(),
  }).strict(),
  // El chofer carga su propio viaje desde el celular (03/12): sale hoy, lo
  // maneja él y las paradas no llevan OC (eso lo arma la oficina)
  z.object({
    accion: z.literal("viaje_propio"),
    tipo: z.enum(["distribucion", "abastecimiento", "interno", "devolucion"]),
    vehiculo_id: idFlota.nullable().optional().transform((v) => v ?? null),
    notas: textoSuelto(500),
    salir: z.boolean().default(true),
    lat: latitud,
    lng: longitud,
    paradas: z.array(paradaPropia).min(1, "Agregá al menos una parada").max(15, "Hasta 15 paradas por viaje"),
    op_id: z.string().uuid().optional(),
  }).strict().refine(conPinCompleto, MENSAJE_PIN),
  // El chofer suma una parada a su viaje mientras no terminó (03/12)
  z.object({ accion: z.literal("viaje_parada_agregar"), id: idFlota, parada: paradaPropia, op_id: z.string().uuid().optional() }).strict(),
  z.object({ accion: z.literal("viaje_cancelar"), id: idFlota, motivo: z.string().trim().min(1, "Poné el motivo").max(300) }).strict(),
  // Parte 3 (205): el chofer sale, cumple cada parada y termina el viaje
  // Parte 6 (208): con la ubicación del celular al salir y al terminar (si dio permiso)
  z.object({ accion: z.literal("viaje_salir"), id: idFlota, lat: latitud, lng: longitud }).strict().refine(conPinCompleto, MENSAJE_PIN),
  z.object({ accion: z.literal("viaje_terminar"), id: idFlota, lat: latitud, lng: longitud }).strict().refine(conPinCompleto, MENSAJE_PIN),
  // Parte 6 (208): la ubicación del chofer mientras tiene Gypi abierto
  z.object({ accion: z.literal("viaje_ubicacion"), id: idFlota, lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict(),
  z.object({
    accion: z.literal("parada_cumplir"),
    id: idFlota,
    estado: z.enum(["entregado", "parcial", "rechazado", "no_visitado"]),
    renglones: z.array(z.object({
      origen: z.enum(["bulto", "suelto", "mano", "oc"]),
      ref: idFlota.nullable().optional().transform((v) => v ?? null),
      ot: z.string().trim().max(40).nullable().optional().transform((v) => v || null),
      texto: z.string().trim().min(1, "Cada renglón necesita qué es").max(200),
      cantidad: z.number().positive().max(99999),
      hecha: z.number().min(0).max(99999),
    }).strict()).max(200).default([]),
    fotos: z.array(z.string().url().max(500)).max(5, "Hasta 5 fotos por parada").default([]),
    firma_url: z.string().url().max(500).nullable().optional().transform((v) => v || null),
    firma_nombre: textoSuelto(120),
    firma_dni: textoSuelto(20),
    sin_firma: z.boolean().default(false),
    motivo: textoSuelto(300),
    // Parte 5 (207): el N° de remito que dio el proveedor (si se retiró una OC)
    remito_proveedor: textoSuelto(60),
    lat: latitud,
    lng: longitud,
  }).strict().refine(conPinCompleto, MENSAJE_PIN),
  // Parte 4 (206): el remito de una parada cumplida
  z.object({ accion: z.literal("remito_preparar"), id: idFlota }).strict(),
  z.object({ accion: z.literal("remito_datos"), id: idFlota, remito_oficial: textoSuelto(40), cot: textoSuelto(40) }).strict(),
  // Parte 5 (207): lo que falta llegar de la OC de una parada (para el chofer)
  z.object({ accion: z.literal("parada_oc"), id: idFlota }).strict(),
]);

// ── C4 (auditoría 28/11): la forma de lo que llega a /api/stock/remitos,
// /api/facturas-sueltas y PATCH /api/stock/planilla. Solo frena lo mal armado
// (una acción que no existe, un objeto donde va un texto, listas o textos
// enormes, ids que no son números); los avisos de siempre ("Falta el
// proveedor", "poné la cantidad"…) los siguen dando validarRemito y
// validarFactura, que recortan y normalizan cada dato. Los topes de acá son
// holgados a propósito: nada que hoy mande la app queda afuera.
const idEntrada = z.union([z.number().int().positive(), z.string().regex(/^\d{1,15}$/, "Id inválido")]);
// Un dato suelto de un formulario, de la IA o de una celda de Excel: texto,
// número, sí/no o vacío; nunca un objeto ni una lista
const valorEntrada = (max: number) => z.union([z.string().max(max), z.number(), z.boolean(), z.null()]).optional();
const siNo = z.boolean().optional();
const urlEntrada = z.string().max(2048).nullable().optional();

const renglonRemitoEntrada = z.object({
  descripcion: valorEntrada(1000),
  codigo: valorEntrada(200),
  cantidad: valorEntrada(40),
  sku: valorEntrada(200),
  como: valorEntrada(40),
});
const datosRemitoEntrada = {
  proveedor: valorEntrada(500),
  proveedor_id: idEntrada.nullable().optional(),
  numero: valorEntrada(200),
  fecha: valorEntrada(40),
  notas: valorEntrada(2000),
  renglones: z.array(renglonRemitoEntrada).max(1000).nullable().optional(),
  forzar: siNo,
};
export const remitosStockBody = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("leer"), foto_url: urlEntrada }),
  z.object({ accion: z.literal("ticket"), foto_url: urlEntrada, proveedor: valorEntrada(500), numero: valorEntrada(200), fecha: valorEntrada(40) }),
  z.object({ accion: z.literal("guardar"), ...datosRemitoEntrada, foto_url: urlEntrada, origen: valorEntrada(20), confirmar: siNo }),
  z.object({ accion: z.literal("confirmar"), id: idEntrada, ...datosRemitoEntrada }),
  z.object({ accion: z.literal("descartar"), id: idEntrada }),
]);

const renglonFacturaEntrada = z.object({
  descripcion: valorEntrada(1000),
  codigo: valorEntrada(200),
  detalle: valorEntrada(3000),
  cantidad: valorEntrada(40),
  precio: valorEntrada(40),
  sku: valorEntrada(200),
  manual: valorEntrada(10),
});
export const facturasSueltasBody = z.discriminatedUnion("accion", [
  // El archivo en base64: el tope de 3 MB con su aviso lo pone la ruta
  z.object({ accion: z.literal("leer"), archivo: z.string().max(10_000_000).optional(), tipo: valorEntrada(20) }),
  z.object({
    accion: z.literal("guardar"),
    tipo: valorEntrada(20),
    proveedor: valorEntrada(500),
    numero: valorEntrada(200),
    fecha: valorEntrada(40),
    moneda: valorEntrada(10),
    tipo_cambio: valorEntrada(40),
    iva: valorEntrada(40),
    otros_impuestos: valorEntrada(40),
    observacion: valorEntrada(2000),
    carga: valorEntrada(20),
    // Una lista de precios trae hasta 5000 renglones (169)
    renglones: z.array(renglonFacturaEntrada).max(10000).nullable().optional(),
    forzar: siNo,
  }),
  // ✏ Corregir una factura ya cargada (06/12): los mismos datos que guardar, con su número
  z.object({
    accion: z.literal("corregir"),
    id: idEntrada,
    proveedor: valorEntrada(500),
    numero: valorEntrada(200),
    fecha: valorEntrada(40),
    moneda: valorEntrada(10),
    tipo_cambio: valorEntrada(40),
    iva: valorEntrada(40),
    otros_impuestos: valorEntrada(40),
    observacion: valorEntrada(2000),
    renglones: z.array(renglonFacturaEntrada).max(1000).nullable().optional(),
    forzar: siNo,
  }),
  z.object({ accion: z.literal("asociar"), renglon_id: idEntrada, sku: z.string().max(200) }),
  z.object({ accion: z.literal("descartar"), renglon_ids: z.array(idEntrada).max(500).optional(), factura_id: idEntrada.nullable().optional() }),
  z.object({ accion: z.literal("restaurar"), renglon_id: idEntrada }),
  // O1: lo que Gypi recuerda de cada proveedor
  z.object({ accion: z.literal("recordar"), proveedor: valorEntrada(500), descripcion: valorEntrada(500), codigo: valorEntrada(200), sku: z.string().max(200) }),
  z.object({ accion: z.literal("olvidar"), proveedor_clave: z.string().max(200), tipo: z.string().max(20), clave: z.string().max(300) }),
  z.object({ accion: z.literal("anular"), id: idEntrada }),
  z.object({ accion: z.literal("stock"), id: idEntrada, forzar: siNo }),
]);

// El script de la planilla MRP confirma los artículos nuevos que dio de alta
// (la ruta procesa hasta 200 por vez y saltea los que no traen un alta válida)
export const planillaConfirmarBody = z.object({
  articulos: z.array(z.object({ alta: valorEntrada(20), sku: valorEntrada(200) })).max(5000).optional(),
});

// 📣 Cartelera de avisos de la empresa (03/12, migración 226)
export const avisosEmpresaBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("crear"),
    titulo: z.string().trim().min(1).max(80),
    texto: z.string().trim().max(600).optional().nullable(),
    fijado: z.boolean().optional(),
    hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  }).strict(),
  z.object({
    accion: z.literal("borrar"),
    id: z.number().int().positive(),
  }).strict(),
]);

// ── /api/presupuestos (233): 🧮 Presupuestero ───────────────────────────────
const montoPpto = z.number().min(0).max(9999999999);
const pctPpto = z.number().min(0).max(1000);
const horasPpto = z.number().min(0).max(100000);
const cantidadPpto = z.number().min(0).max(9999999);
const renglonPpto = z.object({
  id: z.string().trim().min(1).max(40),
  sku: z.string().trim().max(60).nullable(),
  nombre: z.string().trim().min(1).max(200),
  familia: z.string().trim().max(80).nullable(),
  unidad: z.string().trim().max(20).nullable(),
  cantidad: cantidadPpto.nullable(),
  precio: montoPpto.nullable(),
  precio_sugerido: montoPpto.nullable(),
  fecha_precio: fecha.nullable(),
  rentabilidad: pctPpto.nullable().optional(),
}).strict();
const itemPpto = z.object({
  id: z.string().trim().min(1).max(40),
  nombre: z.string().trim().max(120),
  descripcion: z.string().max(3000),
  cantidad: z.number().min(0.01).max(100000),
  materiales: z.array(renglonPpto).max(400),
  // Parte 2: mano de obra, rentabilidad y descuento propios, otros ítems y tercerizados
  horas_produccion: horasPpto.nullable().optional(),
  horas_instalacion: horasPpto.nullable().optional(),
  rentabilidad: pctPpto.nullable().optional(),
  descuento: z.number().min(0).max(100).nullable().optional(),
  otros: z.array(renglonPpto).max(200).optional(),
  tercerizados: z.array(renglonPpto).max(200).optional(),
  // Parte 4: ítems alternativos ("Mesada" → Op 1 / Op 2); vacío = ítem fijo
  opcion: z.string().trim().max(60).nullable().optional(),
  // 11/12: fotos del ítem (links de /api/upload) que salen en el resumen al cliente
  fotos: z.array(z.string().max(500).regex(/^https:\/\/[^\s"'<>]+$/)).max(6).optional(),
}).strict();
const ajustesPpto = z.object({
  valor_hora: montoPpto.nullable().optional(),
  rentabilidad: pctPpto.nullable().optional(),
  descuento: z.number().min(0).max(100).nullable().optional(),
  iva: z.number().min(0).max(100).nullable().optional(),
  rentabilidad_otros: pctPpto.nullable().optional(),
  // Parte 4: el pie del resumen para el cliente
  condiciones: z.string().max(2000).nullable().optional(),
  contacto: z.string().max(500).nullable().optional(),
  // A1 (20/12): la OT ligada viaja con el presupuesto pero el servidor la ignora (usa la guardada)
  ot: z.string().max(20).nullable().optional(),
  ot_at: z.string().max(40).nullable().optional(),
}).strict();
export const presupuestoCrearBody = z.object({
  // 11/12: el código entero (P-Año-N°-Versión), sugerido y editable. El número solo queda por compatibilidad.
  codigo: z.string().trim().min(1).max(30).optional(),
  numero: z.number().int().min(1).max(999999).optional(),
  cliente: z.string().trim().max(120),
  // 235: el cliente de la agenda (fin_clientes)
  cliente_id: z.number().int().positive().nullable().optional(),
  fecha,
}).strict();
export const presupuestoGuardarBody = z.object({
  id: z.number().int().positive(),
  cliente: z.string().trim().max(120),
  cliente_id: z.number().int().positive().nullable().optional(),
  fecha,
  items: z.array(itemPpto).max(60),
  ajustes: ajustesPpto.optional(),
  // Parte 3: el estado se cambia desde el presupuesto abierto
  estado: z.enum(["borrador", "enviado", "aprobado", "rechazado"]).optional(),
}).strict();
const textoCliente = (n: number) => z.string().max(n).nullable().optional();
export const presupuestoClienteBody = z.object({
  accion: z.literal("cliente"),
  clave: z.string().trim().min(1).max(40).optional(),
  es_otro: z.boolean().optional(),
  editar: z.boolean().optional(),
  datos: z.object({
    nombre: textoCliente(120), cuit: textoCliente(20), telefono: textoCliente(60), email: textoCliente(160),
    direccion: textoCliente(200), contacto: textoCliente(200), notas: textoCliente(500),
  }).strict().optional(),
}).strict();
// A1 (20/12): Pasar al Plan de trabajo (el renglón para pegar) y ligar la OT
export const presupuestoPlanBody = z.object({
  accion: z.enum(["plan_renglon", "ligar_ot"]),
  id: z.number().int().positive(),
  ot: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,19}$/, "OT inválida").optional(),
}).strict();
export const presupuestoNuevaVersionBody = z.object({
  accion: z.literal("nueva_version"),
  id: z.number().int().positive(),
}).strict();
export const presupuestoConfirmarPrecioBody = z.object({
  accion: z.literal("confirmar_precio"),
  presupuesto_id: z.number().int().positive(),
  sku: z.string().trim().min(1).max(60),
  precio: z.number().positive().max(9999999999),
}).strict();

// ── /api/stock/conteo (15/12, plan de inventario parte 2, migración 243):
// lo que se contó en el estante; Gypi ajusta solo la diferencia. ──
export const conteoStockBody = z.object({
  renglones: z.array(z.object({
    sku: skuMovimiento,
    contado: z.number().finite().min(0, "Lo contado no puede ser negativo").max(1e10),
  }).strict()).min(1, "Contá al menos un artículo").max(50, "Son muchos: contá hasta 50 por vez"),
  notas: textoSuelto(300),
  op_id: z.string().uuid().optional(),
}).strict();

// ── /api/stock/a-revisar POST (15/12, plan de inventario parte 3): pasar el
// stock de un artículo repetido (desde) al que está en negativo (sku). ──
export const pasarRepetidoBody = z.object({
  accion: z.literal("pasar"),
  sku: skuMovimiento,
  desde: skuMovimiento,
  op_id: z.string().uuid().optional(),
}).strict();

// 16/12 (plan de inventario, parte 7): POST /api/stock/ingresos-planilla
export const ingresosPlanillaBody = z.object({
  accion: z.enum(["activar", "desactivar"]),
});

// ── /api/finanzas/sos/stock POST (25/12, I1): "No es para el depósito" y deshacerlo
export const facturaAlStockBody = z.object({
  accion: z.enum(["descartar", "volver"]),
  id: z.number().int().positive(),
}).strict();

// ── /api/reportes/uso-equipo POST (23/12, U2): recordatorio de los miércoles
export const recordatorioUsoBody = z.object({
  // escaneo_*: el aviso del mediodía al supervisor (25/12, U10)
  accion: z.enum(["activar", "desactivar", "probar", "escaneo_activar", "escaneo_desactivar"]),
});

// ── /api/stock/unidades POST (16/12, plan de inventario parte 8; migración
// 244): guardar o sacar la unidad de compra de un artículo. factor = cuántas
// unidades del stock trae cada una (1 = se compra en la misma unidad). ──
export const unidadesCompraBody = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("guardar"),
    sku: skuMovimiento,
    unidad: z.string().trim().min(1, "Poné la unidad de compra").max(20),
    factor: z.number().finite().positive("Poné cuántas trae cada una").max(1e6),
  }).strict(),
  z.object({
    accion: z.literal("sacar"),
    sku: skuMovimiento,
  }).strict(),
]);

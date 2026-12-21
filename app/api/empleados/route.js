// GET  /api/empleados        — listar empleados activos de la empresa (sin campos sensibles)
// POST /api/empleados        — crear empleado + validar legajo único + email de invitación
// PATCH /api/empleados?id=X  — actualizar empleado (rol solo para gerencial)
// DELETE /api/empleados?id=X — soft delete (activo=false)
import { NextResponse } from "next/server";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import bcrypt from "bcryptjs";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { passwordInicial } from "../../lib/passwords";
import { PLANES } from "../../lib/plans";
import { sendInvitacionEmpleado } from "../../lib/email";
import { logAudit } from "../../lib/audit";
import { sbGet, sbPost, sbPatch } from "../../lib/sbHelpers";
import { isUUID } from "../../lib/validate";
import { logEvent, EVT } from "../../lib/analytics";
import { nuevaActivacion, linkActivacion, DIAS_VIGENCIA } from "../../lib/activacion";

import { ipCliente } from "../../lib/ip";
import { SIN_ETAPA, esPuestoPlanta } from "../../lib/cargaPlanta";
import { contextoPlanta, plantaPara } from "../../lib/plantaServidor";
const APP_BASE = process.env.NEXT_PUBLIC_APP_URL || "https://gypi.app";

// Una planta indicada a mano tiene que ser de la empresa y estar activa (ítem 36).
// Sin planta, la base asigna la principal (migración 084).
async function plantaInvalida(sesion, plantaId) {
  if (plantaId === undefined || plantaId === null || plantaId === "") return null;
  const error = NextResponse.json({ error: "La planta elegida no existe" }, { status: 400 });
  if (!isUUID(plantaId)) return error;
  const filas = await sbGet(`plantas?id=eq.${plantaId}&empresa_id=eq.${sesion.empresa_id}&activa=eq.true&select=id&limit=1`, { sesion, silent: true, fallback: [] });
  return filas?.length ? null : error;
}

/** 400 si el puesto (migración 250) no es del catálogo de la empresa; null si está bien. */
async function puestoInvalido(sesion, puestoId) {
  const error = NextResponse.json({ error: "El puesto elegido no existe" }, { status: 400 });
  if (!isUUID(puestoId)) return error;
  const filas = await sbGet(`puestos_trabajo?id=eq.${puestoId}&empresa_id=eq.${sesion.empresa_id}&select=id&limit=1`, { sesion, silent: true, fallback: [] });
  return filas?.length ? null : error;
}

// En el alta, el 1° de la planta sale del puesto. "Sin etapa" solo con la 252
// corrida (sin ella todo sigue como antes: sin puesto en la planta).
async function plantaAlta(sesion, puesto_id) {
  const p = plantaPara({ puesto_id }, await contextoPlanta(sesion));
  if (!p) return {};
  if (p.puesto_planta !== SIN_ETAPA) return { puesto_planta: p.puesto_planta };
  const con252 = await sbGet(`empleados?empresa_id=eq.${sesion.empresa_id}&select=puesto_2_id&limit=1`, { sesion, silent: true });
  return con252 ? { puesto_planta: SIN_ETAPA } : {};
}

const CAMPOS_PUBLICOS =
  "id,legajo,nombre,apodo,email,rol,area,division,diagrama,activo,debe_cambiar_password,estado_activacion,created_at";

// ═══ GET ═══
export async function GET(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  // El listado con emails es de gestión; antes respondía a cualquier sesión
  if (!["gerencial", "administrativo"].includes(sesion.rol)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const soloActivos = searchParams.get("activo") !== "false";
  const filtroActivo = soloActivos ? "&activo=eq.true" : "";

  const rows = await sbGet(
    `empleados?empresa_id=eq.${sesion.empresa_id}${filtroActivo}&select=${CAMPOS_PUBLICOS}&order=legajo.asc`
  , { sesion });
  return NextResponse.json(rows || [], {
    headers: { "Cache-Control": "private, no-store" },
  });
}

// ═══ POST ═══
export async function POST(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  if (!["gerencial", "administrativo"].includes(sesion.rol)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  }
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;

  const body = await request.json();
  const { legajo, nombre, email, area, division, rol, apodo, pre_cargado, planta_id, puesto_id } = body;
  if (puesto_id !== undefined && puesto_id !== null) {
    const malo = await puestoInvalido(sesion, puesto_id);
    if (malo) return malo;
  }

  if (!legajo || !nombre) {
    return NextResponse.json({ error: "legajo y nombre son requeridos" }, { status: 400 });
  }
  const legajoNum = parseInt(legajo, 10);
  if (isNaN(legajoNum) || legajoNum <= 0) {
    return NextResponse.json({ error: "legajo debe ser un número positivo" }, { status: 400 });
  }
  const emailNorm = typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;
  if (emailNorm && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
    return NextResponse.json({ error: "Formato de email inválido" }, { status: 400 });
  }

  const plantaMal = await plantaInvalida(sesion, planta_id);
  if (plantaMal) return plantaMal;

  // Verificar legajo único dentro de la empresa
  const existente = await sbGet(
    `empleados?empresa_id=eq.${sesion.empresa_id}&legajo=eq.${legajoNum}&select=id&limit=1`
  , { sesion });
  if (existente?.length > 0) {
    return NextResponse.json({ error: `El legajo ${legajoNum} ya existe en esta empresa` }, { status: 409 });
  }

  // Email único dentro de la empresa (no global: la misma persona puede
  // trabajar en dos empresas). Se guarda en minúsculas, igual que lo busca el login.
  if (emailNorm) {
    const conEmail = await sbGet(
      `empleados?empresa_id=eq.${sesion.empresa_id}&email=eq.${encodeURIComponent(emailNorm)}&select=id&limit=1`
    , { sesion });
    if (conEmail?.length > 0) {
      return NextResponse.json({ error: "Ya hay un empleado con ese email en esta empresa" }, { status: 409 });
    }
  }

  // Verificar límite de plan
  const [empresaData] = await sbGet(`empresa?id=eq.${sesion.empresa_id}&select=plan_activo,slug,nombre,nombre_corto`, { sesion });
  const plan = empresaData?.plan_activo || "free";
  const maxEmpleados = (PLANES[plan] ?? PLANES.free).max_empleados;
  const actuales = await sbGet(
    `empleados?empresa_id=eq.${sesion.empresa_id}&activo=eq.true&select=id`
  , { sesion });
  if ((actuales?.length ?? 0) >= maxEmpleados) {
    return NextResponse.json({
      error: `Tu plan permite hasta ${maxEmpleados} empleados activos. Actualizá el plan para agregar más.`,
      upgrade: true,
    }, { status: 403 });
  }

  let rolesValidos = ["operativo", "gerencial", "administrativo"];
  if (sesion.rol === "administrativo") rolesValidos = ["operativo", "administrativo"];
  const rolFinal = rolesValidos.includes(rol) ? rol : "operativo";
  const passwordHash = await bcrypt.hash(passwordInicial(), 10);

  // Todo empleado nuevo nace pendiente: activa su cuenta y define su
  // contraseña con un código de un solo uso (ver lib/activacion.js).
  const activacion = nuevaActivacion();
  let nuevo;
  try {
    [nuevo] = await sbPost("empleados", {
      empresa_id: sesion.empresa_id,
      legajo: legajoNum,
      nombre: nombre.trim(),
      apodo: (typeof apodo === "string" && apodo.trim()) || nombre.trim().split(" ")[0],
      email: emailNorm,
      area: area?.trim() || "produccion",
      division: division?.trim() || null,
      ...(planta_id ? { planta_id } : {}),
      ...(puesto_id ? { puesto_id } : {}),
      // La etapa de la planta sale del puesto (migración 252, Tadeo 21/12)
      ...(puesto_id ? await plantaAlta(sesion, puesto_id) : {}),
      rol: rolFinal,
      activo: true,
      password: passwordHash,
      debe_cambiar_password: true,
      pre_cargado: !!pre_cargado,
      estado_activacion: "pendiente_activacion",
      ...activacion.columnas,
    }, { sesion });
  } catch (e) {
    // Carrera entre el chequeo y el insert: el índice único lo frena.
    if (String(e?.message).includes("23505")) {
      return NextResponse.json({ error: "Ya existe un empleado con ese legajo o email en esta empresa" }, { status: 409 });
    }
    throw e;
  }

  logAudit({
    empresa_id: sesion.empresa_id,
    actor_id: sesion.empleado_id,
    actor_legajo: sesion.legajo,
    actor_rol: sesion.rol,
    accion: "crear_empleado",
    entidad: "empleado",
    entidad_id: String(nuevo.id),
    datos_despues: { legajo: legajoNum, nombre: nombre.trim(), rol: rolFinal },
    ip: ipCliente(request),
  });

  // Email de invitación (fire-and-forget, solo si tiene email)
  const link = empresaData?.slug ? linkActivacion(APP_BASE, empresaData.slug, activacion.codigo) : null;
  if (emailNorm && link) {
    sendInvitacionEmpleado({
      to: emailNorm,
      nombre: nombre.trim().split(" ")[0],
      empresa: empresaData.nombre_corto || empresaData.nombre,
      codigo: activacion.codigo,
      link,
      empresaId: sesion.empresa_id,
    });

    // Analytics: detectar la primera vez que la empresa invita a un compañero
    // (excluye al admin con legajo 1, que ya tiene email desde el registro)
    sbGet(`empleados?empresa_id=eq.${sesion.empresa_id}&email=not.is.null&legajo=neq.1&select=id&limit=2`, { sesion })
      .then((rows) => {
        const esPrimero = Array.isArray(rows) && rows.length <= 1;
        if (esPrimero) {
          logEvent(EVT.PRIMER_INVITE, { empresa_id: sesion.empresa_id, empleado_id: sesion.empleado_id, plan });
        }
      })
      .catch(() => {});
  }

  // Devolver sin password ni hash; el código en texto plano se muestra una sola vez
  const { password: _, activacion_codigo_hash: _h, ...empleadoPublico } = nuevo;
  return NextResponse.json(
    { ...empleadoPublico, activacion: { codigo: activacion.codigo, link, vigencia_dias: DIAS_VIGENCIA } },
    { status: 201 }
  );
}

// ═══ PATCH ═══
export async function PATCH(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  if (!["gerencial", "administrativo"].includes(sesion.rol)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });
  if (!isUUID(id)) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  // Verificar que el empleado pertenece a la empresa
  const check = await sbGet(
    `empleados?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=id&limit=1`
  , { sesion });
  if (!check?.length) return NextResponse.json({ error: "Empleado no encontrado" }, { status: 404 });

  const body = await request.json();

  // Campos permitidos — rol y "Supervisor" (solo_su_division) solo el dueño.
  // Desde el 05/11 el supervisor gestiona a toda la empresa como el dueño.
  const CAMPOS_EDITABLES = ["nombre", "apodo", "email", "area", "diagrama", "activo",
    "division", "planta_id", "es_instalador", "es_mantenimiento", "puesto_planta", "puesto_planta_2", "puesto_planta_3", "puesto_id", "puesto_2_id", "puesto_3_id"];
  if (sesion.rol === "gerencial") CAMPOS_EDITABLES.push("rol", "solo_su_division");
  for (const campo of ["solo_su_division", "es_instalador", "es_mantenimiento"]) {
    if (body[campo] !== undefined && typeof body[campo] !== "boolean") {
      return NextResponse.json({ error: `${campo} inválido` }, { status: 400 });
    }
  }

  // Puesto en la planta (migración 140): uno de PUESTOS_PLANTA o vacío
  if (body.puesto_planta !== undefined && body.puesto_planta !== null && !esPuestoPlanta(body.puesto_planta)) {
    return NextResponse.json({ error: "puesto_planta inválido" }, { status: 400 });
  }
  // 2° y 3° puesto (migración 236): uno de la línea (no "otra línea") o vacío
  for (const campo of ["puesto_planta_2", "puesto_planta_3"]) {
    const v = body[campo];
    if (v !== undefined && v !== null && (!esPuestoPlanta(v) || v === "otra_linea")) {
      return NextResponse.json({ error: `${campo} inválido` }, { status: 400 });
    }
  }

  // Puesto principal (migración 250): un puesto del catálogo de la empresa o vacío
  for (const campo of ["puesto_id", "puesto_2_id", "puesto_3_id"]) {
    if (body[campo] !== undefined && body[campo] !== null) {
      const malo = await puestoInvalido(sesion, body[campo]);
      if (malo) return malo;
    }
  }

  const updates = {};
  for (const campo of CAMPOS_EDITABLES) {
    if (body[campo] !== undefined) updates[campo] = body[campo];
  }
  if (updates.planta_id !== undefined) {
    if (!updates.planta_id) delete updates.planta_id; // no se deja a nadie sin planta
    const plantaMal = await plantaInvalida(sesion, updates.planta_id);
    if (plantaMal) return plantaMal;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Sin campos válidos para actualizar" }, { status: 400 });
  }

  // Puesto 1°, 2° y 3° del catálogo (migraciones 250 y 252, Tadeo 21/12): la
  // etapa de la planta sale de los puestos, no se elige aparte
  if (["puesto_id", "puesto_2_id", "puesto_3_id"].some((c) => updates[c] !== undefined)) {
    const base = `empleados?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&limit=1&select=puesto_id`;
    const [actual] = (await sbGet(`${base},puesto_2_id,puesto_3_id`, { sesion, silent: true })) || (await sbGet(base, { sesion, silent: true, fallback: [] })) || [];
    const planta = plantaPara({ ...(actual || {}), ...updates }, await contextoPlanta(sesion));
    // Sin la 252 (no hay 2° y 3° del catálogo) solo el 1°, y solo si el puesto tiene etapa (como antes)
    const con252 = !!actual && "puesto_2_id" in actual;
    if (planta && con252) Object.assign(updates, planta);
    else if (planta && planta.puesto_planta !== SIN_ETAPA) updates.puesto_planta = planta.puesto_planta;
  }

  if (typeof updates.email === "string") {
    updates.email = updates.email.trim().toLowerCase() || null;
  }

  let actualizado;
  try {
    [actualizado] = await sbPatch(
      `empleados?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`,
      updates
    , { sesion });
  } catch (e) {
    if (String(e?.message).includes("23505")) {
      return NextResponse.json({ error: "Ya hay un empleado con ese email en esta empresa" }, { status: 409 });
    }
    throw e;
  }

  const { password: _, activacion_codigo_hash: _h, ...empleadoPublico } = actualizado;
  return NextResponse.json(empleadoPublico);
}

// ═══ DELETE ═══
export async function DELETE(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  if (!["gerencial", "administrativo"].includes(sesion.rol)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });
  if (!isUUID(id)) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  if (id === sesion.empleado_id) {
    return NextResponse.json({ error: "No podés desactivar tu propio perfil" }, { status: 400 });
  }

  const check = await sbGet(
    `empleados?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=id,legajo,nombre&limit=1`
  , { sesion });
  if (!check?.length) return NextResponse.json({ error: "Empleado no encontrado" }, { status: 404 });

  await sbPatch(`empleados?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`, { activo: false }, { sesion });

  logAudit({
    empresa_id: sesion.empresa_id,
    actor_id: sesion.empleado_id,
    actor_legajo: sesion.legajo,
    actor_rol: sesion.rol,
    accion: "desactivar_empleado",
    entidad: "empleado",
    entidad_id: String(id),
    datos_antes: { legajo: check[0].legajo, nombre: check[0].nombre },
    ip: ipCliente(request),
  });

  return NextResponse.json({ ok: true });
}

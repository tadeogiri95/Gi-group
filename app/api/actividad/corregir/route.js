// /api/actividad/corregir — Gerencia corrige una tarea cargada: OT, etapa,
// horario y cantidad (Tadeo, 06/12; app/lib/tareaCorregir.js).
//
//   GET  ?empleado_id=…  → { correcciones: [{ tarea_id, at, quien, motivo, antes }] }
//   POST { id, codigo_proyecto, etapa, inicio, fin?, cantidad?, motivo } → { tarea }
//
// Solo gestión. Desde K3 (07/12) lee y escribe la tarea con el pase del
// usuario ({ sesion }); el registro de correcciones (audit_log, cerrado a los
// usuarios) y la zona horaria de la empresa, con la llave del servidor.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbPatch } from "../../../lib/sbHelpers";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { logAudit } from "../../../lib/audit";
import { broadcastRefresh } from "../../../lib/broadcast";
import { logger } from "../../../lib/logger";
import { ACCION_CORREGIR_TAREA, TZ_DEFECTO, camposTarea, textoTarea, validarCorreccionTarea } from "../../../lib/tareaCorregir";

const UUID = /^[0-9a-f-]{36}$/i;
const ID = /^\d{1,18}$/;

async function sesionGestion(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_GESTION.has(sesion.rol)) return { response: NextResponse.json({ error: "Solo gerencia puede corregir tareas" }, { status: 403 }) };
  return { sesion };
}

async function zonaHoraria(e) {
  const [emp] = (await sbGet(`empresa?id=eq.${e}&select=timezone&limit=1`, { silent: true, fallback: [] })) || [];
  return emp?.timezone || TZ_DEFECTO;
}

export async function GET(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const emp = new URL(request.url).searchParams.get("empleado_id") || "";
    if (!UUID.test(emp)) return NextResponse.json({ error: "Empleado inválido" }, { status: 400 });
    const [filas, tz] = await Promise.all([
      sbGet(`audit_log?empresa_id=eq.${e}&accion=eq.${ACCION_CORREGIR_TAREA}&entidad_id=eq.${emp}&select=created_at,actor_id,datos_antes,datos_despues&order=created_at.desc&limit=300`, { silent: true, fallback: [] }),
      zonaHoraria(e),
    ]);
    const ids = [...new Set((filas || []).map((f) => f.actor_id).filter(Boolean))];
    const nombres = new Map();
    if (ids.length) {
      const emps = (await sbGet(`empleados?empresa_id=eq.${e}&id=in.(${ids.join(",")})&select=id,nombre,apodo`, { sesion, silent: true, fallback: [] })) || [];
      for (const x of emps) nombres.set(String(x.id), x.apodo || x.nombre);
    }
    const correcciones = (filas || []).filter((f) => f.datos_despues?.tarea_id != null).map((f) => ({
      tarea_id: String(f.datos_despues.tarea_id),
      at: f.created_at,
      quien: (f.actor_id && nombres.get(String(f.actor_id))) || null,
      motivo: f.datos_despues.motivo || "",
      antes: textoTarea(f.datos_antes, tz),
    }));
    return NextResponse.json({ correcciones });
  } catch (err) {
    logger.error("[actividad/corregir] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const d = await request.json().catch(() => null);
    const id = String(d?.id ?? "");
    if (!ID.test(id)) return NextResponse.json({ error: "Tarea inválida" }, { status: 400 });
    const val = validarCorreccionTarea(d);
    if (val.error) return NextResponse.json({ error: val.error }, { status: 400 });
    const { motivo, inicio, fin, ...resto } = val.datos;

    const [previa] = (await sbGet(`registro_actividades?empresa_id=eq.${e}&id=eq.${id}&select=*&limit=1`, { sesion })) || [];
    if (!previa) return NextResponse.json({ error: "No encontré la tarea" }, { status: 404 });
    const tz = await zonaHoraria(e);
    const campos = { ...resto, ...camposTarea({ fecha: previa.fecha, inicio, fin, tz }) };
    const filas = await sbPatch(`registro_actividades?empresa_id=eq.${e}&id=eq.${id}`, campos, { sesion });
    const tarea = filas?.[0] || { ...previa, ...campos };

    await logAudit({
      empresa_id: e,
      actor_id: sesion.empleado_id || null,
      actor_legajo: sesion.legajo ?? undefined,
      actor_rol: sesion.rol || undefined,
      accion: ACCION_CORREGIR_TAREA,
      entidad: "registro_actividades",
      entidad_id: String(previa.empleado_id),
      datos_antes: Object.fromEntries(["codigo_proyecto", "etapa", "hora_inicio", "hora_fin", "cantidad"].map((k) => [k, previa[k] ?? null])),
      datos_despues: { tarea_id: previa.id, fecha: previa.fecha, ...campos, motivo },
    });
    broadcastRefresh(e, "registro_actividades");
    return NextResponse.json({ tarea });
  } catch (err) {
    logger.error("[actividad/corregir] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// /api/proyectos/corregir — Corregir datos de una OT en Gypi sin que la
// planilla los pise en la próxima sincronización (Tadeo, 06/12; migración 228,
// app/lib/otCorregida.js).
//
//   POST { id, cambios: { cliente, obra, proyecto, division, descripcion,
//          fecha_entrega, cantidad, total_modulos, ot, estado: "activo" } }
//        → guarda los cambios y anota cuáles son correcciones a la planilla.
//          estado "activo" (Reactivar) cuenta como "Terminada: No" si la
//          planilla dice que está terminada.
//   POST { id, volver: "<campo>" } → vuelve ese dato a lo que dice la planilla.
//
// Devuelve { proyecto, aviso? }. aviso "falta_migracion": se guardó, pero sin
// la 228 la planilla lo va a volver a pisar.
//
// Solo gestión. Lee y escribe con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbPatch } from "../../../lib/sbHelpers";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { logAuditVarios } from "../../../lib/audit";
import { ACCION_CAMBIO_OT } from "../../../lib/historialOt";
import { logger } from "../../../lib/logger";
import { CAMPOS_CORREGIBLES, anotarCorrecciones, validarCambios, volverAPlanilla } from "../../../lib/otCorregida";

const ID_VALIDO = /^[A-Za-z0-9-]{1,64}$/;
export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!ROLES_GESTION.has(sesion.rol)) return NextResponse.json({ error: "Tu rol no puede corregir OT" }, { status: 403 });
    const e = sesion.empresa_id;
    const d = await request.json().catch(() => null);
    const id = String(d?.id || "");
    if (!ID_VALIDO.test(id)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    const previa = (await sbGet(`proyectos?empresa_id=eq.${e}&id=eq.${id}&select=*&limit=1`, { sesion }))?.[0];
    if (!previa) return NextResponse.json({ error: "No encontré la OT" }, { status: 404 });
    const conMigracion = "correcciones_app" in previa;

    let cambios, correcciones;
    if (d?.volver != null) {
      if (!CAMPOS_CORREGIBLES.includes(d.volver)) return NextResponse.json({ error: "Dato inválido" }, { status: 400 });
      const v = volverAPlanilla(previa, d.volver);
      if (!v) return NextResponse.json({ error: "Ese dato no estaba corregido" }, { status: 409 });
      cambios = v.cambios;
      correcciones = v.correcciones_app;
    } else {
      const val = validarCambios(d?.cambios);
      if (val.error) return NextResponse.json({ error: val.error }, { status: 400 });
      cambios = val.cambios;
      // Reactivar una OT que la planilla da por terminada: "Terminada: No" en Gypi
      if (cambios.estado === "activo" && previa.terminado_planilla === true) cambios.terminado_planilla = false;
      correcciones = anotarCorrecciones(previa, cambios, { por: sesion.empleado_id || null });
    }
    if (!Object.keys(cambios).length) return NextResponse.json({ proyecto: previa });

    const cuerpo = conMigracion ? { ...cambios, correcciones_app: correcciones } : cambios;
    const filas = await sbPatch(`proyectos?empresa_id=eq.${e}&id=eq.${id}`, cuerpo, { sesion });
    const proyecto = filas?.[0] || { ...previa, ...cuerpo };
    const antes = Object.fromEntries(Object.keys(cambios).map((k) => [k, previa[k] ?? null]));
    logAuditVarios([{
      empresa_id: e,
      actor_id: sesion.empleado_id || null,
      actor_legajo: sesion.legajo ?? undefined,
      actor_rol: sesion.rol || undefined,
      accion: ACCION_CAMBIO_OT,
      entidad: "proyectos",
      entidad_id: String(proyecto.ot ?? previa.ot),
      datos_antes: antes,
      datos_despues: { metodo: "PATCH", id: previa.id, campos: d?.volver != null ? { ...cambios, volver_a_planilla: d.volver } : cambios },
    }]).catch(() => {});
    return NextResponse.json({ proyecto, ...(conMigracion ? {} : { aviso: "falta_migracion" }) });
  } catch (err) {
    logger.error("[proyectos/corregir] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

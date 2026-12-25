// /api/proyectos/corregir — Corregir datos de una OT en Gypi sin que la
// planilla los pise en la próxima sincronización (Tadeo, 06/12; migración 228,
// app/lib/otCorregida.js).
//
//   POST { id, cambios: { cliente, obra, proyecto, division, descripcion,
//          fecha_entrega, cantidad, total_modulos, ot, estado: "activo" } }
//        → guarda los cambios y anota cuáles son correcciones a la planilla.
//          estado "activo" (Reactivar) cuenta como "Terminada: No" si la
//          planilla dice que está terminada.
//   POST { id, cliente_id } → une a un cliente de la agenda una OT que no tiene
//          (D2, 25/12). Si tampoco tiene el nombre, lo completa. 409 si ya tenía otro.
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
    } else if (d?.cliente_id != null) {
      const clienteId = Number(d.cliente_id);
      if (!Number.isInteger(clienteId) || clienteId < 1) return NextResponse.json({ error: "Cliente inválido" }, { status: 400 });
      if (previa.cliente_id != null) return NextResponse.json({ error: "Esa OT ya tiene cliente: actualizá la lista" }, { status: 409 });
      // Los clientes de Finanzas no se leen con el pase de la oficina: va con la clave del servidor, solo los de su empresa
      const cliente = (await sbGet(`fin_clientes?empresa_id=eq.${e}&id=eq.${clienteId}&unido_a=is.null&select=id,nombre&limit=1`))?.[0];
      if (!cliente) return NextResponse.json({ error: "Ese cliente ya no está en la agenda" }, { status: 404 });
      cambios = { cliente_id: cliente.id, ...(String(previa.cliente || "").trim() ? {} : { cliente: cliente.nombre }) };
      correcciones = anotarCorrecciones(previa, cambios, { por: sesion.empleado_id || null });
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

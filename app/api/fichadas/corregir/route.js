// /api/fichadas/corregir — Gerencia corrige la entrada y la salida de una
// fichada, o carga un día que no se fichó (Tadeo, 06/12; app/lib/fichadaCorregir.js).
//
//   GET  ?empleado_id=…  → { correcciones: [{ fecha, at, quien, motivo, antes, despues }] }
//   POST { empleado_id, fecha, ingreso, egreso?, motivo }
//        → recalcula horas, tardanza y horas extra y guarda. { fichada }
//
// Solo gestión. Desde K3 (07/12) lee y escribe la persona y sus fichadas con
// el pase del usuario ({ sesion }); el registro de correcciones (audit_log,
// cerrado a los usuarios) y las reglas de la empresa, con la llave del servidor.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { logAudit } from "../../../lib/audit";
import { broadcastRefresh } from "../../../lib/broadcast";
import { logger } from "../../../lib/logger";
import { ACCION_CORREGIR_FICHADA, camposFichada, correccionesPorFecha, validarCorreccionFichada } from "../../../lib/fichadaCorregir";

const UUID = /^[0-9a-f-]{36}$/i;

async function sesionGestion(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_GESTION.has(sesion.rol)) return { response: NextResponse.json({ error: "Solo gerencia puede corregir fichadas" }, { status: 403 }) };
  return { sesion };
}

export async function GET(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const emp = new URL(request.url).searchParams.get("empleado_id") || "";
    if (!UUID.test(emp)) return NextResponse.json({ error: "Empleado inválido" }, { status: 400 });
    const filas = (await sbGet(`audit_log?empresa_id=eq.${e}&accion=eq.${ACCION_CORREGIR_FICHADA}&entidad_id=eq.${emp}&select=created_at,actor_id,datos_antes,datos_despues&order=created_at.desc&limit=300`, { silent: true, fallback: [] })) || [];
    const ids = [...new Set(filas.map((f) => f.actor_id).filter(Boolean))];
    const nombres = new Map();
    if (ids.length) {
      const emps = (await sbGet(`empleados?empresa_id=eq.${e}&id=in.(${ids.join(",")})&select=id,nombre,apodo`, { sesion, silent: true, fallback: [] })) || [];
      for (const x of emps) nombres.set(String(x.id), x.apodo || x.nombre);
    }
    const porFecha = correccionesPorFecha(filas, nombres);
    const correcciones = [...porFecha].flatMap(([fecha, l]) => l.map((c) => ({ fecha, ...c })));
    return NextResponse.json({ correcciones });
  } catch (err) {
    logger.error("[fichadas/corregir] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const d = await request.json().catch(() => null);
    const emp = String(d?.empleado_id || "");
    if (!UUID.test(emp)) return NextResponse.json({ error: "Empleado inválido" }, { status: 400 });
    const val = validarCorreccionFichada(d);
    if (val.error) return NextResponse.json({ error: val.error }, { status: 400 });
    const { fecha, ingreso, egreso, motivo } = val.datos;

    const [empleado] = (await sbGet(`empleados?empresa_id=eq.${e}&id=eq.${emp}&select=id,legajo,diagrama&limit=1`, { sesion })) || [];
    if (!empleado) return NextResponse.json({ error: "No encontré a esa persona" }, { status: 404 });
    const [empresa] = (await sbGet(`empresa?id=eq.${e}&select=reglas_asistencia&limit=1`, { silent: true, fallback: [] })) || [];
    const [previa] = (await sbGet(`fichadas?empresa_id=eq.${e}&empleado_id=eq.${emp}&fecha=eq.${fecha}&select=*&limit=1`, { sesion })) || [];

    const campos = camposFichada({ fecha, ingreso, egreso, diagrama: empleado.diagrama, reglas: empresa?.reglas_asistencia });
    const filas = previa
      ? await sbPatch(`fichadas?empresa_id=eq.${e}&id=eq.${previa.id}`, campos, { sesion })
      : await sbPost("fichadas", { empresa_id: e, empleado_id: emp, legajo: empleado.legajo, fecha, ...campos }, { sesion });
    const fichada = filas?.[0] || { ...previa, ...campos };

    await logAudit({
      empresa_id: e,
      actor_id: sesion.empleado_id || null,
      actor_legajo: sesion.legajo ?? undefined,
      actor_rol: sesion.rol || undefined,
      accion: ACCION_CORREGIR_FICHADA,
      entidad: "fichadas",
      entidad_id: emp,
      ...(previa ? { datos_antes: { ingreso: previa.ingreso, egreso: previa.egreso, horas_trabajadas: previa.horas_trabajadas } } : {}),
      datos_despues: { fecha, ingreso, egreso: egreso || null, motivo, horas_trabajadas: campos.horas_trabajadas },
    });
    broadcastRefresh(e, "fichadas");
    return NextResponse.json({ fichada });
  } catch (err) {
    logger.error("[fichadas/corregir] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

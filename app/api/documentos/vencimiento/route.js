// app/api/documentos/vencimiento — 📅 La fecha de vencimiento de un documento
// del legajo (sugerencia H2 del manual de gerencia, 20/12; migración 246).
// POST { documento_id, vence_el: "AAAA-MM-DD" | null }. Solo gerencial o
// administrativo de la misma empresa. Reglas en app/lib/vencimientosLegajo.js.
import { NextResponse } from "next/server";
import { validarToken } from "../../../lib/auth";
import { isUUID, safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbPatch } from "../../../lib/sbHelpers";
import { logger } from "../../../lib/logger";
import { fechaVencimientoValida } from "../../../lib/vencimientosLegajo";

const ROLES_OK = new Set(["gerencial", "administrativo"]);
const FALTA_246 = "Para cargar vencimientos falta correr la migración 246 en Supabase.";
const falta246 = (err) => /vence_el/.test(String(err?.message)) && /does not exist|42703|PGRST204|schema cache/.test(String(err?.message));

export async function POST(req) {
  try {
    const sesion = await validarToken(req);
    if (!sesion) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    if (!ROLES_OK.has(sesion.rol)) return NextResponse.json({ error: "Los vencimientos los carga la oficina" }, { status: 403 });
    const body = await req.json().catch(() => null);
    const id = body?.documento_id;
    const venceEl = body?.vence_el === "" || body?.vence_el === undefined ? null : body.vence_el;
    if (!isUUID(id)) return NextResponse.json({ error: "documento_id inválido" }, { status: 400 });
    if (!fechaVencimientoValida(venceEl)) return NextResponse.json({ error: "La fecha de vencimiento no es válida" }, { status: 400 });
    const docs = await sbGet(`documentos_empleado?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=id`, { sesion });
    if (!docs?.length) return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });
    try {
      await sbPatch(`documentos_empleado?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`, { vence_el: venceEl }, { sesion });
    } catch (err) {
      if (falta246(err)) return NextResponse.json({ error: FALTA_246, falta_migracion: 246 }, { status: 409 });
      throw err;
    }
    return NextResponse.json({ ok: true, vence_el: venceEl });
  } catch (err) {
    logger.error("[documentos/vencimiento] Error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

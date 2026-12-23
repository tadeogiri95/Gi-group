// /api/reportes/uso-equipo — 📱 Uso de Gypi: quién carga y quién no
// (auditoría 22/12, U1; reglas en app/lib/usoEquipo.js) y el recordatorio de
// los miércoles (U2; app/lib/recordatorioUso.js). Solo gerencia. Sin migración.
//
// GET  → { hoy, periodos: { 7, 30 }, sin_dato: [tipos], recordatorio }
// POST { accion: "activar" | "desactivar" } → prende o apaga el recordatorio
// POST { accion: "probar" } → manda un aviso de prueba al celular de quien lo pide
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage, validateBody } from "../../../lib/validate";
import { recordatorioUsoBody } from "../../../lib/schemas";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { logger } from "../../../lib/logger";
import { hoyArg } from "../../../lib/dates";
import { leerUso } from "../../../lib/usoEquipoServidor";
import { guardarRecordatorio, leerRecordatorio, probarAviso } from "../../../lib/recordatorioUsoServidor";

async function entrar(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { res: respuestaNoAutorizado() };
  if (sesion.rol !== "gerencial") return { res: NextResponse.json({ error: "El uso de Gypi lo ve gerencia" }, { status: 403 }) };
  return { sesion };
}

export async function GET(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const hoy = hoyArg();
    const { empleados, periodos, sin_dato, truncado } = await leerUso(sesion.empresa_id, hoy, sesion);
    // Si falla el recordatorio, el tablero se ve igual
    const recordatorio = await leerRecordatorio(sesion.empresa_id, hoy, { empleados, periodos }).catch((err) => {
      logger.warn("[reportes/uso-equipo] recordatorio sin leer", { error: String(err?.message || err) });
      return null;
    });
    return NextResponse.json({ ok: true, hoy, periodos, sin_dato, recordatorio, ...(truncado ? { truncado: true } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    logger.error("[reportes/uso-equipo] Error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const parsed = validateBody(recordatorioUsoBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const { accion } = parsed.data;
    if (accion === "probar") return NextResponse.json({ ok: true, enviados: await probarAviso(sesion) });
    await guardarRecordatorio(sesion.empresa_id, accion === "activar");
    return NextResponse.json({ ok: true, activo: accion === "activar" });
  } catch (err) {
    logger.error("[reportes/uso-equipo] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

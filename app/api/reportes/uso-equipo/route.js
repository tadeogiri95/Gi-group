// /api/reportes/uso-equipo — 📱 Uso de Gypi: quién carga y quién no
// (auditoría 22/12, U1; reglas en app/lib/usoEquipo.js) y el recordatorio de
// los miércoles (U2; app/lib/recordatorioUso.js). Solo gerencia. Sin migración.
//
// GET  → { hoy, periodos: { 7, 30 }, sin_dato: [tipos], recordatorio, celulares }
//        celulares (U5, auditoría 24/12): quién no tiene los avisos en el celular
// POST { accion: "activar" | "desactivar" } → prende o apaga el recordatorio
// POST { accion: "escaneo_activar" | "escaneo_desactivar" } → el aviso del
//        mediodía al supervisor de la etapa que no escaneó (U10, auditoría 25/12)
// POST { accion: "probar" } → manda un aviso de prueba al celular de quien lo pide
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage, validateBody } from "../../../lib/validate";
import { recordatorioUsoBody } from "../../../lib/schemas";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { logger } from "../../../lib/logger";
import { hoyArg } from "../../../lib/dates";
import { leerUso } from "../../../lib/usoEquipoServidor";
import { guardarRecordatorio, leerRecordatorio, legajosConCelular, probarAviso } from "../../../lib/recordatorioUsoServidor";
import { guardarAvisoEscaneo, leerAvisoEscaneo } from "../../../lib/termometroUsoServidor";
import { avisosCelular } from "../../../lib/usoEquipo";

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
    // Si fallan los celulares o el recordatorio, el tablero se ve igual
    const conCelular = await legajosConCelular(sesion.empresa_id).catch((err) => {
      logger.warn("[reportes/uso-equipo] celulares sin leer", { error: String(err?.message || err) });
      return null;
    });
    const celulares = conCelular ? avisosCelular(empleados, conCelular) : null;
    const recordatorio = await leerRecordatorio(sesion.empresa_id, hoy, { empleados, periodos }, conCelular).catch((err) => {
      logger.warn("[reportes/uso-equipo] recordatorio sin leer", { error: String(err?.message || err) });
      return null;
    });
    const aviso_escaneo = await leerAvisoEscaneo(sesion.empresa_id, conCelular).catch((err) => {
      logger.warn("[reportes/uso-equipo] aviso de escaneo sin leer", { error: String(err?.message || err) });
      return null;
    });
    return NextResponse.json({ ok: true, hoy, periodos, sin_dato, recordatorio, aviso_escaneo, celulares, ...(truncado ? { truncado: true } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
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
    if (accion.startsWith("escaneo_")) {
      const activo = accion === "escaneo_activar";
      await guardarAvisoEscaneo(sesion.empresa_id, activo);
      return NextResponse.json({ ok: true, activo });
    }
    await guardarRecordatorio(sesion.empresa_id, accion === "activar");
    return NextResponse.json({ ok: true, activo: accion === "activar" });
  } catch (err) {
    logger.error("[reportes/uso-equipo] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

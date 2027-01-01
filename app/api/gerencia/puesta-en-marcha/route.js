// GET /api/gerencia/puesta-en-marcha — 🚀 Puesta en marcha del Inicio
// (auditoría 01/01/2027, cambio 3; reglas en app/lib/puestaEnMarcha.js).
// Sin migración. Solo el titular de la cuenta (es quien prende lo de la
// lista): solo cantidades, sin nombres.
// → { ok, renglones: [{ id, icono, titulo, texto, listo, ir, filtro? }] }
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { accesoSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { leerPuestaEnMarcha } from "../../../lib/puestaEnMarchaServidor";

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const acceso = sesion.rol === "gerencial" ? await accesoSesion(sesion) : null;
    if (!acceso?.titular) return NextResponse.json({ error: "La puesta en marcha la ve el titular de la cuenta" }, { status: 403 });
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    return NextResponse.json({ ok: true, renglones: await leerPuestaEnMarcha(sesion) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    logger.error("[gerencia/puesta-en-marcha] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

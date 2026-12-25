// GET /api/gerencia/termometro — 🌡️ Termómetro de uso del Inicio (auditoría
// 25/12, U10; reglas en app/lib/termometroUso.js). Sin migración. Dueño y
// supervisores, con el pase del usuario: solo cantidades, sin nombres.
// → { ok, renglones: [{ id, icono, label, ahora, antes }] }
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { comoDueno } from "../../../lib/alcance";
import { logger } from "../../../lib/logger";
import { leerTermometro } from "../../../lib/termometroUsoServidor";

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!(await comoDueno(sesion))) return NextResponse.json({ error: "El termómetro lo ven gerencia y los supervisores" }, { status: 403 });
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    return NextResponse.json({ ok: true, renglones: await leerTermometro(sesion) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    logger.error("[gerencia/termometro] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

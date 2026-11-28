// GET /api/realtime/pase — Pase corto para escuchar el canal de avisos en vivo
// de la propia empresa (S4, auditoría 28/11). Con REALTIME_PRIVADO apagado
// responde { privado: false } y el celular sigue con el canal de antes.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { realtimePrivadoActivo, firmarPaseRealtime, DURACION_PASE_REALTIME } from "../../../lib/realtimePrivado";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  if (!realtimePrivadoActivo()) {
    return NextResponse.json({ privado: false }, { headers: { "Cache-Control": "no-store" } });
  }
  const pase = await firmarPaseRealtime(sesion);
  return NextResponse.json(
    { privado: true, pase, vence_en: DURACION_PASE_REALTIME },
    { headers: { "Cache-Control": "no-store" } }
  );
}

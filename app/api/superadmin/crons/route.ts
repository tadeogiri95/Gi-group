// /api/superadmin/crons — Estado de las tareas automáticas (F1, auditoría
// 28/11). /api/health en público solo dice "crons atrasados"; acá el dueño de
// la plataforma ve cuál, desde cuándo y con qué error (tabla cron_ejecuciones).
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyAdminToken } from "../../../lib/jwt";
import { estadoCrons } from "../../../lib/cronMonitor";
import { sbGet } from "../../../lib/sbHelpers";

export async function GET(): Promise<NextResponse> {
  const cookieStore = await cookies();
  const adminToken = cookieStore.get("gypi_superadmin")?.value;
  if (!adminToken || !(await verifyAdminToken(adminToken))) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  try {
    const filas = await sbGet("cron_ejecuciones?select=nombre,ultima_ok,ultima_corrida,ultimo_error");
    return NextResponse.json({ crons: estadoCrons(filas), revisado_at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No se pudo leer el registro de tareas automáticas" }, { status: 502 });
  }
}

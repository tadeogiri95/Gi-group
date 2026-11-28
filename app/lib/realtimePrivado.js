// app/lib/realtimePrivado.js — Canal de avisos en vivo privado (S4, auditoría
// 28/11). Se prende con REALTIME_PRIVADO=on después de correr la migración
// 215 (policy en realtime.messages). Apagado, todo sigue como antes: canal
// público empresa_<id>, que solo lleva el nombre de la tabla que cambió.
import { SignJWT } from "jose";

/** Una hora: el celular lo renueva solo antes de que venza. */
export const DURACION_PASE_REALTIME = 60 * 60;

export function realtimePrivadoActivo() {
  return process.env.REALTIME_PRIVADO === "on" && Boolean(process.env.SUPABASE_JWT_SECRET);
}

/** Pase de Supabase para escuchar el canal de SU empresa (claim eid, como la RLS). */
export async function firmarPaseRealtime(sesion) {
  const secreto = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET);
  return new SignJWT({ role: "authenticated", eid: sesion.empresa_id, rol: sesion.rol })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(String(sesion.empleado_id))
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(`${DURACION_PASE_REALTIME}s`)
    .sign(secreto);
}

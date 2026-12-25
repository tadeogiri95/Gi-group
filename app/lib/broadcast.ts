const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

export function broadcastRefresh(empresa_id: string, tabla: string): void {
  if (!SB_URL || !SB_KEY || !empresa_id) return;
  const privado = process.env.REALTIME_PRIVADO === "on" && Boolean(process.env.SUPABASE_JWT_SECRET);
  fetch(`${SB_URL}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SB_KEY}`,
      apikey: SB_KEY,
    },
    body: JSON.stringify({
      // S4 (auditoría 28/11): con REALTIME_PRIVADO=on (migración 215) el aviso
      // va al canal privado, que solo escucha quien tiene sesión en esa empresa
      messages: [{
        // Sin el prefijo "realtime:": lo agrega Supabase. Con el prefijo puesto a
        // mano el aviso iba a otro canal y no llegaba a ninguna pantalla (25/12)
        topic: `empresa_${empresa_id}`,
        event: "refresh",
        payload: { tabla },
        ...(privado ? { private: true } : {}),
      }],
    }),
  }).catch(() => {});
}

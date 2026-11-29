"use client";
// Suscribe al canal de la empresa y llama onRefresh(tabla) cuando llega un broadcast
// Si NEXT_PUBLIC_SUPABASE_ANON_KEY no está configurado, no hace nada (polling sigue activo)
//
// S4 (auditoría 28/11): primero pide un pase a /api/realtime/pase. Si el
// canal privado está prendido (REALTIME_PRIVADO=on + migración 215), escucha
// el canal privado con ese pase y lo renueva antes de que venza; si no,
// sigue con el canal de antes.
import { useEffect, useRef } from "react";

/** Pide el pase del canal; null si no se pudo (sigue el canal de antes). */
async function pedirPase() {
  try {
    const { apiFetch } = await import("../lib/supabase");
    const r = await apiFetch("/api/realtime/pase");
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export function useRealtimeSync(empresaId, onRefresh) {
  const channelRef = useRef(null);
  const onRefreshRef = useRef(onRefresh);
  useEffect(() => { onRefreshRef.current = onRefresh; }, [onRefresh]); // siempre la última versión sin re-suscribir

  useEffect(() => {
    if (!empresaId) return;
    // El cliente de Supabase pesa: se baja recién con la sesión iniciada, no
    // con la pantalla de ingreso (app liviana)
    let cancelado = false;
    let supabase = null;
    let renovar = null;

    const programarRenovacion = (segundos) => {
      // 5 minutos antes de que venza (y nunca menos de 1 minuto)
      const ms = Math.max(60, (segundos || 3600) - 300) * 1000;
      renovar = setTimeout(async () => {
        const p = await pedirPase();
        if (cancelado || !p?.privado || !supabase) return;
        supabase.realtime.setAuth(p.pase);
        programarRenovacion(p.vence_en);
      }, ms);
    };

    Promise.all([import("../lib/realtime"), pedirPase()]).then(([{ getRealtimeClient }, pase]) => {
      if (cancelado) return;
      supabase = getRealtimeClient();
      if (!supabase) return;
      const privado = Boolean(pase?.privado && pase.pase);
      if (privado) {
        supabase.realtime.setAuth(pase.pase);
        programarRenovacion(pase.vence_en);
      }
      const channel = supabase.channel(`empresa_${empresaId}`, privado ? { config: { private: true } } : undefined);
      channel
        .on("broadcast", { event: "refresh" }, ({ payload }) => {
          onRefreshRef.current?.(payload?.tabla);
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            console.log(`[realtime] conectado a empresa_${empresaId}${privado ? " (privado)" : ""}`);
          }
        });
      channelRef.current = channel;
    }).catch(() => {}); // sin Realtime sigue el refresco cada 2 min

    return () => {
      cancelado = true;
      if (renovar) clearTimeout(renovar);
      if (supabase && channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [empresaId]);
}

'use client';
// app/components/MiRepartoHoy.jsx — Reparto del día, parte 2 (pedido de
// Tadeo, 27/12): en el Inicio de quien va a una obra hoy, en qué vehículo va,
// quién maneja, con quién y a qué obra (con el mapa). Lo arma gerencia en
// Logística → Reparto del día; si hoy no lo pusieron en ninguno, no aparece.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { linkGoogleMaps } from "../lib/ubicacion";

/** Lo que le toca hoy (null mientras carga o si no va a ninguna obra). */
export function useMiReparto(activo = true) {
  const [hoy, setHoy] = useState(null);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    apiFetch("/api/reparto?mio=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) setHoy(d?.hoy || null); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [activo]);
  return hoy;
}

/** "Vas en la Kangoo · AB123CD, manejás vos" / "Vas sin vehículo de la empresa". */
export function textoVehiculo(hoy) {
  if (!hoy?.vehiculo) return "Hoy vas sin vehículo de la empresa";
  return `Hoy vas en ${hoy.vehiculo}${hoy.yoManejo ? ", manejás vos" : hoy.maneja ? `, maneja ${hoy.maneja}` : ""}`;
}

export default function MiRepartoHoy({ hoy }) {
  if (!hoy) return null;
  return (
    <section aria-label="Tu reparto de hoy" className="col-span-2 p-4 rounded-[14px] border-[1.5px] border-gypi-border border-l-[6px] border-l-gypi-cyan bg-gypi-surface">
      <div className="text-[16px] font-extrabold text-gypi-text leading-snug">{hoy.vehiculo ? "🚐" : "🚶"} {textoVehiculo(hoy)}</div>
      {hoy.con.length > 0 && <div className="text-[14px] text-gypi-dim mt-1">Con {hoy.con.join(", ")}</div>}
      {hoy.obras.length > 0 ? (
        <ul className="list-none p-0 m-0 mt-2 flex flex-col gap-1.5">
          {hoy.obras.map((o) => {
            const mapa = linkGoogleMaps(o);
            return (
              <li key={o.clave} className="flex items-center gap-2">
                <span className="flex-1 min-w-0 text-[15px] text-gypi-text">
                  🏗️ <b>{o.nombre}</b>
                  <span className="block text-[13px] text-gypi-dim">OT {o.ots.join(", ")}{o.cliente ? ` · ${o.cliente}` : ""}{o.direccion ? ` · ${o.direccion}` : ""}</span>
                </span>
                {mapa && (
                  <a href={mapa} target="_blank" rel="noopener noreferrer" aria-label={`Cómo llegar a ${o.nombre}`}
                    className="shrink-0 flex items-center justify-center min-w-[48px] min-h-[48px] rounded-[10px] border border-gypi-border bg-gypi-bg text-[20px] no-underline">🗺️</a>
                )}
              </li>
            );
          })}
        </ul>
      ) : <div className="text-[14px] text-gypi-dim mt-1">Todavía sin obra asignada: preguntá en la oficina.</div>}
      {hoy.notas && <div className="text-[14px] text-gypi-text mt-2">📝 {hoy.notas}</div>}
    </section>
  );
}

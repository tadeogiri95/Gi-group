'use client';
// app/components/TermometroUso.jsx — 🌡️ "Lo que se cargó esta semana" en el
// Inicio de gerencia (auditoría 25/12, U10): cada cosa contra la semana pasada
// a la misma altura. Reglas en app/lib/termometroUso.js.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { comoDueno } from "../lib/menuGestion";
import { destinoTermometro, estadoTermometro } from "../lib/termometroUso";
import { pedirFiltro } from "../lib/filtroPendiente";

const miles = (n) => Number(n || 0).toLocaleString("es-AR");
const TONO = {
  sin: { texto: "Nadie cargó", caja: "border-gypi-red/50 bg-gypi-red/10", tinta: "text-gypi-red-ink" },
  baja: { texto: "▼ Bajó", caja: "border-gypi-border bg-gypi-surface", tinta: "text-gypi-amber-ink" },
  bien: { texto: "✓ Al día", caja: "border-gypi-border bg-gypi-surface", tinta: "text-gypi-green-ink" },
};

export default function TermometroUso({ usuario, goto, vuelta = 0 }) {
  const [renglones, setRenglones] = useState([]);
  const ve = comoDueno(usuario);

  useEffect(() => {
    if (!ve) return undefined;
    let vivo = true;
    apiFetch("/api/gerencia/termometro")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { if (vivo) setRenglones(j?.renglones || []); });
    return () => { vivo = false; };
  }, [ve, vuelta]);

  if (!ve || !renglones.length) return null;
  return (
    <section aria-label="Lo que se cargó esta semana" className="card-hover g-card mb-4">
      <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🌡️ Lo que se cargó esta semana</h3>
      <p className="m-0 mt-0.5 mb-2.5 text-[12px] text-gypi-dim">Desde el lunes hasta ahora, contra la semana pasada a esta misma altura.</p>
      <ul className="m-0 p-0 list-none grid grid-cols-2 sm:grid-cols-4 gap-2">
        {renglones.map((r) => {
          const tono = TONO[estadoTermometro(r)];
          // 28/12 (cambio 11): el número lleva a la pantalla donde está el detalle
          const destino = destinoTermometro(r.id);
          const contenido = (
            <>
              <span className="text-[12px] font-bold text-gypi-dim leading-tight"><span aria-hidden="true">{r.icono}</span> {r.label}</span>
              <span className="mt-1 font-heading text-[24px] font-extrabold leading-none text-gypi-text tabular-nums">{miles(r.ahora)}</span>
              <span className="text-[12px] text-gypi-dim">Semana pasada: {miles(r.antes)}</span>
              <span className={`text-[12px] font-bold ${tono.tinta}`}>{tono.texto}</span>
            </>
          );
          return (
            <li key={r.id} className="flex">
              {destino ? (
                <button type="button" onClick={() => { pedirFiltro(destino.filtro); goto?.(destino.ir); }}
                  className={`w-full flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border text-left cursor-pointer ${tono.caja}`}>{contenido}</button>
              ) : (
                <div className={`w-full flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border ${tono.caja}`}>{contenido}</div>
              )}
            </li>
          );
        })}
      </ul>
      {usuario.rol === "gerencial" && (
        <button type="button" onClick={() => goto?.("equipo:uso")} className="g-btn g-btn-secondary w-full mt-2.5">Ver quién carga y quién no</button>
      )}
    </section>
  );
}

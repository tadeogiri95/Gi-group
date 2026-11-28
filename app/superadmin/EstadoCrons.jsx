"use client";
// app/superadmin/EstadoCrons.jsx — Tareas automáticas en superadmin (F1,
// auditoría 28/11): cuáles están atrasadas, desde cuándo y con qué error.
import { useCallback, useEffect, useState } from "react";

const fecha = (s) => (s ? new Date(s).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

export function textoAtraso(c) {
  if (c.nunca) return c.ultima_corrida ? "nunca terminó bien" : "nunca corrió";
  const h = c.horas_sin_ok ?? 0;
  return h >= 48 ? `hace ${Math.floor(h / 24)} días sin terminar bien` : `hace ${h} h sin terminar bien`;
}

export default function EstadoCrons() {
  const [estado, setEstado] = useState(null);
  const [verTodas, setVerTodas] = useState(false);
  const revisar = useCallback(async () => {
    try {
      const r = await fetch("/api/superadmin/crons", { credentials: "include" });
      const d = await r.json().catch(() => ({}));
      setEstado(r.ok ? d : { error: d.error || "No se pudo revisar" });
    } catch {
      setEstado({ error: "No se pudo revisar" });
    }
  }, []);
  useEffect(() => { revisar(); }, [revisar]);

  const crons = estado?.crons || [];
  const atrasadas = crons.filter((c) => c.atrasado);
  const color = estado?.error ? "#9B8F85" : atrasadas.length ? "#F59E0B" : "#22C55E";
  const lista = verTodas ? crons : atrasadas;
  return (
    <section aria-label="Tareas automáticas" style={{ background: "#1A1714", border: `1px solid ${color}55`, borderRadius: 12, padding: "14px 18px", marginBottom: 24, fontSize: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1, fontWeight: 700, color }}>
          {!estado ? "Revisando tareas automáticas…" : estado.error ? `⚠ ${estado.error}` : atrasadas.length ? `⚠ ${atrasadas.length === 1 ? "1 tarea automática atrasada" : `${atrasadas.length} tareas automáticas atrasadas`}` : `✓ Las ${crons.length} tareas automáticas al día`}
        </div>
        {crons.length > 0 && (
          <button type="button" onClick={() => setVerTodas((v) => !v)}
            style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid rgba(255,240,220,0.1)", background: "transparent", color: "#9B8F85", fontSize: 13, cursor: "pointer", minHeight: 44 }}>
            {verTodas ? "Ver solo atrasadas" : "Ver todas"}
          </button>
        )}
      </div>
      {lista.length > 0 && (
        <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {lista.map((c) => (
            <li key={c.nombre} style={{ borderTop: "1px solid rgba(255,240,220,0.08)", paddingTop: 8, color: "#F5F0E8" }}>
              <div><b>{c.atrasado ? "⚠ " : "✓ "}{c.descripcion || c.nombre}</b> <span style={{ color: "#6B6560", fontSize: 12 }}>({c.nombre})</span></div>
              <div style={{ color: "#9B8F85", fontSize: 12 }}>
                {c.atrasado ? textoAtraso(c) : `bien el ${fecha(c.ultima_ok)}`} · última vez que corrió: {fecha(c.ultima_corrida)}
              </div>
              {c.ultimo_error && <div style={{ color: "#F59E0B", fontSize: 12, wordBreak: "break-word" }}>Error: {c.ultimo_error}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

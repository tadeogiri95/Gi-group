'use client';
// app/components/UsoEquipo.jsx — Equipo → 📱 Uso de Gypi (auditoría 22/12,
// U1): quién carga, quién entra y no carga, y quién no la usa, en los últimos
// 7 o 30 días. Solo gerencia. Reglas en app/lib/usoEquipo.js; datos de
// /api/reportes/uso-equipo.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { ESTADOS_USO, PERIODOS, porArea, textoUltimo, tipoUso } from "../lib/usoEquipo";
import { Chip, Spinner } from "./ui";

const miles = (n) => Number(n || 0).toLocaleString("es-AR");
const NOMBRE_SIN_DATO = { vacaciones: "Vacaciones", ingresos: "Ingresos a Gypi" };

function Persona({ p, hoy }) {
  return (
    <li className="px-3.5 py-2.5 border-t border-gypi-border">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-semibold text-gypi-text min-w-0">{p.nombre}</span>
        <span className="text-[12px] text-gypi-dim shrink-0">{p.ultimo ? `Último uso: ${textoUltimo(p.ultimo, hoy)}` : "Sin ingresos registrados"}</span>
      </div>
      {(p.vacaciones || p.sin_activar) && (
        <p className="m-0 mt-0.5 text-[12px] font-semibold text-gypi-amber-ink">
          {[p.vacaciones && "🏖️ De vacaciones hoy", p.sin_activar && "🔑 Todavía no activó su cuenta"].filter(Boolean).join(" · ")}
        </p>
      )}
      {p.hizo.length > 0 && (
        <p className="m-0 mt-0.5 text-[13px] text-gypi-dim leading-snug">
          {p.hizo.map((h) => `${tipoUso(h.tipo).icono} ${tipoUso(h.tipo).label}: ${miles(h.n)}`).join(" · ")}
          {` · ${p.dias} ${p.dias === 1 ? "día" : "días"} con cargas`}
        </p>
      )}
    </li>
  );
}

export default function UsoEquipo() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [dias, setDias] = useState(PERIODOS[0]);
  const [elegido, setElegido] = useState(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await apiFetch("/api/reportes/uso-equipo");
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.periodos) throw new Error(d.error || "No se pudo leer el uso de Gypi");
      setDatos(d);
    } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  if (error) {
    return (
      <div className="p-[18px]">
        <p role="alert" className="m-0 mb-3 text-[14px] text-gypi-red-ink">{error}</p>
        <button type="button" className="g-btn g-btn-secondary" onClick={cargar}>Probar de nuevo</button>
      </div>
    );
  }
  if (!datos) return <div className="flex justify-center py-10"><Spinner /></div>;

  const { personas, usos } = datos.periodos[dias];
  const cuantos = (id) => personas.filter((p) => p.estado === id).length;
  const estado = elegido || (ESTADOS_USO.find((x) => cuantos(x.id))?.id ?? "nada");
  const grupos = porArea(personas, estado);
  const conUso = usos.filter((u) => u.n > 0);
  const sinUso = usos.filter((u) => !u.n && !datos.sin_dato.includes(u.tipo));

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-8">
      <div className="max-w-[900px] mx-auto flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="m-0 font-heading text-[18px] font-bold text-gypi-text">📱 Uso de Gypi</h2>
          <div className="flex gap-2">
            {PERIODOS.map((n) => <Chip key={n} active={dias === n} onClick={() => setDias(n)}>Últimos {n} días</Chip>)}
          </div>
        </div>

        {datos.sin_dato.length > 0 && (
          <p role="status" className="m-0 p-3 rounded-xl bg-gypi-surf-hi text-[13px] text-gypi-amber-ink">
            ⚠ No pude leer: {datos.sin_dato.map((t) => NOMBRE_SIN_DATO[t] || tipoUso(t).label).join(", ")}. Alguien puede figurar sin uso por eso.
          </p>
        )}
        {datos.truncado && <p role="status" className="m-0 text-[13px] text-gypi-amber-ink">⚠ Hay demasiados registros y no entraron todos: los números pueden quedar cortos.</p>}

        <div className="grid grid-cols-3 gap-2">
          {ESTADOS_USO.map((x) => (
            <button key={x.id} type="button" aria-pressed={estado === x.id} onClick={() => setElegido(x.id)}
              className={`min-h-[88px] px-3 py-2.5 rounded-xl border-2 bg-gypi-surface text-left cursor-pointer font-body ${estado === x.id ? "border-gypi-amber" : "border-gypi-border"}`}>
              <span className="block font-heading text-[26px] font-bold leading-none text-gypi-text tabular-nums">{cuantos(x.id)}</span>
              <span className="block mt-1.5 text-[13px] text-gypi-dim leading-tight"><span aria-hidden="true">{x.icono}</span> {x.label}</span>
            </button>
          ))}
        </div>

        <section aria-label={ESTADOS_USO.find((x) => x.id === estado).label} className="flex flex-col gap-3">
          {!grupos.length && <p className="m-0 text-[14px] text-gypi-dim">Nadie en este grupo.</p>}
          {grupos.map((g) => (
            <div key={g.area} className="rounded-xl border border-gypi-border bg-gypi-surface overflow-hidden">
              <h3 className="m-0 px-3.5 py-2.5 text-[14px] font-bold text-gypi-text flex justify-between gap-2">
                <span>{g.area}</span><span className="font-semibold text-gypi-dim">{g.personas.length} de {g.total}</span>
              </h3>
              <ul className="m-0 p-0 list-none">{g.personas.map((p) => <Persona key={p.id} p={p} hoy={datos.hoy} />)}</ul>
            </div>
          ))}
        </section>

        <section aria-label="Para qué se usó" className="rounded-xl border border-gypi-border bg-gypi-surface p-3.5">
          <h3 className="m-0 mb-2 text-[14px] font-bold text-gypi-text">Para qué se usó</h3>
          {!conUso.length && <p className="m-0 text-[13px] text-gypi-dim">Nadie cargó nada en estos días.</p>}
          <ul className="m-0 p-0 list-none">
            {conUso.map((u) => (
              <li key={u.tipo} className="flex justify-between gap-2 py-1.5 text-[14px] text-gypi-text">
                <span><span aria-hidden="true">{tipoUso(u.tipo).icono}</span> {tipoUso(u.tipo).label}</span>
                <span className="text-gypi-dim tabular-nums">{u.personas} {u.personas === 1 ? "persona" : "personas"} · {miles(u.n)} {u.n === 1 ? "vez" : "veces"}</span>
              </li>
            ))}
          </ul>
          {sinUso.length > 0 && <p className="m-0 mt-2 text-[13px] text-gypi-dim">Nadie lo usó: {sinUso.map((u) => tipoUso(u.tipo).label).join(", ")}.</p>}
        </section>

        <p className="m-0 text-[12px] text-gypi-dim">No cuenta lo que Gypi hace solo ni las vacaciones que cargó gerencia. Solo ve esta pantalla gerencia.</p>
      </div>
    </div>
  );
}

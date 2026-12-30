'use client';
// app/components/UsoPantallas.jsx — Equipo → 📱 Uso de Gypi → Qué pantallas se
// abren (29/12, punto 4 del plan para simplificar Gypi; migración 268; reglas
// en app/lib/usoPantallas.js). Las más usadas arriba, con quién las abre, y
// abajo las que nadie abrió: candidatas a esconder o sacar.
import { useContext, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { AuthContext } from "../context/AuthContext";
import { catalogoPantallas, resumenPantallas } from "../lib/usoPantallas";

const diasTxt = (n) => `${n} ${n === 1 ? "día" : "días"}`;

export default function UsoPantallas({ dias = 30 }) {
  // Sin la sesión cargada (pruebas) igual se ve, sin la lista de "nadie la abrió"
  const empresa = useContext(AuthContext)?.empresa;
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [abierta, setAbierta] = useState(null);

  useEffect(() => {
    let vivo = true;
    setError(null);
    apiFetch(`/api/uso-pantallas?dias=${dias}`)
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo leer"); return d; })
      .then((d) => { if (vivo) setDatos(d); })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [dias]);

  const titulo = <h3 className="m-0 mb-1 text-[14px] font-bold text-gypi-text">Qué pantallas se abren</h3>;
  const caja = "rounded-xl border border-gypi-border bg-gypi-surface p-3.5";
  if (error) return <section aria-label="Qué pantallas se abren" className={caja}>{titulo}<p role="alert" className="m-0 text-[13px] text-gypi-red">{error}</p></section>;
  if (!datos) return null;
  if (datos.sin_268) {
    return (
      <section aria-label="Qué pantallas se abren" className={caja}>
        {titulo}
        <p className="m-0 text-[13px] text-gypi-amber-ink">Para empezar a medirlo falta correr la migración 268 en Supabase.</p>
      </section>
    );
  }
  const { usadas, nadie } = resumenPantallas(datos.filas, datos.nombres, empresa ? catalogoPantallas(empresa) : []);

  return (
    <section aria-label="Qué pantallas se abren" className={caja}>
      {titulo}
      <p className="m-0 mb-2 text-[13px] text-gypi-dim">Solo la oficina. Cuenta un día por persona aunque la abra muchas veces. Tocá una pantalla para ver quién la usa.</p>
      {datos.truncado && <p role="status" className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ Hay demasiados registros y no entraron todos.</p>}
      {!usadas.length && <p className="m-0 text-[13px] text-gypi-dim">Todavía no hay datos de estos días.</p>}
      <ul className="m-0 p-0 list-none">
        {usadas.map((p) => (
          <li key={p.id} className="border-t border-gypi-border first:border-t-0">
            <button type="button" aria-expanded={abierta === p.id} onClick={() => setAbierta(abierta === p.id ? null : p.id)}
              className="w-full min-h-[44px] flex justify-between items-center gap-2 bg-transparent border-none cursor-pointer text-left font-body text-[14px] text-gypi-text px-0">
              <span className="min-w-0">{p.nombre}</span>
              <span className="shrink-0 text-gypi-dim tabular-nums">{p.personas.length} {p.personas.length === 1 ? "persona" : "personas"} · {diasTxt(p.dias)}</span>
            </button>
            {abierta === p.id && (
              <p className="m-0 pb-2 text-[13px] text-gypi-dim leading-snug">{p.personas.map((x) => `${x.nombre} (${diasTxt(x.dias)})`).join(" · ")}</p>
            )}
          </li>
        ))}
      </ul>
      {usadas.length > 0 && nadie.length > 0 && (
        <div className="mt-3">
          <h4 className="m-0 mb-1 text-[13px] font-bold text-gypi-text">Nadie las abrió ({nadie.length})</h4>
          <p className="m-0 text-[13px] text-gypi-dim leading-snug">{nadie.map((p) => p.nombre).join(" · ")}</p>
        </div>
      )}
    </section>
  );
}

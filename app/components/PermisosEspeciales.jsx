'use client';
// app/components/PermisosEspeciales.jsx — Más → Configuración → Accesos:
// permisos especiales por persona y "👁 Ver Gypi como…" (28/12, cambio 13;
// reglas en app/lib/permisosEspeciales.js; /api/accesos/permisos). Solo el
// titular. Se elige una persona: su perfil por nivel con los tildes que su
// nivel deja dar, y lo que ve hoy en Gypi.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { perfilEfectivo, verComo, textoRol } from "../lib/permisosEspeciales";
import { Spinner } from "./ui";

const TONO = { si: "text-gypi-green-ink", area: "text-gypi-amber-ink", no: "text-gypi-dim" };

/** @param {{ empresa?: object }} props */
export default function PermisosEspeciales({ empresa = null }) {
  const [datos, setDatos] = useState(null);
  const [elegida, setElegida] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    apiFetch("/api/accesos/permisos")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) throw new Error(d.error || "No se pudieron leer los permisos");
        setDatos(d);
      })
      .catch((e) => { if (vivo) { setError(e.message); setDatos({ personas: [] }); } });
    return () => { vivo = false; };
  }, []);

  const persona = datos?.personas?.find((p) => p.id === elegida) || null;
  const perfil = useMemo(() => (persona?.nivel ? perfilEfectivo(persona.nivel.perfil, persona.permisos) : []), [persona]);
  const vista = useMemo(() => (persona ? verComo({ empresa, persona }) : null), [persona, empresa]);

  const alternar = async (id) => {
    const permisos = persona.permisos.includes(id) ? persona.permisos.filter((x) => x !== id) : [...persona.permisos, id];
    setGuardando(true);
    setError("");
    try {
      const r = await apiFetch("/api/accesos/permisos", { method: "PATCH", body: JSON.stringify({ empleado_id: persona.id, permisos }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      setDatos(d);
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };

  if (!datos) return <div className="py-6 flex justify-center"><Spinner /></div>;
  return (
    <section aria-label="Permisos especiales y Ver Gypi como" className="g-card flex flex-col gap-2.5">
      <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🎟 Permisos especiales y 👁 Ver Gypi como…</h3>
      <p className="m-0 text-[13px] text-gypi-dim">Elegí una persona: vas a ver qué puede por el nivel de su puesto, los permisos especiales que le podés tildar y qué ve hoy en Gypi.</p>
      {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
      <label className="text-[12px] text-gypi-dim">Persona
        <select value={elegida} onChange={(e) => setElegida(e.target.value)} className="g-input text-[13px] w-full mt-1">
          <option value="">Elegí a alguien…</option>
          {datos.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.legajo != null ? ` · Legajo ${p.legajo}` : ""}</option>)}
        </select>
      </label>
      {persona && (
        <>
          <p className="m-0 text-[13px] text-gypi-text"><b>{textoRol(persona)}</b>{persona.nivel ? ` · Nivel ${persona.nivel.orden} · ${persona.nivel.nombre}` : " · sin puesto"}</p>
          {!persona.nivel ? (
            <p className="m-0 text-[13px] text-gypi-dim">No tiene puesto en su ficha: elegile uno en Equipo para ver el perfil de su nivel y los permisos que le corresponden.</p>
          ) : (
            <div>
              <div className="text-[12px] font-bold text-gypi-dim mb-1">Qué puede por su nivel</div>
              <ul className="m-0 p-0 list-none flex flex-col gap-1">
                {perfil.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="text-gypi-text">{x.texto}</span>
                    {x.porPermiso && !persona.acceso.titular ? (
                      <button type="button" role="switch" aria-checked={x.valor === "si"} aria-label={`${persona.nombre}: ${x.texto}`} disabled={guardando || datos.sin_266}
                        onClick={() => alternar(x.id)}
                        className={`shrink-0 min-h-[44px] px-2.5 rounded-lg border-none text-[12px] font-bold cursor-pointer ${x.valor === "si" ? "bg-gypi-green/15 text-gypi-green-ink" : "bg-gypi-surface text-gypi-dim"}`}>
                        {x.valor === "si" ? "✓ Con permiso" : "Dar permiso"}
                      </button>
                    ) : <span className={`shrink-0 text-[12px] font-bold ${TONO[x.valor] || "text-gypi-dim"}`}>{x.texto_valor}</span>}
                  </li>
                ))}
              </ul>
              {datos.sin_266 && <p className="m-0 mt-1.5 text-[12px] text-gypi-amber-ink">Para tildar permisos falta correr la migración 266 en Supabase.</p>}
              <p className="m-0 mt-1.5 text-[12px] text-gypi-dim">Los permisos quedan guardados. Lo que ve la persona todavía sale de su rol y de los módulos de arriba: el próximo cambio hace que Gypi aplique este perfil.</p>
            </div>
          )}
          {vista && (
            <div className="rounded-lg border border-gypi-border p-2.5">
              <div className="text-[13px] font-bold text-gypi-text mb-1">👁 Así ve Gypi {persona.apodo || persona.nombre} hoy</div>
              {vista.personal ? (
                <p className="m-0 text-[13px] text-gypi-dim">La app del personal, sin la barra de gestión.</p>
              ) : (
                <ul className="m-0 pl-4 text-[13px] text-gypi-text">
                  {vista.botones.map((b) => <li key={b.id}><b>{b.label}</b>: {b.pestanas.join(", ")}</li>)}
                  {vista.botones.length === 0 && <li>Ningún botón de gestión</li>}
                </ul>
              )}
              {vista.mas.length > 0 && <p className="m-0 mt-1 text-[13px] text-gypi-text"><b>Más</b>: {vista.mas.join(", ")}</p>}
              {vista.extras.length > 0 && <ul className="m-0 mt-1 pl-4 text-[13px] text-gypi-text">{vista.extras.map((x) => <li key={x}>{x}</li>)}</ul>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

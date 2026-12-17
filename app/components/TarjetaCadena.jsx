'use client';
// app/components/TarjetaCadena.jsx — Tarjeta "🔗 La cadena" del Inicio de
// gerencia (auditoría 17/12, N7): los 5 pasos del trabajo en un renglón
// (Presupuestos → OT abiertas → Materiales → Para entregar → A cobrar), un
// número por paso, un toque a su pantalla y en rojo lo que está trabado.
// En el celular el renglón se corre con el dedo; en la computadora entra
// entero. Reglas en app/lib/cadenaGerencia.js; datos de las OT los pasa el
// Inicio y el resto sale de /api/gerencia/cadena.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { pasosCadena, dondeSeFrena } from "../lib/cadenaGerencia";
import { hoyArg } from "../lib/dates";

export const esOficinaCadena = (u) => u?.rol === "gerencial" || u?.rol === "administrativo";

/** Un paso: el número grande, su línea y, si está trabado, el aviso en rojo. */
export function PasoCadena({ paso, ultimo = false, onIr }) {
  const rojo = Boolean(paso.rojo);
  return (
    <li className="flex items-stretch gap-1 shrink-0 w-[46%] sm:w-auto sm:flex-1 sm:min-w-0">
      <button type="button" onClick={() => onIr?.(paso.ir)} aria-label={`${paso.titulo}: ${paso.numero} ${paso.texto}${rojo ? `. ${paso.rojo}` : ""}`}
        className={`flex-1 min-w-0 min-h-[108px] flex flex-col items-start gap-0.5 px-3 py-2.5 rounded-xl border cursor-pointer text-left ${rojo ? "border-gypi-red/50 bg-gypi-red/10" : "border-gypi-border bg-gypi-surface"}`}>
        <span className="text-[12px] font-bold text-gypi-dim leading-tight"><span aria-hidden="true">{paso.icono}</span> {paso.titulo}</span>
        <span className={`font-heading text-[24px] font-extrabold leading-none mt-1 ${rojo ? "text-gypi-red-ink" : "text-gypi-text"}`}>{paso.numero}</span>
        <span className="text-[12px] text-gypi-dim leading-snug">{paso.texto}</span>
        {rojo && <span className="mt-auto pt-1 text-[12px] font-bold text-gypi-red-ink leading-snug">⚠ {paso.rojo}</span>}
      </button>
      {!ultimo && <span aria-hidden="true" className="self-center text-[16px] text-gypi-dim">›</span>}
    </li>
  );
}

export default function TarjetaCadena({ usuario, proyectos = null, avance = new Map(), enPlanta = null, goto, vuelta = 0 }) {
  const [datos, setDatos] = useState(null);
  const oficina = esOficinaCadena(usuario);

  useEffect(() => {
    if (!oficina) return undefined;
    let vivo = true;
    apiFetch("/api/gerencia/cadena")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { if (vivo) setDatos(j || {}); });
    return () => { vivo = false; };
  }, [oficina, vuelta]);

  const pasos = useMemo(() => pasosCadena({
    presupuestos: datos?.presupuestos || null,
    proyectos,
    avance,
    enPlanta,
    materiales: datos?.materiales || null,
    cobrar: datos?.cobrar || null,
    hoy: datos?.hoy || hoyArg(),
  }), [datos, proyectos, avance, enPlanta]);

  if (!oficina || pasos.length < 2) return null;
  const frena = dondeSeFrena(pasos);

  return (
    <section aria-label="La cadena del trabajo" className="card-hover g-card mb-4">
      <div className="flex justify-between items-center gap-2 mb-2">
        <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🔗 La cadena</h3>
        <span className={`text-[12px] font-bold ${frena ? "text-gypi-red-ink" : "text-gypi-green-ink"}`}>
          {frena ? `Se frena en ${frena.titulo}` : "✅ Todo fluye"}
        </span>
      </div>
      <ol className="m-0 p-0 list-none flex gap-1 overflow-x-auto pb-1">
        {pasos.map((p, i) => <PasoCadena key={p.id} paso={p} ultimo={i === pasos.length - 1} onIr={goto} />)}
      </ol>
    </section>
  );
}

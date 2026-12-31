'use client';
// app/components/InicioIndicadores.jsx — 📊 Indicadores de Producción en el
// Inicio de gerencia (K1, 28/12; /api/indicadores). Reemplaza los conteos
// (OT en curso, atrasadas, personas): cada número tiene meta, color,
// tendencia y lo que lo empuja. El Dueño cambia las metas acá mismo.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import IndicadorTarjeta from "./IndicadorTarjeta";
import EditorMetas from "./EditorMetas";

/** @param {{ goto?: Function, puedeMetas?: boolean, vuelta?: number, apagado?: boolean, children?: any }} props */
export default function InicioIndicadores({ goto, puedeMetas = false, vuelta = 0, apagado = false, children = null }) {
  const [d, setD] = useState(null);
  const [editando, setEditando] = useState(false);
  const cargar = useCallback(() => apiFetch("/api/indicadores").then((r) => (r.ok ? r.json() : null)).then((j) => setD(j?.ok ? j : { error: true })).catch(() => setD({ error: true })), []);
  useEffect(() => { if (!apagado) cargar(); }, [cargar, vuelta, apagado]);

  const sinDatos = apagado || d?.error || (d && !d.produccion?.length);
  if (!d || sinDatos) {
    return (
      <section aria-label="Producción" className="card-hover g-card mb-4">
        <h3 className="m-0 mb-2 font-heading text-[15px] font-bold text-gypi-text">🏭 Producción</h3>
        {!sinDatos && <p role="status" className="m-0 mb-2 text-[13px] text-gypi-dim">Calculando los indicadores…</p>}
        {children}
      </section>
    );
  }
  return (
    <section aria-label="Producción" className="card-hover g-card mb-4">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🏭 Producción · indicadores</h3>
        {puedeMetas && !editando && (
          <button type="button" onClick={() => setEditando(true)}
            className="bg-transparent border-none p-0 cursor-pointer text-[12px] font-bold text-gypi-dim underline font-body">Cambiar metas</button>
        )}
      </div>
      <p className="m-0 mb-2.5 text-[12px] text-gypi-dim">La línea muestra cómo viene cada uno. Tocá uno para ver qué lo empuja.</p>
      {editando ? (
        <EditorMetas metas={d.metas} ids={d.produccion.map((x) => x.id).filter((id) => id !== "margen")} onCerrar={() => setEditando(false)} onGuardado={async () => { setEditando(false); await cargar(); }} />
      ) : (
        <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-2">
          {d.produccion.map((ind) => <IndicadorTarjeta key={ind.id} ind={ind} goto={goto} />)}
        </ul>
      )}
      {children}
    </section>
  );
}

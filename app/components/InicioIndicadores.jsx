'use client';
// app/components/InicioIndicadores.jsx — 📊 Indicadores de Producción en el
// Inicio de gerencia (K1, 28/12; /api/indicadores). Reemplaza los conteos
// (OT en curso, atrasadas, personas): cada número tiene meta, color,
// tendencia y lo que lo empuja. El Dueño cambia las metas acá mismo.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { INDICADORES } from "../lib/indicadores";
import IndicadorTarjeta from "./IndicadorTarjeta";
import { useToast } from "./ui/Toast";

const corta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");

/** @param {{ goto?: Function, puedeMetas?: boolean, vuelta?: number, apagado?: boolean, children?: any }} props */
export default function InicioIndicadores({ goto, puedeMetas = false, vuelta = 0, apagado = false, children = null }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [editando, setEditando] = useState(null); // { [id]: { bien, atencion } }
  const [guardando, setGuardando] = useState(false);
  const cargar = useCallback(() => apiFetch("/api/indicadores").then((r) => (r.ok ? r.json() : null)).then((j) => setD(j?.ok ? j : { error: true })).catch(() => setD({ error: true })), []);
  useEffect(() => { if (!apagado) cargar(); }, [cargar, vuelta, apagado]);

  const guardar = async () => {
    setGuardando(true);
    try {
      const metas = Object.fromEntries(Object.entries(editando).map(([id, m]) => [id, { bien: Number(m.bien), atencion: Number(m.atencion) }]));
      const r = await apiFetch("/api/indicadores", { method: "POST", body: JSON.stringify({ metas }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || "No se pudieron guardar las metas");
      toast.success("Metas guardadas");
      setEditando(null);
      await cargar();
    } catch (e) { toast.error(e.message); }
    setGuardando(false);
  };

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
  const semana = d.produccion[0].semana;
  return (
    <section aria-label="Producción" className="card-hover g-card mb-4">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🏭 Producción · indicadores</h3>
        {puedeMetas && !editando && (
          <button type="button" onClick={() => setEditando(Object.fromEntries(Object.entries(d.metas).map(([id, m]) => [id, { bien: m.bien, atencion: m.atencion }])))}
            className="bg-transparent border-none p-0 cursor-pointer text-[12px] font-bold text-gypi-dim underline font-body">Cambiar metas</button>
        )}
      </div>
      <p className="m-0 mb-2.5 text-[12px] text-gypi-dim">Semana del {corta(semana.desde)} al {corta(semana.hasta)} · la línea muestra las últimas semanas. Tocá uno para ver qué lo empuja.</p>
      {editando ? (
        <div className="flex flex-col gap-2">
          {Object.keys(editando).map((id) => (
            <fieldset key={id} className="m-0 p-2 rounded-lg border border-gypi-border">
              <legend className="text-[12px] font-bold text-gypi-text px-1">{INDICADORES[id].titulo}</legend>
              <div className="flex gap-2">
                {[["bien", "Verde desde (%)"], ["atencion", "Amarillo desde (%)"]].map(([campo, texto]) => (
                  <label key={campo} className="flex-1 text-[12px] text-gypi-dim">{texto}
                    <input type="number" min="0" max="100" value={editando[id][campo]} onChange={(e) => setEditando((x) => ({ ...x, [id]: { ...x[id], [campo]: e.target.value } }))} className="g-input text-[13px] w-full" />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditando(null)} className="g-btn g-btn-secondary flex-1">Cancelar</button>
            <button type="button" onClick={guardar} disabled={guardando} className="g-btn g-btn-primary flex-1">{guardando ? "Guardando…" : "Guardar metas"}</button>
          </div>
        </div>
      ) : (
        <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-2">
          {d.produccion.map((ind) => <IndicadorTarjeta key={ind.id} ind={ind} goto={goto} />)}
        </ul>
      )}
      {children}
    </section>
  );
}

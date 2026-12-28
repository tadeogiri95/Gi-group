'use client';
// app/components/EditorMetas.jsx — "Cambiar metas" de los indicadores del
// Inicio (K1, 28/12; K4 lo comparte con Finanzas). Solo el Dueño. Guarda en
// /api/indicadores solo las metas de su sección.
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { INDICADORES, topeMeta } from "../lib/indicadores";
import { useToast } from "./ui/Toast";

/** @param {{ metas: object, ids: string[], onCerrar: Function, onGuardado: Function }} props */
export default function EditorMetas({ metas, ids, onCerrar, onGuardado }) {
  const toast = useToast();
  const [editando, setEditando] = useState(() => Object.fromEntries(ids.map((id) => [id, { bien: metas[id].bien, atencion: metas[id].atencion }])));
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    try {
      const nuevas = Object.fromEntries(Object.entries(editando).map(([id, m]) => [id, { bien: Number(m.bien), atencion: Number(m.atencion) }]));
      const r = await apiFetch("/api/indicadores", { method: "POST", body: JSON.stringify({ metas: nuevas }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || "No se pudieron guardar las metas");
      toast.success("Metas guardadas");
      await onGuardado?.(j.metas);
    } catch (e) { toast.error(e.message); }
    setGuardando(false);
  };
  return (
    <div className="flex flex-col gap-2">
      {ids.map((id) => (
        <fieldset key={id} className="m-0 p-2 rounded-lg border border-gypi-border">
          <legend className="text-[12px] font-bold text-gypi-text px-1">{INDICADORES[id].titulo}</legend>
          <div className="flex gap-2">
            {[["bien", "Verde"], ["atencion", "Amarillo"]].map(([c, t]) => [c, `${t} ${metas[id]?.menor ? "hasta" : "desde"} (${INDICADORES[id].unidad === "días" ? "días" : "%"})`]).map(([campo, texto]) => (
              <label key={campo} className="flex-1 text-[12px] text-gypi-dim">{texto}
                <input type="number" min="0" max={topeMeta(metas[id])} step={INDICADORES[id].unidad === "días" ? "1" : "0.1"} value={editando[id][campo]} onChange={(e) => setEditando((x) => ({ ...x, [id]: { ...x[id], [campo]: e.target.value } }))} className="g-input text-[13px] w-full" />
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex gap-2">
        <button type="button" onClick={onCerrar} className="g-btn g-btn-secondary flex-1">Cancelar</button>
        <button type="button" onClick={guardar} disabled={guardando} className="g-btn g-btn-primary flex-1">{guardando ? "Guardando…" : "Guardar metas"}</button>
      </div>
    </div>
  );
}

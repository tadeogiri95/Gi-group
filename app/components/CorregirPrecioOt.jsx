'use client';
// app/components/CorregirPrecioOt.jsx — Corregir el PRECIO de una OT en Gypi
// sin que la sincronización del Plan de trabajo lo pise (Tadeo, 06/12;
// migración 229, /api/proyectos/precio). Muestra lo que dice la planilla y
// "Volver a la planilla".
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { fmtPesos } from "../lib/costo";
import { Modal } from "./ui";
import BotonHistorial from "./BotonHistorial";

export default function CorregirPrecioOt({ ot, onCerrar, onHecho }) {
  const [datos, setDatos] = useState(null);
  const [texto, setTexto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let vivo = true;
    apiFetch(`/api/proyectos/precio?ot=${encodeURIComponent(ot)}`)
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo leer el precio"); return d; })
      .then((d) => { if (!vivo) return; setDatos(d); setTexto(d.precio != null ? String(d.precio) : ""); })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [ot]);

  const enviar = async (body) => {
    setGuardando(true); setError("");
    try {
      const r = await apiFetch("/api/proyectos/precio", { method: "POST", body: JSON.stringify({ ot, ...body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      onHecho?.(d);
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };
  // "1.500.000,50" (con coma) o "1500000.5" (sin coma)
  const limpio = texto.includes(",") ? texto.trim().replace(/\./g, "").replace(",", ".") : texto.trim();
  const valido = limpio === "" || (Number.isFinite(Number(limpio)) && Number(limpio) >= 0);

  return (
    <Modal open onClose={onCerrar} title={`Precio de la OT ${ot}`}>
      <div className="flex flex-col gap-3">
        <div className="text-[13px] text-gypi-dim">El precio sin IVA. Lo que pongas acá queda en Gypi: la planilla no lo pisa, salvo que después cambies el PRECIO de esta OT en la planilla.</div>
        <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Precio (sin IVA)
          <input value={texto} onChange={(e) => setTexto(e.target.value)} inputMode="decimal" className="g-input" placeholder="Ej: 1500000" disabled={!datos} />
        </label>
        {datos?.corregido && (
          <div className="text-xs text-gypi-cyan flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>✏ Corregido en Gypi</span>
            <span className="text-gypi-dim">La planilla dice: {datos.planilla != null ? fmtPesos(datos.planilla) : "(vacío)"}</span>
            <button type="button" onClick={() => enviar({ volver: true })} disabled={guardando} className="bg-transparent border-none p-0 text-xs font-bold text-gypi-cyan underline cursor-pointer min-h-[44px]">Volver a la planilla</button>
          </div>
        )}
        {error && <div role="alert" className="text-sm text-gypi-red">{error}</div>}
        <button type="button" onClick={() => enviar({ precio: limpio === "" ? null : Number(limpio) })} disabled={!datos || !valido || guardando} className="g-btn g-btn-primary min-h-[48px]">
          {guardando ? "Guardando..." : "Guardar precio"}
        </button>
        {/* K1 (07/12): el mismo 🕓 Historial de todos los documentos */}
        <BotonHistorial doc="precio_ot" id={ot} etiquetas={{ precio: "Precio" }} />
      </div>
    </Modal>
  );
}

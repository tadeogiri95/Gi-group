'use client';
// app/components/CorregirArticulo.jsx — Corregir los datos de un artículo que
// vienen de la planilla MRP (nombre, familia, tipo, unidad, marca, color) sin
// que la sincronización los pise (Tadeo, 06/12; migración 229,
// /api/stock/articulos/corregir). Debajo de cada dato corregido: lo que dice
// la planilla y "Volver a la planilla".
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { CAMPOS_ARTICULO_CORREGIBLES, NOMBRE_CAMPO, textoDatoOt } from "../lib/otCorregida";

/** "Corregido en Gypi · La planilla dice X · Volver a la planilla". */
export function MarcaCorregida({ campo, correccion, onVolver, disabled = false }) {
  return (
    <div className="mt-1 text-xs text-gypi-cyan flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>✏ Corregido en Gypi</span>
      <span className="text-gypi-dim">La planilla dice: {textoDatoOt(campo, correccion?.planilla)}</span>
      {onVolver && (
        <button type="button" onClick={onVolver} disabled={disabled} className="bg-transparent border-none p-0 text-xs font-bold text-gypi-cyan underline cursor-pointer min-h-[44px]">
          Volver a la planilla
        </button>
      )}
    </div>
  );
}

async function enviar(body) {
  const r = await apiFetch("/api/stock/articulos/corregir", { method: "POST", body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/**
 * Editor de los datos del artículo.
 * @param {{ articulo: object, onGuardado: (a: object, aviso?: string) => void, onCancelar: () => void }} props
 */
export default function CorregirArticulo({ articulo, onGuardado, onCancelar }) {
  const [f, setF] = useState(() => Object.fromEntries(CAMPOS_ARTICULO_CORREGIBLES.map((c) => [c, articulo[c] ?? ""])));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const corr = articulo.correcciones_app || {};
  const correr = async (body) => {
    setGuardando(true); setError("");
    try {
      const d = await enviar({ sku: articulo.sku, ...body });
      onGuardado(d.articulo, d.aviso);
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };
  const cambios = Object.fromEntries(CAMPOS_ARTICULO_CORREGIBLES.filter((c) => String(f[c] ?? "").trim() !== String(articulo[c] ?? "").trim()).map((c) => [c, f[c]]));
  return (
    <div className="g-card !p-3.5 mb-3 flex flex-col gap-2.5">
      <div className="text-[13px] text-gypi-dim">Lo que corrijas acá queda en Gypi: la planilla MRP no lo pisa, salvo que después cambies ese mismo dato en la planilla.</div>
      {CAMPOS_ARTICULO_CORREGIBLES.map((c) => (
        <div key={c}>
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">{NOMBRE_CAMPO[c]}
            <input value={f[c] ?? ""} onChange={(e) => setF((x) => ({ ...x, [c]: e.target.value }))} className="g-input" />
          </label>
          {corr[c] && <MarcaCorregida campo={c} correccion={corr[c]} disabled={guardando} onVolver={() => correr({ volver: c })} />}
        </div>
      ))}
      {error && <div role="alert" className="text-sm text-gypi-red">{error}</div>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancelar} className="g-btn flex-1 min-h-[44px]">Cancelar</button>
        <button type="button" onClick={() => correr({ cambios })} disabled={guardando || !Object.keys(cambios).length || !String(f.nombre || "").trim()} className="g-btn g-btn-primary flex-1 min-h-[44px]">
          {guardando ? "Guardando..." : "Guardar cambios"}
        </button>
      </div>
    </div>
  );
}

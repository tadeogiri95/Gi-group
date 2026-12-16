'use client';
// app/components/UnidadCompraArticulo.jsx — 📏 Unidad de compra del artículo
// (plan de control de inventario del 15/12, parte 8; migración 244). En la
// ficha del artículo, para la oficina: "1 tira = 6 MT", "1 caja = 50 PZ". Con
// eso el ingreso se carga como se compra y entra al stock en la unidad en que
// se consume.
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { useUnidadesCompra } from "../hooks/useUnidadesCompra";
import { equivalenciaDelNombre, textoEquivalencia, validarEquivalencia } from "../lib/unidadesCompra";

const numTexto = (n) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

/**
 * @param {{ articulo: { sku: string, nombre?: string, unidad?: string|null } }} props
 */
export default function UnidadCompraArticulo({ articulo }) {
  const { guardadas, equivalencia, recargar } = useUnidadesCompra();
  const [abierto, setAbierto] = useState(false);
  const [unidad, setUnidad] = useState("");
  const [factor, setFactor] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const base = articulo?.unidad || "unidades";
  const eq = equivalencia(articulo);
  const guardada = guardadas.has(articulo?.sku);
  const delNombre = equivalenciaDelNombre(articulo);

  const abrir = () => {
    setUnidad(eq?.unidad || "");
    setFactor(eq ? numTexto(eq.factor) : "");
    setError(null);
    setAbierto(true);
  };

  const enviar = async (cuerpo) => {
    setEnviando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/stock/unidades", { method: "POST", body: JSON.stringify({ sku: articulo.sku, ...cuerpo }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo guardar");
      await recargar();
      setAbierto(false);
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const guardar = () => {
    const v = validarEquivalencia({ unidad, factor }, articulo?.unidad);
    if (v.error) { setError(v.error); return; }
    enviar({ accion: "guardar", unidad: v.unidad, factor: v.factor });
  };

  const textoActual = eq
    ? `📏 Se compra por ${eq.unidad}: ${textoEquivalencia(eq, base)}${eq.origen === "nombre" ? " (lo dice el nombre)" : ""}`
    : `📏 Se compra en ${base}`;

  if (!abierto) {
    return (
      <div className="flex items-center gap-2 mb-3 text-[13px]">
        <span className="flex-1 min-w-0">{textoActual}</span>
        <button type="button" onClick={abrir} className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer shrink-0">Cambiar</button>
      </div>
    );
  }
  return (
    <div className="p-2 mb-3 rounded-[10px] border border-gypi-border" role="group" aria-label={`Unidad de compra de ${articulo?.nombre || articulo?.sku}`}>
      <div className="text-[12px] text-gypi-dim mb-2">Cómo viene lo que se compra. Al cargar un ingreso, Gypi lo pasa a {base}.</div>
      <div className="flex gap-2">
        <div className="flex-1 min-w-0">
          <label className="g-label" htmlFor={`uc-${articulo.sku}-unidad`}>Se compra por</label>
          <input id={`uc-${articulo.sku}-unidad`} className="g-input" maxLength={20} value={unidad} onChange={(e) => setUnidad(e.target.value)} placeholder="Ej: tira, caja, rollo" />
        </div>
        <div className="flex-1 min-w-0">
          <label className="g-label" htmlFor={`uc-${articulo.sku}-factor`}>¿Cuántas {base} trae cada una?</label>
          <input id={`uc-${articulo.sku}-factor`} className="g-input" inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} placeholder="Ej: 6" />
        </div>
      </div>
      {error && <div role="alert" className="text-[12px] text-gypi-red mt-1">{error}</div>}
      <div className="flex flex-wrap gap-2 mt-2">
        <button type="button" onClick={guardar} disabled={enviando} className="g-btn g-btn-primary flex-1">Guardar</button>
        {eq && (
          <button type="button" disabled={enviando} onClick={() => enviar({ accion: "guardar", unidad: base.slice(0, 20), factor: 1 })} className="g-btn g-btn-secondary flex-1">Se compra en {base}</button>
        )}
        {guardada && delNombre && (
          <button type="button" disabled={enviando} onClick={() => enviar({ accion: "sacar" })} className="g-btn g-btn-secondary flex-1">Usar la del nombre</button>
        )}
        <button type="button" onClick={() => setAbierto(false)} className="g-btn g-btn-secondary">Cancelar</button>
      </div>
    </div>
  );
}

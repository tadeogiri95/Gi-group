'use client';
// app/components/VariacionesStock.jsx — 📈 Variaciones del stock (plan de
// control de inventario del 15/12, parte 4). Entre dos días: cuánto valía el
// stock al inicio y al final, cuánto entró, salió y se ajustó, y lo que cambió
// sin pasar por Gypi ("sin explicar"). Cada artículo abre su 📜 historial.
// Va adentro de Materiales → Inventario valorizado. Datos de
// GET /api/stock/variaciones; reglas en app/lib/variacionesStock.js.
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { apiFetch } from "../lib/supabase";
import { Chip, Stat } from "./ui";
import { fmtPesos } from "../lib/costo";
import { cantidadTexto } from "../lib/stock";
import { hoyAr } from "../lib/finanzasOperaciones";
import { filtrarVariaciones, inicioDeMes, variacionesXlsx } from "../lib/variacionesStock";

const HistorialArticulo = dynamic(() => import("./HistorialArticulo"), { ssr: false });

const MOSTRAR = 200;
const dma = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : "");
const conSigno = (n) => (n ? `${n > 0 ? "+" : ""}${cantidadTexto(n)}` : "0");

/** De dónde salen el inicio y el final, dicho simple. */
export function textoOrigenVariaciones(inf) {
  if (!inf) return "";
  const ini = inf.inicio_desde === "foto" ? "la foto de la noche anterior" : "el stock de hoy deshaciendo lo cargado después";
  const fin = inf.final_desde === "hoy" ? "el stock de hoy" : inf.final_desde === "foto" ? "la foto de esa noche" : "el stock de hoy deshaciendo lo cargado después";
  return `Al inicio: ${ini}. Al final: ${fin}. "Sin explicar" es lo que cambió sin pasar por Gypi: cargado a mano en la planilla o que no se cargó.`;
}

export default function VariacionesStock({ empresa = null }) {
  const hoy = hoyAr();
  const [desde, setDesde] = useState(() => inicioDeMes(hoy));
  const [hasta, setHasta] = useState(hoy);
  const [inf, setInf] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [texto, setTexto] = useState("");
  const [soloSinExplicar, setSoloSinExplicar] = useState(false);
  const [historial, setHistorial] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/stock/variaciones?desde=${desde}&hasta=${hasta}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo armar el informe");
      setInf(d);
    } catch (e) {
      setError(e.message);
    }
    setCargando(false);
  }, [desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);

  const filtradas = useMemo(() => filtrarVariaciones(inf?.filas || [], { texto, soloSinExplicar }), [inf, texto, soloSinExplicar]);

  const bajarExcel = () => {
    if (!inf) return;
    const blob = new Blob([variacionesXlsx(inf, { empresa: empresa?.nombre_corto || empresa?.nombre || "" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `variaciones-stock-${inf.desde}-a-${inf.hasta}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const t = inf?.totales;
  return (
    <div className="text-gypi-text">
      <div className="flex flex-wrap items-end gap-2 mb-3">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-dim">Desde
          <input type="date" className="g-input" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Variaciones desde" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-dim">Hasta
          <input type="date" className="g-input" value={hasta} max={hoy} onChange={(e) => e.target.value && setHasta(e.target.value)} aria-label="Variaciones hasta" />
        </label>
        <div className="flex-1" />
        <button onClick={bajarExcel} disabled={!inf?.filas?.length} className="g-btn g-btn-secondary">⬇ Bajar a Excel</button>
      </div>

      {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
      {cargando && !inf && <div role="status" className="text-[14px] text-gypi-dim">Calculando las variaciones…</div>}

      {inf && t && (
        <>
          <div className="grid grid-cols-2 gap-2 mb-2" aria-busy={cargando}>
            <Stat value={fmtPesos(t.valor_inicial)} label={`Valía al empezar el ${dma(inf.desde)}`} />
            <Stat value={fmtPesos(t.valor_final)} label={inf.hasta === inf.hoy ? "Vale hoy" : `Valía al ${dma(inf.hasta)}`} />
            <Stat value={fmtPesos(t.entradas)} label="📥 Entró (ingresos y devoluciones)" />
            <Stat value={fmtPesos(t.salidas)} label="📤 Salió (consumos)" />
            <Stat value={fmtPesos(t.ajustes)} label="⚖️ Ajustes y conteos" />
            <Stat value={fmtPesos(t.sin_explicar)} label={`⚠ Sin explicar (${inf.con_sin_explicar} artículos)`} />
          </div>
          <p className="m-0 mb-2 text-[12px] text-gypi-dim">{textoOrigenVariaciones(inf)} Precio: la última compra sin IVA hasta el {dma(inf.hasta)}.</p>
          {inf.sin_fotos && <p className="m-0 mb-2 text-[12px] text-gypi-amber-ink">Para que los días pasados sean exactos falta correr la migración 196 (foto diaria del stock).</p>}
          {inf.sin_precio > 0 && <p className="m-0 mb-2 text-[13px] text-gypi-amber-ink">⚠ {inf.sin_precio} {inf.sin_precio === 1 ? "artículo sin precio no suma" : "artículos sin precio no suman"} en pesos.</p>}

          <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar artículo"
            placeholder="Buscar por nombre o código" className="g-input w-full mb-2" />
          <div className="flex gap-1.5 flex-wrap mb-2" role="group" aria-label="Filtros">
            <Chip active={!soloSinExplicar} onClick={() => setSoloSinExplicar(false)}>Todos ({inf.filas.length})</Chip>
            <Chip active={soloSinExplicar} onClick={() => setSoloSinExplicar(true)}>⚠ Sin explicar ({inf.con_sin_explicar})</Chip>
          </div>
          <div className="text-[13px] text-gypi-dim mb-2" role="status">
            {filtradas.length} {filtradas.length === 1 ? "artículo se movió" : "artículos se movieron"}. Tocá uno para ver su historial.
            {filtradas.length > MOSTRAR ? ` Se muestran los primeros ${MOSTRAR}: buscá para ver otros (el Excel tiene todos).` : ""}
          </div>

          <div className="lista-ancha overflow-x-auto rounded-[10px] border border-gypi-border bg-gypi-surface">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="text-left text-gypi-dim">
                  <th scope="col" className="p-2 font-semibold">Artículo</th>
                  <th scope="col" className="p-2 font-semibold text-right">Al inicio</th>
                  <th scope="col" className="p-2 font-semibold text-right">Entró</th>
                  <th scope="col" className="p-2 font-semibold text-right">Salió</th>
                  <th scope="col" className="p-2 font-semibold text-right">Ajustes</th>
                  <th scope="col" className="p-2 font-semibold text-right">Al final</th>
                  <th scope="col" className="p-2 font-semibold text-right">Sin explicar</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.slice(0, MOSTRAR).map((f) => (
                  <tr key={f.sku} className="border-t border-gypi-border align-top">
                    <td className="p-2 min-w-[160px]">
                      <button onClick={() => setHistorial(f)} className="bg-transparent border-none p-0 text-left cursor-pointer font-body text-gypi-text min-h-[44px]"
                        aria-label={`Historial de ${f.nombre || f.sku}`}>
                        <div className="font-semibold underline decoration-dotted">{f.nombre || f.sku}</div>
                        <div className="text-[12px] text-gypi-dim">{f.sku}{f.unidad ? ` · ${f.unidad}` : ""}</div>
                      </button>
                    </td>
                    <td className="p-2 text-right whitespace-nowrap tabular-nums">{cantidadTexto(f.inicial)}</td>
                    <td className="p-2 text-right whitespace-nowrap tabular-nums text-gypi-green">{f.entradas ? `+${cantidadTexto(f.entradas)}` : "—"}</td>
                    <td className="p-2 text-right whitespace-nowrap tabular-nums text-gypi-red">{f.salidas ? `−${cantidadTexto(f.salidas)}` : "—"}</td>
                    <td className="p-2 text-right whitespace-nowrap tabular-nums">{f.ajustes ? conSigno(f.ajustes) : "—"}</td>
                    <td className={`p-2 text-right whitespace-nowrap tabular-nums font-semibold ${f.final < 0 ? "text-gypi-red" : ""}`}>{cantidadTexto(f.final)}</td>
                    <td className={`p-2 text-right whitespace-nowrap tabular-nums ${f.sin_explicar ? "font-bold text-gypi-amber-ink" : "text-gypi-dim"}`}>
                      {f.sin_explicar ? conSigno(f.sin_explicar) : "✓"}
                      {f.valor_sin_explicar ? <div className="text-[12px] font-normal">{fmtPesos(f.valor_sin_explicar)}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {historial && <HistorialArticulo sku={historial.sku} nombre={historial.nombre} desde={inf?.desde} hasta={inf?.hasta} onClose={() => setHistorial(null)} />}
    </div>
  );
}

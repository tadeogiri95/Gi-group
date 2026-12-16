'use client';
// app/components/HistorialArticulo.jsx — 📜 Historial de un artículo (kardex,
// plan de control de inventario del 15/12, parte 4): lo que había al inicio,
// cada movimiento cargado en Gypi con quién, cuándo y la OT, el saldo que va
// quedando, y la diferencia con lo que dice la planilla al final. Datos de
// GET /api/stock/variaciones?sku=…; reglas en app/lib/variacionesStock.js.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import Modal from "./ui/Modal";
import { cantidadTexto } from "../lib/stock";
import { hoyAr } from "../lib/finanzasOperaciones";
import { diaAnterior, textoSinExplicar } from "../lib/variacionesStock";

const dma = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const conSigno = (n) => `${n > 0 ? "+" : ""}${cantidadTexto(n)}`;

/** 90 días para atrás por defecto. */
function hace90(hoy) {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 90);
  return d.toISOString().slice(0, 10);
}

export default function HistorialArticulo({ sku, nombre = "", desde: desdeInicial = null, hasta: hastaInicial = null, onClose }) {
  const hoy = hoyAr();
  const [desde, setDesde] = useState(desdeInicial || hace90(hoy));
  const [hasta, setHasta] = useState(hastaInicial || hoy);
  const [k, setK] = useState(null);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await apiFetch(`/api/stock/variaciones?sku=${encodeURIComponent(sku)}&desde=${desde}&hasta=${hasta}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo leer el historial");
      setK(d);
    } catch (e) {
      setError(e.message);
    }
  }, [sku, desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);

  const u = k?.articulo?.unidad ? ` ${k.articulo.unidad}` : "";
  const titulo = k?.articulo?.nombre || nombre || sku;

  return (
    <Modal open onClose={onClose} title={`📜 Historial · ${titulo}`} grande>
      <div className="text-gypi-text">
        <div className="text-[12px] text-gypi-dim mb-2">{sku}</div>
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-dim">Desde
            <input type="date" className="g-input" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Historial desde" />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-gypi-dim">Hasta
            <input type="date" className="g-input" value={hasta} max={hoy} onChange={(e) => e.target.value && setHasta(e.target.value)} aria-label="Historial hasta" />
          </label>
        </div>
        {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
        {!k && !error && <div role="status" className="text-[14px] text-gypi-dim">Buscando el historial…</div>}
        {k && (
          <>
            <ol aria-label="Movimientos del artículo" className="list-none p-0 m-0 flex flex-col">
              <li className="flex items-center gap-2 py-2 border-b border-gypi-border text-[13px]">
                <span className="flex-1 font-semibold">Al empezar el {dma(k.desde)}</span>
                <span className="font-bold tabular-nums">{cantidadTexto(k.inicial)}{u}</span>
              </li>
              {k.lineas.map((l) => (
                <li key={l.id} className="flex items-start gap-2 py-2 border-b border-gypi-border text-[13px]">
                  <span aria-hidden="true">{l.icono}</span>
                  <div className="flex-1 min-w-0">
                    <div><b>{l.nombre}</b> · {dma(l.fecha)}{l.quien ? ` · ${l.quien}` : ""}</div>
                    <div className="text-[12px] text-gypi-dim">
                      {[l.ot ? `OT ${l.ot}` : null, l.proveedor, l.notas, `GY-${l.id}`].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="text-right whitespace-nowrap tabular-nums">
                    <div className={`font-bold ${l.cantidad < 0 ? "text-gypi-red" : "text-gypi-green"}`}>{conSigno(l.cantidad)}</div>
                    <div className="text-[12px] text-gypi-dim">queda {cantidadTexto(l.saldo)}</div>
                  </div>
                </li>
              ))}
              {!k.lineas.length && <li className="py-2 text-[13px] text-gypi-dim">No se cargó ningún movimiento en Gypi en este período.</li>}
              <li className="flex items-center gap-2 py-2 text-[13px]">
                <span className="flex-1 font-semibold">{k.hasta === k.hoy ? "Hoy hay" : `Al terminar el ${dma(k.hasta)} había`}</span>
                <span className={`font-bold tabular-nums ${k.final < 0 ? "text-gypi-red" : ""}`}>{cantidadTexto(k.final)}{u}</span>
              </li>
            </ol>
            <div role="status" className={`mt-2 p-3 rounded-xl text-[13px] ${k.sin_explicar ? "bg-gypi-amber/10 text-gypi-amber-ink" : "bg-gypi-green/10 text-gypi-green"}`}>
              {k.sin_explicar ? "⚠ " : "✅ "}{textoSinExplicar(k.sin_explicar, k.articulo?.unidad)}
            </div>
            {k.fotos?.length > 1 && (
              <details className="mt-3 text-[13px]">
                <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">Lo que decía la planilla cada noche que cambió</summary>
                <ul className="list-none p-0 m-0">
                  {k.fotos.map((f) => (
                    <li key={f.fecha} className="flex gap-2 py-1">
                      <span className="flex-1">{dma(f.fecha)}{f.fecha === diaAnterior(k.desde) ? " (antes de empezar)" : ""}</span>
                      <span className="tabular-nums">{cantidadTexto(f.stock)}{u}</span>
                      <span className="w-[70px] text-right tabular-nums text-gypi-dim">{f.cambio === null ? "" : conSigno(f.cambio)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

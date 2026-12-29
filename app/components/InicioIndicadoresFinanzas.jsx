'use client';
// app/components/InicioIndicadoresFinanzas.jsx — 💰 Indicadores de Finanzas
// en el Inicio de gerencia (K4, 28/12; reglas en app/lib/indicadoresFinanzas.js).
// Solo el Dueño con Finanzas. Lee el Estado de Resultados de los últimos
// meses, el presupuesto de esos meses (si está cargado) y las metas. K5 suma
// los días de caja, cobro, pago y stock (indicadoresCaja.js).
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { indicadoresFinanzas, mesesFinanzas } from "../lib/indicadoresFinanzas";
import { cortesDe, indicadoresCaja } from "../lib/indicadoresCaja";
import IndicadorTarjeta from "./IndicadorTarjeta";
import EditorMetas from "./EditorMetas";

const leerJson = (url) => apiFetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/** @param {{ goto?: Function, vuelta?: number }} props */
export default function InicioIndicadoresFinanzas({ goto, vuelta = 0 }) {
  const [d, setD] = useState(null); // { metas, tarjetas } | { error }
  const [editando, setEditando] = useState(false);
  const cargar = useCallback(async () => {
    const hoy = hoyArg();
    const meses = mesesFinanzas(hoy);
    const rango = `desde=${meses[0]}&hasta=${meses[meses.length - 1]}`;
    const mes = hoy.slice(0, 7);
    const cortes = cortesDe(meses, hoy).join(",");
    const [res, ppto, m, pat, flujo, cc, inv] = await Promise.all([
      leerJson(`/api/finanzas/resultados?${rango}`), leerJson(`/api/finanzas/presupuesto?${rango}`), leerJson("/api/indicadores?solo=metas"),
      // K5: saldos a cada fin de mes y a hoy; el flujo previsto, para la primera semana en rojo
      leerJson(`/api/finanzas/patrimonio?cortes=${cortes}`), leerJson(`/api/finanzas/flujo?desde=${mes}&hasta=${mes}`),
      // 29/12: los días de cobro salen de las cuentas corrientes por OT (lo entregado menos lo cobrado)
      leerJson("/api/finanzas/ot-clientes"),
      // 29/12: los días de stock, con el inventario valorizado de Materiales a cada fecha
      leerJson(`/api/stock/inventario?cortes=${cortes}`),
    ]);
    if (!res?.meses?.length) { setD({ error: true }); return; }
    const metas = m?.metas;
    setD({ metas, tarjetas: [
      ...indicadoresFinanzas({ res, renglones: ppto?.renglones || [], metas, hoy }),
      ...indicadoresCaja({ res, cortes: pat?.cortes || [], compras: pat?.compras_por_mes || {}, clientes: cc?.clientes || null, inventario: inv?.cortes || [], previsto: flujo?.previsto || null, metas, hoy }),
    ] });
  }, []);
  useEffect(() => { cargar(); }, [cargar, vuelta]);

  if (!d) return <section aria-label="Finanzas · indicadores" className="card-hover g-card mb-4"><p role="status" className="m-0 text-[13px] text-gypi-dim">Calculando los indicadores de Finanzas…</p></section>;
  if (d.error || !d.tarjetas.length) return null;
  return (
    <section aria-label="Finanzas · indicadores" className="card-hover g-card mb-4">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">💰 Finanzas · indicadores</h3>
        {d.metas && !editando && (
          <button type="button" onClick={() => setEditando(true)} className="bg-transparent border-none p-0 cursor-pointer text-[12px] font-bold text-gypi-dim underline font-body">Cambiar metas</button>
        )}
      </div>
      <p className="m-0 mb-2.5 text-[12px] text-gypi-dim">Salen del Estado de Resultados. Tocá uno para ver qué lo empuja.</p>
      {editando ? (
        <EditorMetas metas={d.metas} ids={d.tarjetas.map((x) => x.id)} onCerrar={() => setEditando(false)} onGuardado={async () => { setEditando(false); await cargar(); }} />
      ) : (
        <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-2">
          {d.tarjetas.map((ind) => <IndicadorTarjeta key={ind.id} ind={ind} goto={goto} />)}
        </ul>
      )}
    </section>
  );
}

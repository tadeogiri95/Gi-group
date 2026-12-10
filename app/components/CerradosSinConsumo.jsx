'use client';
// app/components/CerradosSinConsumo.jsx — Materiales → 🔌 Cerrado sin consumo
// (fusible de etapas superadas, pedido de Tadeo, 03/12). Cuando una OT pasó
// por completo Corte (o Canto), Gypi deja de pedir sus placas y fondos (o
// cantos), aunque nadie los haya retirado. Acá la oficina ve lo que quedó sin
// retirar: el material se usó y el stock del depósito quedó más alto que lo
// real. Tilda lo que quiere y aprieta "Consumir": queda como retiro de cada
// OT, baja el stock y llega al MRP. Reglas en app/lib/fusibleEtapas.js.
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { NOMBRE_ETAPA_FUSIBLE } from "../lib/fusibleEtapas";

const num = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });
const clave = (c) => `${c.ot}|${c.sku}`;
const MAX_POR_VEZ = 200;

export default function CerradosSinConsumo() {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [tildados, setTildados] = useState(() => new Set());
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await apiFetch("/api/stock/cerrados");
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo leer lo cerrado por etapa");
      setLista((d.cerrados || []).filter((c) => c.sinConsumo > 0));
      setTildados(new Set());
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const porOt = useMemo(() => {
    const m = new Map();
    for (const c of lista || []) {
      if (!m.has(c.ot)) m.set(c.ot, []);
      m.get(c.ot).push(c);
    }
    return [...m.entries()];
  }, [lista]);

  const alternar = (k) => setTildados((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const alternarOt = (filas) => setTildados((s) => {
    const n = new Set(s);
    const todas = filas.every((c) => n.has(clave(c)));
    for (const c of filas) { if (todas) n.delete(clave(c)); else n.add(clave(c)); }
    return n;
  });

  const consumir = async () => {
    const renglones = (lista || []).filter((c) => tildados.has(clave(c))).slice(0, MAX_POR_VEZ)
      .map((c) => ({ sku: c.sku, ot: c.ot, cantidad: c.sinConsumo }));
    if (!renglones.length) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await apiFetch("/api/stock/movimientos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "registrar_varios", tipo: "consumo", renglones, notas: "Cerrado por etapa: la OT ya pasó la etapa y no se había retirado" }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo cargar el consumo");
      setAviso(`Listo: ${renglones.length === 1 ? "1 renglón consumido" : `${renglones.length} renglones consumidos`}. Bajó el stock y llega al MRP en la próxima vuelta del script.`);
      await cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-28 text-gypi-text">
      <p className="m-0 mb-3 text-[13px] text-gypi-dim">
        OT que ya pasaron por completo Corte o Canto (por escaneo, checkeo manual o proceso terminado). Gypi y el MRP ya no piden
        ese material, pero nadie lo retiró: el stock quedó más alto que lo real. Tildá lo que se usó y apretá Consumir.
        Si hay placas por asignar, asignalas primero en 🪚 Placas por asignar.
      </p>
      {aviso && <div role="status" className="p-3 mb-3 rounded-[10px] bg-gypi-green/10 text-gypi-green text-[14px]">{aviso}</div>}
      {error && <div role="alert" className="p-3 mb-3 rounded-[10px] bg-gypi-red/10 text-gypi-red text-[14px]">{error}</div>}
      {!lista && !error && <div className="text-[14px] text-gypi-dim">Buscando…</div>}
      {lista && !lista.length && <div className="text-[14px] text-gypi-dim">No hay material cerrado por etapa sin consumo.</div>}
      {porOt.map(([ot, filas]) => (
        <section key={ot} aria-label={`OT ${ot}`} className="mb-3 p-3 rounded-[10px] border border-gypi-border bg-gypi-surface">
          <label className="flex items-center gap-2 min-h-[44px] font-bold text-[15px] cursor-pointer">
            <input type="checkbox" checked={filas.every((c) => tildados.has(clave(c)))} onChange={() => alternarOt(filas)} />
            OT {ot}
          </label>
          <ul className="list-none m-0 p-0 flex flex-col">
            {filas.map((c) => (
              <li key={clave(c)} className="border-t border-gypi-border">
                <label className="flex items-center gap-2 min-h-[44px] text-[13px] cursor-pointer">
                  <input type="checkbox" checked={tildados.has(clave(c))} onChange={() => alternar(clave(c))} />
                  <span className="flex-1 min-w-0">
                    <b>{c.nombre}</b>
                    <span className="block text-xs text-gypi-dim">
                      ✂ {c.nombreEtapa || NOMBRE_ETAPA_FUSIBLE[c.etapa]} terminado · necesitaba {num(c.necesario)}, retirado {num(c.retirado)}
                    </span>
                  </span>
                  <span className="font-bold whitespace-nowrap">{num(c.sinConsumo)}{c.unidad ? ` ${c.unidad}` : ""}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {lista?.length > 0 && (
        <button onClick={consumir} disabled={enviando || !tildados.size} className="g-btn g-btn-primary mt-1">
          {enviando ? "Cargando…" : `Consumir${tildados.size ? ` (${Math.min(tildados.size, MAX_POR_VEZ)})` : ""}`}
        </button>
      )}
    </div>
  );
}

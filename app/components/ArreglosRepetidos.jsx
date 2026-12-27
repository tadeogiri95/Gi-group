'use client';
// app/components/ArreglosRepetidos.jsx — Finanzas → Movimientos → "🔧 Services
// con la factura cargada aparte" (27/12, cambio 5 del plan de integración;
// /api/finanzas/arreglos-factura, reglas en app/lib/arreglosConFactura.js).
//
// Flota y Maquinaria crean solos el costo previsto del arreglo. Si la factura
// del taller entró después por otro lado (S.O.S, Cargar gasto, Mi caja), el
// gasto quedó dos veces. Acá se ve cada pareja y con "Es la misma" el previsto
// se anula y queda la factura (Flota no lo vuelve a crear). "No es" la saca de
// la lista solo por ahora.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { useToast } from "./ui/Toast";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const DE_DONDE = { sos: "S.O.S", gasto: "Cargar gasto", mi_caja: "Mi caja", compra_manual: "compra", factura_suelta: "Compras", factura_oc: "orden de compra", factura_oc_otra: "orden de compra", manual: "asiento" };

/** @param {{ onCambio?: Function }} props */
export default function ArreglosRepetidos({ onCambio }) {
  const toast = useToast();
  const [parejas, setParejas] = useState([]);
  const [abierta, setAbierta] = useState(false);
  const [ocultas, setOcultas] = useState(new Set());
  const [haciendo, setHaciendo] = useState(null);
  const [error, setError] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/arreglos-factura");
      const d = await res.json().catch(() => ({}));
      if (res.ok) setParejas(d.parejas || []);
    } catch {
      // Si no se pudo leer, la lista no aparece: no tapa Movimientos
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const visibles = parejas.filter((p) => !ocultas.has(p.previsto.id));
  if (!visibles.length) return null;

  async function reemplazar(p) {
    setHaciendo(p.previsto.id);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/arreglos-factura", { method: "POST", body: JSON.stringify({ accion: "reemplazar", previsto_id: p.previsto.id, factura_id: p.factura.id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      toast.success("Listo: queda solo la factura");
      await cargar();
      onCambio?.();
    } catch (e) {
      setError(e.message);
    }
    setHaciendo(null);
  }

  return (
    <section className="mb-3 p-3 rounded-lg border border-gypi-amber bg-gypi-surface" data-testid="arreglos-repetidos">
      <button type="button" className="w-full flex items-center gap-2 text-left text-[14px] font-semibold text-gypi-text bg-transparent border-0 p-0 min-h-[44px] cursor-pointer" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>
        <span className="flex-1">🔧 Services con la factura cargada aparte ({visibles.length})</span>
        <span aria-hidden="true">{abierta ? "▲" : "▼"}</span>
      </button>
      {!abierta && <p className="m-0 text-[13px] text-gypi-dim">El costo que creó Flota o Maquinaria y la factura del mismo taller están las dos: el gasto cuenta doble. Confirmá cuáles son la misma.</p>}
      {abierta && (
        <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-2" aria-label="Services con la factura aparte">
          {visibles.map((p) => (
            <li key={p.previsto.id} className="flex flex-col gap-1 p-2 rounded-lg border border-gypi-border text-[13px]">
              <span className="flex flex-wrap gap-2">
                <span className="text-gypi-dim w-[92px]">Previsto</span>
                <span className="flex-1 min-w-0">{fechaCorta(p.previsto.fecha)} · {p.previsto.descripcion || "Arreglo"}{p.previsto.taller ? ` · ${p.previsto.taller}` : ""}</span>
                <span className="font-mono">{plata(p.previsto.total)}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <span className="text-gypi-dim w-[92px]">Factura</span>
                <span className="flex-1 min-w-0">{fechaCorta(p.factura.fecha)} · {p.factura.taller || "Sin nombre"}{p.factura.referencia ? ` · ${p.factura.referencia}` : ""} · {DE_DONDE[p.factura.origen] || "Finanzas"}</span>
                <span className="font-mono font-semibold">{plata(p.factura.total)}</span>
              </span>
              <span className="flex flex-wrap justify-end gap-2">
                <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={haciendo === p.previsto.id} onClick={() => setOcultas((x) => new Set([...x, p.previsto.id]))}>No es</button>
                <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={haciendo === p.previsto.id} aria-label={`Es la misma: dejar la factura de ${p.factura.taller || "el taller"}`} onClick={() => reemplazar(p)}>
                  {haciendo === p.previsto.id ? "Guardando…" : "✓ Es la misma: dejar la factura"}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="m-0 mt-1 text-[13px] text-gypi-red">⚠ {error}</p>}
    </section>
  );
}

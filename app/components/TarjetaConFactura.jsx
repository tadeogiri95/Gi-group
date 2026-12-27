'use client';
// app/components/TarjetaConFactura.jsx — Finanzas → Movimientos → "💳
// Consumos de tarjeta con su factura aparte" (27/12, cambio 6 del plan de
// integración; GET /api/finanzas/tarjeta?con_factura=1 y POST ligar_factura;
// reglas en app/lib/tarjetaConFactura.js).
//
// Un consumo de la tarjeta cargado como gasto y la factura del mismo
// proveedor (S.O.S, Compras) cargada aparte: el gasto cuenta doble y el
// proveedor queda con deuda que ya se pagó. "Es la misma" convierte el
// consumo en el pago de esa factura.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { plata } from "../lib/finanzasOperaciones";
import { useToast } from "./ui/Toast";

const fechaCorta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const DE_DONDE = { sos: "S.O.S", compra_manual: "compra", factura_suelta: "Compras", factura_oc: "orden de compra", factura_oc_otra: "orden de compra", gasto: "Cargar gasto", manual: "asiento" };

async function pedir(body) {
  const res = await apiFetch("/api/finanzas/tarjeta", { method: "POST", body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || "No se pudo guardar");
  return d;
}

/** @param {{ onCambio?: Function }} props */
export default function TarjetaConFactura({ onCambio }) {
  const toast = useToast();
  const [parejas, setParejas] = useState([]);
  const [abierta, setAbierta] = useState(false);
  const [ocultas, setOcultas] = useState(new Set());
  const [haciendo, setHaciendo] = useState(null);
  const [error, setError] = useState(null);
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/finanzas/tarjeta?con_factura=1");
      const d = await res.json().catch(() => ({}));
      if (res.ok) setParejas(Array.isArray(d.parejas) ? d.parejas : []);
    } catch {
      // Si no se pudo leer, la lista no aparece: no tapa Movimientos
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const visibles = parejas.filter((p) => !ocultas.has(p.consumo.id));
  if (!visibles.length) return null;

  async function ligar(p) {
    setHaciendo(p.consumo.id);
    setError(null);
    try {
      await pedir({ accion: "ligar_factura", op_id: p.consumo.id, factura_id: p.factura.id });
      toast.success("Listo: el consumo quedó como pago de la factura");
      await cargar();
      onCambio?.();
    } catch (e) {
      setError(e.message);
    }
    setHaciendo(null);
  }

  return (
    <section className="mb-3 p-3 rounded-lg border border-gypi-amber bg-gypi-surface" data-testid="tarjeta-con-factura">
      <button type="button" className="w-full flex items-center gap-2 text-left text-[14px] font-semibold text-gypi-text bg-transparent border-0 p-0 min-h-[44px] cursor-pointer" aria-expanded={abierta} onClick={() => setAbierta((x) => !x)}>
        <span className="flex-1">💳 Consumos de tarjeta con su factura aparte ({visibles.length})</span>
        <span aria-hidden="true">{abierta ? "▲" : "▼"}</span>
      </button>
      {!abierta && <p className="m-0 text-[13px] text-gypi-dim">El consumo está como gasto y la factura del mismo proveedor también: cuenta doble y el proveedor queda con deuda. Confirmá cuáles son la misma compra.</p>}
      {abierta && (
        <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-2" aria-label="Consumos con factura aparte">
          {visibles.map((p) => (
            <li key={p.consumo.id} className="flex flex-col gap-1 p-2 rounded-lg border border-gypi-border text-[13px]">
              <span className="flex flex-wrap gap-2">
                <span className="text-gypi-dim w-[92px]">Consumo</span>
                <span className="flex-1 min-w-0">{fechaCorta(p.consumo.fecha)} · {p.consumo.descripcion} · {p.consumo.tarjeta} · como {p.consumo.cuenta}</span>
                <span className="font-mono">{plata(p.consumo.total)}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <span className="text-gypi-dim w-[92px]">Factura</span>
                <span className="flex-1 min-w-0">{fechaCorta(p.factura.fecha)} · {p.factura.proveedor || "Sin nombre"}{p.factura.referencia ? ` · ${p.factura.referencia}` : ""} · {DE_DONDE[p.factura.origen] || "Finanzas"}</span>
                <span className="font-mono font-semibold">{plata(p.factura.total)}</span>
              </span>
              <span className="flex flex-wrap justify-end gap-2">
                <button type="button" className="g-btn g-btn-secondary min-h-[44px]" disabled={haciendo === p.consumo.id} onClick={() => setOcultas((x) => new Set([...x, p.consumo.id]))}>No es</button>
                <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={haciendo === p.consumo.id} aria-label={`Es la misma: pagar la factura de ${p.factura.proveedor || "el proveedor"}`} onClick={() => ligar(p)}>
                  {haciendo === p.consumo.id ? "Guardando…" : "✓ Es la misma: el consumo paga la factura"}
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

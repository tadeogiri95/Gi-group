'use client';
// app/components/RepuestosDelStock.jsx — Elegir los repuestos de un arreglo
// del stock (manual de gerencia, P6, 20/12): buscador de artículos, cantidad
// y quitar. Lo usan el arreglo de una falla de máquina, el mantenimiento de
// una máquina y el arreglo de un vehículo; el retiro lo hace quien guarda
// (retiroRepuestos en app/lib/repuestosStock.js).
import { useEffect, useState } from "react";
import { apiFetch, sbGetAll } from "../lib/supabase";
import BuscadorArticulo from "./ui/BuscadorArticulo";
import { retiroRepuestos, sumarRepuesto } from "../lib/repuestosStock";
import { conOpId, olvidarOp } from "../lib/operacionUnica";

/**
 * Retira del stock los repuestos elegidos (antes de guardar el arreglo). Con
 * número de operación: si se reintenta después de un corte, no se retira dos veces.
 * @returns {Promise<() => void>} llamar al guardar bien el arreglo (el próximo retiro es otro)
 */
export async function retirarRepuestos(lista, destino) {
  if (!lista?.length) return () => {};
  const res = await apiFetch("/api/stock/movimientos", { method: "POST", body: JSON.stringify(conOpId("repuestos", retiroRepuestos(lista, destino))) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`No se pudieron sacar los repuestos del stock: ${d.error || "error"}`);
  return () => olvidarOp("repuestos");
}

export default function RepuestosDelStock({ lista, onCambio, id = "rep-stock" }) {
  const [articulos, setArticulos] = useState(null);
  const [abierto, setAbierto] = useState(lista.length > 0);

  useEffect(() => {
    if (!abierto || articulos) return undefined;
    let vivo = true;
    sbGetAll("articulos_stock?activo=eq.true&select=sku,nombre,unidad,familia,activo,stock&order=sku.asc", { maxFilas: 20000 })
      .then((r) => vivo && setArticulos(r.data || []))
      .catch(() => vivo && setArticulos([]));
    return () => { vivo = false; };
  }, [abierto, articulos]);

  if (!abierto) {
    return (
      <button type="button" className="g-btn g-btn-secondary w-full mb-2" onClick={() => setAbierto(true)}>📦 Sacar repuestos del stock</button>
    );
  }
  return (
    <section aria-label="Repuestos del stock" className="mb-2 p-2.5 rounded-[10px] border border-gypi-border">
      <div className="text-[13px] font-bold mb-1">📦 Repuestos del stock</div>
      <p className="m-0 mb-1.5 text-[12px] text-gypi-dim">Se retiran del stock al guardar el arreglo, a nombre de esta máquina o vehículo.</p>
      {articulos === null ? <div className="text-[13px] text-gypi-dim mb-1">Cargando artículos…</div> : (
        <BuscadorArticulo id={id} etiqueta="Buscar repuesto en el stock" articulos={articulos} max={6} placeholder="Repuesto: nombre o código"
          onElegir={(a) => onCambio(sumarRepuesto(lista, a))} />
      )}
      {lista.length > 0 && (
        <ul aria-label="Repuestos elegidos" className="m-0 p-0 list-none flex flex-col gap-1">
          {lista.map((r) => (
            <li key={r.sku} className="flex items-center gap-2 text-[13px]">
              <span className="flex-1 min-w-0 truncate"><b>{r.nombre}</b> <span className="text-gypi-dim">· {r.sku}</span></span>
              <input aria-label={`Cantidad de ${r.nombre}`} className="g-input w-[84px] min-h-[44px]" inputMode="decimal" value={r.cantidad}
                onChange={(e) => { const n = Number(String(e.target.value).replace(",", ".")); onCambio(lista.map((x) => (x.sku === r.sku ? { ...x, cantidad: e.target.value === "" ? "" : n } : x))); }} />
              <span className="text-[12px] text-gypi-dim w-8">{r.unidad}</span>
              <button type="button" aria-label={`Quitar ${r.nombre}`} className="min-h-[44px] min-w-[44px] bg-transparent border-none cursor-pointer text-gypi-red text-[16px]"
                onClick={() => onCambio(lista.filter((x) => x.sku !== r.sku))}>✕</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

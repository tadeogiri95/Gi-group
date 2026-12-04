'use client';
// app/components/MovimientosScreen.jsx — Materiales → 📥 Movimientos (17/11,
// pedido de Tadeo: cargar ingresos y consumos a la vista, no escondido dentro
// de Stock). Trae los artículos y muestra MovimientosStock; con el tipo pedido
// (desde 📥 Cargar ingreso / 📤 Cargar consumo) abre el formulario directo.
import { useEffect, useState } from "react";
import { sbGetAll } from "../lib/supabase";
import MovimientosStock from "./MovimientosStock";
import { cargaPendiente, olvidarCarga } from "../lib/cargaPendiente";

// El tipo pedido desde 📥/📤 en Stock o Inventario (app/lib/cargaPendiente.js)
export { pedirCarga } from "../lib/cargaPendiente";

export default function MovimientosScreen({ usuario = null }) {
  const [tipoInicial] = useState(() => cargaPendiente());
  useEffect(() => { olvidarCarga(); }, []);
  const [articulos, setArticulos] = useState([]);
  useEffect(() => {
    sbGetAll("articulos_stock?activo=eq.true&order=sku.asc", { maxFilas: 20000 }).then((r) => setArticulos(r.data || [])).catch(() => {});
  }, []);
  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-28 text-gypi-text">
      <MovimientosStock usuario={usuario} articulos={articulos} tipoInicial={tipoInicial}
        onArticuloNuevo={(n) => setArticulos((prev) => [...prev.filter((x) => x.sku !== n.sku), n])} />
    </div>
  );
}

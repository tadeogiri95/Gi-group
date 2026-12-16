'use client';
// app/components/IngresosSoloGypi.jsx — 📥 Ingresos solo en Gypi (plan de
// control de inventario del 15/12, parte 7), en 🧯 Stock a revisar. Si no
// rige, el Dueño lo activa desde hoy; si rige, muestra los ingresos que igual
// se cargaron a mano en la planilla MRP, y un botón para cargar uno en Gypi.
// Datos de /api/stock/ingresos-planilla; reglas en app/lib/ingresosSoloGypi.js.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { confirmar } from "./ui/Confirmador";
import { textoCargadosEnPlanilla } from "../lib/ingresosSoloGypi";

const dma = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const cant = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });

export default function IngresosSoloGypi({ usuario, onCargarIngreso }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const dueno = usuario?.rol === "gerencial";

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch("/api/stock/ingresos-planilla");
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "No se pudieron leer los ingresos");
      setD(j);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = async (accion) => {
    if (accion === "activar") {
      const ok = await confirmar("Desde hoy los ingresos de material se cargan solo en Gypi (orden de compra, remito con foto o 📥 Ingreso). Gypi los pasa solo a la planilla MRP.\n\nAvisale a quien cargaba ingresos en la planilla que deje de hacerlo: si aparece uno cargado ahí, lo vas a ver acá.", { titulo: "Ingresos solo en Gypi", boton: "Empezar desde hoy" });
      if (!ok) return;
    }
    setGuardando(true);
    setError(null);
    try {
      const r = await apiFetch("/api/stock/ingresos-planilla", { method: "POST", body: JSON.stringify({ accion }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo guardar");
      await cargar();
    } catch (e) {
      setError(e.message);
    }
    setGuardando(false);
  };

  if (error) return <div role="alert" className="text-[13px] text-gypi-red mb-3">{error}</div>;
  if (!d) return null;

  if (!d.activo) {
    return (
      <section aria-label="Ingresos solo en Gypi" className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-4 text-[13px]">
        <div className="text-[15px] font-bold mb-1">📥 Ingresos solo en Gypi</div>
        <div className="mb-2">Hoy los ingresos se cargan en dos lados (la planilla y Gypi). Con uno solo no hay doble carga, se sabe quién lo cargó y cuándo fue el último ingreso de cada artículo.</div>
        {dueno
          ? <button onClick={() => cambiar("activar")} disabled={guardando} className="g-btn g-btn-primary w-full">Empezar desde hoy</button>
          : <div className="text-gypi-dim">Lo activa el Dueño.</div>}
      </section>
    );
  }

  const n = d.cargados.length;
  return (
    <section aria-label="Ingresos solo en Gypi" className={`p-3 rounded-xl border mb-4 text-[13px] ${n ? "bg-gypi-amber/10 border-gypi-amber" : "bg-gypi-surface border-gypi-border"}`}>
      <div className="text-[15px] font-bold mb-1">📥 Ingresos solo en Gypi</div>
      <div role="status" className="mb-2">{textoCargadosEnPlanilla(n, d.desde)}</div>
      {n > 0 && (
        <ul aria-label="Ingresos cargados en la planilla" className="list-none p-0 m-0 mb-2 flex flex-col gap-1">
          {d.cargados.slice(0, 20).map((c, i) => (
            <li key={`${c.sku}-${i}`} className="flex gap-2">
              <span className="flex-1 min-w-0"><b>{c.nombre || c.sku}</b>{c.proveedor ? ` · ${c.proveedor}` : ""}{c.comprobante ? ` · ${c.comprobante}` : ""}</span>
              <span className="whitespace-nowrap tabular-nums">{cant(c.cantidad)}</span>
              <span className="whitespace-nowrap text-gypi-dim">{dma(c.fecha)}</span>
            </li>
          ))}
          {n > 20 && <li className="text-gypi-dim">…y {n - 20} más.</li>}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {onCargarIngreso && <button onClick={onCargarIngreso} className="g-btn g-btn-primary min-h-[44px]">📥 Cargar un ingreso</button>}
        {dueno && <button onClick={() => cambiar("desactivar")} disabled={guardando} className="g-btn g-btn-secondary min-h-[44px]">Dejar de controlar</button>}
      </div>
    </section>
  );
}

'use client';
// app/components/FinanzasComportamiento.jsx — Budget 2027, parte 3 (13/12):
// el cuadro "⚙ Variable / Fijo" del Estado de Resultados. Cada rubro de
// costo se marca como Variable (se mueve con las entregas) o Fijo. Reglas y
// valores de entrada en app/lib/finanzasComportamiento.js; se guarda en
// /api/finanzas/resultados (accion "config", comportamiento).
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { FIJO, RUBROS_COSTO, VARIABLE, marcasCompletas, validarComportamiento } from "../lib/finanzasComportamiento";
import { Chip, Modal } from "./ui";
import { useToast } from "./ui/Toast";

export default function ConfigComportamiento({ valor, onCerrar, onGuardado }) {
  const toast = useToast();
  const [marcas, setMarcas] = useState(() => marcasCompletas(valor || {}));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const secciones = [...new Set(RUBROS_COSTO.map((r) => r.seccion))];
  const cambiados = Object.keys(validarComportamiento(marcas).comportamiento || {}).length;

  async function guardar(comportamiento) {
    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/resultados", { method: "POST", body: JSON.stringify({ accion: "config", comportamiento }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo guardar");
      toast.success("Guardado");
      onGuardado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onCerrar} title="Costos variables y fijos" maxWidth={520}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          <b>Variable</b>: sube o baja con lo que se entrega (materiales, terceros, impuestos sobre lo facturado). <b>Fijo</b>: se paga igual aunque se entregue menos (sueldos, alquiler, servicios). Con esto se calcula el margen de contribución y el punto de equilibrio. Vale para lo real y para el presupuesto.
        </p>
        {secciones.map((s) => (
          <section key={s} aria-label={s} className="flex flex-col gap-1">
            <h3 className="m-0 text-[13px] font-bold text-gypi-text">{s}</h3>
            {RUBROS_COSTO.filter((r) => r.seccion === s).map((r) => (
              <div key={r.clave} className="flex items-center justify-between gap-2 text-[13px]">
                <span className="flex-1">{r.nombre}</span>
                <span className="flex gap-1" role="group" aria-label={`${r.nombre}: variable o fijo`}>
                  <Chip active={marcas[r.clave] === VARIABLE} onClick={() => setMarcas((m) => ({ ...m, [r.clave]: VARIABLE }))}>Variable</Chip>
                  <Chip active={marcas[r.clave] === FIJO} onClick={() => setMarcas((m) => ({ ...m, [r.clave]: FIJO }))}>Fijo</Chip>
                </span>
              </div>
            ))}
          </section>
        ))}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {cambiados > 0 && <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={() => setMarcas(marcasCompletas({}))}>Volver a los de entrada</button>}
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={() => guardar(marcas)}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

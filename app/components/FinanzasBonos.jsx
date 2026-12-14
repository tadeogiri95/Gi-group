'use client';
// app/components/FinanzasBonos.jsx — Budget, mejora 2 (14/12): el cuadro
// "⚙ Tramos del bono" del tablero Equilibrio y márgenes. Cada tramo: desde
// qué rentabilidad sobre precio se paga y qué % de las entregas. Reglas en
// app/lib/finanzasBonos.js; se guarda en /api/finanzas/resultados
// (accion "config", bonos).
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { BONOS_DE_ENTRADA, MAX_TRAMOS, tramosBono, validarBonos } from "../lib/finanzasBonos";
import { Modal } from "./ui";
import { useToast } from "./ui/Toast";

const texto = (n) => String(n ?? "").replace(".", ",");

export default function ConfigBonos({ valor, onCerrar, onGuardado }) {
  const toast = useToast();
  const [filas, setFilas] = useState(() => tramosBono(valor).map((t) => ({ rentabilidad: texto(t.rentabilidad), bono: texto(t.bono) })));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (k, campo, v) => setFilas((f) => f.map((x, i) => (i === k ? { ...x, [campo]: v } : x)));

  async function guardar(bonos) {
    const v = validarBonos(bonos);
    if (v.error) { setError(v.error); return; }
    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/finanzas/resultados", { method: "POST", body: JSON.stringify({ accion: "config", bonos: v.bonos }) });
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
    <Modal open onClose={onCerrar} title="Tramos del bono" maxWidth={460}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0 text-[13px] text-gypi-dim">
          Desde qué <b>rentabilidad sobre precio</b> <b>neta</b> (resultado después del impuesto a las ganancias ÷ entregas) se paga cada tramo, y qué <b>% de las entregas</b> se paga de bono. Se paga el tramo más alto que se alcance.
        </p>
        <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 text-[13px]">
          <span className="font-semibold">Rentabilidad desde</span>
          <span className="font-semibold">Bono (% de entregas)</span>
          <span />
          {filas.map((f, k) => (
            <div key={k} className="contents">
              <span className="flex items-center gap-1"><input className="g-input w-[90px] text-right" inputMode="decimal" aria-label={`Rentabilidad del tramo ${k + 1}`} value={f.rentabilidad} onChange={(e) => cambiar(k, "rentabilidad", e.target.value)} />%</span>
              <span className="flex items-center gap-1"><input className="g-input w-[90px] text-right" inputMode="decimal" aria-label={`Bono del tramo ${k + 1}`} value={f.bono} onChange={(e) => cambiar(k, "bono", e.target.value)} />%</span>
              <button type="button" className="g-btn g-btn-secondary" aria-label={`Quitar el tramo ${k + 1}`} onClick={() => setFilas((x) => x.filter((_, i) => i !== k))}>✕</button>
            </div>
          ))}
        </div>
        {filas.length < MAX_TRAMOS && <button type="button" className="g-btn g-btn-secondary self-start" onClick={() => setFilas((x) => [...x, { rentabilidad: "", bono: "" }])}>➕ Agregar tramo</button>}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={() => setFilas(BONOS_DE_ENTRADA.map((t) => ({ rentabilidad: texto(t.rentabilidad), bono: texto(t.bono) })))}>Volver a los de entrada</button>
          <button type="button" className="g-btn g-btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={() => guardar(filas)}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

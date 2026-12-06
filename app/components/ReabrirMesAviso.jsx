"use client";
// F3 (06/12): algo que se quiso guardar tiene fecha de un mes cerrado → se
// ofrece reabrirlo ahí mismo, con el motivo (queda en el historial del mes).
// Lo abre HomeContent al recibir el aviso de app/lib/avisoMesCerrado.js.
import { useState } from "react";
import { apiFetch } from "../lib/supabase";
import { MAX_MOTIVO, nombreMes } from "../lib/finanzasMeses";
import { Modal } from "./ui";
import { useToast } from "./ui/Toast";

export default function ReabrirMesAviso({ mes, onCerrar }) {
  const toast = useToast();
  const nombre = nombreMes(mes);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function reabrir() {
    if (!motivo.trim()) { setError("Escribí el motivo para reabrir el mes"); return; }
    setError(null);
    setGuardando(true);
    try {
      const res = await apiFetch("/api/finanzas/meses", { method: "POST", body: JSON.stringify({ accion: "reabrir", mes, motivo }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "No se pudo reabrir el mes");
      toast.success(`🔓 Reabriste ${nombre}. Volvé a guardar lo que estabas haciendo.`);
      onCerrar(true);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={() => onCerrar(false)} title={`🔒 ${nombre.replace(/^./, (c) => c.toUpperCase())} está cerrado`} maxWidth={520}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <p className="m-0">Lo que quisiste guardar tiene fecha de {nombre}, y ese mes está cerrado. Si hace falta corregirlo, reabrilo acá: queda anotado quién lo reabrió, cuándo y por qué.</p>
        <label className="flex flex-col gap-1 font-semibold">
          Motivo
          <textarea className="g-input min-h-[80px] font-normal" value={motivo} maxLength={MAX_MOTIVO} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo para reabrir el mes" placeholder="Ej.: corregir una compra mal cargada" />
        </label>
        <p className="m-0 text-[12px] text-gypi-dim">Después de guardar, acordate de cerrarlo de nuevo en Finanzas → Devengamiento.</p>
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary" onClick={() => onCerrar(false)}>Dejarlo cerrado</button>
          <button type="button" className="g-btn g-btn-primary" disabled={guardando} onClick={reabrir}>{guardando ? "Reabriendo…" : `🔓 Reabrir ${nombre}`}</button>
        </div>
      </div>
    </Modal>
  );
}

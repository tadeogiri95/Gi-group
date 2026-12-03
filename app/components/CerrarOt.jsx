"use client";
// app/components/CerrarOt.jsx — Ventana de Cerrar OT (Tadeo, 03/12): con el
// acta de instalación firmada se cierra como siempre; sin el acta avisa que
// la OT tiene que seguir en Instalación y solo el Dueño o un supervisor la
// puede cerrar igual, escribiendo el motivo (app/lib/cerrarOt.js).
import { useEffect, useState } from "react";
import { Modal } from "./ui";
import NombreOt from "./NombreOt";
import { apiFetch } from "../lib/supabase";
import { MAX_MOTIVO, limpiarMotivo } from "../lib/cerrarOt";

export default function CerrarOt({ proyecto, onCerrada, onClose }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiFetch(`/api/proyectos/cerrar?ot=${encodeURIComponent(proyecto.ot)}`)
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo revisar el acta"); return d; })
      .then((d) => { if (vivo) setInfo(d); })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [proyecto.ot]);

  async function cerrar() {
    setGuardando(true); setError("");
    try {
      const r = await apiFetch("/api/proyectos/cerrar", { method: "POST", body: JSON.stringify({ ids: [proyecto.id], motivo: info?.firmada ? "" : motivo }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo cerrar la OT");
      if (d.rechazadas?.length) throw new Error(d.rechazadas[0].error);
      onCerrada();
    } catch (e) { setError(e.message); }
    setGuardando(false);
  }

  const sinActa = info && !info.firmada;
  const falta = sinActa && !limpiarMotivo(motivo);
  return (
    <Modal open onClose={onClose} title="Cerrar OT" maxWidth={520}>
      <div className="flex flex-col gap-3 text-[14px] text-gypi-text">
        <NombreOt proyecto={proyecto} forma="bloque" className="text-[15px]" />
        {!info && !error && <p className="m-0 text-gypi-dim">Revisando el acta de instalación…</p>}
        {info?.firmada && <p className="m-0">✅ El acta de instalación está firmada. Al cerrarla sale de las listas de trabajo; se puede reactivar después.</p>}
        {sinActa && (
          <div role="alert" className="rounded-lg border border-gypi-red/50 bg-gypi-red/10 p-3 text-[14px]">
            <b>⚠ Esta OT no tiene el acta de instalación firmada.</b> Si todavía no se instaló, no la cierres: tiene que seguir en <b>Instalación</b> para que la vea el encargado. Cuando esté instalada, primero se firma el acta (✍️ Acta) y después se cierra.
          </div>
        )}
        {sinActa && info.puedeForzar && (
          <label className="flex flex-col gap-1 font-semibold">
            Si igual hay que cerrarla, escribí por qué
            <textarea className="g-input min-h-[80px] font-normal" value={motivo} maxLength={MAX_MOTIVO} onChange={(e) => setMotivo(e.target.value)}
              aria-label="Motivo para cerrar sin acta" placeholder="Ej.: no lleva instalación, la retiró el cliente" />
          </label>
        )}
        {sinActa && !info.puedeForzar && <p className="m-0 text-gypi-dim">Solo el Dueño o un supervisor la puede cerrar sin el acta firmada.</p>}
        {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="g-btn g-btn-secondary min-h-[44px]" onClick={onClose}>{sinActa && !info.puedeForzar ? "Entendido" : "Cancelar"}</button>
          {info && (info.firmada || info.puedeForzar) && (
            <button type="button" className="g-btn g-btn-primary min-h-[44px]" disabled={guardando || falta} onClick={cerrar}>
              {guardando ? "Cerrando…" : sinActa ? "Cerrar igual" : "Cerrar OT"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

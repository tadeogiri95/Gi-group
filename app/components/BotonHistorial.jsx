// app/components/BotonHistorial.jsx — 🕓 Historial: el mismo botón en todos
// los documentos (plan de canales únicos, K1; 07/12). Lee GET /api/historial
// y lo muestra con HistorialCambios (la misma lista de operaciones y
// movimientos). Solo gestión: para el resto no se dibuja.
"use client";
import { useContext, useState } from "react";
import Modal from "./ui/Modal";
import HistorialCambios from "./HistorialCambios";
import { AuthContext } from "../context/AuthContext";
import { apiFetch } from "../lib/supabase";
import { cuandoCambio } from "../lib/historialCambios";
import { esGestion } from "../lib/cargaInicio";

/**
 * @param {{ doc: string, id: string|number, titulo?: string, etiquetas?: object, formato?: object, className?: string }} props
 */
export default function BotonHistorial({ doc, id, titulo = "🕓 Historial", etiquetas = {}, formato = {}, className = "min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-amber-ink cursor-pointer font-body" }) {
  const { usuario } = useContext(AuthContext) || {};
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState(null);
  const [error, setError] = useState(null);
  if (!esGestion(usuario) || id === null || id === undefined || id === "") return null;

  async function abrir() {
    setAbierto(true);
    setLista(null);
    setError(null);
    try {
      const r = await apiFetch(`/api/historial?doc=${encodeURIComponent(doc)}&id=${encodeURIComponent(String(id))}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "No se pudo leer el historial");
      setLista(Array.isArray(data.historial) ? data.historial : []);
    } catch (e) {
      setError(e.message);
    }
  }

  const soloCarga = lista && !lista.some((h) => h.accion !== "cargada");
  return (
    <>
      <button type="button" onClick={abrir} className={className}>{titulo}</button>
      {abierto && (
        <Modal open onClose={() => setAbierto(false)} title="🕓 Historial">
          {error ? <div role="alert" className="text-sm text-gypi-red">{error}</div>
            : !lista ? <div className="gypi-dots py-6"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>
              : soloCarga || !lista.length ? (
                <div className="text-sm text-gypi-dim">
                  {lista[0]?.at ? `Cargado ${cuandoCambio(lista[0].at)}${lista[0].por ? ` por ${lista[0].por}` : ""}. ` : ""}No tuvo cambios.
                </div>
              ) : <HistorialCambios entradas={lista} etiquetas={etiquetas} formato={formato} />}
        </Modal>
      )}
    </>
  );
}

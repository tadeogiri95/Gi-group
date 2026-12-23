'use client';
// app/components/RecordatorioConteo.jsx — B5 (auditoría 17/12): el
// recordatorio de conteo del día. Si entre todos todavía no se contaron 5
// artículos hoy (de lunes a viernes), una tarjeta dice cuántos faltan y los
// primeros de "Para contar hoy", con 🔢 Contar ahora (el mismo Contar stock de
// 📦 Mover stock). "Hoy no" la esconde hasta mañana en ese celular.
// Datos de GET /api/stock/conteo; reglas en app/lib/conteoStock.js.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { BotonMoverStock } from "./MoverStock";
import { pendientesGuiado, recordatorioConteo } from "../lib/conteoStock";

export const CLAVE_HOY_NO = "gypi_conteo_hoy_no";

function leerHoyNo() {
  try { return localStorage.getItem(CLAVE_HOY_NO) || ""; } catch { return ""; }
}

/**
 * @param {{ usuario: object, empresaId?: string|null, ancha?: boolean }} props
 * `ancha`: para el Inicio del operario (la tarjeta va a lo ancho de la grilla).
 */
export default function RecordatorioConteo({ usuario, empresaId = null, ancha = false }) {
  const [datos, setDatos] = useState(null);
  const [hoyNo, setHoyNo] = useState(leerHoyNo);

  const cargar = useCallback(() => {
    let vivo = true;
    apiFetch("/api/stock/conteo")
      .then((r) => r.json().catch(() => ({})))
      .then((j) => { if (vivo && j?.ok) setDatos(j); })
      .catch(() => {});
    return () => { vivo = false; };
  }, []);
  useEffect(() => cargar(), [cargar]);

  if (!datos || !usuario) return null;
  const fecha = datos.hoy?.fecha;
  if (fecha && hoyNo === fecha) return null;
  // U3 (22/12): mientras falte el conteo guiado, se empieza por los más usados
  const guia = pendientesGuiado(datos.guiado);
  const r = recordatorioConteo({ contadosHoy: datos.hoy?.contados, paraContar: guia.length ? guia : datos.para_contar, hoy: fecha, meta: datos.hoy?.meta });
  if (!r) return null;

  const noHoy = () => {
    try { localStorage.setItem(CLAVE_HOY_NO, fecha); } catch { /* sin almacenamiento */ }
    setHoyNo(fecha);
  };
  return (
    <section aria-label="Recordatorio de conteo"
      className={`${ancha ? "col-span-2 " : ""}p-3 rounded-[18px] border-[1.5px] border-gypi-green/40 bg-gypi-green/10 flex flex-col gap-2`}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="w-12 h-12 shrink-0 rounded-2xl bg-gypi-surface flex items-center justify-center text-[26px]">🔢</span>
        <div className="flex-1 min-w-0">
          <div className="text-[16px] font-bold text-gypi-text leading-tight">{r.texto}</div>
          <div className="text-[13px] text-gypi-dim mt-0.5">Empezá por: {r.primeros.join(", ")}</div>
          {guia.length > 0 && <div className="text-[13px] text-gypi-dim mt-0.5">🏁 Conteo guiado: van {datos.guiado.contados} de {datos.guiado.total}</div>}
        </div>
      </div>
      <svg role="img" aria-label={`Hoy se contaron ${r.contados} de ${r.meta}`} viewBox={`0 0 ${r.meta} 1`} preserveAspectRatio="none" className="h-2 w-full rounded-full bg-gypi-surface">
        {r.contados > 0 && <rect x="0" y="0" width={r.contados} height="1" className="fill-gypi-green" />}
      </svg>
      <div className="flex gap-2">
        <button type="button" onClick={noHoy} className="g-btn g-btn-secondary flex-1">Hoy no</button>
        <BotonMoverStock usuario={usuario} empresaId={empresaId} directo="conteo" onHecho={cargar}
          boton={(abrir) => <button type="button" onClick={abrir} className="g-btn g-btn-primary flex-[2]">🔢 Contar ahora</button>} />
      </div>
    </section>
  );
}

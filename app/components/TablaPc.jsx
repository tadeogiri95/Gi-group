'use client';
// app/components/TablaPc.jsx — Envoltorio de las tablas de Finanzas para la
// computadora (auditoría 17/12, N9): primera columna y títulos fijos, totales
// siempre a la vista (CSS .tabla-pc) y, si la pantalla no tenía cómo bajarla,
// un 📊 Excel con la tabla tal como se ve. En el celular se ve como siempre
// (se corre para el costado). En el PDF de la pantalla va entera (sin el alto
// máximo, informePantalla.js). Reglas en app/lib/tablaPc.js.
import { useRef, useState } from "react";
import { descargarInforme } from "../lib/finanzasInformes";
import { celdasDeTabla, informeTabla } from "../lib/tablaPc";

export default function TablaPc({ titulo, exportar = true, className = "", children, ...resto }) {
  const ref = useRef(null);
  const [error, setError] = useState(null);
  const [bajando, setBajando] = useState(false);

  async function bajar() {
    setError(null);
    setBajando(true);
    try {
      const filas = celdasDeTabla(ref.current?.querySelector("table"));
      if (!filas.length) throw new Error("La tabla está vacía");
      await descargarInforme(informeTabla(titulo, filas), "xlsx");
    } catch (e) {
      setError(e.message || "No se pudo armar el Excel");
    }
    setBajando(false);
  }

  return (
    <div className="tabla-pc-caja" {...resto}>
      {exportar && (
        <div data-no-pdf className="flex items-center justify-end gap-2 mb-1">
          {error && <span role="alert" className="text-[12px] text-gypi-red">⚠ {error}</span>}
          <button type="button" onClick={bajar} disabled={bajando} aria-label={`Bajar ${titulo} en Excel`}
            className="g-btn g-btn-secondary px-3 text-[13px]">{bajando ? "Armando…" : "📊 Excel"}</button>
        </div>
      )}
      <div ref={ref} data-tabla-pc className={`tabla-pc overflow-auto lg:max-h-[72vh] ${className}`}>{children}</div>
    </div>
  );
}

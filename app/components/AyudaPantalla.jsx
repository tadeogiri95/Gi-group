'use client';
// app/components/AyudaPantalla.jsx — Las dos líneas de ayuda arriba de una
// pantalla (29/12; textos en app/lib/ayudaPantallas.js). Con la cruz se
// achica a "ⓘ Para qué sirve" y queda así en este aparato; tocándolo vuelve.
import { useEffect, useState } from "react";
import { AYUDA_PANTALLAS, ayudasCerradas, marcarAyuda } from "../lib/ayudaPantallas";
import { anotarPantalla } from "../lib/usoPantallas";

export default function AyudaPantalla({ id, className = "" }) {
  const ayuda = AYUDA_PANTALLAS[id];
  // Arranca abierta (igual que en el servidor) y se acomoda al montar
  const [cerrada, setCerrada] = useState(false);
  useEffect(() => { setCerrada(ayudasCerradas().includes(id)); }, [id]);
  // Uso de pantallas (29/12, migración 268): las vistas de OT se anotan acá
  useEffect(() => { if (id?.startsWith("ot-")) anotarPantalla(`ot:${id.slice(3)}`); }, [id]);
  if (!ayuda) return null;

  if (cerrada) {
    return (
      <div className={className}>
        <button type="button" onClick={() => { marcarAyuda(id, false); setCerrada(false); }}
          className="min-h-[44px] px-2 -ml-2 bg-transparent border-none cursor-pointer text-[13px] font-semibold text-gypi-dim font-body">
          ⓘ Para qué sirve
        </button>
      </div>
    );
  }
  return (
    <aside aria-label="Para qué sirve esta pantalla" className={`flex items-start gap-2 rounded-xl border border-gypi-border bg-gypi-surface px-3 py-2 ${className}`}>
      <span aria-hidden="true" className="text-[15px] leading-[20px]">ⓘ</span>
      <div className="flex-1 min-w-0 text-[13px] leading-[18px]">
        <p className="m-0 text-gypi-text font-semibold">{ayuda.para}</p>
        <p className="m-0 text-gypi-dim">{ayuda.mira}</p>
      </div>
      <button type="button" aria-label="Cerrar la ayuda" onClick={() => { marcarAyuda(id, true); setCerrada(true); }}
        className="min-w-[44px] min-h-[44px] -my-2 -mr-2 bg-transparent border-none cursor-pointer text-[16px] text-gypi-dim">
        ✕
      </button>
    </aside>
  );
}

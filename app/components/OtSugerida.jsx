'use client';
// app/components/OtSugerida.jsx — ⭐ Las OT sugeridas para el artículo que se
// retira (plan de control de inventario del 15/12, parte 5). Arriba de la
// lista de OT, en "¿Por qué va sin OT?" y como aviso si la OT elegida no lo
// lleva. Datos de GET /api/stock/ot-sugerida; reglas en app/lib/otSugerida.js.
import { apiFetch } from "../lib/supabase";
import { porQueSugerida } from "../lib/otSugerida";

/**
 * Las OT sugeridas de un artículo. Si falla, null (nunca frena el retiro).
 * @returns {Promise<{ sugeridas: object[], ots_con_falta: string[] }|null>}
 */
export async function pedirOtSugerida(sku) {
  if (!sku) return null;
  try {
    const res = await apiFetch(`/api/stock/ot-sugerida?sku=${encodeURIComponent(sku)}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.ok || !Array.isArray(d.sugeridas)) return null;
    return { sugeridas: d.sugeridas, ots_con_falta: Array.isArray(d.ots_con_falta) ? d.ots_con_falta : [] };
  } catch {
    return null;
  }
}

const nombreOt = (s) => [`OT ${s.ot}`, s.cliente, s.obra].filter(Boolean).join(" · ");

/** Botones grandes con las OT sugeridas (nada si no hay). */
export default function SugeridasOt({ sugerencia, unidad = "", titulo = "⭐ Sugeridas para este artículo", onElegir }) {
  const lista = sugerencia?.sugeridas || [];
  if (!lista.length) return null;
  return (
    <div className="mb-3">
      <div className="text-[13px] font-bold text-gypi-text mb-1.5">{titulo}</div>
      <ul aria-label="OT sugeridas" className="list-none p-0 m-0 flex flex-col gap-1.5">
        {lista.map((s) => (
          <li key={s.ot}>
            <button onClick={() => onElegir(String(s.ot))} aria-label={`Elegir la OT ${s.ot}`}
              className="w-full min-h-[52px] text-left bg-gypi-amber/10 rounded-xl px-3 py-2.5 border border-gypi-amber cursor-pointer font-body text-gypi-text">
              <div className="text-[14px] font-bold truncate">{nombreOt(s)}</div>
              <div className="text-[12px] text-gypi-dim">{porQueSugerida(s, unidad)}</div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

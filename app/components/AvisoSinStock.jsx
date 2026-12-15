'use client';
// app/components/AvisoSinStock.jsx — Aviso al consumir sin stock (plan de
// control de inventario, parte 1; 15/12). Lo usan Retirar material, Cargar
// consumo (oficina) y Traer lo que necesita una OT. Reglas en
// app/lib/avisoSinStock.js; los datos los da POST /api/stock/revisar
// (sin grabar nada).
//
// No frena: muestra qué falta y la última vez que entró cada artículo, y deja
// seguir ("Sí, hay. Registrar igual") o volver a corregir la cantidad.
import { apiFetch } from "../lib/supabase";
import { faltantes, textoFalta, textoUltimoIngreso } from "../lib/avisoSinStock";

/**
 * Pide la revisión del stock. Si algo falla (sin señal, migración), null: el
 * retiro sigue sin aviso, nunca se traba por esto.
 * @param {{ sku: string, cantidad: number }[]} renglones
 * @returns {Promise<object[]|null>}
 */
export async function pedirRevisionStock(renglones) {
  const lista = (renglones || []).filter((r) => r?.sku).map((r) => ({ sku: r.sku, cantidad: Math.abs(Number(r.cantidad) || 0) }));
  if (!lista.length) return [];
  try {
    const res = await apiFetch("/api/stock/revisar", { method: "POST", body: JSON.stringify({ renglones: lista }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !Array.isArray(data.revision)) return null;
    return data.revision;
  } catch {
    return null;
  }
}

/** Los artículos que faltan, o null si no falta ninguno o no se pudo revisar. */
export async function faltantesAntesDeConsumir(renglones) {
  const rev = await pedirRevisionStock(renglones);
  const f = faltantes(rev);
  return f.length ? f : null;
}

/** Un renglón del aviso: qué falta y su último ingreso. */
export function DetalleFalta({ r, conNombre = true }) {
  return (
    <li className="py-1.5">
      {conNombre && <div className="text-[14px] font-bold text-gypi-text">{r.nombre || r.sku}</div>}
      <div className="text-[13px] text-gypi-text">{textoFalta(r)}</div>
      <div className={`text-[12px] ${r.ultimo_ingreso ? "text-gypi-dim" : "text-gypi-red font-semibold"}`}>{textoUltimoIngreso(r)}</div>
    </li>
  );
}

/**
 * El aviso con los dos botones.
 * @param {{ faltan: object[], onSeguir: () => void, onVolver: () => void, enviando?: boolean, textoSeguir?: string }} props
 */
export default function AvisoSinStock({ faltan, onSeguir, onVolver, enviando = false, textoSeguir = "Sí, hay. Registrar igual" }) {
  if (!faltan?.length) return null;
  const uno = faltan.length === 1;
  return (
    <div role="alert" aria-label="Falta stock en Gypi" className="p-3 rounded-xl border-[1.5px] bg-gypi-amber/10 border-gypi-amber/30 mb-3">
      <div className="text-[15px] font-bold text-gypi-amber-ink mb-1">
        ⚠️ {uno ? "Gypi no tiene suficiente de este artículo" : `Gypi no tiene suficiente de ${faltan.length} artículos`}
      </div>
      <ul className="list-none p-0 m-0 mb-2 divide-y divide-gypi-border">
        {faltan.map((r) => <DetalleFalta key={r.sku} r={r} />)}
      </ul>
      <div className="text-[12px] text-gypi-dim mb-3">
        Si lo tenés en la mano, registralo igual: va a quedar en negativo y es un artículo para contar. Avisale a la oficina si falta cargar un ingreso.
      </div>
      <button onClick={onSeguir} disabled={enviando} className="g-btn g-btn-primary w-full mb-2">{enviando ? "Registrando…" : textoSeguir}</button>
      <button onClick={onVolver} disabled={enviando} className="g-btn g-btn-secondary w-full">Volver y corregir la cantidad</button>
    </div>
  );
}

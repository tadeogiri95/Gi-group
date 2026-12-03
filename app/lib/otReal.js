// app/lib/otReal.js — La OT de un código escaneado, como está escrita en
// Gypi (03/12, Tadeo: escanear las OT en curso con planillas viejas). Las
// planillas técnicas de antes traen la OT sin la letra ("7749-17") y el Plan
// escribe las hijas con ceros ("M-7408-004"); el código de barras puede venir
// de cualquiera de las dos formas. Se busca primero la OT tal cual y, si no
// está, por número en las OT de Gypi y después en las planillas pegadas en
// 🧩 Piezas (por si la hija todavía no llegó del Plan).
import { sbGet } from "./sbHelpers";
import { elegirOt, filtroOt, patronesOt } from "./codigoBarras";

/** La OT de Gypi que corresponde a la leída ("7749-17" → "M-7749-17"), o null si no hay. */
export async function buscarOtReal(empresaId, ot, opts) {
  const leida = String(ot ?? "").trim();
  if (!leida) return null;
  const [exacta] = (await sbGet(`proyectos?empresa_id=eq.${empresaId}&ot=${filtroOt(leida)}&select=ot&limit=1`, opts)) || [];
  if (exacta) return exacta.ot;
  const patrones = patronesOt(leida);
  if (!patrones.length) return null;
  const or = encodeURIComponent(`(${patrones.map((p) => `ot.ilike.${p}`).join(",")})`);
  const proyectos = (await sbGet(`proyectos?empresa_id=eq.${empresaId}&or=${or}&select=ot&limit=50`, { ...opts, silent: true, fallback: [] })) || [];
  const enGypi = elegirOt(leida, proyectos.map((p) => p.ot));
  if (enGypi) return enGypi;
  const piezas = (await sbGet(`piezas_ot?empresa_id=eq.${empresaId}&or=${or}&select=ot&limit=200`, { ...opts, silent: true, fallback: [] })) || [];
  return elegirOt(leida, piezas.map((p) => p.ot));
}

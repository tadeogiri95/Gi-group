// app/lib/margenContribucionServidor.js — Las OT cerradas de los últimos
// meses, para las horas reales contra presupuestadas (K3). Hasta el 31/12 la
// usaba también el margen por OT; ahora el margen sale del Estado de
// Resultados (margenContribucion.js). Con la clave del servidor.
import { sbGetAll } from "./sbHelpers";
import { logger } from "./logger";
import { mesesHasta } from "./margenContribucion";

const lista = (vals) => vals.map((v) => `%22${encodeURIComponent(String(v))}%22`).join(",");
const trozos = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
/** El mes (AAAA-MM) de una fecha en hora de Argentina. */
const mesArg = (ts) => new Date(Date.parse(ts) - 3 * 3600000).toISOString().slice(0, 7);

/**
 * Las OT cerradas en los últimos n meses (el último cierre de cada una) y el
 * mes de cierre de cada una. La usan las horas (K3).
 * @returns {Promise<{ meses: string[], mesDe: Map<string, string>, proyectos: object[] }>}
 */
export async function otsCerradas(e, hoy, { meses: n = 6 } = {}) {
  const meses = mesesHasta(hoy, n);
  const desde = encodeURIComponent(`${meses[0]}-01T00:00:00-03:00`);
  // Si se reabrió y se volvió a cerrar, vale el último cierre
  const { data: cierres } = await sbGetAll(`costos_finales_ot?empresa_id=eq.${e}&estado=neq.anulado&cerrada_at=gte.${desde}&select=ot,cerrada_at&order=cerrada_at.desc`, { maxFilas: 5000 })
    .catch((err) => { logger.warn(`[margen] cierres: ${err?.message}`); return { data: [] }; });
  const mesDe = new Map();
  for (const c of cierres || []) if (!mesDe.has(String(c.ot))) mesDe.set(String(c.ot), mesArg(c.cerrada_at));
  const proyectos = [];
  for (const t of trozos([...mesDe.keys()], 150)) {
    const { data } = await sbGetAll(`proyectos?empresa_id=eq.${e}&ot=in.(${lista(t)})&estado=eq.cerrado&select=*`);
    proyectos.push(...(data || []));
  }
  return { meses, mesDe, proyectos };
}

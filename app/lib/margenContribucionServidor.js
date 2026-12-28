// app/lib/margenContribucionServidor.js — Lee lo que necesita el margen de
// contribución por OT (K2, 28/12; reglas en margenContribucion.js): las OT
// cerradas de los últimos meses, su precio y sus costos variables reales.
// Con la clave del servidor, como el reporte de costo por OT.
import { sbGetAll } from "./sbHelpers";
import { logger } from "./logger";
import { costoMaterialesDeOts } from "./costoMaterialesServidor";
import { extrasDeOts, preciosYMinimo } from "./costoRealServidor";
import { costosVariables, margenPorMes, mesesHasta } from "./margenContribucion";

const lista = (vals) => vals.map((v) => `%22${encodeURIComponent(String(v))}%22`).join(",");
const trozos = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
/** El mes (AAAA-MM) de una fecha en hora de Argentina. */
const mesArg = (ts) => new Date(Date.parse(ts) - 3 * 3600000).toISOString().slice(0, 7);

/**
 * Las OT cerradas en los últimos n meses (el último cierre de cada una) y el
 * mes de cierre de cada una. Lo usan el margen (K2) y las horas (K3).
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

/** @returns {Promise<ReturnType<typeof margenPorMes>>} los últimos 6 meses */
export async function margenDeEmpresa(e, hoy, { meses: n = 6, cerradas = null } = {}) {
  const { meses, mesDe, proyectos } = cerradas || await otsCerradas(e, hoy, { meses: n });
  if (!proyectos.length) return margenPorMes([], meses);
  const [materiales, { precios }] = await Promise.all([costoMaterialesDeOts(e, proyectos), preciosYMinimo(e, proyectos.map((p) => String(p.ot)))]);
  const extras = await extrasDeOts(e, proyectos, materiales);
  const filas = proyectos.map((p) => {
    const ot = String(p.ot);
    return {
      ot, cliente: p.cliente || null, mes: mesDe.get(ot), precio: precios.get(ot) ?? null,
      variables: costosVariables({ materiales: materiales.get(ot)?.total || 0, extras: extras.get(ot) || {} }),
    };
  });
  return margenPorMes(filas, meses);
}

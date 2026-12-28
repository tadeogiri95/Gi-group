// app/lib/margenContribucionServidor.js — Lee lo que necesita el margen de
// contribución por OT (K2, 28/12; reglas en margenContribucion.js): las OT
// cerradas de los últimos meses, su precio y sus costos variables reales.
// Con la clave del servidor, como el reporte de costo por OT.
import { sbGetAll } from "./sbHelpers";
import { logger } from "./logger";
import { costoMaterialesDeOts } from "./costoMaterialesServidor";
import { extrasDeOts, preciosYMinimo } from "./costoRealServidor";
import { configMateriales } from "./finanzasPctMateriales";
import { necesidadesYPrecios } from "./finanzasMaterialesOt";
import { materialesOtEnMes, tieneNecesidades } from "./finanzasMaterialesNecesidades";
import { MARGEN_NECESIDADES, MARGEN_REAL, costosVariables, margenPorMes, materialesDelMargen, mesesHasta, metodoMargen } from "./margenContribucion";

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

/**
 * Los materiales salen con el método del Estado de Resultados (metodoMargen).
 * Con necesidades hace falta la sesión (lee como el Estado de Resultados).
 * @returns {Promise<{ meses: ReturnType<typeof margenPorMes>, metodo: ReturnType<typeof metodoMargen> }>} los últimos 6 meses
 */
export async function margenDeEmpresa(e, hoy, { meses: n = 6, cerradas = null, sesion = null } = {}) {
  const [{ meses, mesDe, proyectos }, config] = await Promise.all([
    cerradas || otsCerradas(e, hoy, { meses: n }),
    configMateriales(e).catch(() => ({})),
  ]);
  const metodo = metodoMargen(config);
  if (!proyectos.length) return { meses: margenPorMes([], meses), metodo };
  const necesitaReal = metodo.metodo === MARGEN_REAL;
  const [materiales, { precios }, nec] = await Promise.all([
    necesitaReal ? costoMaterialesDeOts(e, proyectos) : new Map(),
    preciosYMinimo(e, proyectos.map((p) => String(p.ot))),
    metodo.metodo === MARGEN_NECESIDADES && sesion ? necesidadesYPrecios(sesion, proyectos) : null,
  ]);
  const extras = await extrasDeOts(e, proyectos, materiales);
  const filas = proyectos.map((p) => {
    const ot = String(p.ot);
    const mes = mesDe.get(ot);
    const precio = precios.get(ot) ?? null;
    const propias = nec?.necesidades.get(Number(p.id)) || [];
    const necesidades = nec && tieneNecesidades(propias) ? materialesOtEnMes(propias, nec.precios, mes) : null;
    const mat = materialesDelMargen(metodo, { precio, real: materiales.get(ot)?.total || 0, necesidades });
    // Con el % o las necesidades, eso ya son todos los materiales: lo retirado
    // de más y las compras sin stock no se suman aparte (como el Estado de
    // Resultados); los terceros y los gastos de la OT sí.
    const x = extras.get(ot) || {};
    const ext = necesitaReal ? x : { lustrado: x.lustrado, gastos: x.gastos };
    return { ot, cliente: p.cliente || null, mes, precio, porPct: mat.porPct, variables: costosVariables({ materiales: mat.total, extras: ext }) };
  });
  return { meses: margenPorMes(filas, meses), metodo };
}

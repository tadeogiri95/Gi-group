// app/lib/finanzasResultadosServidor.js — Lee todo lo que necesita el Estado
// de Resultados y lo calcula (reglas en finanzasResultados.js). Lo usan
// /api/finanzas/resultados y, desde el 31/12 (pedido de Tadeo: "todos los
// indicadores deben ser coherentes entre sí"), el margen de contribución por
// OT del Inicio, que abre por OT el mismo resultado del mes.
// Con el pase del usuario (Finanzas es solo del Dueño). Solo servidor.
import { sbGet, sbGetAll } from "./sbHelpers";
import { logger } from "./logger";
import { materialesRealesDeOts } from "./costoRealServidor";
import { entregasEstimadas } from "./finanzasEntregasEstimadas";
import { entregasDelPlan } from "./finanzasEntregasPlan";
import { necesidadesDeEntregas } from "./finanzasMaterialesOt";
import { CLAVE_RESULTADOS, METODO_NECESIDADES, configResultados, finDeMes } from "./finanzasResultados";

export const COLUMNAS_OPS = "id,fecha,cuenta_debe,cuenta_haber,neto,total,total_ars,proyecto_id,centro_costo,estado,origen,anulada_at";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);

/** La configuración del Estado de Resultados de la empresa. */
export async function leerConfigResultados(sesion) {
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_RESULTADOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] });
  return configResultados(cfg?.[0]?.valor);
}

/** Materiales reales (MRP + de más + compras sin stock) de las OT con entregas en la ventana, por id de OT. */
async function materialesDeEntregas(sesion, ops, cuentas, otrasIds = []) {
  const ent = new Set(cuentas.filter((c) => /^ING_ENT/i.test(String(c.linea_eerr || ""))).map((c) => c.codigo));
  const ids = [...new Set([...ops.filter((o) => o.proyecto_id && (ent.has(o.cuenta_haber) || ent.has(o.cuenta_debe))).map((o) => Number(o.proyecto_id)), ...otrasIds])].slice(0, 400);
  if (!ids.length) return new Map();
  try {
    const proyectos = [];
    for (let i = 0; i < ids.length; i += 150) proyectos.push(...((await sbGetAll(`proyectos?empresa_id=eq.${sesion.empresa_id}&id=in.(${ids.slice(i, i + 150).join(",")})&select=*`, { sesion, maxFilas: 1000 })).data || []));
    const reales = await materialesRealesDeOts(sesion.empresa_id, proyectos);
    return new Map(proyectos.map((p) => [Number(p.id), reales.get(String(p.ot)) || 0]));
  } catch (err) {
    // Sin las migraciones del costo o la base no respondió: queda el %
    logger.warn(`[finanzas] resultados: materiales reales ${err?.message}`);
    return null;
  }
}

/**
 * Todo lo que entra al Estado de Resultados de los meses `meses` (AAAA-MM,
 * del más viejo al último): la base para estadoResultados y lo que la
 * pantalla lista aparte.
 * @returns {Promise<{ base: object, config: object, cuentas: object[], proyectos: object[], estimadas: object[], noEstimadas: object[], plan: { entregas: object[] } }>}
 */
export async function baseResultados(sesion, meses) {
  const e = sesion.empresa_id;
  const desde = meses[0];
  const hasta = meses[meses.length - 1];
  const [cuentas, ops, proyectos, config, centros] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,linea_eerr,atribucion&order=codigo.asc`),
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${desde}-01&fecha=lte.${finDeMes(hasta)}&select=${COLUMNAS_OPS}&order=fecha.asc,id.asc`, 200000),
    leer(sesion, `proyectos?empresa_id=eq.${e}&select=id,ot,cliente,obra,descripcion,division&order=id.asc`, 20000),
    leerConfigResultados(sesion),
    leer(sesion, `fin_centros_costo?empresa_id=eq.${e}&select=codigo,division`).catch(() => []),
  ]);
  // Las OT terminadas sin precio en el Plan, con su valor estimado (13/11)
  const [{ estimadas, noEstimadas }, plan] = await Promise.all([
    entregasEstimadas(sesion, `${desde}-01`, finDeMes(hasta)),
    // Las OT terminadas con precio sin entrega anotada (24/11)
    entregasDelPlan(sesion, `${desde}-01`, finDeMes(hasta)),
  ]);
  // Costo real de materiales de cada OT entregada (auditoría 12/11, parte 4), si el Dueño lo eligió
  const materialesOt = config.materiales_real && !config.materiales_metodo ? await materialesDeEntregas(sesion, ops || [], cuentas || [], [...estimadas, ...plan.entregas].map((x) => x.proyecto_id)) : null;
  const otrasIds = [...estimadas, ...plan.entregas].map((x) => x.proyecto_id);
  const necesidadesOt = config.materiales_metodo === METODO_NECESIDADES ? await necesidadesDeEntregas(sesion, ops || [], cuentas || [], otrasIds, proyectos || []).catch((err) => {
    // Sin las necesidades, todas las entregas van con el %
    logger.warn(`[finanzas] resultados: necesidades de las OT ${err?.message}`);
    return null;
  }) : null;
  const base = { ops: ops || [], cuentas: cuentas || [], proyectos: proyectos || [], centros: centros || [], hasta, desde, materialesPct: config.materiales_pct, materialesMetodo: config.materiales_metodo, ponderador: config.ponderador, materialesOt, necesidadesOt, entregasEstimadas: estimadas, entregasPlan: plan.entregas, excluidas: config.excluidas || [] };
  return { base, config, cuentas: cuentas || [], proyectos: proyectos || [], estimadas, noEstimadas, plan };
}

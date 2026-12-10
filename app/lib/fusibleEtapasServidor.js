// app/lib/fusibleEtapasServidor.js — Lee lo que hace falta para el fusible de
// etapas superadas (app/lib/fusibleEtapas.js) y lo calcula. Lo usan
// /api/stock/cerrados (detalle de la OT y la lista de la oficina) y
// /api/stock/planilla (el script Gypi del libro MRP).
import { sbGetAll } from "./sbHelpers";
import { CLAVE_PLANIFICACION } from "./planificacion";
import { etapasDelPlan, paramsPlanta } from "./ganttPlan";
import { piezasConManual } from "./avanceManual";
import { necesidadesPorOt, asignadoPorOt } from "./placasPorAsignar";
import { cerradosPorEtapa, etapaFusible, etapasFusible } from "./fusibleEtapas";

const LOTE = 80;
const vacio = () => ({ data: [] });
const enLista = (vals) => encodeURIComponent(`in.(${[...new Set(vals)].map((v) => `"${String(v).replace(/["\\]/g, "")}"`).join(",")})`);

async function porLotes(valores, leer) {
  const unicos = [...new Set(valores)];
  const partes = [];
  for (let i = 0; i < unicos.length; i += LOTE) partes.push(leer(enLista(unicos.slice(i, i + LOTE))));
  return (await Promise.all(partes)).flatMap((r) => r?.data || []);
}

/**
 * Lo que el fusible apaga en las OT con obra sin terminar (o solo en `ots`).
 * @param {string} empresaId
 * @param {{ sesion?: object, ots?: string[] }} [opts] sin sesion lee con service_role (script de la planilla)
 * @returns {Promise<{ cerrados: ReturnType<typeof cerradosPorEtapa>, articulos: Map<string, object> }>}
 */
export async function leerCerrados(empresaId, { sesion, ots = null } = {}) {
  const e = empresaId;
  const opts = { sesion, maxFilas: 100000 };
  const filtroOt = ots?.length ? `&ot=${enLista(ots)}` : "";
  const [nec, etapas, divisiones, cfg, arts] = await Promise.all([
    sbGetAll(`necesidades_stock?empresa_id=eq.${e}${filtroOt}&obra_terminada=not.is.true&select=ot,sku,nombre,cantidad,obra_terminada&order=ot.asc,sku.asc`, opts),
    sbGetAll(`etapas?empresa_id=eq.${e}&activa=eq.true&order=orden.asc`, { sesion }).catch(vacio),
    sbGetAll(`divisiones?empresa_id=eq.${e}&activa=eq.true&order=orden.asc`, { sesion }).catch(vacio),
    sbGetAll(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_PLANIFICACION}&select=valor`, { sesion }).catch(vacio),
    sbGetAll(`articulos_stock?empresa_id=eq.${e}&select=sku,nombre,unidad,familia,division&order=sku.asc`, { sesion, maxFilas: 30000 }),
  ]);
  const articulos = new Map((arts.data || []).map((a) => [a.sku, a]));
  for (const n of nec.data || []) if (!articulos.has(n.sku) && n.nombre) articulos.set(n.sku, { sku: n.sku, nombre: n.nombre });

  // Solo las OT que necesitan placas, fondos o cantos
  const filas = (nec.data || []).filter((n) => etapaFusible(articulos.get(n.sku) || { nombre: n.nombre }));
  const lista = [...new Set(filas.map((n) => String(n.ot)))];
  if (!lista.length) return { cerrados: [], articulos };

  // Con etapas configuradas (Configuración → Etapas), cierra la etapa de la línea que corta o cantea
  const cfgValor = cfg.data?.[0]?.valor || null;
  const params = paramsPlanta(cfgValor, etapas.data || [], divisiones.data || []);
  const { codigos, nombres } = etapasFusible(params, etapasDelPlan(cfgValor, etapas.data || [], divisiones.data || []));

  const [cambios, movs, avance, piezas, manual] = await Promise.all([
    // 213: la necesidad cambiada en Gypi manda; sin la migración, la de la planilla
    porLotes(lista, (l) => sbGetAll(`necesidades_cambios?empresa_id=eq.${e}&ot=${l}&select=id,ot,sku,cantidad,created_at`, opts).catch(vacio)),
    porLotes(lista, (l) => sbGetAll(`movimientos_stock?empresa_id=eq.${e}&ot=${l}&anulado=eq.false&tipo=in.(consumo,devolucion)&select=ot,sku,cantidad,tipo,anulado`, opts)),
    porLotes(lista, (l) => sbGetAll(`avance_etapas?empresa_id=eq.${e}&ot=${l}&select=ot,etapa,estado`, opts).catch(vacio)),
    porLotes(lista, (l) => sbGetAll(`v_avance_piezas?empresa_id=eq.${e}&ot=${l}&select=ot,etapa,total,pasaron`, opts).catch(vacio)),
    porLotes(lista, (l) => sbGetAll(`proyectos?empresa_id=eq.${e}&ot=${l}&avance_manual=not.is.null&select=ot,avance_manual`, opts).catch(vacio)),
  ]);

  const cerrados = cerradosPorEtapa({
    necesidades: necesidadesPorOt(filas, cambios),
    retirado: asignadoPorOt(movs),
    articulos,
    codigos,
    nombres,
    avance,
    piezas: piezasConManual(piezas, manual),
  });
  return { cerrados, articulos };
}

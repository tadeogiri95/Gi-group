// app/lib/fusibleEtapas.js — Fusible de etapas superadas (pedido de Tadeo,
// 03/12). El material de una OT se descuenta con lo que se retira con esa OT
// (y las placas, con el escaneo de Corte). Este es un respaldo por si eso
// falla: cuando la OT ya pasó por completo una etapa, lo que todavía "falta"
// del material de esa etapa ya no se necesita.
//
//   Corte superado (100 % escaneado, 100 % en el checkeo manual o el proceso
//   marcado terminado / aprobado / no aplica) → placas y fondos de la OT.
//   Canto superado → cantos de la OT.
//
// No descuenta dos veces: lo que falta ya es necesidad − retirado, y el
// fusible solo apaga lo que queda. Si ya se retiró todo, no cambia nada.
// Lo apagado queda como "cerrado sin consumo": el material se usó y nadie lo
// bajó del stock, así que la oficina lo puede consumir desde la lista.
// Un avance parcial (Corte al 60 %) no dispara el fusible.
// Se usa en Gypi (detalle de la OT, Tablero) y va a la planilla MRP (columna
// "CERRADO POR ETAPA (GYPI)" de fact_necesidades_stock, script Gypi).

import { claseMaterialMrp } from "./materialMrp";
import { pendienteEtapa } from "./cargaPlanta";
import { procesosDe } from "./etapasProduccion";

/** Qué etapa cierra cada clase de material. */
const ETAPA_DE_CLASE = { placa: "corte", fondo: "corte", canto: "canteado" };

/** Nombre corto de cada etapa del fusible, para mostrar y para la planilla. */
export const NOMBRE_ETAPA_FUSIBLE = { corte: "Corte", canteado: "Canto" };

const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Qué etapa de la empresa cierra cada material (09/12). Sin etapas
 * configuradas, las de siempre (etapasCodigo.corte y .canteado, con los
 * nombres "Corte" y "Canto"). Con la línea de Configuración → Etapas:
 *   placas y fondos → la etapa ligada a Corte, o la que se calcula por placas,
 *     o la que cuenta todos los paneles (la primera);
 *   cantos → la ligada a Canteado, o la que se calcula por metros de canto,
 *     o la que cuenta los paneles con canto.
 * Lo cierra con el nombre de esa etapa ("SÍ · Seccionado").
 * @param {object} params los de Planificación con params.procesos (paramsPlanta)
 * @param {Record<string, number|null>} etapasCodigo proceso → código de etapa (etapasDelPlan)
 * @returns {{ codigos: { corte: number|null, canteado: number|null }, nombres: { corte: string, canteado: string } }}
 */
export function etapasFusible(params, etapasCodigo = {}) {
  const procesos = procesosDe(params);
  if (procesos[0]?.legacy) {
    return { codigos: { corte: etapasCodigo?.corte ?? null, canteado: etapasCodigo?.canteado ?? null }, nombres: { ...NOMBRE_ETAPA_FUSIBLE } };
  }
  const buscar = (id, calculo, paneles) => procesos.find((q) => q.id === id)
    || procesos.find((q) => q.calculo === calculo)
    || procesos.find((q) => q.calculo === "paneles" && q.paneles === paneles) || null;
  const corte = buscar("corte", "placas", "todos");
  const canto = buscar("canteado", "metros_canto", "con_canto");
  const codigoDe = (q) => (q ? q.codigo ?? etapasCodigo?.[q.id] ?? null : null);
  return {
    codigos: { corte: codigoDe(corte), canteado: codigoDe(canto) },
    nombres: { corte: corte?.nombre || NOMBRE_ETAPA_FUSIBLE.corte, canteado: canto?.nombre || NOMBRE_ETAPA_FUSIBLE.canteado },
  };
}

/** A qué etapa del fusible pertenece un artículo: "corte" | "canteado" | null. */
export function etapaFusible(articulo) {
  return ETAPA_DE_CLASE[claseMaterialMrp(articulo)] || null;
}

/**
 * ¿La OT superó por completo la etapa? Solo con un dato que lo diga (proceso
 * terminado o 100 % de piezas, escaneadas o del checkeo manual); sin datos, no.
 * @param {{ ot: string, codigo: number|null, avance?: object[], piezas?: object[] }} a
 *   piezas: filas de v_avance_piezas con el checkeo manual encima (piezasConManual)
 */
export function etapaSuperada({ ot, codigo, avance = [], piezas = [] }) {
  if (codigo == null) return false;
  const fila = (avance || []).find((x) => String(x.ot) === String(ot) && Number(x.etapa) === Number(codigo));
  const p = (piezas || []).find((x) => String(x.ot) === String(ot) && Number(x.etapa) === Number(codigo));
  const conDato = (fila && ["terminada", "aprobada", "no_aplica"].includes(fila.estado)) || (p && Number(p.total) > 0);
  return Boolean(conDato) && pendienteEtapa({ ot, codigo, avance, piezas }) === 0;
}

/**
 * Lo que el fusible apaga.
 * @param {object} a
 * @param {Map<string, Map<string, number>>} a.necesidades OT → SKU → cantidad vigente (necesidadesPorOt)
 * @param {Map<string, number>} a.retirado "ot|sku" → retirado (asignadoPorOt)
 * @param {Map<string, object>} a.articulos SKU → artículo (nombre, familia, division, unidad)
 * @param {Record<string, number|null>} a.codigos etapa del plan → código de etapa (corte, canteado)
 * @param {Record<string, string>} [a.nombres] nombre de la etapa que cierra (etapasFusible); sin él, Corte y Canto
 * @param {object[]} [a.avance] avance_etapas (ot, etapa, estado)
 * @param {object[]} [a.piezas] v_avance_piezas con el checkeo manual (piezasConManual)
 * @returns {{ ot: string, sku: string, etapa: "corte"|"canteado", necesario: number, retirado: number, sinConsumo: number }[]}
 *   un renglón por cada OT · artículo de una etapa superada (sinConsumo 0 si ya se retiró todo)
 */
export function cerradosPorEtapa({ necesidades, retirado = new Map(), articulos = new Map(), codigos = {}, avance = [], piezas = [], nombres = null }) {
  const out = [];
  const superada = new Map();
  const esSuperada = (ot, etapa) => {
    const k = `${ot}|${etapa}`;
    if (!superada.has(k)) superada.set(k, etapaSuperada({ ot, codigo: codigos?.[etapa] ?? null, avance, piezas }));
    return superada.get(k);
  };
  for (const [ot, skus] of necesidades || []) {
    for (const [sku, cantidad] of skus) {
      const necesario = Number(cantidad) || 0;
      if (necesario <= 0) continue;
      const etapa = etapaFusible(articulos.get(sku) || { sku });
      if (!etapa || !esSuperada(ot, etapa)) continue;
      const ret = Number(retirado.get(`${ot}|${sku}`)) || 0;
      out.push({ ot, sku, etapa, nombreEtapa: nombres?.[etapa] || NOMBRE_ETAPA_FUSIBLE[etapa], necesario: r3(necesario), retirado: r3(ret), sinConsumo: Math.max(0, r3(necesario - ret)) });
    }
  }
  return out.sort((x, y) => x.ot.localeCompare(y.ot, "es", { numeric: true }) || x.sku.localeCompare(y.sku));
}

/** "ot|sku" → etapa, para apagar la falta en las pantallas. */
export function mapaCerrados(cerrados = []) {
  return new Map((cerrados || []).map((c) => [`${c.ot}|${c.sku}`, c.etapa]));
}

/** Lo que va a la planilla: un renglón por OT · artículo, con el texto de la columna. */
export function cerradosParaPlanilla(cerrados = []) {
  return (cerrados || []).map((c) => ({ ot: c.ot, sku: c.sku, texto: `SÍ · ${c.nombreEtapa || NOMBRE_ETAPA_FUSIBLE[c.etapa]}` }));
}

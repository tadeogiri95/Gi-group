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

/** Qué etapa cierra cada clase de material. */
const ETAPA_DE_CLASE = { placa: "corte", fondo: "corte", canto: "canteado" };

/** Nombre corto de cada etapa del fusible, para mostrar y para la planilla. */
export const NOMBRE_ETAPA_FUSIBLE = { corte: "Corte", canteado: "Canto" };

const r3 = (n) => Math.round(n * 1000) / 1000;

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
 * @param {object[]} [a.avance] avance_etapas (ot, etapa, estado)
 * @param {object[]} [a.piezas] v_avance_piezas con el checkeo manual (piezasConManual)
 * @returns {{ ot: string, sku: string, etapa: "corte"|"canteado", necesario: number, retirado: number, sinConsumo: number }[]}
 *   un renglón por cada OT · artículo de una etapa superada (sinConsumo 0 si ya se retiró todo)
 */
export function cerradosPorEtapa({ necesidades, retirado = new Map(), articulos = new Map(), codigos = {}, avance = [], piezas = [] }) {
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
      out.push({ ot, sku, etapa, necesario: r3(necesario), retirado: r3(ret), sinConsumo: Math.max(0, r3(necesario - ret)) });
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
  return (cerrados || []).map((c) => ({ ot: c.ot, sku: c.sku, texto: `SÍ · ${NOMBRE_ETAPA_FUSIBLE[c.etapa]}` }));
}

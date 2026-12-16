// app/lib/otSugerida.js — ⭐ La OT sugerida al retirar material (plan de
// control de inventario del 15/12, parte 5). El 73% de los consumos se
// cargaban sin OT; con el artículo ya elegido, Gypi propone las OT que más
// probablemente lo llevan, así elegirla es un toque.
//
// Candidatas: OT activas que necesitan el artículo (necesidades del MRP, con
// los cambios a mano de la 213) y a las que todavía les falta retirar.
// Orden:
//   1. las que se están trabajando en planta (escaneos de piezas o etapas en
//      los últimos 14 días), la más reciente primero;
//   2. la de entrega más cercana;
//   3. la que más falta.
// Se muestran hasta 3.

import { necesidadVigente } from "./consumoOt";

export const DIAS_EN_PLANTA = 14;
export const MAX_SUGERIDAS = 3;

const r3 = (n) => Math.round(n * 1000) / 1000;
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * @param {object} d
 * @param {string} d.sku
 * @param {object[]} d.necesidades filas de necesidades_stock de ese artículo (ot, sku, cantidad, obra_terminada)
 * @param {object[]} [d.cambios] necesidades_cambios de ese artículo (213)
 * @param {object[]} [d.movimientos] consumos y devoluciones de ese artículo con OT
 * @param {object[]} d.activas proyectos activos (ot, cliente, obra, fecha_entrega)
 * @param {Map<string, string>} [d.actividad] ot → último escaneo o avance (ISO)
 * @param {string} d.hoy YYYY-MM-DD
 * @returns {{ ot, cliente, obra, fecha_entrega, necesario, retirado, falta, en_planta, ultima_actividad }[]} todas las candidatas, ordenadas (mostrar las primeras MAX_SUGERIDAS)
 */
export function sugerirOts({ sku, necesidades = [], cambios = [], movimientos = [], activas = [], actividad = new Map(), hoy }) {
  const activa = new Map(activas.filter((p) => p?.ot != null).map((p) => [String(p.ot).trim(), p]));
  const porOt = new Map();
  for (const n of necesidades) {
    const ot = String(n?.ot ?? "").trim();
    if (!ot || n.obra_terminada === true || String(n.sku) !== String(sku) || !activa.has(ot)) continue;
    if (!porOt.has(ot)) porOt.set(ot, { nec: [], cam: [] });
    porOt.get(ot).nec.push(n);
  }
  for (const c of cambios) {
    const ot = String(c?.ot ?? "").trim();
    if (porOt.has(ot) && String(c.sku) === String(sku)) porOt.get(ot).cam.push(c);
  }
  const retirado = new Map();
  for (const m of movimientos) {
    const ot = String(m?.ot ?? "").trim();
    if (!ot || m.anulado || String(m.sku) !== String(sku) || (m.tipo !== "consumo" && m.tipo !== "devolucion")) continue;
    retirado.set(ot, r3((retirado.get(ot) || 0) + (m.tipo === "devolucion" ? -1 : 1) * Math.abs(num(m.cantidad))));
  }
  const limite = new Date(`${hoy}T12:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() - DIAS_EN_PLANTA);
  const desde = limite.toISOString().slice(0, 10);

  const lista = [];
  for (const [ot, { nec, cam }] of porOt) {
    const necesario = necesidadVigente(nec, cam).get(String(sku))?.cantidad || 0;
    const ret = retirado.get(ot) || 0;
    const falta = r3(necesario - ret);
    if (!(falta > 0)) continue;
    const p = activa.get(ot);
    const ultima = actividad.get(ot) || null;
    lista.push({
      ot, cliente: p.cliente || null, obra: p.obra || null, fecha_entrega: p.fecha_entrega || null,
      necesario: r3(necesario), retirado: r3(ret), falta,
      en_planta: !!ultima && String(ultima).slice(0, 10) >= desde, ultima_actividad: ultima,
    });
  }
  lista.sort((a, b) => (b.en_planta - a.en_planta)
    || (a.en_planta && b.en_planta ? String(b.ultima_actividad).localeCompare(String(a.ultima_actividad)) : 0)
    || String(a.fecha_entrega || "9999").localeCompare(String(b.fecha_entrega || "9999"))
    || b.falta - a.falta
    || a.ot.localeCompare(b.ot, "es", { numeric: true }));
  return lista;
}

/** Último escaneo o avance de cada OT (lo más nuevo de las dos listas). */
export function ultimaActividad(pasos = [], avances = []) {
  const out = new Map();
  const ver = (ot, at) => {
    const k = String(ot ?? "").trim();
    if (!k || !at) return;
    if (!out.has(k) || String(at) > out.get(k)) out.set(k, String(at));
  };
  for (const p of pasos) ver(p?.ot, p?.created_at);
  for (const a of avances) ver(a?.ot, a?.updated_at || a?.terminada_at);
  return out;
}

const dm = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");
const cant = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });

/** Por qué se sugiere, dicho simple. */
export function porQueSugerida(s, unidad = "") {
  const u = unidad ? ` ${unidad}` : "";
  const partes = [`le faltan ${cant(s.falta)}${u}`];
  if (s.en_planta) partes.push(`se está trabajando (último escaneo ${dm(String(s.ultima_actividad).slice(0, 10))})`);
  else if (s.fecha_entrega) partes.push(`entrega ${dm(s.fecha_entrega)}`);
  return partes.join(" · ");
}

/**
 * ¿La OT elegida lleva este artículo? Si no lo lleva (o ya retiró todo) y
 * hay otra sugerida, se avisa antes de registrar.
 * @param {string|null} ot la elegida
 * @param {{ sugeridas: object[], ots_con_falta: string[] }|null} r respuesta de /api/stock/ot-sugerida
 * @returns {object|null} la sugerida a proponer, o null si está bien
 */
export function otraSugerida(ot, r) {
  const sugeridas = r?.sugeridas || [];
  if (!ot || !sugeridas.length) return null;
  const k = String(ot).trim();
  if ((r.ots_con_falta || []).includes(k) || sugeridas.some((s) => s.ot === k)) return null;
  return sugeridas[0];
}

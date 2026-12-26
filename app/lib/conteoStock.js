// app/lib/conteoStock.js — 🔢 Contar stock (plan de control de inventario del
// 15/12, parte 2; migración 243).
//
// Cualquiera de la empresa escanea un artículo y anota cuánto hay en el
// estante, sin ver antes lo que dice Gypi (conteo "a ciegas": así no se copia
// el número). Gypi compara con lo que tenía (planilla + lo cargado después,
// como el aviso de la parte 1) y, si no coincide, carga solo el ajuste. Cada
// conteo queda anotado aunque coincida: con eso se mide qué tan exacto es el
// inventario.
//
// Qué conviene contar primero (paraContar):
//   1. lo que está en negativo (un número imposible: seguro está mal);
//   2. lo que se retiró en los últimos días y quedó en cero o menos;
//   3. lo de más valor que no se contó en el último mes.
// Lo que ya se contó en la última semana no se vuelve a pedir.
// Aquí solo están las reglas; la base la lee /api/stock/conteo.

import { leerCantidadMovimiento } from "./movimientosStock";

const r3 = (n) => Math.round(n * 1000) / 1000;

/** Hasta cuántos artículos se cuentan de una vez. */
export const MAX_CONTEO = 50;
/** Cuántos se sugieren para contar. */
export const MAX_PARA_CONTAR = 20;
/** Lo contado hace menos de esto no se vuelve a sugerir. */
export const DIAS_YA_CONTADO = 7;
/** Lo de más valor se vuelve a contar pasado este tiempo. */
export const DIAS_RECONTAR_VALOR = 30;
/** Retiros que cuentan como "recientes". */
export const DIAS_RETIROS = 14;

/** Lo que se escribió al contar: un número, 0 si no hay ninguno, o null si no se entiende. */
export function leerContado(texto) {
  const t = String(texto ?? "").trim();
  return /^0+([.,]0*)?$/.test(t) ? 0 : leerCantidadMovimiento(t);
}

/** contado − sistema, redondeado. */
export const diferenciaConteo = (contado, sistema) => r3((Number(contado) || 0) - (Number(sistema) || 0));

/** ¿Coincide? (diferencia menor a una milésima) */
export const coincide = (dif) => Math.abs(Number(dif) || 0) < 0.0005;

const num = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 }) : "—");

/** La nota del ajuste que se carga solo. */
export function notaAjusteConteo(contado, sistema) {
  return `Conteo físico: había ${num(contado)}, Gypi tenía ${num(sistema)}`;
}

/** El resultado dicho simple. */
export function textoResultado(r) {
  const u = r?.unidad ? ` ${r.unidad}` : "";
  if (coincide(r?.diferencia)) return `Coincide con Gypi: ${num(r.contado)}${u}.`;
  const signo = r.diferencia > 0 ? "+" : "";
  return `Gypi tenía ${num(r.sistema)}${u} y contaste ${num(r.contado)}${u}. Se corrigió ${signo}${num(r.diferencia)}${u}.`;
}

const diasEntre = (desde, hasta) => (new Date(hasta).getTime() - new Date(desde).getTime()) / 86400000;

/**
 * Lo que conviene contar, en orden, con el motivo.
 * @param {{ articulos: object[], hay: Map<string, number>, retiros: object[], conteos: object[], hoy?: string }} datos
 *   articulos: articulos_stock activos (sku, nombre, unidad, ultimo_precio)
 *   hay: sku → stock en vivo
 *   retiros: consumos recientes (sku, fecha)
 *   conteos: conteos recientes (sku, created_at)
 */
export function paraContar({ articulos = [], hay = new Map(), retiros = [], conteos = [], hoy = new Date().toISOString() } = {}, max = MAX_PARA_CONTAR) {
  const ultimoConteo = new Map();
  for (const c of conteos || []) {
    const t = c?.created_at || c?.fecha;
    if (c?.sku && t && (!ultimoConteo.has(c.sku) || t > ultimoConteo.get(c.sku))) ultimoConteo.set(c.sku, t);
  }
  const retirado = new Set((retiros || []).map((m) => m?.sku).filter(Boolean));
  const contadoHace = (sku) => (ultimoConteo.has(sku) ? diasEntre(ultimoConteo.get(sku), hoy) : Infinity);

  const candidatos = [];
  for (const a of articulos || []) {
    if (!a?.sku || a.activo === false) continue;
    const cantidad = Number(hay.get(a.sku) ?? a.stock) || 0;
    const hace = contadoHace(a.sku);
    if (hace < DIAS_YA_CONTADO) continue;
    const valor = Math.max(0, cantidad) * (Number(a.ultimo_precio) || 0);
    let prioridad = null;
    let motivo = null;
    if (cantidad < 0) { prioridad = 1; motivo = "En negativo"; }
    else if (retirado.has(a.sku) && cantidad <= 0) { prioridad = 2; motivo = "Se retiró y Gypi dice que no queda"; }
    else if (valor > 0 && hace >= DIAS_RECONTAR_VALOR) { prioridad = 3; motivo = hace === Infinity ? "Mucho valor, nunca se contó" : "Mucho valor, hace más de un mes que no se cuenta"; }
    if (!prioridad) continue;
    candidatos.push({ sku: a.sku, nombre: a.nombre || a.sku, unidad: a.unidad || null, motivo, prioridad, cantidad, valor });
  }
  candidatos.sort((x, y) => x.prioridad - y.prioridad || (x.prioridad === 1 ? x.cantidad - y.cantidad : y.valor - x.valor) || String(x.nombre).localeCompare(String(y.nombre)));
  // El valor sirve para ordenar; no sale de acá (el operario no ve precios)
  return candidatos.slice(0, max).map(({ valor: _v, cantidad: _c, ...c }) => c);
}

/**
 * Qué tan exacto es el inventario: de los conteos, cuántos coincidieron.
 * @returns {{ conteos: number, coinciden: number, pct: number|null }}
 */
export function exactitud(conteos = []) {
  const lista = (conteos || []).filter((c) => c && c.diferencia !== undefined && c.diferencia !== null);
  const ok = lista.filter((c) => coincide(c.diferencia)).length;
  return { conteos: lista.length, coinciden: ok, pct: lista.length ? Math.round((ok / lista.length) * 100) : null };
}

/**
 * B5 (auditoría 17/12): cuántos artículos contar por día entre todos. Cinco
 * llevan unos 5 minutos y alcanzan para medir la exactitud cada semana.
 */
export const META_CONTEO_DIARIA = 5;

/** Sábado y domingo no se recuerda (fecha AAAA-MM-DD). */
export const esFinDeSemana = (fecha) => {
  const d = new Date(`${String(fecha).slice(0, 10)}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};

/**
 * El recordatorio de conteo del día, o null si no hace falta: ya se llegó
 * a la meta, es fin de semana o no hay nada urgente para contar.
 * @param {{ contadosHoy: number, paraContar: object[], hoy: string, meta?: number }} datos
 * @returns {{ faltan: number, contados: number, meta: number, primeros: string[], texto: string }|null}
 */
export function recordatorioConteo({ contadosHoy = 0, paraContar: lista = [], hoy, meta = META_CONTEO_DIARIA } = {}) {
  const contados = Math.max(0, Number(contadosHoy) || 0);
  if (contados >= meta || !hoy || esFinDeSemana(hoy) || !(lista || []).length) return null;
  const faltan = Math.min(meta - contados, lista.length);
  return {
    faltan,
    contados,
    meta,
    primeros: lista.slice(0, 3).map((a) => a.nombre || a.sku),
    texto: contados > 0
      ? `Hoy van ${contados} de ${meta}: faltan ${faltan} ${faltan === 1 ? "artículo" : "artículos"}`
      : `Contá ${faltan} ${faltan === 1 ? "artículo" : "artículos"} hoy (unos ${faltan} minutos)`,
  };
}

/**
 * U3 (auditoría 22/12): el conteo guiado. Los artículos que más se retiran son
 * los que más conviene tener bien: se cuentan de a uno, todos seguidos o de a
 * ratos y entre varios. Con todos contados en el último mes, la guía se va y
 * vuelve al mes siguiente.
 */
export const MAX_GUIADO = 20;
/** Los más usados salen de los retiros de estos días. */
export const DIAS_MAS_USADOS = 90;

/**
 * @param {{ articulos: object[], retiros: object[], conteos: object[] }} datos
 *   articulos: activos (sku, nombre, unidad, familia, foto_url)
 *   retiros: consumos de los últimos 90 días (sku)
 *   conteos: los del último mes (sku)
 * @returns {{ total: number, contados: number, articulos: object[] }} ordenados
 *   por familia, para recorrer el depósito sin ir y venir
 */
export function conteoGuiado({ articulos = [], retiros = [], conteos = [] } = {}, max = MAX_GUIADO) {
  const veces = new Map();
  for (const m of retiros || []) if (m?.sku) veces.set(m.sku, (veces.get(m.sku) || 0) + 1);
  const contado = new Set((conteos || []).map((c) => c?.sku));
  const es = (a, b) => String(a || "").localeCompare(String(b || ""), "es");
  const lista = (articulos || [])
    .filter((a) => a?.sku && a.activo !== false && veces.has(a.sku))
    .sort((a, b) => veces.get(b.sku) - veces.get(a.sku) || es(a.sku, b.sku))
    .slice(0, max)
    .sort((a, b) => es(a.familia, b.familia) || es(a.nombre, b.nombre))
    .map((a) => ({ sku: a.sku, nombre: a.nombre || a.sku, unidad: a.unidad || null, foto_url: a.foto_url || null, veces: veces.get(a.sku), contado: contado.has(a.sku) }));
  return { total: lista.length, contados: lista.filter((a) => a.contado).length, articulos: lista };
}

/** Lo que falta contar de la guía ([] si no hay guía o ya está completa). */
export const pendientesGuiado = (guiado) => (guiado?.articulos || []).filter((a) => !a.contado);

/** Sin contar en estos días, gerencia recibe el aviso de los lunes. */
export const DIAS_AVISO_SIN_CONTAR = 7;

/** El aviso de los lunes a gerencia, o null si se contó en la última semana (fechas AAAA-MM-DD). */
export function avisoSinContar(ultimo, hoy) {
  const dias = ultimo ? Math.round(diasEntre(`${String(ultimo).slice(0, 10)}T12:00:00Z`, `${hoy}T12:00:00Z`)) : null;
  if (dias !== null && dias < DIAS_AVISO_SIN_CONTAR) return null;
  return {
    title: dias === null ? "🔢 Todavía no se contó stock" : `🔢 Hace ${dias} días que no se cuenta stock`,
    body: "Pedile a alguien que cuente 5 artículos hoy: Materiales → Contar. Toma unos 5 minutos.",
  };
}

// app/lib/variacionesStock.js — 📈 Variaciones del stock e historial de un
// artículo (plan de control de inventario del 15/12, parte 4).
//
// Informe de variaciones entre dos días (desde y hasta, inclusive):
//   al inicio    = lo que había al final del día anterior a "desde"
//                  (foto de la noche, como 📊 Inventario valorizado)
//   + entradas   = ingresos y devoluciones cargados en Gypi en el período
//   − salidas    = consumos cargados en Gypi en el período
//   ± ajustes    = ajustes (los conteos físicos dejan un ajuste)
//   al final     = lo que había al final de "hasta" (hoy: stock en vivo)
//   sin explicar = al final − (al inicio + entradas − salidas ± ajustes):
//                  lo que cambió sin pasar por Gypi (cargado a mano en la
//                  planilla MRP) o lo que no se cargó en ningún lado.
// Valores: precio unitario sin IVA de la última compra hasta "hasta" (la
// misma regla que el inventario valorizado).
//
// Historial (kardex) de un artículo: al inicio, cada movimiento de Gypi con
// quién, cuándo y la OT, con el saldo que va quedando, y al final la
// diferencia con lo que dice la planilla.

import { efectoMovimiento, ultimoPrecioHasta } from "./inventarioValorizado";
import { ESTILO, armarXlsx } from "./xlsxSimple";

const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;

/** El día anterior (YYYY-MM-DD). */
export function diaAnterior(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Primer día del mes de una fecha. */
export const inicioDeMes = (fecha) => `${fecha.slice(0, 7)}-01`;

/** ¿Este ajuste lo dejó un conteo físico? (nota de app/lib/conteoStock.js) */
export const esDeConteo = (m) => m?.tipo === "ajuste" && /^conteo f[ií]sico/i.test(String(m.notas || ""));

/**
 * Entradas, salidas y ajustes de cada artículo.
 * @param {object[]} movimientos
 * @returns {Map<string, { entradas: number, salidas: number, ajustes: number, conteos: number, movimientos: number }>}
 */
export function sumarMovimientos(movimientos = []) {
  const res = new Map();
  for (const m of movimientos) {
    if (!m?.sku || m.anulado) continue;
    const ef = efectoMovimiento(m);
    if (!res.has(m.sku)) res.set(m.sku, { entradas: 0, salidas: 0, ajustes: 0, conteos: 0, movimientos: 0 });
    const s = res.get(m.sku);
    s.movimientos += 1;
    if (m.tipo === "ingreso" || m.tipo === "devolucion") s.entradas = r3(s.entradas + ef);
    else if (m.tipo === "consumo") s.salidas = r3(s.salidas - ef);
    else if (m.tipo === "ajuste") {
      s.ajustes = r3(s.ajustes + ef);
      if (esDeConteo(m)) s.conteos += 1;
    }
  }
  return res;
}

function preciosPorSku(precios = []) {
  const porSku = new Map();
  for (const p of precios) {
    if (!p?.sku) continue;
    if (!porSku.has(p.sku)) porSku.set(p.sku, []);
    porSku.get(p.sku).push(p);
  }
  return porSku;
}

/**
 * El informe de variaciones.
 * @param {{ desde: string, hasta: string, articulos: object[], inicial: Map<string, number>, final: Map<string, number>, movimientos: object[], precios: object[] }} d
 */
export function variaciones({ desde, hasta, articulos = [], inicial = new Map(), final = new Map(), movimientos = [], precios = [] }) {
  const datos = new Map(articulos.map((a) => [a.sku, a]));
  const porSku = preciosPorSku(precios);
  const sumas = sumarMovimientos(movimientos);
  const skus = new Set([...inicial.keys(), ...final.keys(), ...sumas.keys()]);
  const filas = [];
  const t = { valor_inicial: 0, valor_final: 0, entradas: 0, salidas: 0, ajustes: 0, sin_explicar: 0 };
  let conSinExplicar = 0;
  let sinPrecio = 0;
  for (const sku of skus) {
    const ini = r3(Number(inicial.get(sku)) || 0);
    const fin = r3(Number(final.get(sku)) || 0);
    const s = sumas.get(sku) || { entradas: 0, salidas: 0, ajustes: 0, conteos: 0, movimientos: 0 };
    if (!ini && !fin && !s.movimientos) continue;
    const sinExplicar = r3(fin - (ini + s.entradas - s.salidas + s.ajustes));
    if (ini === fin && !s.movimientos) continue; // no se movió
    const a = datos.get(sku) || { sku };
    const p = ultimoPrecioHasta(porSku.get(sku), hasta);
    let precio = p ? Number(p.precio_ars) : null;
    if (precio === null && Number(a.ultimo_precio) > 0) precio = Number(a.ultimo_precio);
    const v = (c) => (precio === null ? null : r2(c * precio));
    const fila = {
      sku, nombre: a.nombre || null, unidad: a.unidad || null, division: a.division || null,
      inicial: ini, entradas: s.entradas, salidas: s.salidas, ajustes: s.ajustes, conteos: s.conteos, final: fin,
      variacion: r3(fin - ini), sin_explicar: sinExplicar, precio: precio === null ? null : r2(precio),
      valor_variacion: v(fin - ini), valor_sin_explicar: v(sinExplicar), movimientos: s.movimientos,
    };
    if (sinExplicar) conSinExplicar += 1;
    if (precio === null) sinPrecio += 1;
    else {
      // Como el inventario valorizado: lo negativo no suma
      t.valor_inicial += Math.max(0, ini) * precio;
      t.valor_final += Math.max(0, fin) * precio;
      t.entradas += s.entradas * precio;
      t.salidas += s.salidas * precio;
      t.ajustes += s.ajustes * precio;
      t.sin_explicar += sinExplicar * precio;
    }
    filas.push(fila);
  }
  filas.sort((x, y) => Math.abs(y.valor_variacion ?? 0) - Math.abs(x.valor_variacion ?? 0)
    || Math.abs(y.variacion) - Math.abs(x.variacion)
    || String(x.nombre || x.sku).localeCompare(String(y.nombre || y.sku), "es"));
  return {
    desde, hasta, filas,
    totales: Object.fromEntries(Object.entries(t).map(([k, n]) => [k, r2(n)])),
    articulos: filas.length,
    con_sin_explicar: conSinExplicar,
    sin_precio: sinPrecio,
  };
}

/** Filtra el informe: texto (nombre o código) y "solo lo que no cierra". */
export function filtrarVariaciones(filas = [], { texto = "", soloSinExplicar = false } = {}) {
  const t = texto.trim().toLowerCase();
  return filas.filter((f) => (!soloSinExplicar || f.sin_explicar)
    && (!t || [f.nombre, f.sku].some((x) => String(x || "").toLowerCase().includes(t))));
}

const TIPO = {
  ingreso: { icono: "📥", nombre: "Ingreso" },
  devolucion: { icono: "↩️", nombre: "Devolución" },
  consumo: { icono: "📤", nombre: "Consumo" },
  ajuste: { icono: "⚖️", nombre: "Ajuste" },
  conteo: { icono: "🔢", nombre: "Conteo físico" },
};

/**
 * Historial de un artículo: cada movimiento con el saldo que deja.
 * @param {{ inicial: number, final: number, movimientos: object[] }} d movimientos del artículo, en orden
 * @returns {{ inicial, final, lineas: object[], saldo_gypi: number, sin_explicar: number }}
 */
export function kardex({ inicial = 0, final = 0, movimientos = [] }) {
  let saldo = r3(Number(inicial) || 0);
  const lineas = [];
  for (const m of movimientos) {
    if (!m || m.anulado) continue;
    const ef = efectoMovimiento(m);
    saldo = r3(saldo + ef);
    const tipo = esDeConteo(m) ? "conteo" : m.tipo;
    lineas.push({
      id: m.id, tipo, icono: TIPO[tipo]?.icono || "•", nombre: TIPO[tipo]?.nombre || m.tipo,
      fecha: m.fecha || String(m.created_at || "").slice(0, 10) || null, created_at: m.created_at || null,
      cantidad: r3(ef), saldo, quien: m.empleado_nombre || null, ot: m.ot || null,
      proveedor: m.proveedor || null, notas: m.notas || null,
    });
  }
  return { inicial: r3(Number(inicial) || 0), final: r3(Number(final) || 0), lineas, saldo_gypi: saldo, sin_explicar: r3((Number(final) || 0) - saldo) };
}

/** La diferencia sin explicar, dicha simple. */
export function textoSinExplicar(n, unidad = "") {
  const c = r3(Number(n) || 0);
  if (!c) return "Todo cierra: cada cambio pasó por Gypi.";
  const u = unidad ? ` ${unidad}` : "";
  const cant = Math.abs(c).toLocaleString("es-AR", { maximumFractionDigits: 3 });
  return c > 0
    ? `Hay ${cant}${u} de más que no pasaron por Gypi (por ejemplo, un ingreso cargado a mano en la planilla).`
    : `Faltan ${cant}${u} que no pasaron por Gypi (por ejemplo, un consumo cargado a mano en la planilla o algo que salió sin cargar).`;
}

const dma = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : "");

/** El .xlsx del informe (números como números). */
export function variacionesXlsx(inf, { empresa = "" } = {}) {
  const N = (v) => (v === null || v === undefined ? "" : { v, estilo: ESTILO.numero });
  const B = (v) => ({ v, estilo: ESTILO.negrita });
  const filas = [
    [{ v: `Variaciones del stock${empresa ? ` · ${empresa}` : ""}`, estilo: ESTILO.titulo }],
    [`Del ${dma(inf.desde)} al ${dma(inf.hasta)} · "Sin explicar" = lo que cambió sin pasar por Gypi`],
    [],
    ["Código", "Artículo", "Unidad", "Al inicio", "Entradas", "Salidas", "Ajustes", "Al final", "Variación", "Sin explicar", "Precio unit. sin IVA", "Variación $", "Sin explicar $"].map(B),
  ];
  for (const f of inf.filas || []) {
    filas.push([f.sku, f.nombre || "", f.unidad || "", N(f.inicial), N(f.entradas), N(f.salidas), N(f.ajustes), N(f.final), N(f.variacion), N(f.sin_explicar), N(f.precio), N(f.valor_variacion), N(f.valor_sin_explicar)]);
  }
  const t = inf.totales || {};
  filas.push([]);
  filas.push([B("Valor al inicio"), "", "", { v: t.valor_inicial, estilo: ESTILO.numeroNegrita }]);
  filas.push([B("Entradas $"), "", "", { v: t.entradas, estilo: ESTILO.numeroNegrita }]);
  filas.push([B("Salidas $"), "", "", { v: t.salidas, estilo: ESTILO.numeroNegrita }]);
  filas.push([B("Ajustes $"), "", "", { v: t.ajustes, estilo: ESTILO.numeroNegrita }]);
  filas.push([B("Sin explicar $"), "", "", { v: t.sin_explicar, estilo: ESTILO.numeroNegrita }]);
  filas.push([B("Valor al final"), "", "", { v: t.valor_final, estilo: ESTILO.numeroNegrita }]);
  return armarXlsx([{ nombre: "Variaciones", filas, anchos: [14, 40, 8, 11, 11, 11, 11, 11, 11, 12, 14, 14, 14] }]);
}

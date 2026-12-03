// app/lib/placasPorAsignar.js — Placas cortadas sin OT (pedido de Tadeo,
// 03/12). El operario solo registra las placas que cortó (Retirar material →
// 🪚 Placas cortadas): quedan como consumo "por asignar", sin OT, y el stock
// baja en el momento. La oficina, en Materiales → 🪚 Placas por asignar, ve
// el reparto que arma Gypi con los escaneos de Corte y lo confirma con un
// botón (Tadeo eligió que lo confirme la oficina, como el Canto usado).
//
// Cómo se reparte una placa entre las OT:
//   avance  = m² de las piezas de ese material ya escaneadas en Corte
//             / m² de todas las piezas de ese material en la OT
//             (sin medidas, se cuentan piezas);
//   le toca = lo que la OT necesita de esa placa × avance;
//   falta   = le toca − lo que ya tiene asignado (retiros menos devoluciones).
//   Si lo por asignar alcanza, cada OT recibe lo que le falta y el resto
//   espera a los próximos escaneos; si no alcanza, se reparte según lo que le
//   falta a cada una. Siempre con un decimal.
//
// Qué placa del MRP es el material de una pieza ("MDF 18 BLANCO"):
//   1. la placa de las necesidades de esa OT que coincide (espesor y palabras);
//   2. la que la oficina eligió antes para ese material (placa_articulos, 224);
//   3. la única del catálogo que coincide.
// Si no hay una sola, la oficina la elige y Gypi la recuerda.
//
// Al asignar, el consumo por asignar se anula y se crean los consumos con su
// OT (misma fecha y quién cortó); lo que no se asignó queda por asignar. El
// script "Gypi" del libro MRP borra los anulados y anota los nuevos.

import { MOTIVO_PLACAS_POR_ASIGNAR, PREFIJO_SIN_OT } from "./movimientosStock";
import { necesidadVigente } from "./consumoOt";
import { aDecimas } from "./repartoPlacas";

/** El motivo "sin OT" de las placas que corta el operario. */
export const MOTIVO_POR_ASIGNAR = MOTIVO_PLACAS_POR_ASIGNAR;
/** Así empiezan las notas de un consumo por asignar. */
export const PREFIJO_POR_ASIGNAR = `${PREFIJO_SIN_OT}${MOTIVO_POR_ASIGNAR}`;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r3 = (n) => Math.round(n * 1000) / 1000;
const r1 = (n) => Math.round(n * 10) / 10;
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

/** ¿Es un consumo de placas que todavía no se asignó a ninguna OT? */
export function esPorAsignar(m) {
  return !!m && m.tipo === "consumo" && !m.anulado && !String(m.ot ?? "").trim() && String(m.notas || "").startsWith(PREFIJO_POR_ASIGNAR);
}

/** La etapa de Corte entre las que se escanean por pieza: la que se llama Corte o Seccionado; si no, la primera. */
export function etapaCorte(reglas = []) {
  const lista = (reglas || []).filter(Boolean);
  return lista.find((r) => /CORT|SECCION/.test(norm(r.nombre))) || lista.find((r) => !r.porLados) || null;
}

/** El material como clave: sin tildes, en mayúsculas y sin espacios de más. */
export const claveMaterial = (material) => norm(material).slice(0, 120);

/** Espesor en mm: "18 MM", "18MM" o, si no, el primer número suelto entre 2 y 40 ("MDF 18 BLANCO"). */
export function espesorDe(texto) {
  const t = norm(texto);
  const mm = t.match(/(\d+(?:[.,]\d+)?)\s*MM\b/);
  if (mm) return Number(mm[1].replace(",", "."));
  for (const p of t.split(/[\s/x×-]+/)) {
    if (/^\d+(?:[.,]\d+)?$/.test(p)) {
      const n = Number(p.replace(",", "."));
      if (n >= 2 && n <= 40) return n;
    }
  }
  return null;
}

const VACIAS = new Set(["MM", "DE", "SOBRE", "CON", "PLACA", "PLACAS", "UN", "X", "Y", "EN", "LA", "EL"]);
/** La raíz de una palabra, para que BLANCO = BLANCA = BLANCOS. */
const raiz = (p) => (p.length > 4 ? p.replace(/(ES|S)$/, "").replace(/[AEO]$/, "") : p);

/** Palabras que dicen algo (color, tipo de placa): sin números ni relleno. */
export function palabras(texto) {
  return new Set(norm(texto).split(/[^A-Z0-9]+/).filter((p) => p.length >= 2 && !/^\d/.test(p) && !VACIAS.has(p)).map(raiz));
}

/** Cuántas palabras del material tiene la placa; -1 si el espesor no coincide. */
export function parecido(material, articulo) {
  const eM = espesorDe(material);
  const eA = espesorDe(articulo?.nombre);
  if (eM != null && eA != null && Math.abs(eM - eA) > 0.01) return -1;
  const pA = palabras(articulo?.nombre);
  let n = 0;
  for (const p of palabras(material)) if (pA.has(p)) n += 1;
  return n;
}

/** El que más se parece, si hay uno solo con más que los demás (y al menos una palabra si hay varios). */
function mejor(material, candidatos) {
  const conPuntos = candidatos.map((a) => ({ a, p: parecido(material, a) })).filter((x) => x.p >= 0).sort((x, y) => y.p - x.p);
  if (!conPuntos.length) return { elegido: null, opciones: [] };
  if (conPuntos.length === 1) return { elegido: conPuntos[0].a, opciones: [conPuntos[0].a] };
  if (conPuntos[0].p > 0 && conPuntos[0].p > conPuntos[1].p) return { elegido: conPuntos[0].a, opciones: conPuntos.map((x) => x.a) };
  return { elegido: null, opciones: conPuntos.filter((x) => x.p === conPuntos[0].p).map((x) => x.a) };
}

/**
 * Qué placa del MRP es el material de una pieza.
 * @param {{ material: string, deLaOt: object[], recordados: Map<string,string>, catalogo: object[] }} datos
 *   deLaOt = las placas que esa OT tiene en sus necesidades; catalogo = todas las placas activas
 * @returns {{ sku: string|null, por: "necesidad"|"recordado"|"unico"|null, opciones: object[] }}
 */
export function placaDelMaterial({ material, deLaOt = [], recordados = new Map(), catalogo = [] }) {
  const deOt = mejor(material, deLaOt);
  if (deOt.elegido) return { sku: deOt.elegido.sku, por: "necesidad", opciones: deOt.opciones };
  const rec = recordados.get(claveMaterial(material));
  if (rec) return { sku: rec, por: "recordado", opciones: deOt.opciones };
  // Sin palabras en común con el catálogo no se adivina: hay demasiadas placas
  const cat = mejor(material, catalogo);
  if (cat.elegido && parecido(material, cat.elegido) > 0) return { sku: cat.elegido.sku, por: "unico", opciones: cat.opciones };
  return { sku: null, por: null, opciones: deOt.opciones.length ? deOt.opciones : cat.opciones.slice(0, 20) };
}

/**
 * Avance del corte de cada placa en cada OT.
 * @param {{ piezas: object[], cortadas: Set<number>, skuDe: (ot: string, material: string) => string|null }} datos
 *   piezas = piezas_ot (id, ot, material, l1, l2), una fila por unidad
 * @returns {Map<string, { ot, sku, piezas, cortadas, m2, m2Cortados, avance }>} clave `${ot}|${sku}`
 */
export function avanceCorte({ piezas = [], cortadas = new Set(), skuDe = () => null }) {
  const out = new Map();
  for (const p of piezas || []) {
    const ot = String(p?.ot ?? "");
    if (!ot || !p.material) continue;
    const sku = skuDe(ot, p.material);
    if (!sku) continue;
    const k = `${ot}|${sku}`;
    const f = out.get(k) || { ot, sku, piezas: 0, cortadas: 0, m2: 0, m2Cortados: 0, sinMedida: false, avance: 0 };
    const m2 = num(p.l1) > 0 && num(p.l2) > 0 ? (num(p.l1) * num(p.l2)) / 1e6 : 0;
    if (!m2) f.sinMedida = true;
    const hecha = cortadas.has(Number(p.id));
    f.piezas += 1;
    f.m2 += m2;
    if (hecha) { f.cortadas += 1; f.m2Cortados += m2; }
    out.set(k, f);
  }
  for (const f of out.values()) {
    // Con alguna pieza sin medidas no se puede comparar m²: se cuentan piezas
    f.avance = !f.sinMedida && f.m2 > 0 ? f.m2Cortados / f.m2 : f.piezas ? f.cortadas / f.piezas : 0;
    f.avance = Math.min(1, Math.round(f.avance * 10000) / 10000);
    f.m2 = r3(f.m2);
    f.m2Cortados = r3(f.m2Cortados);
  }
  return out;
}

/**
 * Lo que necesita cada OT de cada placa: la necesidad del MRP o el último
 * cambio hecho en Gypi (213). Las obras terminadas no cuentan.
 * @returns {Map<string, Map<string, number>>} ot → sku → cantidad
 */
export function necesidadesPorOt(necesidades = [], cambios = []) {
  const nec = new Map();
  const cam = new Map();
  for (const n of necesidades || []) {
    const ot = String(n?.ot ?? "").trim();
    if (!ot || n.obra_terminada === true) continue;
    if (!nec.has(ot)) nec.set(ot, []);
    nec.get(ot).push(n);
  }
  for (const c of cambios || []) {
    const ot = String(c?.ot ?? "").trim();
    if (!nec.has(ot)) continue;
    if (!cam.has(ot)) cam.set(ot, []);
    cam.get(ot).push(c);
  }
  const out = new Map();
  for (const [ot, filas] of nec) {
    const vig = necesidadVigente(filas, cam.get(ot) || []);
    out.set(ot, new Map([...vig].map(([sku, v]) => [sku, v.cantidad])));
  }
  return out;
}

/** Lo ya asignado de cada placa a cada OT (retiros menos devoluciones), `${ot}|${sku}` → cantidad. */
export function asignadoPorOt(movimientos = []) {
  const out = new Map();
  for (const m of movimientos || []) {
    const ot = String(m?.ot ?? "").trim();
    if (!ot || m.anulado || (m.tipo !== "consumo" && m.tipo !== "devolucion")) continue;
    const k = `${ot}|${m.sku}`;
    out.set(k, r3((out.get(k) || 0) + (m.tipo === "devolucion" ? -1 : 1) * num(m.cantidad)));
  }
  return out;
}

/**
 * El reparto de lo por asignar de una placa.
 * @param {number} porAsignar placas cortadas sin OT
 * @param {{ ot: string, falta: number }[]} renglones en el orden en que se muestran
 * @returns {number[]} con un decimal; nunca suman más que lo por asignar
 */
export function repartirPorAsignar(porAsignar, renglones = []) {
  const pool = Math.floor(num(porAsignar) * 10 + 1e-9) / 10;
  const faltas = renglones.map((r) => Math.max(0, num(r.falta)));
  const suma = faltas.reduce((s, v) => s + v, 0);
  if (!(pool > 0) || !(suma > 0)) return renglones.map(() => 0);
  if (suma <= pool) return aDecimas(faltas, r1(suma));
  return aDecimas(faltas.map((f) => (pool * f) / suma), pool);
}

/**
 * Todo lo que muestra la pantalla de la oficina, por placa.
 * @param {object} datos
 * @param {object[]} datos.porAsignar consumos por asignar (sku, cantidad, fecha, …)
 * @param {Map<string, Map<string, number>>} datos.necesidades de necesidadesPorOt
 * @param {Map<string, number>} datos.asignado de asignadoPorOt
 * @param {Map<string, object>} datos.avance de avanceCorte
 * @returns {{ sku, porAsignar, cortes, renglones: { ot, necesidad, avance, leToca, asignado, falta, propuesta }[], sobra, sinEscaneos: string[] }[]}
 */
export function placasPorAsignar({ porAsignar = [], necesidades = new Map(), asignado = new Map(), avance = new Map() }) {
  const porSku = new Map();
  for (const m of porAsignar || []) {
    const s = porSku.get(m.sku) || { sku: m.sku, porAsignar: 0, cortes: [] };
    s.porAsignar = r3(s.porAsignar + num(m.cantidad));
    s.cortes.push(m);
    porSku.set(m.sku, s);
  }
  const out = [];
  for (const s of porSku.values()) {
    const renglones = [];
    const sinEscaneos = [];
    for (const [ot, skus] of necesidades) {
      const necesidad = num(skus.get(s.sku));
      if (!(necesidad > 0)) continue;
      const av = avance.get(`${ot}|${s.sku}`);
      const ya = num(asignado.get(`${ot}|${s.sku}`));
      if (!av) { sinEscaneos.push(ot); continue; }
      const leToca = r3(necesidad * av.avance);
      const falta = Math.max(0, r3(leToca - ya));
      if (!(av.cortadas > 0) && !(falta > 0)) continue;
      renglones.push({ ot, necesidad: r3(necesidad), avance: av.avance, cortadas: av.cortadas, piezas: av.piezas, leToca, asignado: ya, falta });
    }
    renglones.sort((a, b) => b.falta - a.falta || String(a.ot).localeCompare(String(b.ot), "es", { numeric: true }));
    const propuesta = repartirPorAsignar(s.porAsignar, renglones);
    renglones.forEach((r, i) => { r.propuesta = propuesta[i]; });
    const asignable = r1(propuesta.reduce((t, v) => t + v, 0));
    s.cortes.sort((a, b) => String(a.fecha || a.created_at || "").localeCompare(String(b.fecha || b.created_at || "")) || num(a.id) - num(b.id));
    out.push({ sku: s.sku, porAsignar: s.porAsignar, cortes: s.cortes, renglones: renglones.filter((r) => r.falta > 0 || r.propuesta > 0), sobra: r3(s.porAsignar - asignable), sinEscaneos });
  }
  return out.sort((a, b) => String(a.sku).localeCompare(String(b.sku), "es", { numeric: true }));
}

/**
 * Cómo queda lo por asignar al asignar: se reparte cada corte (el más viejo
 * primero) entre las OT, así cada consumo con OT conserva la fecha y quién
 * cortó. Lo que no se asignó queda por asignar, con su fecha.
 * @param {object[]} cortes consumos por asignar de una placa (id, cantidad, fecha, …)
 * @param {{ ot: string, cantidad: number }[]} asignacion
 * @returns {{ nuevos: { corte: object, ot: string, cantidad: number }[], resto: { corte: object, cantidad: number }[] } | { error: string }}
 */
export function partirCortes(cortes = [], asignacion = []) {
  const mil = (n) => Math.round(num(n) * 1000);
  const orden = [...cortes].sort((a, b) => String(a.fecha || a.created_at || "").localeCompare(String(b.fecha || b.created_at || "")) || num(a.id) - num(b.id));
  const total = orden.reduce((s, c) => s + mil(c.cantidad), 0);
  const pedidos = asignacion.filter((a) => mil(a.cantidad) > 0).map((a) => ({ ot: String(a.ot), resta: mil(a.cantidad) }));
  const pedido = pedidos.reduce((s, a) => s + a.resta, 0);
  if (!pedidos.length) return { error: "Poné cuánto va a cada OT" };
  if (pedido > total) return { error: "Se asigna más de lo que hay por asignar" };
  const nuevos = [];
  const resto = [];
  let k = 0;
  for (const c of orden) {
    let queda = mil(c.cantidad);
    while (queda > 0 && k < pedidos.length) {
      const q = Math.min(queda, pedidos[k].resta);
      const previo = nuevos.find((n) => n.corte === c && n.ot === pedidos[k].ot);
      if (previo) previo.cantidad = r3(previo.cantidad + q / 1000);
      else nuevos.push({ corte: c, ot: pedidos[k].ot, cantidad: q / 1000 });
      queda -= q;
      pedidos[k].resta -= q;
      if (pedidos[k].resta === 0) k += 1;
    }
    if (queda > 0) resto.push({ corte: c, cantidad: queda / 1000 });
  }
  return { nuevos, resto };
}

/** "Corte del 02/12: 3 placas" para las notas del operario. */
export function notaCortePorAsignar(placas = []) {
  const total = r1(placas.reduce((s, p) => s + num(p.total), 0));
  const t = String(total).replace(".", ",");
  const tipos = placas.length;
  return `${t} placa${t === "1" ? "" : "s"} de ${tipos} tipo${tipos === 1 ? "" : "s"}; se asignan a las OT con los escaneos de Corte`.slice(0, 200);
}

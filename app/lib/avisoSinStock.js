// app/lib/avisoSinStock.js — Aviso al consumir sin stock (plan de control de
// inventario del 15/12, parte 1; pedido de Tadeo).
//
// Antes de registrar un retiro o un consumo, Gypi mira cuánto tiene de cada
// artículo (el stock de la planilla más lo cargado en Gypi después, como la
// pantalla de Stock: app/lib/stockVivo.js) y, si se va a sacar más de lo que
// hay, avisa con la última vez que entró ese artículo. No frena a la planta:
// el que retira puede seguir ("Sí, hay. Registrar igual"); el artículo queda
// en negativo y es el que hay que contar.
//
// Aquí solo están las reglas (sin base de datos): las usan la ruta
// (POST /api/stock/revisar) y las pantallas.

const r3 = (n) => Math.round(n * 1000) / 1000;

/** Tope de artículos que se revisan de una vez (como una tanda). */
export const MAX_REVISAR = 200;

/**
 * Cuánto se pide de cada artículo, sumando los renglones repetidos.
 * @param {{ sku: string, cantidad: number }[]} renglones
 * @returns {Map<string, number>}
 */
export function pedidoPorSku(renglones = []) {
  const res = new Map();
  for (const r of renglones || []) {
    const sku = String(r?.sku || "").trim();
    if (!sku) continue;
    const n = Math.abs(Number(r?.cantidad) || 0);
    res.set(sku, r3((res.get(sku) || 0) + n));
  }
  return res;
}

/**
 * La última entrada de cada artículo, juntando los ingresos de Gypi y los de
 * la planilla, las facturas de OC y las sueltas (v_precios_articulos). Los
 * precios de referencia (cantidad 0) no cuentan: no entró material.
 * @param {object[]} ingresosGypi movimientos_stock tipo ingreso (sku, fecha, proveedor, cantidad, anulado)
 * @param {object[]} ingresosPrecios v_precios_articulos (sku, fecha, proveedor, cantidad, origen)
 * @returns {Map<string, { fecha: string, proveedor: string|null, cantidad: number|null, origen: string }>}
 */
export function ultimosIngresos(ingresosGypi = [], ingresosPrecios = []) {
  const res = new Map();
  const poner = (sku, fila) => {
    if (!sku || !fila.fecha) return;
    const ya = res.get(sku);
    if (!ya || fila.fecha > ya.fecha) res.set(sku, fila);
  };
  for (const m of ingresosGypi || []) {
    if (!m || m.anulado || (m.tipo && m.tipo !== "ingreso")) continue;
    const c = Number(m.cantidad);
    if (!(c > 0)) continue;
    poner(m.sku, { fecha: String(m.fecha || m.created_at || "").slice(0, 10), proveedor: m.proveedor || null, cantidad: c, origen: "gypi" });
  }
  for (const p of ingresosPrecios || []) {
    const c = Number(p?.cantidad);
    if (!p || !(c > 0)) continue;
    poner(p.sku, { fecha: String(p.fecha || "").slice(0, 10), proveedor: p.proveedor || null, cantidad: c, origen: p.origen || "mrp" });
  }
  return res;
}

/**
 * Para cada artículo pedido: cuánto hay, cuánto se pide, si falta y su último ingreso.
 * @param {Map<string, number>} pedido sku → cantidad (pedidoPorSku)
 * @param {object[]} articulos de articulos_stock (sku, nombre, unidad, stock)
 * @param {Map<string, number>} cambios sku → lo cargado en Gypi después de la sincronización (cambiosEnVivo)
 * @param {Map<string, object>} ultimos sku → último ingreso (ultimosIngresos)
 */
export function revisarStock(pedido, articulos = [], cambios = new Map(), ultimos = new Map()) {
  const porSku = new Map((articulos || []).map((a) => [a.sku, a]));
  const res = [];
  for (const [sku, pide] of pedido) {
    const a = porSku.get(sku);
    const base = Number(a?.stock);
    const hay = r3((Number.isFinite(base) ? base : 0) + (Number(cambios?.get?.(sku)) || 0));
    res.push({
      sku,
      nombre: a?.nombre || null,
      unidad: a?.unidad || null,
      foto_url: a?.foto_url || null,
      hay,
      pide,
      falta: pide > 0 && pide > hay,
      ultimo_ingreso: ultimos?.get?.(sku) || null,
    });
  }
  return res;
}

const dma = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");
const num = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 }) : "—");

/** "12/11/26 de GRUPO EURO SA (20 PZ)", o que nunca entró. */
export function textoUltimoIngreso(r) {
  const u = r?.ultimo_ingreso;
  if (!u) return "Nunca se cargó un ingreso de este artículo.";
  const de = u.proveedor ? ` de ${u.proveedor}` : "";
  const cuanto = u.cantidad ? ` (${num(u.cantidad)}${r.unidad ? ` ${r.unidad}` : ""})` : "";
  return `Último ingreso: ${dma(u.fecha)}${de}${cuanto}.`;
}

/** "Gypi tiene 2 PZ y vas a sacar 5." (o "no tiene"). */
export function textoFalta(r) {
  const u = r?.unidad ? ` ${r.unidad}` : "";
  const tiene = r.hay > 0 ? `Gypi tiene ${num(r.hay)}${u}` : r.hay < 0 ? `Gypi ya está en negativo (${num(r.hay)}${u})` : "Gypi no tiene stock";
  return `${tiene} y vas a sacar ${num(r.pide)}${u}.`;
}

/** Solo los que faltan. */
export const faltantes = (revision) => (revision || []).filter((r) => r?.falta);

/** El aviso en texto, para el cartel de confirmar de la oficina (hasta 8 artículos). */
export function mensajeFaltantes(faltan, max = 8) {
  const lista = (faltan || []).slice(0, max).map((r) => `• ${r.nombre || r.sku}: ${textoFalta(r)} ${textoUltimoIngreso(r)}`);
  const mas = (faltan || []).length > max ? [`…y ${(faltan || []).length - max} más.`] : [];
  return [...lista, ...mas, "", "Si el material está, se registra igual y esos artículos quedan en negativo para contarlos."].join("\n");
}

/**
 * B1 (auditoría 17/12): la barra "hay / falta" del aviso. Verde lo que hay
 * (hasta lo que se pide), rojo lo que falta; en % del ancho.
 * @param {{ hay: number, pide: number }} r
 */
export function partesBarra(r) {
  const pide = Math.max(0, Number(r?.pide) || 0);
  const hay = Number(r?.hay) || 0;
  if (!pide) return { verde: 100, rojo: 0, hay, falta: 0, alcanza: true };
  const usa = Math.min(Math.max(hay, 0), pide);
  const falta = r3(pide - usa);
  const verde = Math.round((usa / pide) * 100);
  return { verde, rojo: 100 - verde, hay, falta, alcanza: falta <= 0 };
}

/** "Gypi tiene 4, te faltan 2" / "Gypi no tiene, te faltan 6" / "Alcanza: quedan 2". */
export function textoBarra(r) {
  const { hay, falta, alcanza } = partesBarra(r);
  const u = r?.unidad ? ` ${r.unidad}` : "";
  if (alcanza) return `Alcanza: quedan ${num(r3(hay - (Number(r?.pide) || 0)))}${u}`;
  if (hay > 0) return `Gypi tiene ${num(hay)}, te faltan ${num(falta)}${u}`;
  if (hay < 0) return `Gypi ya está en negativo (${num(hay)}), te faltan ${num(falta)}${u}`;
  return `Gypi no tiene, te faltan ${num(falta)}${u}`;
}

/** Cuánto se puede sacar sin quedar en negativo (0 si no hay). */
export const loQueHay = (r) => Math.max(0, r3(Number(r?.hay) || 0));

/**
 * B2 (auditoría 17/12): los renglones para pedir lo que falta desde el aviso
 * (PedirLista): cuánto falta de cada uno, sin contar lo que Gypi tiene.
 * @param {object[]} faltan los del aviso (revisarStock con pide)
 * @returns {{ sku: string, nombre: string, unidad: string|null, foto_url: string|null, falta: number }[]}
 */
export function paraPedir(faltan) {
  return (faltan || [])
    .filter((r) => r?.sku)
    .map((r) => ({ sku: r.sku, nombre: r.nombre || r.sku, unidad: r.unidad || null, foto_url: r.foto_url || null, falta: partesBarra(r).falta }))
    .filter((r) => r.falta > 0);
}

/** "Pedir los 2 PZ que faltan" (uno) o "Pedir lo que falta de 3 artículos". */
export function textoPedir(lista) {
  const l = lista || [];
  if (l.length === 1) return `Pedir ${num(l[0].falta)}${l[0].unidad ? ` ${l[0].unidad}` : ""} que ${Number(l[0].falta) === 1 ? "falta" : "faltan"}`;
  return `Pedir lo que falta de ${l.length} artículos`;
}

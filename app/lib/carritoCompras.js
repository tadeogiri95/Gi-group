// app/lib/carritoCompras.js — Pedir compras más rápido (auditoría 04/12, D1;
// menú C1 y C2 del 03/12): un carrito con varios artículos en una sola
// pantalla y "lo que falta para esta OT" armado solo. Funciones puras: las
// pantallas están en app/components/PedirVarios.jsx y mandan todo junto con
// la acción pedidos_crear de /api/compras (un pedido por artículo).

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r3 = (n) => Math.round(n * 1000) / 1000;
const ESTADOS_VIVOS = new Set(["pendiente", "en_oc"]);

/** Suma un artículo al carrito; si ya estaba, le suma la cantidad. */
export function agregarAlCarrito(carrito = [], articulo, cantidad = null) {
  if (!articulo?.sku) return carrito;
  const i = carrito.findIndex((x) => x.sku === articulo.sku);
  if (i >= 0) {
    if (cantidad == null) return carrito;
    return carrito.map((x, j) => (j === i ? { ...x, texto: String(r3(num(String(x.texto).replace(",", ".")) + num(cantidad))).replace(".", ",") } : x));
  }
  return [...carrito, { sku: articulo.sku, nombre: articulo.nombre || articulo.sku, unidad: articulo.unidad || null, foto_url: articulo.foto_url || null, texto: cantidad == null ? "" : String(r3(cantidad)).replace(".", ",") }];
}

/**
 * Lo que le falta a una OT, artículo por artículo:
 *   falta     = lo que pide la planilla (necesidades) − lo ya retirado (consumos − devoluciones)
 *   pedido    = pedidos de compra vivos (pendiente o en OC) de esa OT y ese artículo
 *   corto     = cuánto no alcanza el stock para todas las OT (disponible en negativo)
 *   sugerido  = lo que falta y no está pedido, sin pasarse de lo que no alcanza
 * Si el artículo no está en el stock, se sugiere todo lo que falta.
 * @returns {{ sku, nombre, unidad, foto_url, falta, pedido, corto, sugerido, enCamino }[]} los que tienen algo por pedir primero
 */
export function faltanteDeOt({ necesidades = [], movimientos = [], pedidos = [], articulos = [] } = {}) {
  const porSku = new Map();
  const fila = (sku, nombre) => {
    if (!porSku.has(sku)) porSku.set(sku, { sku, nombre: nombre || sku, necesario: 0, retirado: 0, pedido: 0 });
    return porSku.get(sku);
  };
  for (const n of necesidades || []) {
    if (!n?.sku || n.obra_terminada === true) continue;
    fila(n.sku, n.nombre).necesario += num(n.cantidad);
  }
  for (const m of movimientos || []) {
    if (!m?.sku || m.anulado || !porSku.has(m.sku)) continue;
    if (m.tipo === "consumo") porSku.get(m.sku).retirado += num(m.cantidad);
    else if (m.tipo === "devolucion") porSku.get(m.sku).retirado -= num(m.cantidad);
  }
  for (const p of pedidos || []) {
    if (!p?.sku || !ESTADOS_VIVOS.has(p.estado) || !porSku.has(p.sku)) continue;
    porSku.get(p.sku).pedido += num(p.cantidad);
  }
  const arts = new Map((articulos || []).map((a) => [a.sku, a]));
  const out = [];
  for (const f of porSku.values()) {
    const falta = Math.max(0, r3(f.necesario - f.retirado));
    if (!(falta > 0)) continue;
    const a = arts.get(f.sku);
    const pedido = r3(f.pedido);
    const porPedir = Math.max(0, r3(falta - pedido));
    const corto = a ? Math.max(0, r3(-num(a.disponible))) : porPedir;
    out.push({
      sku: f.sku, nombre: a?.nombre || f.nombre, unidad: a?.unidad || null, foto_url: a?.foto_url || null,
      falta, pedido, corto, enCamino: a ? Math.max(0, r3(num(a.en_transito))) : 0,
      sugerido: r3(Math.min(porPedir, corto)),
    });
  }
  return out.sort((x, y) => (y.sugerido > 0) - (x.sugerido > 0) || String(x.nombre).localeCompare(String(y.nombre), "es"));
}

/** Por qué no se sugiere pedir un renglón (para mostrarlo al lado). */
export function motivoSinSugerido(r) {
  if (!r || r.sugerido > 0) return null;
  if (r.pedido >= r.falta) return "ya está pedido";
  return "alcanza el stock";
}

/**
 * D2 (auditoría 04/12): cuánto conviene pedir de un artículo de Stock, para
 * el botón 🛒 Pedir. Lo que sugiere la planilla MRP; si no sugiere nada y el
 * disponible está en negativo, lo que no alcanza. Si no falta nada, 0.
 */
export function cantidadParaPedir(articulo) {
  if (!articulo) return 0;
  const sugerido = num(articulo.sugerido);
  if (sugerido > 0) return r3(sugerido);
  const disponible = num(articulo.disponible);
  return disponible < 0 ? r3(-disponible) : 0;
}

/**
 * Arma la lista para pedir (botón 🛒 Pedir de la ficha, de Stock y del
 * Resumen de materiales del Tablero): a lo que falta de cada renglón le
 * descuenta lo que ya está pedido (pendiente o en OC, de cualquier OT), así
 * no se pide dos veces. Si es un solo artículo, va tildado igual (lo eligió
 * la persona); si son varios, se tildan los que todavía hacen falta.
 */
export function armarParaPedir(renglones = [], pedidos = []) {
  const pedido = new Map();
  for (const p of pedidos || []) {
    if (!p?.sku || !ESTADOS_VIVOS.has(p.estado || "pendiente")) continue;
    pedido.set(p.sku, r3((pedido.get(p.sku) || 0) + num(p.cantidad)));
  }
  const solo = (renglones || []).length === 1;
  return (renglones || []).filter((r) => r?.sku).map((r) => {
    const falta = Math.max(0, r3(num(r.falta)));
    const ya = pedido.get(r.sku) || 0;
    const sugerido = Math.max(0, r3(falta - ya));
    return { ...r, falta, pedido: ya, sugerido, tildado: solo || sugerido > 0, texto: sugerido > 0 ? String(sugerido).replace(".", ",") : "" };
  });
}

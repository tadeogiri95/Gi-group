// app/lib/cargarFactura.js — D2 de la auditoría del 28/11 (era I10 del
// 12/11): un solo "🧾 Cargar factura" para toda factura de compra.
//
// Antes una factura entraba por seis caminos (la factura de la OC, "otra
// factura" de la OC, Compras → Facturas y listas, Finanzas → Cargar gasto,
// Mi caja y el CSV del S.O.S.) y la gente no sabía cuál usar. Ahora el mismo
// botón, en Compras y en Finanzas → ➕ Cargar, pregunta de qué proveedor es y
// decide solo a dónde va:
//   - si el proveedor tiene una orden de compra sin factura → a esa OC (así la
//     compra entra junta al stock, a la lista de precios y a Finanzas);
//   - si no, materiales sin orden → Compras → Facturas y listas (a mano o
//     subiendo el PDF o la foto);
//   - un gasto o servicio (luz, flete, arreglo) → Finanzas (solo el Dueño);
//   - lo pagado con la caja a cargo → Mi caja.
import { normalizarTexto } from "./facturasSueltas";
import { ESTADOS_OC_RECIBIDA } from "./ordenesCompra";

/** Los caminos, en el orden en que se muestran. */
export const CAMINOS_FACTURA = [
  { id: "oc", icono: "📄", nombre: "De una orden de compra", detalle: "La compra entra junta al stock, a la lista de precios y a Finanzas." },
  { id: "suelta", icono: "📦", nombre: "Materiales sin orden de compra", detalle: "Suma a la lista de precios y, si querés, entra al stock." },
  { id: "gasto", icono: "🧰", nombre: "Un gasto o un servicio", detalle: "Luz, flete, alquiler, un arreglo… Va directo a Finanzas." },
  { id: "caja", icono: "💵", nombre: "La pagué con la caja que tengo a cargo", detalle: "Va a Mi caja, como un gasto." },
];

/**
 * Los caminos que puede usar esta persona.
 * @param {{ comprador?: boolean, oficina?: boolean, finanzas?: boolean, caja?: boolean }} p
 *   comprador: arma órdenes de compra; oficina: Dueño o Administración (Facturas
 *   y listas); finanzas: el Dueño con Finanzas; caja: tiene una caja a cargo.
 */
export function caminosFactura({ comprador = false, oficina = false, finanzas = false, caja = false, ordenes = true } = {}) {
  // ordenes: false si la empresa escondió las órdenes de compra (Más → Módulos)
  const puede = { oc: comprador && ordenes, suelta: oficina, gasto: finanzas, caja };
  return CAMINOS_FACTURA.filter((c) => puede[c.id]);
}

/** La OC espera factura: ya se mandó, no está anulada y no tiene factura cargada. */
export function esperaFactura(oc) {
  if (!oc || oc.estado === "borrador" || oc.estado === "anulada") return false;
  return !String(oc.factura_numero || "").trim() && !oc.factura_fecha;
}

/** El nombre sin mayúsculas, acentos ni "S.A." / "S.R.L.". */
const claveProveedor = (n) => normalizarTexto(n).replace(/\b(s a s|s r l|s a|sas|srl|sa)\b/g, "").replace(/\s+/g, " ").trim();

/** Mismo proveedor aunque cambie una mayúscula, un acento o "S.A.". */
export function mismoProveedor(a, b) {
  const x = claveProveedor(a);
  const y = claveProveedor(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)));
}

/**
 * Las OC del proveedor que esperan factura: primero las que ya llegaron
 * (la factura suele venir con el material), después las enviadas; las más
 * nuevas arriba.
 */
export function ordenesSinFactura(ordenes, proveedor) {
  if (!String(proveedor || "").trim()) return [];
  const llego = (o) => (ESTADOS_OC_RECIBIDA.includes(o.estado) ? 0 : 1);
  return (ordenes || [])
    .filter((o) => esperaFactura(o) && mismoProveedor(o.proveedor_nombre, proveedor))
    .sort((a, b) => llego(a) - llego(b) || Number(b.numero || 0) - Number(a.numero || 0));
}

/** Los proveedores con alguna OC esperando factura, para sugerirlos al escribir. */
export function proveedoresConOrden(ordenes) {
  const vistos = new Map();
  for (const o of ordenes || []) {
    if (!esperaFactura(o) || !o.proveedor_nombre) continue;
    const k = claveProveedor(o.proveedor_nombre);
    if (!vistos.has(k)) vistos.set(k, o.proveedor_nombre);
  }
  return [...vistos.values()].sort((a, b) => a.localeCompare(b, "es"));
}

/**
 * A dónde va, según lo que se sabe: con una OC del proveedor esperando
 * factura, a la OC; si no, el primer camino que puede usar esta persona
 * fuera de la OC (o null si tiene que elegir entre varios).
 */
export function caminoSugerido(caminos, ocs) {
  if (ocs?.length && caminos.some((c) => c.id === "oc")) return "oc";
  const otros = caminos.filter((c) => c.id !== "oc");
  return otros.length === 1 ? otros[0].id : null;
}

// Lo elegido en Finanzas que se termina en Compras: Finanzas lo deja acá,
// navega, y Compras lo toma al abrirse. Vence al minuto (por si nunca se abre).
let pedido = null;
const VENCE_MS = 60_000;

/** @param {{ camino: "oc"|"suelta", ocId?: number, proveedor?: string, archivo?: File|null }} p */
export function pedirFacturaEnCompras(p) {
  pedido = { ...p, hora: Date.now() };
}

/** Lo que Finanzas dejó para Compras (sin borrarlo: lo borra limpiarPedidoFactura). */
export function pedidoFactura(ahora = Date.now()) {
  if (!pedido || ahora - pedido.hora > VENCE_MS) return null;
  return pedido;
}

export function limpiarPedidoFactura() {
  pedido = null;
}

// app/lib/pedidosDeFactura.js — I2 de la auditoría del 25/12: al sumar al stock
// una factura del S.O.S, se cierran los pedidos de compra de esos artículos.
// Reglas puras; lee y guarda app/lib/pedidosDeFacturaServidor.js.
//
// Un pedido abierto puede estar en tres lugares:
//   - pendiente, en "A comprar";
//   - en una orden "A cotizar" (sin proveedor): lo que se compró sale de la orden;
//   - en una orden del mismo proveedor: queda recibido lo que llegó.
// Lo que está en una orden de otro proveedor no se ofrece: lo trae otro.
//
// Viene tildado solo lo que la cantidad cubre, el pedido más viejo primero.
// Si llegó menos, sigue abierto salvo que la persona lo tilde.
import { mismoNombre } from "./finanzasComprobantes";
import { ESTADOS_OC_RECIBIBLE, cantidadEnStock, ocACotizar, pendienteItem } from "./ordenesCompra";

const redondear = (n) => Math.round(Number(n) * 1000) / 1000;

/**
 * Los pedidos abiertos que puede traer una factura de ese proveedor: primero
 * los de sus órdenes y después los más viejos. Cantidades en la unidad del stock.
 * @param {{ pedidos: object[], items: object[], proveedor: { id?, nombre? } }} d
 *   items: renglones de órdenes, cada uno con su orden en ordenes_compra
 */
export function pedidosAbiertos({ pedidos = [], items = [], proveedor = {} }) {
  const porId = new Map(pedidos.map((p) => [Number(p.id), p]));
  const deOrden = items.flatMap((it) => {
    const oc = it.ordenes_compra;
    if (!it.sku || !oc || !ESTADOS_OC_RECIBIBLE.includes(oc.estado) || pendienteItem(it) === 0) return [];
    const cotizar = ocACotizar(oc);
    const suya = !cotizar && (oc.proveedor_id && proveedor.id ? Number(oc.proveedor_id) === Number(proveedor.id) : mismoNombre(oc.proveedor_nombre, proveedor.nombre));
    if (!cotizar && !suya) return [];
    const p = porId.get(Number(it.pedido_id));
    return [{
      clave: `i${it.id}`, item_id: Number(it.id), pedido_id: it.pedido_id ? Number(it.pedido_id) : null, orden_id: Number(it.orden_id), orden: oc.numero, de_orden: suya,
      sku: it.sku, cantidad: cantidadEnStock(pendienteItem(it), it), unidad: it.unidad_stock || it.unidad || null, ot: it.ot || null,
      pidio: p?.empleado_nombre || null, fecha: String(p?.created_at || it.created_at || "").slice(0, 10),
    }];
  });
  const sueltos = pedidos.filter((p) => p.estado === "pendiente" && p.sku).map((p) => ({
    clave: `p${p.id}`, item_id: null, pedido_id: Number(p.id), orden_id: null, orden: null, de_orden: false,
    sku: p.sku, cantidad: Number(p.cantidad), unidad: p.unidad || null, ot: p.ot || null,
    pidio: p.empleado_nombre || null, fecha: String(p.created_at || "").slice(0, 10),
  }));
  return [...deOrden, ...sueltos].sort((a, b) => Number(b.de_orden) - Number(a.de_orden) || a.fecha.localeCompare(b.fecha) || a.clave.localeCompare(b.clave));
}

/**
 * Reparte lo que entró de un artículo entre sus pedidos.
 * @param {object[]} pedidos de ese artículo, en orden
 * @param {number} cantidad en la unidad del stock
 * @param {Record<string, boolean>} elegidos lo que la persona tildó o destildó
 * @returns {{ pedido: object, marcado: boolean, llego: number, falta: number }[]}
 */
export function repartirEntrePedidos(pedidos = [], cantidad = 0, elegidos = {}) {
  let queda = Number(cantidad) || 0;
  return pedidos.map((pedido) => {
    const llego = redondear(Math.max(0, Math.min(queda, pedido.cantidad)));
    const falta = redondear(pedido.cantidad - llego);
    // En una orden del proveedor lo parcial también se anota: la orden queda "Recibida en parte"
    const solo = llego > 0 && (pedido.de_orden || falta === 0);
    const marcado = pedido.de_orden && llego === 0 ? false : elegidos[pedido.clave] ?? solo;
    if (marcado) queda = redondear(queda - llego);
    return { pedido, marcado, llego, falta };
  });
}

/** "Pedido de 10 PZ del 22/10/26 (Juan), OC N° 3" */
export function textoPedidoAbierto(p) {
  const cant = Number(p.cantidad).toLocaleString("es-AR", { maximumFractionDigits: 3 });
  const fecha = p.fecha ? ` del ${p.fecha.slice(8, 10)}/${p.fecha.slice(5, 7)}/${p.fecha.slice(2, 4)}` : "";
  return `Pedido de ${cant}${p.unidad ? ` ${p.unidad}` : ""}${fecha}${p.pidio ? ` (${p.pidio})` : ""}${p.orden ? `, OC N° ${p.orden}${p.de_orden ? "" : " a cotizar"}` : ""}`;
}

/** Lo que pasa con el pedido si se guarda así. */
export function destinoDelPedido({ pedido, marcado, llego, falta }) {
  const cant = (n) => `${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 })}${pedido.unidad ? ` ${pedido.unidad}` : ""}`;
  if (!marcado) return llego > 0 && falta > 0 ? `Sigue abierto: faltan ${cant(falta)}. Tildalo si ya no hace falta más.` : "Sigue abierto.";
  if (pedido.de_orden && falta > 0) return `Llegaron ${cant(llego)}; la orden sigue esperando ${cant(falta)}.`;
  return "Queda recibido.";
}

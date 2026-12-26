// app/lib/pedidosDeFacturaServidor.js — Lee los pedidos de compra abiertos y
// cierra los que trajo una factura del S.O.S (I2, auditoría 25/12; reglas en
// app/lib/pedidosDeFactura.js). Solo servidor. Sin migración.
import { sbDelete, sbGet, sbGetAll, sbPatch, sbPost, sbRpc } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { requireModuloSesion } from "./accesosServidor";
import { esComprador } from "./comprasProveedoresServidor";
import { nombreEmpleado } from "./comprasRecepcion";
import { avisarLlegada } from "./avisoLlegadaServidor";
import { ESTADOS_OC_RECIBIBLE, factorItem } from "./ordenesCompra";
import { pedidosAbiertos, repartirEntrePedidos } from "./pedidosDeFactura";
import { logger } from "./logger";

const redondear = (n) => Math.round(Number(n) * 1000) / 1000;

/** Los pedidos y renglones de órdenes sin cerrar, para pedidosAbiertos(). */
export async function leerPedidosSinCerrar(sesion) {
  const e = sesion.empresa_id;
  const leer = (path) => sbGetAll(path, { sesion, maxFilas: 10000 }).then((r) => r.data || []);
  const [pedidos, items] = await Promise.all([
    leer(`pedidos_compra?empresa_id=eq.${e}&estado=in.(pendiente,en_oc)&sku=not.is.null&select=id,sku,descripcion,cantidad,unidad,ot,estado,empleado_nombre,created_at&order=id.asc`),
    leer(`ordenes_compra_items?empresa_id=eq.${e}&sku=not.is.null&ordenes_compra.estado=in.(${ESTADOS_OC_RECIBIBLE.join(",")})&select=*,ordenes_compra!inner(id,numero,estado,proveedor_id,proveedor_nombre)&order=id.asc`),
  ]);
  return { pedidos, items };
}

/** Lo que llegó de una orden del proveedor: una recepción con el N° de la factura. */
async function recibirDeOrden(sesion, { ordenId, partes, items, filas, comprobante, opId, quien }) {
  const e = sesion.empresa_id;
  const porId = new Map(items.map((it) => [Number(it.id), it]));
  const lineas = partes.map((x) => ({ item_id: x.pedido.item_id, cantidad: redondear(x.llego / factorItem(porId.get(x.pedido.item_id))), ingreso: null })).filter((l) => l.cantidad > 0);
  if (!lineas.length) return 0;
  const r = await sbRpc("compras_recibir", {
    p_empresa: e,
    p_orden: ordenId,
    p_recepcion: { remito: comprobante, foto_url: null, notas: "Factura del S.O.S", empleado_id: sesion.empleado_id || null, empleado_nombre: quien, ...(opId ? { op_id: `${opId}-oc${ordenId}` } : {}) },
    p_lineas: lineas,
  });
  if (!r?.ok) throw new Error(`compras_recibir: ${r?.tipo || "sin respuesta"} ${r?.estado || ""}`);
  if (r.ya) return lineas.length;
  // El ingreso ya está en el stock: se enlaza para que anular la recepción lo anule
  // (solo si ese ingreso es todo de este renglón)
  for (const x of partes) {
    const suyos = filas.filter((f) => f.sku === x.pedido.sku);
    if (suyos.length !== 1 || !suyos[0].id || redondear(suyos[0].cantidad) !== x.llego) continue;
    await sbPatch(`recepciones_compra_items?empresa_id=eq.${e}&recepcion_id=eq.${r.recepcion.id}&item_id=eq.${x.pedido.item_id}`, { movimiento_id: suyos[0].id })
      .catch((err) => logger.error("[pedidos-factura] enlace del ingreso", err));
  }
  await avisarLlegada(sesion, { oc: porId.get(partes[0].pedido.item_id).ordenes_compra, lineas, items });
  return lineas.length;
}

/** Los pendientes y los de una orden "A cotizar": quedan recibidos y salen de la orden. */
async function cerrarSueltos(sesion, { partes, comprobante, proveedor, quien }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const ids = partes.map((x) => x.pedido.pedido_id).filter(Boolean);
  const cerrados = ids.length
    ? (await sbPatch(`pedidos_compra?empresa_id=eq.${e}&id=in.(${ids.join(",")})&estado=in.(pendiente,en_oc)`, { estado: "recibido" }, opts)) || []
    : [];
  const ok = new Set(cerrados.map((p) => Number(p.id)));
  const hechos = partes.filter((x) => !x.pedido.pedido_id || ok.has(x.pedido.pedido_id));
  const deOrden = hechos.filter((x) => x.pedido.item_id);
  if (deOrden.length) await sbDelete(`ordenes_compra_items?empresa_id=eq.${e}&id=in.(${deOrden.map((x) => x.pedido.item_id).join(",")})`, opts);
  // Una orden "A cotizar" que se quedó sin renglones no tiene nada para cotizar
  for (const orden of new Set(deOrden.map((x) => x.pedido.orden_id))) {
    const [hay] = (await sbGet(`ordenes_compra_items?empresa_id=eq.${e}&orden_id=eq.${orden}&select=id&limit=1`, opts)) || [];
    const ahora = new Date().toISOString();
    if (!hay) await sbPatch(`ordenes_compra?empresa_id=eq.${e}&id=eq.${orden}&estado=eq.borrador`, { estado: "anulada", anulada_at: ahora, updated_at: ahora }, opts);
  }
  if (cerrados.length) {
    const antes = new Map(partes.map((x) => [x.pedido.pedido_id, x.pedido.item_id ? "En orden de compra" : "Pendiente"]));
    await sbPost("pedidos_compra_cambios", cerrados.map((p) => ({
      empresa_id: e, pedido_id: p.id, cambios: [{ campo: "Estado", antes: antes.get(Number(p.id)), despues: `Recibido con la factura ${comprobante} de ${proveedor}` }],
      empleado_id: sesion.empleado_id || null, empleado_nombre: quien,
    })), opts).catch((err) => logger.error("[pedidos-factura] historial", err));
    const conPedido = hechos.filter((x) => x.pedido.pedido_id);
    await avisarLlegada(sesion, {
      oc: { proveedor_nombre: proveedor },
      items: conPedido.map((x) => ({ id: x.pedido.clave, pedido_id: x.pedido.pedido_id, unidad_stock: x.pedido.unidad })),
      lineas: conPedido.map((x) => ({ item_id: x.pedido.clave, cantidad: x.llego })),
    });
  }
  return hechos.length;
}

/**
 * Cierra los pedidos elegidos con lo que acaba de entrar al stock. Se vuelven a
 * leer: lo que otro cerró mientras tanto no se toca. Nunca hace fallar el
 * ingreso, que ya está guardado.
 * @param {{ claves: string[], filas: object[], opId?: string }} d filas: los ingresos grabados
 * @returns {Promise<{ pedidos_cerrados: number, aviso_pedidos?: string }>}
 */
export async function cerrarPedidosConIngreso(sesion, { claves = [], filas = [], opId = null }) {
  if (!claves.length || !filas.length) return { pedidos_cerrados: 0 };
  let cerrados = 0;
  try {
    if (!(await esComprador(sesion)) || (await requireModuloSesion(sesion, "compras"))) return { pedidos_cerrados: 0 };
    const elegidas = new Set(claves);
    const { proveedor, proveedor_id: proveedorId, comprobante } = filas[0];
    const leidos = await leerPedidosSinCerrar(sesion);
    const abiertos = pedidosAbiertos({ ...leidos, proveedor: { id: proveedorId, nombre: proveedor } }).filter((p) => elegidas.has(p.clave));
    const entro = new Map();
    for (const f of filas) entro.set(f.sku, redondear((entro.get(f.sku) || 0) + Number(f.cantidad)));
    const todos = Object.fromEntries(claves.map((c) => [c, true]));
    const partes = [...entro].flatMap(([sku, cantidad]) => repartirEntrePedidos(abiertos.filter((p) => p.sku === sku), cantidad, todos)).filter((x) => x.marcado);
    const quien = await nombreEmpleado(sesion);
    const factura = String(comprobante || "sin número");
    const porOrden = new Map();
    for (const x of partes.filter((p) => p.pedido.de_orden)) porOrden.set(x.pedido.orden_id, [...(porOrden.get(x.pedido.orden_id) || []), x]);
    for (const [ordenId, suyas] of porOrden) {
      cerrados += await recibirDeOrden(sesion, { ordenId, partes: suyas, items: leidos.items, filas, comprobante: factura, opId, quien });
    }
    const sueltos = partes.filter((p) => !p.pedido.de_orden);
    if (sueltos.length) cerrados += await cerrarSueltos(sesion, { partes: sueltos, comprobante: factura, proveedor, quien });
    if (cerrados) {
      broadcastRefresh(sesion.empresa_id, "ordenes_compra");
      broadcastRefresh(sesion.empresa_id, "pedidos_compra");
    }
    return { pedidos_cerrados: cerrados };
  } catch (err) {
    logger.error("[pedidos-factura] cerrar", err);
    return { pedidos_cerrados: cerrados, aviso_pedidos: "El material ya está en el stock, pero no se pudieron cerrar todos los pedidos. Revisalos en Compras." };
  }
}

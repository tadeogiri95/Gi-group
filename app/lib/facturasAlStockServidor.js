// app/lib/facturasAlStockServidor.js — Los datos de "¿Entró al depósito?" (I1,
// auditoría 25/12; reglas en app/lib/facturasAlStock.js). Los usan
// /api/finanzas/sos/stock y el aviso de /api/finanzas/inicio.
import { sbGet, sbGetAll } from "./sbHelpers";
import { hoyAr } from "./finanzasOperaciones";
import { ORIGEN_SOS } from "./finanzasSos";
import { mismoNombre } from "./finanzasComprobantes";
import { requireModuloSesion } from "./accesosServidor";
import { pedidosAbiertos } from "./pedidosDeFactura";
import { leerPedidosSinCerrar } from "./pedidosDeFacturaServidor";
import { logger } from "./logger";
import { proveedorDeLista } from "./elegirDeLista";
import { CLAVE_INGRESOS_SOLO_GYPI, desdeSoloGypi } from "./ingresosSoloGypi";
import {
  CLAVE_FACTURAS_SIN_STOCK, articulosSugeridos, cuentasDeDeposito, desdeFacturasAlStock, facturasPendientes, leerDescartadas,
} from "./facturasAlStock";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** Los pedidos de compra sin cerrar (I2). Si no se pueden leer, la factura se carga igual, sin ofrecerlos. */
async function pedidosSinCerrar(sesion) {
  try {
    return (await requireModuloSesion(sesion, "compras")) ? {} : await leerPedidosSinCerrar(sesion);
  } catch (err) {
    logger.error("[facturas al stock] pedidos", err);
    return {};
  }
}

/**
 * Las facturas de materiales del S.O.S que no entraron al stock.
 * @param {{ conSugeridos?: boolean }} opciones conSugeridos: con los artículos
 *   que ya se le compraron a cada proveedor (el aviso del Inicio no los necesita)
 * @returns {Promise<{ desde: string, facturas: object[] }>}
 */
export async function leerFacturasAlStock(sesion, { conSugeridos = true, hoy = hoyAr() } = {}) {
  const e = sesion.empresa_id;
  const [cuentas, cfg] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&codigo=like.01.01.04*&select=codigo,nombre&order=codigo.asc`),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=in.(${CLAVE_INGRESOS_SOLO_GYPI},${CLAVE_FACTURAS_SIN_STOCK})&select=clave,valor`, { sesion, silent: true, fallback: [] }),
  ]);
  const valor = (clave) => (cfg || []).find((c) => c.clave === clave)?.valor;
  const desde = desdeFacturasAlStock(hoy, desdeSoloGypi(valor(CLAVE_INGRESOS_SOLO_GYPI)));
  const deposito = cuentasDeDeposito(cuentas);
  if (!deposito.length) return { desde, facturas: [] };
  const operaciones = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_SOS}&anulada_at=is.null&cuenta_debe=in.(${deposito.join(",")})&fecha=gte.${desde}&select=id,origen_id,fecha,referencia,proveedor_id,entidad,neto,total,moneda,tipo_cambio&order=id.asc`);
  if (!operaciones.length) return { desde, facturas: [] };

  // Lo que ya entró: si algo de esto no se puede leer, falla (no se pregunta
  // por una factura que quizás ya sumó)
  const [proveedores, ingresos, recepciones, precios] = await Promise.all([
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo,unido_a&order=id.asc`, 10000),
    leer(sesion, `movimientos_stock?empresa_id=eq.${e}&tipo=eq.ingreso&anulado=eq.false&select=sku,proveedor,proveedor_id,comprobante,precio_unitario,fecha,created_at&order=id.asc`, 50000),
    leer(sesion, `recepciones_compra?empresa_id=eq.${e}&anulada=eq.false&select=remito,ordenes_compra(proveedor_nombre,factura_numero)&order=id.asc`, 20000),
    leer(sesion, `v_precios_articulos?empresa_id=eq.${e}&proveedor=not.is.null&select=sku,proveedor,comprobante,fecha,precio_ars,origen&order=fecha.asc,sku.asc,referencia.asc`, 50000),
  ]);
  const entrados = [
    ...ingresos,
    ...recepciones.filter((r) => r.ordenes_compra).flatMap((r) => [r.remito, r.ordenes_compra.factura_numero].map((comprobante) => ({ proveedor: r.ordenes_compra.proveedor_nombre, comprobante }))),
    // Lo cargado a mano en la planilla MRP ya cuenta en el stock
    ...precios.filter((p) => p.origen === "mrp"),
  ].filter((x) => x.comprobante);
  const facturas = facturasPendientes({
    operaciones, entrados, descartadas: leerDescartadas(valor(CLAVE_FACTURAS_SIN_STOCK)),
    proveedorDe: (o) => proveedorDeLista({ id: o.proveedor_id, nombre: o.entidad }, proveedores),
  });
  if (!conSugeridos || !facturas.length) return { desde, facturas };

  const articulos = new Map((await leer(sesion, `articulos_stock?empresa_id=eq.${e}&activo=eq.true&select=sku,nombre,unidad&order=sku.asc`, 20000)).map((a) => [a.sku, a]));
  const compras = [
    ...precios.map((p) => ({ ...p, precio: p.precio_ars })),
    ...ingresos.map((m) => ({ ...m, precio: m.precio_unitario, fecha: m.fecha || m.created_at })),
  ];
  const sinCerrar = await pedidosSinCerrar(sesion);
  const porProveedor = new Map();
  for (const f of facturas) {
    if (!porProveedor.has(f.proveedor_id)) {
      const suyas = compras.filter((c) => (c.proveedor_id ? Number(c.proveedor_id) === f.proveedor_id : mismoNombre(c.proveedor, f.proveedor)));
      porProveedor.set(f.proveedor_id, articulosSugeridos(suyas, articulos));
    }
    f.sugeridos = porProveedor.get(f.proveedor_id);
    f.pedidos = pedidosAbiertos({ ...sinCerrar, proveedor: { id: f.proveedor_id, nombre: f.proveedor } });
  }
  return { desde, facturas };
}

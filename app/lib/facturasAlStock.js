// app/lib/facturasAlStock.js — I1 de la auditoría del 25/12: las facturas de
// materiales que entran por el CSV del S.O.S preguntan "¿Entró al depósito?".
// Reglas puras; los datos los trae app/lib/facturasAlStockServidor.js.
//
// El CSV trae el total de la factura, no los artículos. Gypi sugiere los que
// ya se le compraron a ese proveedor (ingresos de stock y lista de precios) y
// la persona pone cuánto entró. El ingreso se guarda por el camino de siempre
// (/api/stock/movimientos), con el proveedor y el número de la factura.
//
// Una factura deja de preguntarse cuando su comprobante ya entró (ingreso a
// mano, recepción de una OC o la planilla MRP) o cuando se marca "No es para
// el depósito" (config_sistema "facturas_sin_stock": { ids }).
import { cuentasBienesDeCambio } from "./finanzasIntegracion";
import { mismoNombre } from "./finanzasComprobantes";
import { mismoNumero } from "./facturaUnica";
import { precioArs } from "./facturasSueltas";

export const CLAVE_FACTURAS_SIN_STOCK = "facturas_sin_stock";
/** Solo se pregunta por las facturas de los últimos días. */
export const DIAS_FACTURAS_AL_STOCK = 30;
export const MAX_SUGERIDOS_FACTURA = 12;
const MAX_DESCARTADAS = 2000;

/** Las cuentas de lo que se guarda en el depósito (materias primas, reventa, insumos), sin obras ni trabajos en curso. */
export function cuentasDeDeposito(cuentas = []) {
  return cuentasBienesDeCambio(cuentas)
    .filter((c) => !/\b(obras?|proceso|curso|terminad[oa]s?|anticipos?)\b/i.test(String(c.nombre || "")))
    .map((c) => c.codigo);
}

/**
 * Desde qué fecha se pregunta: los últimos 30 días y nunca antes del día en
 * que los ingresos pasaron a cargarse solo en Gypi (lo anterior ya está en la
 * planilla MRP y se sumaría dos veces).
 */
export function desdeFacturasAlStock(hoy, desdeSoloGypi = null) {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - DIAS_FACTURAS_AL_STOCK);
  const atras = d.toISOString().slice(0, 10);
  return desdeSoloGypi && desdeSoloGypi > atras ? desdeSoloGypi : atras;
}

/** "FC A-00006-00029875" → "A-00006-00029875" */
export const comprobanteDeFactura = (referencia) => String(referencia || "").replace(/^\s*FC\s+/i, "").trim();

/** "400006314" (punto de venta 4 y número pegados) → "4-00006314"; lo demás, igual. */
const conPuntoDeVenta = (c) => {
  const t = String(c || "").trim();
  return /^\d{9,13}$/.test(t) ? `${t.slice(0, -8)}-${t.slice(-8)}` : t;
};

/** ¿Es el mismo comprobante del mismo proveedor? */
function mismaFactura(factura, otro) {
  if (!otro?.comprobante || !mismoNumero(factura.comprobante, conPuntoDeVenta(otro.comprobante))) return false;
  if (factura.proveedor_id && otro.proveedor_id && Number(factura.proveedor_id) === Number(otro.proveedor_id)) return true;
  return mismoNombre(factura.proveedor, otro.proveedor);
}

/**
 * Las facturas del S.O.S que faltan contestar, la más nueva primero.
 * @param {{ operaciones: object[], proveedorDe: (op) => ({ id, nombre }|null), entrados: { proveedor_id?, proveedor, comprobante }[], descartadas: number[] }} d
 */
export function facturasPendientes({ operaciones = [], proveedorDe, entrados = [], descartadas = [] }) {
  const no = new Set(descartadas.map(Number));
  return operaciones
    // Las notas de crédito y de débito no traen material
    .filter((o) => /^\s*FC\b/i.test(String(o.referencia || "")) && !no.has(Number(o.id)))
    .map((o) => {
      const p = proveedorDe(o);
      return p && {
        id: Number(o.id), clave: o.origen_id, fecha: String(o.fecha).slice(0, 10), comprobante: comprobanteDeFactura(o.referencia),
        proveedor_id: Number(p.id), proveedor: p.nombre, neto: precioArs(o.neto ?? o.total, o.moneda, o.tipo_cambio),
      };
    })
    .filter((f) => f && !entrados.some((x) => mismaFactura(f, x)))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
}

/**
 * Los artículos que ya se le compraron a un proveedor, los más comprados y
 * recientes primero, con el último precio (pesos sin IVA, por unidad del stock).
 * @param {{ sku, fecha, precio }[]} compras de ese proveedor
 * @param {Map<string, object>} articulos los activos, por SKU
 */
export function articulosSugeridos(compras = [], articulos = new Map()) {
  const porSku = new Map();
  for (const c of compras) {
    const a = articulos.get(c.sku);
    if (!a) continue;
    const fecha = String(c.fecha || "").slice(0, 10);
    const s = porSku.get(c.sku) || { sku: a.sku, nombre: a.nombre, unidad: a.unidad, veces: 0, fecha: "", precio: null, fechaPrecio: "" };
    s.veces += 1;
    if (fecha > s.fecha) s.fecha = fecha;
    if (Number(c.precio) > 0 && fecha >= s.fechaPrecio) Object.assign(s, { precio: Number(c.precio), fechaPrecio: fecha });
    porSku.set(c.sku, s);
  }
  return [...porSku.values()]
    .sort((a, b) => b.veces - a.veces || b.fecha.localeCompare(a.fecha) || String(a.nombre).localeCompare(String(b.nombre), "es"))
    .slice(0, MAX_SUGERIDOS_FACTURA)
    .map(({ sku, nombre, unidad, precio, fecha }) => ({ sku, nombre, unidad, precio, fecha }));
}

/** Las facturas marcadas "No es para el depósito". */
export const leerDescartadas = (valor) => (Array.isArray(valor?.ids) ? valor.ids.map(Number).filter((n) => n > 0) : []);

/** Suma o saca una factura de las descartadas (se guardan las últimas). */
export function cambiarDescartada(ids, id, descartar) {
  const otras = ids.filter((x) => x !== Number(id));
  return (descartar ? [...otras, Number(id)] : otras).slice(-MAX_DESCARTADAS);
}

/** Cuánto suma lo cargado (cantidad × precio de los renglones que se van a guardar). */
export const totalCargado = (renglones = []) => Math.round(renglones.reduce((s, r) => s + (Number(r.cantidad) || 0) * (Number(r.precio_unitario) || 0), 0) * 100) / 100;

/** El aviso del Inicio y de la pantalla. */
export const textoFacturasAlStock = (n) => (n === 1
  ? "1 factura de materiales sin sumar al stock: decí si entró al depósito"
  : `${n} facturas de materiales sin sumar al stock: decí si entraron al depósito`);

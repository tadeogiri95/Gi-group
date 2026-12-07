// app/lib/finanzasConsumoStock.js — S3 del plan de canales únicos (07/12):
// cada retiro de material pasa a costo el mismo día.
//
// Lo que eligió Tadeo (07/12, "Directo a costo cada día"): antes el material
// bajaba de Materias Primas recién al entregar la OT (finanzasConsumoOt.js),
// así que el Mayor de Materias Primas quedaba alto todo el tiempo que la OT
// estaba en fábrica. Ahora cada día Gypi junta los retiros de stock (menos
// las devoluciones) de cada OT y anota: Costo de Mercadería Vendida (debe)
// contra Materias Primas (haber), con la fecha del retiro. Un asiento por día
// y por OT (los retiros sin OT de ese día van juntos en uno).
//
// Precio: el último precio de compra sin IVA en pesos hasta el día del retiro
// (el mismo del inventario valorizado: v_precios_articulos). Un artículo sin
// precio no suma; cuando aparece el precio, el asiento se corrige solo.
//
// Desde qué día: el primer día que corre (config_sistema finanzas_consumo_diario
// { desde }). Las OT entregadas desde ese día ya no llevan el asiento al
// entregar (no se cuenta dos veces). Lo retirado ANTES de ese día para una OT
// que seguía abierta se anota en el día del cambio (si no, nunca bajaría de
// Materias Primas). Las OT entregadas antes conservan su asiento de entrega.
//
// Mismas reglas que el resto de lo automático: se corrige solo durante
// DIAS_CORREGIR días; si el Dueño anuló uno a mano, Gypi no lo vuelve a crear.
// Sin servidor (lo usa finanzasVentas.js).
import { textoOt } from "./nombreOt";
import { ultimoPrecioHasta } from "./inventarioValorizado";
import { DIAS_CORREGIR, TIPO_CONSUMO } from "./finanzasConsumoOt";

export const ORIGEN_CONSUMO_STOCK = "consumo_stock";
export const CLAVE_CONSUMO_DIARIO = "finanzas_consumo_diario";
/** Cuántos días antes del cambio se buscan retiros de OT que seguían abiertas. */
export const DIAS_ANTES_DEL_CAMBIO = 365;
const ANULO_GYPI = /^Gypi\b/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const dias = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);

/** La fecha desde la que corre, o null si todavía no arrancó. */
export function desdeConsumoDiario(valor) {
  const d = String(valor?.desde || "");
  return FECHA.test(d) ? d : null;
}

/** El día antes de una fecha, AAAA-MM-DD. */
export function restarDias(fecha, n) {
  const t = Date.parse(`${fecha}T12:00:00Z`) - n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Retiro resta del stock (suma al costo), devolución lo devuelve. Lo demás no cuenta. */
export function signoConsumo(m) {
  if (!m || m.anulado) return 0;
  if (m.tipo === "consumo") return 1;
  if (m.tipo === "devolucion") return -1;
  return 0;
}

/** La fecha del movimiento (columna fecha, o el día en que se cargó). */
const fechaMov = (m) => String(m?.fecha || m?.created_at || "").slice(0, 10);

/**
 * Qué asientos de consumo diario hacen falta. Pura.
 * @param {object} d
 * @param {object[]} d.movimientos de stock (consumo y devolución) con id, tipo, sku, cantidad, ot, proyecto_id, fecha, created_at, anulado
 * @param {Map<string, object[]>} d.precios sku → renglones de v_precios_articulos
 * @param {object[]} d.proyectos OT con id, ot, cliente, obra, descripcion, division, estado
 * @param {Map<string, string>} d.entregas p<id> → fecha de entrega
 * @param {object[]} d.operaciones consumos diarios (vivos y anulados) con id, origen_id, fecha, total, cuenta_debe, anulada_at, anulada_por_nombre
 * @param {{costo: string, materias: string}} d.cuentas
 * @param {(division: string) => string|null} [d.centro]
 * @param {string} d.desde desde qué día corre
 * @param {string} d.hoy
 * @returns {{ crear: object[], corregir: {id: number, cambios: object}[], anular: {id: number, motivo: string}[], sinPrecio: string[] }}
 */
export function planConsumosStock({ movimientos = [], precios = new Map(), proyectos = [], entregas = new Map(), operaciones = [], cuentas, centro = () => null, desde, hoy }) {
  const porId = new Map(proyectos.map((p) => [Number(p.id), p]));
  const porOt = new Map(proyectos.map((p) => [String(p.ot ?? "").trim(), p]));
  const otDe = (m) => porId.get(Number(m.proyecto_id)) || porOt.get(String(m.ot ?? "").trim()) || null;
  const grupos = new Map(); // clave fecha:pid → { fecha, p, total, retiros }
  const sinPrecio = new Set();
  for (const m of movimientos) {
    const signo = signoConsumo(m);
    const f = fechaMov(m);
    if (!signo || !m.sku || !FECHA.test(f) || f > hoy) continue;
    const p = otDe(m);
    let fecha = f;
    if (f < desde) {
      // Antes del cambio solo lo de OT que seguían abiertas: va el día del cambio
      if (!p) continue;
      const entrega = entregas.get(`p${p.id}`);
      const abierta = entrega ? entrega >= desde : p.estado !== "cerrado";
      if (!abierta) continue;
      fecha = desde;
    }
    const precio = ultimoPrecioHasta(precios.get(m.sku) || [], f);
    const valor = Number(precio?.precio_ars);
    if (!precio || !(valor > 0)) { sinPrecio.add(m.sku); continue; }
    const k = `${fecha}:${p ? p.id : 0}`;
    if (!grupos.has(k)) grupos.set(k, { fecha, p, total: 0, retiros: 0 });
    const g = grupos.get(k);
    g.total += signo * Math.abs(Number(m.cantidad) || 0) * valor;
    if (signo > 0) g.retiros += 1;
  }

  const vivas = new Map();
  const aMano = new Set();
  for (const o of operaciones) {
    const k = String(o.origen_id);
    if (!o.anulada_at) vivas.set(k, o);
    else if (!ANULO_GYPI.test(String(o.anulada_por_nombre || ""))) aMano.add(k);
  }
  const seCorrige = (fecha) => !fecha || dias(hoy, fecha) <= DIAS_CORREGIR;
  const cuentasDe = (total) => (total >= 0
    ? { cuenta_debe: cuentas.costo, cuenta_haber: cuentas.materias }
    : { cuenta_debe: cuentas.materias, cuenta_haber: cuentas.costo });

  const crear = [];
  const corregir = [];
  const anular = [];
  for (const [k, o] of vivas) {
    if (grupos.has(k) || !seCorrige(o.fecha)) continue;
    anular.push({ id: o.id, motivo: "Gypi (los retiros de ese día se anularon)" });
  }
  for (const [k, g] of grupos) {
    const total = centavos(g.total);
    const importe = Math.abs(total);
    const viva = vivas.get(k);
    if (viva) {
      if (!seCorrige(viva.fecha)) continue;
      if (importe < 0.01) { anular.push({ id: viva.id, motivo: "Gypi (los retiros de ese día quedaron en cero)" }); continue; }
      const lado = cuentasDe(total);
      if (Math.abs(centavos(viva.total) - importe) >= 0.01 || viva.cuenta_debe !== lado.cuenta_debe) {
        corregir.push({ id: viva.id, cambios: { neto: importe, total: importe, total_ars: importe, ...lado } });
      }
      continue;
    }
    if (importe < 0.01 || aMano.has(k)) continue;
    const p = g.p;
    const ot = p ? textoOt(p).slice(0, 400) : "sin OT";
    const que = total >= 0 ? "Consumo de materiales" : "Devolución de materiales";
    crear.push({
      fecha: g.fecha, tipo: TIPO_CONSUMO, proveedor_id: null, cliente_id: null, entidad: null,
      proyecto_id: p ? Number(p.id) : null, centro_costo: p ? centro(p.division) || null : null,
      neto: importe, iva: 0, otros_impuestos: 0, total: importe, total_ars: importe, moneda: "ARS", tipo_cambio: null,
      ...cuentasDe(total),
      descripcion: `${que} del día ${ot}${g.retiros ? ` (${g.retiros} retiro${g.retiros === 1 ? "" : "s"})` : ""}`.slice(0, 500),
      referencia: p ? `OT ${txt(p.ot, 100)}` : "Retiros sin OT",
      origen: ORIGEN_CONSUMO_STOCK, origen_id: k, estado: "confirmada",
    });
  }
  return { crear, corregir, anular, sinPrecio: [...sinPrecio] };
}

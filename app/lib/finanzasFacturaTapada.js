// app/lib/finanzasFacturaTapada.js — 23/12 (pedido de Tadeo): la factura que
// ya está cargada pero que un ajuste de saldo dejó en 0. Sin migración.
//
// Qué pasaba: el 18/12 se importó el CSV del S.O.S y una hora después el
// ajuste masivo "Ajuste fin de año" dejó en $0 a muchos proveedores. Ese
// ajuste también se comió las facturas recién cargadas: al pagarlas, Gypi
// veía deuda 0 y pedía cargar el gasto otra vez (se duplicaba en Resultados).
//
// Ahora, en el aviso "este pago no tiene factura devengada", hay una tercera
// opción: "La factura ya está cargada". Se elige la factura (o las facturas)
// y Gypi repone la deuda con otro ajuste de saldo, por el importe de la
// factura, para el otro lado del que la tapó (Ajuste de resultados de
// ejercicios anteriores a Proveedores). No es un gasto nuevo: el gasto ya
// estaba en Resultados desde que se cargó la factura.
//
// Qué facturas se ofrecen: las compras del proveedor (suben la deuda, no son
// ajustes ni saldo inicial) cargadas ANTES del último ajuste que bajó su
// saldo, de los últimos DIAS_TAPADA días, y que no se repusieron ya.
// Cuánto se puede reponer: lo que bajaron los ajustes menos lo que los
// ajustes volvieron a subir (a mano o los que hace Gypi solo, como el del
// e-cheq ya pagado). Así no se repone dos veces lo mismo.
import { efectoDeuda } from "./finanzasProveedores";

export const ORIGEN_AJUSTE = "ajuste_saldo";
export const DIAS_TAPADA = 90;
export const DIAS_RECIENTES = 30;
export const MAX_TAPADAS = 30;
export const TIPO_AJUSTE = "AJUSTE DE SALDO";

const ORIGENES_NO_COMPRA = new Set([ORIGEN_AJUSTE, "saldo_inicial"]);
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const momento = (t) => (t ? Date.parse(t) || 0 : 0);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** El origen_id del ajuste que repone una factura (uno por factura: el índice único impide reponerla dos veces). */
export const origenReposicion = (proveedorId, opId) => `p${Number(proveedorId)}:rep${Number(opId)}`;
const REPOSICION = /:rep(\d+)$/;

/** Restar días a una fecha "AAAA-MM-DD". */
function menosDias(fecha, n) {
  const t = Date.parse(`${fecha}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t - n * 86400000).toISOString().slice(0, 10) : "";
}

/** Una compra de verdad (sube la deuda y no es un ajuste ni un saldo inicial). */
const esCompra = (op, cuentasProv) => !ORIGENES_NO_COMPRA.has(op.origen) && efectoDeuda(op, cuentasProv) > 0;

/**
 * Las facturas tapadas por un ajuste de cada proveedor.
 * @param {object[]} ops operaciones que tocan Proveedores (con origen, origen_id, created_at, referencia, descripcion)
 * @param {Set<string>} cuentasProv
 * @param {{ hoy: string, dias?: number }} opciones
 * @returns {Map<number, { reponible: number, facturas: { op_id: number, fecha: string, referencia: string, detalle: string, total: number }[] }>}
 *   solo los proveedores con algo para reponer
 */
export function facturasTapadas(ops = [], cuentasProv = new Set(), { hoy, dias = DIAS_TAPADA } = {}) {
  const desde = FECHA.test(String(hoy || "")) ? menosDias(hoy, dias) : "";
  const por = new Map();
  for (const op of ops || []) {
    if (op.anulada_at || !op.proveedor_id) continue;
    const ef = efectoDeuda(op, cuentasProv);
    if (!ef) continue;
    const id = Number(op.proveedor_id);
    const p = por.get(id) || { bajo: 0, subio: 0, ultimoAjuste: 0, compras: [], repuestas: new Set() };
    if (op.origen === ORIGEN_AJUSTE) {
      if (ef < 0) { p.bajo += -ef; p.ultimoAjuste = Math.max(p.ultimoAjuste, momento(op.created_at)); }
      else p.subio += ef;
      const m = REPOSICION.exec(String(op.origen_id || ""));
      if (m) p.repuestas.add(Number(m[1]));
    } else if (esCompra(op, cuentasProv)) p.compras.push(op);
    por.set(id, p);
  }
  const out = new Map();
  for (const [id, p] of por) {
    const reponible = centavos(p.bajo - p.subio);
    if (reponible < 1 || !p.ultimoAjuste) continue;
    const facturas = p.compras
      .filter((op) => momento(op.created_at) && momento(op.created_at) < p.ultimoAjuste && (!desde || op.fecha >= desde) && !p.repuestas.has(Number(op.id)))
      .sort((a, b) => (a.fecha === b.fecha ? Number(b.id) - Number(a.id) : a.fecha < b.fecha ? 1 : -1))
      .slice(0, MAX_TAPADAS)
      .map((op) => ({
        op_id: Number(op.id), fecha: op.fecha, referencia: String(op.referencia || "").slice(0, 120),
        detalle: String(op.descripcion || op.tipo || "").slice(0, 160), total: centavos(op.total_ars),
      }));
    if (facturas.length) out.set(id, { reponible, facturas });
  }
  return out;
}

/** Cuánto repone lo elegido: la suma de las facturas, sin pasar lo reponible. */
export function importeAReponer(tapadas, ids = []) {
  if (!tapadas) return 0;
  const elegidas = new Set((ids || []).map(Number));
  const suma = tapadas.facturas.filter((f) => elegidas.has(f.op_id)).reduce((s, f) => s + f.total, 0);
  return centavos(Math.min(suma, tapadas.reponible));
}

/**
 * Los ajustes que reponen las facturas elegidas (uno por factura, hasta lo reponible).
 * @param {{ proveedor_id: number, nombre?: string, ids: number[], fecha: string }} d
 * @param {{ tapadas: object, cuentaProveedores: string, cuentaAjuste: string }} ctx
 * @returns {{ ops?: object[], total?: number, error?: string }}
 */
export function operacionesReponer(d = {}, { tapadas, cuentaProveedores, cuentaAjuste } = {}) {
  const id = Number(d.proveedor_id);
  if (!Number.isInteger(id) || id <= 0) return { error: "Elegí el proveedor" };
  if (!FECHA.test(String(d.fecha || ""))) return { error: "La fecha no es válida" };
  if (!cuentaProveedores) return { error: "Falta la cuenta \"Proveedores\" en el plan de cuentas" };
  if (!cuentaAjuste) return { error: "Falta la cuenta \"Ajuste de resultados de ejercicios anteriores\"" };
  if (!tapadas?.facturas?.length) return { error: "Este proveedor no tiene facturas tapadas por un ajuste de saldo" };
  const pedidas = [...new Set((Array.isArray(d.ids) ? d.ids : []).map(Number))];
  if (!pedidas.length) return { error: "Elegí la factura que estás pagando" };
  const porId = new Map(tapadas.facturas.map((f) => [f.op_id, f]));
  const malas = pedidas.filter((x) => !porId.has(x));
  if (malas.length) return { error: "Alguna de las facturas elegidas ya no está tapada por un ajuste (¿ya se repuso?). Volvé a abrir la pantalla." };
  let queda = tapadas.reponible;
  const ops = [];
  for (const f of pedidas.map((x) => porId.get(x)).sort((a, b) => (a.fecha < b.fecha ? -1 : 1))) {
    const importe = centavos(Math.min(f.total, queda));
    if (importe < 0.01) break;
    queda = centavos(queda - importe);
    ops.push({
      fecha: d.fecha, tipo: TIPO_AJUSTE, proveedor_id: id, entidad: d.nombre ? String(d.nombre).slice(0, 120) : null,
      proyecto_id: null, centro_costo: null,
      neto: importe, iva: 0, otros_impuestos: 0, total: importe, moneda: "ARS", tipo_cambio: null, total_ars: importe,
      // Sube lo que le debemos: Ajuste al debe, Proveedores al haber
      cuenta_debe: cuentaAjuste, cuenta_haber: cuentaProveedores,
      descripcion: `Ajuste de saldo · ${f.referencia || "Factura"} del ${f.fecha.slice(8, 10)}/${f.fecha.slice(5, 7)} ya estaba cargada: un ajuste de saldo la había dejado en 0 y ahora se paga`.slice(0, 500),
      referencia: f.referencia || null, origen: ORIGEN_AJUSTE, origen_id: origenReposicion(id, f.op_id), estado: "confirmada",
    });
  }
  if (!ops.length) return { error: "No queda nada para reponer de este proveedor" };
  return { ops, total: centavos(ops.reduce((s, o) => s + o.total, 0)) };
}

/**
 * Para el ajuste de varios saldos: las facturas de cada proveedor cargadas en
 * los últimos DIAS_RECIENTES días. Si se le baja el saldo, esas facturas
 * quedan como pagadas y al pagarlas Gypi pide cargarlas otra vez.
 * @returns {Map<string, { n: number, total: number }>} por clave "p<id>"
 */
export function facturasRecientes(ops = [], cuentasProv = new Set(), { hoy, dias = DIAS_RECIENTES } = {}) {
  const desde = FECHA.test(String(hoy || "")) ? menosDias(hoy, dias) : "";
  const out = new Map();
  if (!desde) return out;
  for (const op of ops || []) {
    if (op.anulada_at || !op.proveedor_id || op.fecha < desde || !esCompra(op, cuentasProv)) continue;
    const k = `p${Number(op.proveedor_id)}`;
    const x = out.get(k) || { n: 0, total: 0 };
    x.n++;
    x.total = centavos(x.total + efectoDeuda(op, cuentasProv));
    out.set(k, x);
  }
  return out;
}

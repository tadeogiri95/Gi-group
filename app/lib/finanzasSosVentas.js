// app/lib/finanzasSosVentas.js — A2 del manual de gerencia (20/12): las
// facturas de venta del S.O.S ligadas a su OT. Sin migración (se guardan en
// config_sistema "finanzas_sos_ventas").
//
// En Gypi la venta de cada OT ya sale sola del Plan de trabajo (finanzasVentas:
// Deudores contra Ventas, con IVA si la OT lo lleva). Lo que se factura de
// verdad está en el S.O.S del contador. Antes se comparaba a mano; ahora:
//   - se sube todos los meses el CSV de ventas del S.O.S (mismo formato que el
//     de compras, con "Cliente" o "Razón Social"),
//   - Gypi sugiere la OT de cada factura: la del mismo cliente con el mismo
//     importe (neto o total, ±0,5 %); si el cliente tiene una sola OT, esa
//     (puede ser un anticipo o una parte),
//   - se corrige a mano lo que haga falta y se guarda.
// El resumen dice cuánto se facturó contra cuánto se vendió en cada OT, las
// facturas sin OT, las OT entregadas sin factura y el IVA de ventas.
// No crea asientos: la venta ya está en Gypi y facturarla no la cambia.
//
// 21/12 (probado con el CSV real de diciembre): se puede elegir cualquier OT
// del Plan, aunque todavía no tenga la venta anotada en Gypi (un anticipo o
// una cuota se facturan antes de entregar). La OT se sugiere también si la
// observación del S.O.S trae su número, y por el nombre del cliente en el Plan
// que se eligió antes para el mismo CUIT ("FATLYF" para la Federación).
import { claveNombre } from "./finanzasProveedores";
import { emparejarCliente, indiceClientes } from "./finanzasClientes";
import { leerCsvSos } from "./finanzasSos";

export const CLAVE_SOS_VENTAS = "finanzas_sos_ventas";
export const MAX_GUARDADAS = 3000;
export const TOLERANCIA = 0.005;
/** Títulos con el nombre del cliente en el CSV de ventas del S.O.S. */
export const COLUMNAS_CLIENTE = ["Cliente", "Razón Social", "Razon Social", "Denominación", "Denominacion", "Proveedor"];

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const dias = (a, b) => Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/** Lee el CSV de ventas: una factura (o nota de crédito) por renglón. */
export function leerCsvVentas(texto) {
  const { filas, errores } = leerCsvSos(texto, { nombres: COLUMNAS_CLIENTE, que: "ventas" });
  return {
    errores,
    facturas: filas.map((f) => ({
      clave: `v${f.clave}`, fecha: f.fecha, cuit: f.cuit, nombre: f.nombre, clase: f.clase, comprobante: f.comprobante,
      neto: f.neto_csv, iva: f.iva_csv, total: f.total, signo: f.signo, moneda: f.moneda,
      ...(f.observaciones ? { observaciones: f.observaciones } : {}),
    })),
  };
}

/** El cliente de la factura: por CUIT, si no por nombre. */
export function clienteDeFactura(f, clientes = []) {
  if (f.cuit) {
    const c = clientes.find((x) => x.activo !== false && String(x.cuit || "").replace(/\D/g, "") === f.cuit);
    if (c) return c;
  }
  return emparejarCliente(f.nombre, clientes);
}

/** El id del proyecto de una operación: origen_id viene como "p123" (o "123"). */
const idDeOp = (o) => Number(String(o.origen_id ?? "").replace(/^p/i, "")) || Number(o.proyecto_id) || 0;

/**
 * Las ventas de las OT (operaciones venta_ot vivas), una por OT.
 * @param {object[]} ops fin_operaciones con origen venta_ot / entrega_ot
 * @param {object[]} proyectos id, ot, cliente, obra
 */
export function ventasDeOts(ops = [], proyectos = []) {
  const porId = new Map(proyectos.map((p) => [Number(p.id), p]));
  const entregadas = new Map();
  for (const o of ops) if (o.origen === "entrega_ot" && !o.anulada_at && idDeOp(o)) entregadas.set(idDeOp(o), o.fecha);
  const out = [];
  for (const o of ops) {
    if (o.origen !== "venta_ot" || o.anulada_at) continue;
    const id = idDeOp(o);
    if (!id) continue;
    const p = porId.get(id);
    out.push({
      proyecto_id: id, ot: p?.ot ? String(p.ot) : String(o.referencia || "").replace(/^OT\s*/i, ""),
      cliente: p?.cliente || o.entidad || "", obra: p?.obra || "", cliente_id: o.cliente_id ? Number(o.cliente_id) : null,
      neto: centavos(o.neto ?? o.total), total: centavos(o.total), fecha: o.fecha, entregada: entregadas.get(id) || null,
    });
  }
  return out;
}

/**
 * Todas las OT del Plan para elegir: las que tienen la venta en Gypi (con su
 * importe) y las que todavía no (sin_venta, sin importe).
 */
export function otsDelPlan(proyectos = [], ventas = []) {
  const conVenta = new Set(ventas.map((v) => v.proyecto_id));
  const resto = proyectos
    .filter((p) => p.ot && !conVenta.has(Number(p.id)))
    .map((p) => ({ proyecto_id: Number(p.id), ot: String(p.ot), cliente: p.cliente || "", obra: p.obra || "", cliente_id: null, neto: null, total: null, fecha: null, entregada: null, sin_venta: true }));
  return [...ventas, ...resto];
}

const claveFactura = (f) => (f.cuit ? `c${f.cuit}` : `n${claveNombre(f.nombre)}`);

/** Los nombres de cliente del Plan elegidos antes para el mismo CUIT (o nombre). */
export function clientesAprendidos(guardadas = [], ligas = {}, ots = []) {
  const porId = new Map(ots.map((o) => [o.proyecto_id, o]));
  const out = new Map();
  for (const f of guardadas) {
    const o = porId.get(Number(ligas[f.clave]));
    const n = o && claveNombre(o.cliente);
    if (!n) continue;
    const k = claveFactura(f);
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(n);
  }
  return out;
}

/** ¿Aparece el número de OT en el texto, como palabra suelta? Uno solo de números necesita "OT" adelante. */
function otEstaEn(t, ot) {
  const conLetra = /[A-Z]/.test(ot);
  for (let i = t.indexOf(ot); i >= 0; i = t.indexOf(ot, i + 1)) {
    const antes = t[i - 1] || " ";
    const despues = t[i + ot.length] || " ";
    if (/[0-9-]/.test(despues)) continue;
    if (conLetra) { if (!/[A-Z0-9-]/.test(antes)) return true; continue; }
    if (/[A-Z0-9]/.test(antes)) continue;
    if (/\bOT\s*(N[°ºO.]?\s*)?$/.test(t.slice(Math.max(0, i - 8), i))) return true;
  }
  return false;
}

/** La OT cuyo número aparece en la observación ("M-7806"; uno solo de números, con "OT" adelante). */
export function otEnTexto(texto, ots = []) {
  const t = String(texto || "").toUpperCase();
  if (!t) return null;
  const hallada = ots.filter((o) => {
    const ot = String(o.ot || "").toUpperCase().trim();
    return ot.length >= 3 && otEstaEn(t, ot);
  });
  // La más larga gana ("M-7408-033" antes que "M-7408")
  return hallada.sort((a, b) => String(b.ot).length - String(a.ot).length)[0] || null;
}

const parecido = (a, b) => b > 0 && Math.abs(Math.abs(a) - b) <= Math.max(1, b * TOLERANCIA);

/**
 * La OT de cada factura: la guardada; si no, la sugerida.
 *   como: "guardada" | "texto" (la observación trae el número de la OT) |
 *         "importe" (mismo cliente e importe) | "unica" (la única OT del cliente) | null
 * Cada factura trae del_cliente: las OT de su cliente, para ponerlas primero.
 * @param {{ ventas?: object[], ots?: object[], clientes?: object[], ligas?: object, aprendidos?: Map<string, Set<string>> }} ctx
 *   ots: todas las OT para elegir (por defecto, solo las que tienen venta)
 */
export function sugerirOts(facturas, { ventas = [], ots, clientes = [], ligas = {}, aprendidos = new Map() }) {
  const lista = ots || ventas;
  // Dos facturas iguales no se sugieren a la misma OT (una OT puede tener varias: se eligen a mano)
  const usadas = new Set();
  const indice = indiceClientes(clientes);
  const mismo = (a, b) => a != null && b != null && indice.destino(Number(a)) === indice.destino(Number(b));
  return facturas.map((f) => {
    const c = clienteDeFactura(f, clientes);
    const nombres = new Set([claveNombre(f.nombre), c && claveNombre(c.nombre), ...(c?.alias ? String(c.alias).split(/[,;]/).map(claveNombre) : []), ...(aprendidos.get(claveFactura(f)) || [])].filter(Boolean));
    const delCliente = lista.filter((v) => (c && mismo(v.cliente_id, c.id)) || nombres.has(claveNombre(v.cliente)));
    const base = { ...f, cliente_id: c ? Number(c.id) : null, cliente_nombre: c?.nombre || null, del_cliente: delCliente.slice(0, 200).map((v) => v.proyecto_id) };
    if (Object.prototype.hasOwnProperty.call(ligas, f.clave)) {
      const id = ligas[f.clave] ? Number(ligas[f.clave]) : null;
      return { ...base, proyecto_id: id, como: "guardada" };
    }
    const enTexto = otEnTexto(f.observaciones, lista);
    if (enTexto) return { ...base, proyecto_id: enTexto.proyecto_id, como: "texto" };
    const exacta = delCliente
      .filter((v) => v.neto != null && !usadas.has(v.proyecto_id) && (parecido(f.neto, v.neto) || parecido(f.total, v.total)))
      .sort((a, b) => dias(a.fecha, f.fecha) - dias(b.fecha, f.fecha))[0];
    if (exacta) { usadas.add(exacta.proyecto_id); return { ...base, proyecto_id: exacta.proyecto_id, como: "importe" }; }
    if (delCliente.length === 1) return { ...base, proyecto_id: delCliente[0].proyecto_id, como: "unica" };
    return { ...base, proyecto_id: null, como: null };
  });
}

/** Junta lo nuevo con lo guardado (lo nuevo manda), los más nuevos primero, con tope. */
export function juntarGuardadas(guardado, facturas, ligas) {
  const prev = guardado && typeof guardado === "object" && !Array.isArray(guardado) ? guardado : {};
  const porClave = new Map((Array.isArray(prev.facturas) ? prev.facturas : []).map((f) => [f.clave, f]));
  for (const f of facturas) porClave.set(f.clave, f);
  const lista = [...porClave.values()].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, MAX_GUARDADAS);
  const vivas = new Set(lista.map((f) => f.clave));
  const todas = { ...(prev.ligas && typeof prev.ligas === "object" ? prev.ligas : {}), ...ligas };
  return {
    facturas: lista,
    ligas: Object.fromEntries(Object.entries(todas).filter(([k]) => vivas.has(k)).map(([k, v]) => [k, v ? Number(v) : null])),
  };
}

/**
 * Facturado contra vendido.
 * @param {object[]} facturas de sugerirOts (con proyecto_id)
 * @param {object[]} ventas de ventasDeOts
 * @param {{ desde?: string, hasta?: string }} [periodo] para las OT entregadas sin factura
 * @param {object[]} [ots] todas las OT (las sin venta en Gypi salen con estado "sin_venta")
 */
export function resumenFacturacion(facturas, ventas, { desde, hasta } = {}, ots = ventas) {
  const porOt = new Map();
  let neto = 0;
  let iva = 0;
  const sinOt = [];
  for (const f of facturas) {
    const n = centavos(f.signo * f.neto);
    neto = centavos(neto + n);
    iva = centavos(iva + f.signo * f.iva);
    if (!f.proyecto_id) { sinOt.push(f); continue; }
    const x = porOt.get(f.proyecto_id) || { facturado: 0, facturas: 0 };
    x.facturado = centavos(x.facturado + n);
    x.facturas += 1;
    porOt.set(f.proyecto_id, x);
  }
  const lista = ots.filter((v) => porOt.has(v.proyecto_id)).map((v) => {
    const x = porOt.get(v.proyecto_id);
    if (v.neto == null) return { ...v, facturado: x.facturado, facturas: x.facturas, falta: 0, estado: "sin_venta" };
    const falta = centavos(v.neto - x.facturado);
    return { ...v, facturado: x.facturado, facturas: x.facturas, falta, estado: Math.abs(falta) <= Math.max(1, v.neto * TOLERANCIA) ? "completa" : falta > 0 ? "falta" : "de_mas" };
  }).sort((a, b) => Math.abs(b.falta) - Math.abs(a.falta) || b.facturado - a.facturado);
  const enRango = (f) => f && (!desde || f >= desde) && (!hasta || f <= hasta);
  const entregadasSinFactura = ventas.filter((v) => enRango(v.entregada) && !porOt.has(v.proyecto_id));
  return { neto, iva, cantidad: facturas.length, sin_ot: sinOt, ots: lista, entregadas_sin_factura: entregadasSinFactura };
}

/** "OT 1234 · Cliente · Obra" para elegir. */
export const nombreVenta = (v) => `OT ${v.ot}${v.cliente ? ` · ${v.cliente}` : ""}${v.obra ? ` · ${v.obra}` : ""}`;

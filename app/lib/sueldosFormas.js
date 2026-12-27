// app/lib/sueldosFormas.js — Pagar sueldos con varias formas a la vez
// (27/12, plan de integración, cambio 2; pedido de Tadeo). Sin migración.
//
// Un mismo sueldo se paga de varias maneras y un mismo medio paga parte de
// varios sueldos. Ej. de Tadeo: un cliente que nos debe $ 3 M le transfiere
// $ 500.000 a cada uno de 6 empleados; a cada uno se le termina de pagar con
// otra transferencia, con efectivo o desde otra caja.
//
// En pantalla es una grilla: empleados en filas, formas en columnas. Cada
// forma es:
//   - "caja": una caja o banco en pesos → SUELDOS, Sueldos A Pagar contra esa
//     caja (como el pago de siempre);
//   - "cliente": lo paga un cliente que nos debe → Sueldos A Pagar contra
//     Deudores por Ventas, con el cliente (baja lo que nos debe; no pasa por
//     caja ni banco, así el flujo de fondos no lo cuenta).
// Cada casillero con importe es un pago del empleado (origen pago_sueldo,
// origen_id "l<liq>:<empleado>:<n>"), así la liquidación lo cuenta como pagado
// igual que siempre y se puede anular de a uno.
import { TIPO_PAGO, ORIGEN_PAGO_SUELDO, operacionPagoSueldo, numeroSueldo } from "./finanzasSueldos";

export const FORMAS_SUELDO = { caja: "Caja o banco", cliente: "Lo paga un cliente" };
export const MAX_FORMAS = 12;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const txt = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const pesos = (n) => `$ ${centavos(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Una forma nueva, vacía, como la usa la pantalla. */
export function formaVacia(tipo = "caja", id = 1) {
  return { id, tipo: tipo === "cliente" ? "cliente" : "caja", cuenta: "", cliente_id: "", total: "", montos: {} };
}

/** El importe de un casillero (texto o número), 0 si está vacío o no es un número. */
export const montoDe = (forma, emp) => Math.max(0, numeroSueldo(forma?.montos?.[String(emp)]) || 0);

/**
 * Cuánto se asigna a cada empleado y cuánto se reparte de cada forma.
 * @param {object[]} formas las de la pantalla
 * @param {{ empleado_id: string, falta: number }[]} pendientes lo que le falta cobrar a cada uno
 * @returns {{ porEmpleado: Record<string, { asignado: number, queda: number }>, porForma: { repartido: number, total: number|null, sinRepartir: number|null }[], total: number }}
 */
export function resumenFormas(formas = [], pendientes = []) {
  const porEmpleado = {};
  for (const p of pendientes) {
    const asignado = centavos(formas.reduce((s, f) => s + montoDe(f, p.empleado_id), 0));
    porEmpleado[String(p.empleado_id)] = { asignado, queda: centavos(p.falta - asignado) };
  }
  const porForma = formas.map((f) => {
    const repartido = centavos(pendientes.reduce((s, p) => s + montoDe(f, p.empleado_id), 0));
    const total = numeroSueldo(f.total);
    return { repartido, total: total > 0 ? total : null, sinRepartir: total > 0 ? centavos(total - repartido) : null };
  });
  return { porEmpleado, porForma, total: centavos(porForma.reduce((s, x) => s + x.repartido, 0)) };
}

/**
 * Reparte el total de una forma en partes iguales entre los empleados
 * elegidos, sin pasar lo que le queda a cada uno (contando las otras formas).
 * @returns {Record<string, string>} los montos nuevos de esa forma
 */
export function repartirIgual(formas, i, pendientes, elegidos) {
  const f = formas[i];
  const total = numeroSueldo(f?.total) || 0;
  const lista = pendientes.filter((p) => elegidos.includes(String(p.empleado_id)));
  if (!(total > 0) || !lista.length) return { ...(f?.montos || {}) };
  const otras = formas.filter((_, j) => j !== i);
  const montos = { ...(f.montos || {}) };
  let resto = total;
  const parte = centavos(total / lista.length);
  lista.forEach((p, k) => {
    const yaOtras = otras.reduce((s, x) => s + montoDe(x, p.empleado_id), 0);
    const puede = Math.max(0, centavos(p.falta - yaOtras));
    const quiere = k === lista.length - 1 ? centavos(resto) : parte;
    const m = Math.min(puede, Math.max(0, quiere));
    montos[String(p.empleado_id)] = m > 0 ? String(m).replace(".", ",") : "";
    resto = centavos(resto - m);
  });
  return montos;
}

/** Completa con una forma lo que le queda a cada empleado después de las otras formas. */
export function completarConForma(formas, i, pendientes) {
  const otras = formas.filter((_, j) => j !== i);
  const montos = {};
  for (const p of pendientes) {
    const queda = Math.max(0, centavos(p.falta - otras.reduce((s, x) => s + montoDe(x, p.empleado_id), 0)));
    montos[String(p.empleado_id)] = queda > 0 ? String(queda).replace(".", ",") : "";
  }
  return montos;
}

/** El pago de un sueldo que hace un cliente que nos debe (no pasa por caja ni banco). */
export function operacionPagoSueldoCliente({ liq, renglon, cliente, importe, fecha, n }, { cuentaAPagar, cuentaDeudores }) {
  const total = centavos(importe);
  return {
    fecha, tipo: TIPO_PAGO, proveedor_id: null, cliente_id: Number(cliente.id), entidad: txt(renglon.nombre),
    neto: total, iva: 0, otros_impuestos: 0, total, moneda: "ARS", tipo_cambio: null, total_ars: total,
    cuenta_debe: cuentaAPagar, cuenta_haber: cuentaDeudores,
    descripcion: `Sueldo ${liq.periodo} · ${txt(renglon.nombre)} · lo paga ${txt(cliente.nombre)}`.slice(0, 500),
    origen: ORIGEN_PAGO_SUELDO, origen_id: `l${liq.id}:${renglon.empleado_id}:${n}`.slice(0, 60), estado: "confirmada",
  };
}

/** El número de pago más alto que ya tiene cada empleado en la liquidación (vivos y anulados). */
export function ultimosNumeros(liqId, ops = []) {
  const pre = `l${liqId}:`;
  const out = {};
  for (const o of ops) {
    const m = String(o.origen_id || "").match(/^l(\d+):([^:]+):(\d+)$/);
    if (o.origen !== ORIGEN_PAGO_SUELDO || !m || `l${m[1]}:` !== pre) continue;
    out[m[2]] = Math.max(out[m[2]] || 0, Number(m[3]));
  }
  return out;
}

/**
 * Revisa el pago con varias formas y arma los renglones del libro.
 * @param {object} d { fecha, formas: [{ tipo, cuenta?, cliente_id?, montos: { empleado_id: importe } }] }
 * @param {object} ctx { liq, porEmpleado, pagado, existentes, tesoreria, clientes, cuentaAPagar, cuentaDeudores }
 * @returns {{ ops: object[], errores: string[] }}
 */
export function pagosConFormas(d = {}, { liq, porEmpleado = [], pagado = {}, existentes = [], tesoreria = [], clientes = [], cuentaAPagar, cuentaDeudores } = {}) {
  const errores = [];
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || "")) ? d.fecha : null;
  if (!fecha) errores.push("Falta la fecha del pago");
  if (!cuentaAPagar) errores.push("Falta la cuenta \"Sueldos A Pagar\" en el plan de cuentas");
  const formas = (Array.isArray(d.formas) ? d.formas : []).slice(0, MAX_FORMAS + 1);
  if (!formas.length) errores.push("Agregá al menos una forma de pago");
  if (formas.length > MAX_FORMAS) errores.push(`Hasta ${MAX_FORMAS} formas por vez`);
  if (errores.length) return { ops: [], errores };

  const renglones = new Map((liq?.renglones || []).map((r) => [String(r.empleado_id), r]));
  const debe = new Map(porEmpleado.map((x) => [String(x.empleado_id), x.total]));
  const numero = ultimosNumeros(liq.id, existentes);
  const asignado = {};
  const ops = [];
  formas.forEach((f, i) => {
    const nombreForma = `Forma ${i + 1}`;
    let caja = null;
    let cliente = null;
    if (f?.tipo === "cliente") {
      if (!cuentaDeudores) { errores.push("Falta la cuenta \"Deudores por Ventas\" en el plan de cuentas"); return; }
      cliente = clientes.find((c) => String(c.id) === String(f.cliente_id) && c.activo !== false) || null;
      if (!cliente) { errores.push(`${nombreForma}: elegí el cliente que paga`); return; }
    } else {
      caja = tesoreria.find((t) => t.cuenta === String(f?.cuenta || "") && t.activa !== false) || null;
      if (!caja) { errores.push(`${nombreForma}: elegí la caja o el banco`); return; }
      if (caja.moneda && caja.moneda !== "ARS") { errores.push(`${nombreForma}: los sueldos se pagan desde una caja o banco en pesos`); return; }
    }
    const montos = f?.montos && typeof f.montos === "object" ? f.montos : {};
    let usada = false;
    for (const [emp, v] of Object.entries(montos)) {
      const importe = numeroSueldo(v);
      if (importe == null || importe === 0) continue;
      const renglon = renglones.get(String(emp));
      if (!renglon || !debe.has(String(emp))) { errores.push("Hay un empleado que no está en la liquidación"); continue; }
      if (importe < 0) { errores.push(`${renglon.nombre}: el importe no puede ser negativo`); continue; }
      usada = true;
      asignado[emp] = centavos((asignado[emp] || 0) + importe);
      numero[emp] = (numero[emp] || 0) + 1;
      ops.push(cliente
        ? operacionPagoSueldoCliente({ liq, renglon, cliente, importe, fecha, n: numero[emp] }, { cuentaAPagar, cuentaDeudores })
        : operacionPagoSueldo({ liq, renglon, caja, importe, fecha, n: numero[emp] }, cuentaAPagar));
    }
    if (!usada) errores.push(`${nombreForma}: no tiene importes`);
  });
  for (const [emp, monto] of Object.entries(asignado)) {
    const falta = centavos((debe.get(emp) || 0) - (pagado[emp] || 0));
    if (monto > falta + 0.01) errores.push(`${renglones.get(emp)?.nombre || "Un empleado"}: le falta cobrar ${pesos(falta)} y se le asignan ${pesos(monto)}`);
  }
  return errores.length ? { ops: [], errores: [...new Set(errores)] } : { ops, errores: [] };
}

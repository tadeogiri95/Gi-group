// tests/pago-a-tercero.test.js — 17/12 (Tadeo): en la orden de pago, "Se le
// paga a un proveedor del proveedor". Le debemos a A; A nos pide que le
// paguemos directo a B. Sale de la caja o el banco y baja la deuda con A.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validarOrden, generarPago, textoForma, terceroDeForma, TIPO_PAGO_PROVEEDOR } from "../app/lib/finanzasPagos.js";
import { erroresPagos, ordenesDePagos, renglonPagoVacio } from "../app/lib/finanzasPagosVarios.js";

const PROV = "02.01.02.001.001";
const BANCO = "01.01.01.003.002";
const CUENTAS = [
  { codigo: "01.01.03.001.001", nombre: "Deudores por Ventas", activa: true },
  { codigo: PROV, nombre: "Proveedores", activa: true },
  { codigo: "02.01.02.002.001", nombre: "E-cheq diferidos a pagar", activa: true },
  { codigo: "01.01.01.004.001", nombre: "Valores a depositar", activa: true },
];
const TESORERIA = [{ cuenta: BANCO, nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true }];
const PROVEEDORES = [{ id: 5, nombre: "Carpintería Sur", activo: true }, { id: 9, nombre: "EGGER ARGENTINA", activo: true }];
const CHEQUES = [{ id: 40, clase: "tercero", estado: "en_cartera", importe: 150000, banco: "Galicia", numero: "123", fecha_pago: "2026-12-30", librador: "Riofrío" }];
const CTX = { cuentas: CUENTAS, tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: CHEQUES, clientes: [] };
const B = { nombre: "EGGER ARGENTINA", cuit: "30-70707070-7", cbu: "egger.placas" };

test("tercero — limpia el CUIT y pide el nombre si se tildó", () => {
  assert.equal(terceroDeForma(null), null);
  assert.equal(terceroDeForma({ nombre: "", cuit: "", cbu: "" }), null);
  assert.deepEqual(terceroDeForma(B), { nombre: "EGGER ARGENTINA", cuit: "30707070707", cbu: "egger.placas" });
  assert.ok(terceroDeForma({ activo: true, nombre: " " }).error);
  assert.ok(terceroDeForma({ nombre: "X", cuit: "123" }).error);
});

test("validar — la transferencia guarda a quién se le paga y el texto lo dice", () => {
  const { orden, errores } = validarOrden({ proveedor_id: 5, fecha: "2026-12-17", formas: [{ forma: "transferencia", cuenta: BANCO, importe: 300000, tercero: B }] }, CTX);
  assert.deepEqual(errores, []);
  assert.deepEqual(orden.formas[0].tercero, { nombre: "EGGER ARGENTINA", cuit: "30707070707", cbu: "egger.placas" });
  const t = textoForma(orden.formas[0]);
  assert.match(t, /Transferencia · Banco Credicoop · 👉 Se le paga a EGGER ARGENTINA/);
  assert.match(t, /CUIT 30-70707070-7/);
  assert.match(t, /CBU\/alias egger\.placas/);
});

test("validar — tildado sin nombre no pasa; 'Lo paga un cliente' no lleva tercero", () => {
  const { errores } = validarOrden({ proveedor_id: 5, fecha: "2026-12-17", formas: [{ forma: "transferencia", cuenta: BANCO, importe: 10, tercero: { activo: true, nombre: "" } }] }, CTX);
  assert.ok(errores.some((e) => /a quién se le paga/.test(e)));
});

test("pagar — sale del banco y baja la deuda con A (no con B); la descripción dice por cuenta de quién", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-12-17", formas: [{ forma: "transferencia", cuenta: BANCO, importe: 300000, tercero: B }] }, CTX);
  const plan = generarPago({ ...orden, id: 3, numero: 12 }, CTX, "2026-12-17");
  assert.equal(plan.error, undefined);
  const [op] = plan.operaciones;
  assert.equal(op.tipo, TIPO_PAGO_PROVEEDOR);
  assert.equal(op.proveedor_id, 5);
  assert.equal(op.cuenta_debe, PROV);
  assert.equal(op.cuenta_haber, BANCO);
  assert.match(op.descripcion, /Transferencia a EGGER ARGENTINA \(CUIT 30-70707070-7\) por cuenta de Carpintería Sur/);
});

test("pagar — el e-cheq sale a nombre de B y el cheque de terceros lleva a quién se dio", () => {
  const { orden, errores } = validarOrden({ proveedor_id: 5, fecha: "2026-12-17", formas: [
    { forma: "echeq", importe: 100000, fecha_pago: "2027-01-15", tercero: B },
    { forma: "cheque_tercero", cheque_id: 40, tercero: { nombre: "Herrajes Norte" } },
  ] }, CTX);
  assert.deepEqual(errores, []);
  const plan = generarPago({ ...orden, id: 4, numero: 13 }, CTX, "2026-12-17");
  assert.equal(plan.error, undefined);
  assert.equal(plan.emitir[0].beneficiario, "EGGER ARGENTINA");
  assert.equal(plan.emitir[0].proveedor_id, 5, "la deuda que baja es la de A");
  assert.match(plan.emitir[0].notas, /por cuenta de Carpintería Sur/);
  assert.deepEqual(plan.entregar[0], { cheque_id: 40, tercero: { nombre: "Herrajes Norte", cuit: null, cbu: null } });
  assert.match(textoForma(orden.formas[1]), /Se le paga a Herrajes Norte/);
});

test("sin tercero — todo igual que antes", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-12-17", formas: [{ forma: "transferencia", cuenta: BANCO, importe: 1000 }] }, CTX);
  assert.equal(orden.formas[0].tercero, undefined);
  const plan = generarPago({ ...orden, id: 5, numero: 14 }, CTX, "2026-12-17");
  assert.equal(plan.operaciones[0].descripcion, "Orden de pago N° 14 · Transferencia a Carpintería Sur");
  assert.equal(textoForma(orden.formas[0]), "Transferencia · Banco Credicoop");
});

test("➕ Cargar → 💸 Pagos — el renglón lleva al tercero y avisa si falta el nombre", () => {
  const r = { ...renglonPagoVacio({ bancos: TESORERIA }), proveedor: "5", importe: "1000", ter: true, ter_nombre: "", ter_cuit: "", ter_cbu: "" };
  assert.ok(erroresPagos([r], { fecha: "2026-12-17" }).some((e) => /a quién se le paga/.test(e)));
  const [o] = ordenesDePagos([{ ...r, ter_nombre: "EGGER ARGENTINA" }], { fecha: "2026-12-17" });
  assert.equal(o.formas[0].tercero.nombre, "EGGER ARGENTINA");
  const { errores, orden } = validarOrden(o, CTX);
  assert.deepEqual(errores, []);
  assert.equal(orden.formas[0].tercero.nombre, "EGGER ARGENTINA");
  const [sin] = ordenesDePagos([{ ...r, ter: false }], { fecha: "2026-12-17" });
  assert.equal(sin.formas[0].tercero, undefined);
});

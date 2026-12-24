// tests/finanzas-buenas-practicas.test.jsx — Finanzas, parte 7 del plan del
// 11/11: cuentas según buenas prácticas. Contrapartidas recomendadas por tipo
// (por nombre en el plan), Ajuste De Capital no es comodín, revisión contable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cuentaPorNombre, cuentasRecomendadas, usoAjusteCapital } from "../app/lib/finanzasBuenasPracticas.js";
import { validarOperacion } from "../app/lib/finanzasOperaciones.js";
import { operacionesGasto } from "../app/lib/finanzasGastos.js";

// Nombres como los del plan de cuentas del libro
const CUENTAS = [
  { codigo: "01.01.01.001.001", nombre: "Caja", activa: true },
  { codigo: "01.01.01.003.002", nombre: "BANCO CREDICOOP CTA CTE", activa: true },
  { codigo: "01.01.02.001.001", nombre: "Deudores Por Ventas", activa: true },
  { codigo: "01.01.04.001.002", nombre: "Materias Primas", activa: true },
  { codigo: "01.02.02.001.006", nombre: "Maquinarias y herramientas- Valor Costo", activa: true },
  { codigo: "02.01.02.001.001", nombre: "Proveedores", activa: true },
  { codigo: "02.01.02.003.001", nombre: "Acreedores Varios", activa: true },
  { codigo: "02.01.03.008.001", nombre: "Impuesto IIBB A Pagar", activa: true },
  { codigo: "02.01.03.005.001", nombre: "Otros Impuestos Y Tributos A Pagar", activa: true },
  { codigo: "03.01.01.002.001", nombre: "Ajuste De Capital", activa: true },
  { codigo: "04.01.02.004.001", nombre: "Otros Ingresos", activa: true },
  { codigo: "04.02.01.001.008", nombre: "Comisiones Y Gastos Bancarios", activa: true },
  { codigo: "04.02.01.001.011", nombre: "Electricidad", activa: true },
  { codigo: "04.02.01.001.041", nombre: "Servicios Publicos", activa: true },
  { codigo: "04.02.01.001.019", nombre: "Gastos General", activa: true },
  { codigo: "04.02.01.003.001", nombre: "Egresos - Otros Impuestos", activa: true },
];
const TIPOS = [
  { codigo: "COMPRAS", nombre: "Compra con o sin factura", cuenta_debe: "01.01.04.001.002", cuenta_haber: "03.01.01.002.001", activo: true },
  { codigo: "SERVICIOS", nombre: "Servicios", cuenta_debe: "04.02.01.001.011", cuenta_haber: "01.01.01.001.001", activo: true },
  { codigo: "IMPUESTOS", nombre: "Impuestos", cuenta_debe: "04.02.01.003.001", cuenta_haber: "02.01.03.008.001", activo: true },
  { codigo: "GASTOS BANCARIOS Y FINANCIEROS", nombre: "Gastos bancarios y financieros", cuenta_debe: "04.02.01.001.008", cuenta_haber: "01.01.01.003.002", activo: true },
  { codigo: "MAQUINARIA Y HERRAMIENTAS", nombre: "Maquinaria y herramientas", cuenta_debe: "04.02.01.001.019", cuenta_haber: "02.01.02.001.001", activo: true },
  { codigo: "AJUSTE DE CAJA POSITIVO", nombre: "Ajuste de caja positivo", cuenta_debe: "01.01.01.001.001", cuenta_haber: "03.01.01.002.001", activo: true },
  { codigo: "COBRO A CLIENTES", nombre: "Cobro a clientes", cuenta_debe: "01.01.01.001.001", cuenta_haber: "01.01.02.001.001", activo: true },
  { codigo: "OTROS GASTOS", nombre: "Otros gastos", cuenta_debe: null, cuenta_haber: null, activo: true },
  { codigo: "HONORARIOS", nombre: "Honorarios", cuenta_debe: "04.02.01.001.019", cuenta_haber: "01.01.01.001.001", activo: false },
  { codigo: "APERTURA", nombre: "Apertura", cuenta_debe: "01.01.01.001.001", cuenta_haber: "03.01.01.002.001", activo: true },
];

// ─── Reglas ───

test("recomendadas — la contrapartida de una compra o un gasto es una deuda; la cuenta de gasto elegida se respeta", () => {
  const r = Object.fromEntries(cuentasRecomendadas(TIPOS, CUENTAS).map((x) => [x.codigo, x]));
  assert.deepEqual(r.COMPRAS.recomendada, { debe: "01.01.04.001.002", haber: "02.01.02.001.001" }, "Ajuste De Capital → Proveedores");
  assert.deepEqual(r.SERVICIOS.recomendada, { debe: "04.02.01.001.011", haber: "02.01.02.003.001" }, "Electricidad queda; Caja → Acreedores Varios");
  assert.equal(r.IMPUESTOS, undefined, "IIBB a pagar ya es un pasivo: no se toca");
  assert.equal(r["GASTOS BANCARIOS Y FINANCIEROS"], undefined, "contra el banco está bien");
  assert.equal(r["MAQUINARIA Y HERRAMIENTAS"].recomendada.debe, "01.02.02.001.006", "una máquina es un bien de uso, no un gasto");
  assert.equal(r["AJUSTE DE CAJA POSITIVO"].recomendada.haber, "04.01.02.004.001", "sin Faltantes y Sobrantes, Otros Ingresos");
  assert.equal(r["COBRO A CLIENTES"], undefined);
  assert.deepEqual(r["OTROS GASTOS"].recomendada, { debe: "04.02.01.001.019", haber: "02.01.02.003.001" }, "sin cuentas: se completan");
  assert.equal(r.HONORARIOS, undefined, "los apagados no");
  assert.equal(r.APERTURA, undefined, "la apertura va contra el patrimonio");
  assert.match(r.COMPRAS.motivo, /deuda con el proveedor/);
});

test("recomendadas — por nombre sin importar mayúsculas ni tildes; si la cuenta no está en el plan, no se propone", () => {
  assert.equal(cuentaPorNombre(CUENTAS, ["servicios públicos"]), "04.02.01.001.041");
  assert.equal(cuentaPorNombre(CUENTAS, ["no existe", "acreedores varios"]), "02.01.02.003.001");
  const sinProv = cuentasRecomendadas([TIPOS[0]], CUENTAS.filter((c) => c.nombre !== "Proveedores"));
  assert.deepEqual(sinProv, [], "sin Proveedores en el plan, la compra queda como estaba");
});

test("Ajuste De Capital — no va en compras, gastos ni cajas; sí en apertura, saldos y socios", () => {
  assert.match(usoAjusteCapital({ tipo: "COMPRAS", cuenta_debe: "01.01.04.001.002", cuenta_haber: "03.01.01.002.001" }, CUENTAS), /cuenta del patrimonio/);
  assert.match(usoAjusteCapital({ tipo: "AJUSTE DE CAJA NEGATIVO", cuenta_debe: "03.01.01.002.001", cuenta_haber: "01.01.01.001.001" }, CUENTAS), /Faltantes y Sobrantes/);
  assert.equal(usoAjusteCapital({ tipo: "APERTURA", cuenta_debe: "01.01.01.001.001", cuenta_haber: "03.01.01.002.001" }, CUENTAS), null);
  assert.equal(usoAjusteCapital({ tipo: "RETIRO SOCIO", cuenta_debe: "03.01.01.002.001", cuenta_haber: "01.01.01.001.001" }, CUENTAS), null);
  assert.equal(usoAjusteCapital({ tipo: "COMPRAS", cuenta_debe: "01.01.04.001.002", cuenta_haber: "03.01.01.002.001", origen: "saldo_inicial" }, CUENTAS), null);
  assert.equal(usoAjusteCapital({ tipo: "COMPRAS", cuenta_debe: "01.01.04.001.002", cuenta_haber: "02.01.02.001.001" }, CUENTAS), null);
});

test("Ajuste De Capital — Nueva operación y Cargar gasto no lo dejan usar", () => {
  const ctx = { tipos: TIPOS, cuentas: CUENTAS, tesoreria: [{ cuenta: "01.01.01.003.002", nombre: "Banco", tipo: "banco", moneda: "ARS", activa: true }], centros: [], proveedores: [{ id: 5, nombre: "ACERCO" }], proyectos: [] };
  const op = { fecha: "2026-11-11", tipo: "COMPRAS", proveedor_id: 5, neto: 100, cuenta_debe: "01.01.04.001.002", cuenta_haber: "03.01.01.002.001" };
  assert.match(validarOperacion(op, ctx).errores.join(" "), /Ajuste De Capital es una cuenta del patrimonio/);
  assert.deepEqual(validarOperacion({ ...op, cuenta_haber: "02.01.02.001.001" }, ctx).errores, []);
  const gasto = { tipo: "SERVICIOS", cuenta_gasto: "03.01.01.002.001", fecha_factura: "2026-11-11", cuenta_deuda: "02.01.02.003.001", neto: 100 };
  assert.match(operacionesGasto(gasto, ctx).errores.join(" "), /ni una cuenta del patrimonio/);
});

test("importe negativo (13/11) — el saldo inicial de una caja que funciona como cuenta corriente va al revés", () => {
  const ctx = { tipos: TIPOS, cuentas: CUENTAS, tesoreria: [{ cuenta: "01.01.01.001.001", nombre: "Caja", tipo: "caja", moneda: "ARS", activa: true }], centros: [], proveedores: [], proyectos: [] };
  const op = { fecha: "2026-11-01", tipo: "APERTURA", neto: "-1.500,50", cuenta_debe: "01.01.01.001.001", cuenta_haber: "03.01.01.002.001" };
  const r = validarOperacion(op, ctx);
  assert.deepEqual(r.errores, []);
  assert.equal(r.al_reves, true);
  assert.deepEqual([r.op.cuenta_debe, r.op.cuenta_haber, r.op.total, r.op.neto], ["03.01.01.002.001", "01.01.01.001.001", 1500.5, 1500.5], "la caja queda en el haber: saldo negativo");
  assert.equal(validarOperacion({ ...op, neto: "1.500,50" }, ctx).al_reves, false);
  assert.match(validarOperacion({ ...op, tipo: "SERVICIOS", iva: "21", cuenta_debe: "04.02.01.001.011", cuenta_haber: "01.01.01.001.001" }, ctx).errores.join(" "), /van en positivo/, "con IVA, todo en positivo");
});

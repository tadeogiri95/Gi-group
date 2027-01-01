// tests/finanzas-pago-sin-devengar.test.jsx — A1 de la auditoría del 17/12:
// un pago a un proveedor que pasa lo que se le debe avisa que no tiene
// factura devengada y deja devengarlo en el mismo registro (gasto del mes,
// marcado por defecto) o dejarlo como anticipo.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  DESTINO_ANTICIPO, conceptoPropuesto, conceptosParaDevengar, erroresDevengar, gastoParaDevengar, notaAnticipo, sinDevengar,
} from "../app/lib/finanzasSinDevengar.js";
import { operacionesGasto } from "../app/lib/finanzasGastos.js";

afterEach(() => cleanup());
const { default: PagosVarios } = await import("../app/components/FinanzasPagosVarios.jsx");

const BANCO = { cuenta: "01.01.01.003.002", nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true };
const LUZ = { codigo: "LUZ", nombre: "Electricidad", cuenta_debe: "04.02.01.001", cuenta_haber: "02.01.02.001.001", activo: true };
const HON = { codigo: "HON", nombre: "Honorarios Profesionales", cuenta_debe: "04.02.03.001", cuenta_haber: "", pide_cc: true, activo: true };
const PASE = { codigo: "PASE", nombre: "Pase entre cajas", cuenta_debe: BANCO.cuenta, cuenta_haber: "01.01.01.001.001.01", activo: true };
const CUENTAS = [
  { codigo: "02.01.02.001.001", nombre: "Proveedores", activa: true },
  { codigo: "04.02.01.001", nombre: "Electricidad", activa: true },
  { codigo: "04.02.03.001", nombre: "Honorarios Profesionales", activa: true },
  { codigo: BANCO.cuenta, nombre: "Banco Credicoop", activa: true },
];
const PROVS = [
  { id: 5, nombre: "EDENOR", activo: true, deuda: 100, fin_tipo: "LUZ" },
  { id: 6, nombre: "ESTUDIO PEREZ", activo: true, deuda: -30 },
  { id: 7, nombre: "SIN DATO", activo: true },
];

test("lo sin devengar: lo que pasa la deuda, sumando los renglones del mismo proveedor", () => {
  const r = (proveedor, importe, extra = {}) => ({ proveedor, forma: "transferencia", importe, ...extra });
  assert.deepEqual(sinDevengar([r("5", "150")], { proveedores: PROVS }), [{ deuda: 100, falta: 50 }]);
  assert.deepEqual(sinDevengar([r("5", "80")], { proveedores: PROVS }), [null], "alcanza la deuda: nada que avisar");
  assert.deepEqual(sinDevengar([r("5", "60"), r("5", "60")], { proveedores: PROVS }), [null, { deuda: 100, falta: 20 }]);
  assert.deepEqual(sinDevengar([r("6", "10")], { proveedores: PROVS }), [{ deuda: -30, falta: 10 }], "con saldo a favor, todo el pago");
  assert.deepEqual(sinDevengar([r("7", "10")], { proveedores: PROVS }), [null], "sin la deuda leída no se avisa");
  assert.deepEqual(sinDevengar([r("5", "100,50")], { proveedores: PROVS }), [null], "menos de un peso es redondeo");
  assert.deepEqual(sinDevengar([r("5", "150", { devengado: true })], { proveedores: PROVS }), [null], "ya devengado, no avisa otra vez");
  assert.deepEqual(sinDevengar([{ proveedor: "5", forma: "cheque_tercero", cheque_id: "1" }], { proveedores: PROVS, cheques: [{ id: 1, importe: 300 }] }), [{ deuda: 100, falta: 200 }]);
});

test("conceptos: solo los de gasto, y se propone el que el proveedor ya usó", () => {
  const c = conceptosParaDevengar([LUZ, HON, PASE], [BANCO]);
  assert.deepEqual(c.map((t) => t.codigo), ["LUZ", "HON"]);
  assert.equal(conceptoPropuesto(PROVS[0], c), "LUZ");
  assert.equal(conceptoPropuesto(PROVS[1], c), "");
});

test("lo que falta elegir: concepto (o anticipo) y centro si lo pide", () => {
  const avisos = [{ deuda: 0, falta: 10 }, { deuda: 0, falta: 10 }, { deuda: 0, falta: 10 }, null];
  const rs = [{ dev_tipo: "" }, { destino: DESTINO_ANTICIPO }, { dev_tipo: "HON" }, { dev_tipo: "" }];
  assert.deepEqual(erroresDevengar(rs, avisos, { tipos: [LUZ, HON] }), [
    "Pago 1: elegí el concepto del gasto para devengarlo, o marcá que es un anticipo",
    "Pago 3: Honorarios Profesionales pide centro de costo",
  ]);
});

test("el gasto que se graba: Electricidad a Proveedores por lo sin devengar, del mes elegido", () => {
  const g = gastoParaDevengar({ proveedor: "5", dev_tipo: "LUZ", dev_mes: "2026-11" }, { deuda: 100, falta: 50 }, { fecha: "2026-12-17", tipos: [LUZ] });
  const { ops, errores } = operacionesGasto(g, { tipos: [LUZ], cuentas: CUENTAS, tesoreria: [BANCO], proveedores: PROVS, centros: [], proyectos: [] });
  assert.deepEqual(errores, []);
  assert.equal(ops.length, 1, "sin pagar: el pago lo graba la orden");
  assert.deepEqual([ops[0].cuenta_debe, ops[0].cuenta_haber, ops[0].total, ops[0].proveedor_id, ops[0].fecha], ["04.02.01.001", "02.01.02.001.001", 50, 5, "2026-11-30"]);
  assert.equal(notaAnticipo({ nota: "Fc 1", destino: DESTINO_ANTICIPO }, { falta: 1 }), "Fc 1 · Anticipo: la factura llega después");
  assert.equal(notaAnticipo({ nota: "Fc 1" }, { falta: 1 }), "Fc 1");
});

const DATOS = {
  tesoreria: [BANCO], cheques: [], proveedores: PROVS, tipos: [LUZ, HON, PASE], centros: [{ codigo: "ADM", nombre: "Administración" }],
  cfo: { nombre: "Laura", telefono: "3515551234" }, empresa: { nombre: "Gi Group" },
};

function mockPost() {
  const pedidos = [];
  let n = 40;
  global.fetch = async (url, o) => {
    if (o?.method !== "POST") return new Response("{}", { status: 200 });
    const b = JSON.parse(o.body);
    pedidos.push({ url: String(url), ...b });
    if (b.accion === "crear") { n += 1; return new Response(JSON.stringify({ orden: { id: n, numero: n, estado: "borrador" } }), { status: 200 }); }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  return pedidos;
}

test("pantalla: avisa, propone el concepto del proveedor y devenga antes de pagar", async (t) => {
  // Fecha fija: los datos son de diciembre 2026 a febrero 2027 y la pantalla
  // arranca en el mes de hoy (sin esto la prueba se rompió el 01/01/2027).
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-17T15:00:00Z") });
  const pedidos = mockPost();
  let hecho = 0;
  render(<PagosVarios datos={DATOS} proveedorId={5} onCerrar={() => {}} onHecho={() => { hecho++; }} />);
  fireEvent.change(screen.getByLabelText("Importe del pago 1"), { target: { value: "80" } });
  assert.equal(screen.queryByText("⚠️ Este pago no tiene factura devengada"), null, "alcanza la deuda");
  fireEvent.change(screen.getByLabelText("Importe del pago 1"), { target: { value: "150" } });
  assert.ok(screen.getByText("⚠️ Este pago no tiene factura devengada"));
  assert.equal(screen.getByRole("radio", { name: "Es un gasto: devengarlo ahora (pago 1)" }).getAttribute("aria-checked"), "true", "gasto del mes por defecto");
  assert.match(screen.getByLabelText("Asiento del pago 1").textContent, /Electricidad \(diciembre 2026\) a Proveedores · EDENOR/);
  fireEvent.click(screen.getByRole("button", { name: "💸 Guardar pagos" }));
  await waitFor(() => assert.equal(hecho, 1));
  assert.deepEqual(pedidos.map((p) => p.accion), ["gasto", "crear", "pagar"]);
  assert.match(pedidos[0].url, /\/api\/finanzas\/operaciones/);
  assert.deepEqual([pedidos[0].gasto.tipo, pedidos[0].gasto.neto, pedidos[0].gasto.proveedor_id, pedidos[0].gasto.pagado], ["LUZ", 50, 5, false]);
  assert.ok(pedidos[0].op_id, "con número de operación: no se graba dos veces");
});

test("pantalla: anticipo no devenga y deja la nota; sin concepto no deja guardar", async () => {
  const pedidos = mockPost();
  let hecho = 0;
  render(<PagosVarios datos={DATOS} proveedorId={6} onCerrar={() => {}} onHecho={() => { hecho++; }} />);
  fireEvent.change(screen.getByLabelText("Importe del pago 1"), { target: { value: "500" } });
  fireEvent.click(screen.getByRole("button", { name: "💸 Guardar pagos" }));
  assert.match(screen.getByRole("alert").textContent, /Pago 1: elegí el concepto del gasto/);
  assert.equal(pedidos.length, 0);
  fireEvent.click(screen.getByRole("radio", { name: "Es un anticipo (pago 1)" }));
  fireEvent.click(screen.getByRole("button", { name: "💸 Guardar pagos" }));
  await waitFor(() => assert.equal(hecho, 1));
  assert.deepEqual(pedidos.map((p) => p.accion), ["crear", "pagar"]);
  assert.match(pedidos[0].orden.notas, /Anticipo: la factura llega después/);
});

// ─── P4 del manual (20/12): el mismo aviso en la orden de pago (también la que se arma desde la ficha) ───
const { NuevaOrden } = await import("../app/components/FinanzasPagos.jsx");

test("orden de pago: avisa si paga más de lo que se debe y devenga antes de guardar la orden", async () => {
  const pedidos = mockPost();
  let guardada = null;
  render(<NuevaOrden datos={DATOS} proveedorId={5} onCerrar={() => {}} onGuardada={(o) => { guardada = o; }} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Transferencia" }));
  fireEvent.change(screen.getByLabelText("Importe en Transferencia"), { target: { value: "80" } });
  assert.equal(screen.queryByText("⚠️ Este pago no tiene factura devengada"), null, "alcanza la deuda");
  fireEvent.change(screen.getByLabelText("Importe en Transferencia"), { target: { value: "150" } });
  assert.ok(screen.getByText("⚠️ Este pago no tiene factura devengada"));
  assert.match(screen.getByLabelText("Asiento del pago 1").textContent, /Electricidad .* a Proveedores · EDENOR: \$\s?50/);
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.ok(guardada));
  assert.deepEqual(pedidos.map((p) => p.accion), ["gasto", "crear"]);
  assert.deepEqual([pedidos[0].gasto.tipo, pedidos[0].gasto.neto, pedidos[0].gasto.proveedor_id], ["LUZ", 50, 5]);
  assert.match(pedidos[0].gasto.descripcion, /orden de pago/);
});

test("orden de pago: anticipo deja la nota para el CFO; sin concepto no deja guardar; corregir no avisa", async () => {
  const pedidos = mockPost();
  let guardada = null;
  render(<NuevaOrden datos={DATOS} proveedorId={6} onCerrar={() => {}} onGuardada={(o) => { guardada = o; }} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Transferencia" }));
  fireEvent.change(screen.getByLabelText("Importe en Transferencia"), { target: { value: "500" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  assert.match(screen.getByRole("alert").textContent, /elegí el concepto del gasto/);
  assert.doesNotMatch(screen.getByRole("alert").textContent, /Pago 1/);
  assert.equal(pedidos.length, 0);
  fireEvent.click(screen.getByRole("radio", { name: "Es un anticipo (pago 1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.ok(guardada));
  assert.deepEqual(pedidos.map((p) => p.accion), ["crear"]);
  assert.match(pedidos[0].orden.notas, /Anticipo: la factura llega después/);
  cleanup();
  const corregir = { id: 9, numero: 9, proveedor_id: 6, fecha: "2026-12-20", estado: "borrador", formas: [{ forma: "transferencia", importe: 500, cuenta: BANCO.cuenta }], facturas: [] };
  render(<NuevaOrden datos={DATOS} corregir={corregir} onCerrar={() => {}} onGuardada={() => {}} />);
  assert.equal(screen.queryByText("⚠️ Este pago no tiene factura devengada"), null);
});

// tests/pago-por-cliente.test.js — 04/12 (Tadeo): en la orden de pago, "Lo
// paga un cliente": el cliente cancela lo que nos debe pagándole directo al
// proveedor. Baja las dos cuentas corrientes sin pasar por caja ni bancos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validarOrden, generarPago, sumasPagos, textoForma, TIPO_PAGO_POR_CLIENTE } from "../app/lib/finanzasPagos.js";
import { totalesResumen, claseForma } from "../app/lib/finanzasResumenPago.js";
import { flujoPrevisto, operacionesSinFondos, ordenEnPlata } from "../app/lib/finanzasFlujo.js";
import { saldosClientes } from "../app/lib/finanzasClientes.js";
import { saldosProveedores, cuentasProveedores } from "../app/lib/finanzasProveedores.js";
import { TIPOS_NUEVOS, leyendaTipo } from "../app/lib/finanzasTipos.js";

const DEU = "01.01.03.001.001";
const PROV = "02.01.02.001.001";
const CUENTAS = [
  { codigo: DEU, nombre: "Deudores por Ventas", activa: true },
  { codigo: PROV, nombre: "Proveedores", activa: true },
];
const TESORERIA = [{ cuenta: "01.01.01.003.002", nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true }];
const PROVEEDORES = [{ id: 5, nombre: "EGGER ARGENTINA", activo: true }];
const CLIENTES = [{ id: 7, nombre: "Riofrío", activo: true }, { id: 8, nombre: "Viejo", activo: false }];
const CTX = { cuentas: CUENTAS, tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [], clientes: CLIENTES };
const FORMAS = [
  { forma: "cliente", cliente_id: "7", importe: 500000 },
  { forma: "transferencia", cuenta: "01.01.01.003.002", importe: 200000 },
];

test("validar — la forma 'Lo paga un cliente' guarda el cliente y suma al total", () => {
  const { orden, errores } = validarOrden({ proveedor_id: 5, fecha: "2026-12-04", formas: FORMAS }, CTX);
  assert.deepEqual(errores, []);
  assert.equal(orden.total, 700000);
  assert.deepEqual(orden.formas[0], { forma: "cliente", importe: 500000, cliente_id: 7, cliente_nombre: "Riofrío" });
  assert.equal(textoForma(orden.formas[0]), "Lo paga el cliente Riofrío");
});

test("validar — sin cliente, con un cliente inactivo o sin importe, no pasa", () => {
  for (const f of [{ forma: "cliente", importe: 10 }, { forma: "cliente", cliente_id: 8, importe: 10 }, { forma: "cliente", cliente_id: 7, importe: 0 }]) {
    const { errores } = validarOrden({ proveedor_id: 5, fecha: "2026-12-04", formas: [f] }, CTX);
    assert.ok(errores.length, JSON.stringify(f));
  }
});

test("pagar — Proveedores al debe contra Deudores por Ventas, con el cliente y el proveedor; aparte de lo que se une con el banco", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-12-04", formas: FORMAS }, CTX);
  const plan = generarPago({ ...orden, id: 3, numero: 12 }, CTX, "2026-12-05");
  assert.equal(plan.error, undefined);
  assert.equal(plan.operaciones.length, 1, "la transferencia sigue igual");
  assert.equal(plan.porCliente.length, 1);
  const op = plan.porCliente[0];
  assert.equal(op.tipo, TIPO_PAGO_POR_CLIENTE);
  assert.equal(op.cuenta_debe, PROV);
  assert.equal(op.cuenta_haber, DEU);
  assert.equal(op.cliente_id, 7);
  assert.equal(op.proveedor_id, 5);
  assert.equal(op.total_ars, 500000);
  assert.equal(op.origen, "orden_pago");
  assert.equal(op.origen_id, "3:0");
  assert.equal(op.fecha, "2026-12-05");

  // Baja lo que nos debe el cliente y lo que le debemos al proveedor
  const venta = { id: 1, fecha: "2026-11-01", total_ars: 800000, cuenta_debe: DEU, cuenta_haber: "04.01", cliente_id: 7 };
  const compra = { id: 2, fecha: "2026-11-02", total_ars: 600000, cuenta_debe: "05.01", cuenta_haber: PROV, proveedor_id: 5 };
  const ops = [venta, compra, { ...op, id: 3 }];
  const cli = saldosClientes(ops, new Set([DEU]), CLIENTES).find((s) => s.cliente_id === 7);
  assert.equal(cli.saldo, 300000);
  const prov = saldosProveedores(ops, cuentasProveedores(CUENTAS), PROVEEDORES).find((s) => s.clave === "p5");
  assert.equal(prov.deuda, 100000);
});

test("pagar — sin la cuenta Deudores por Ventas avisa", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-12-04", formas: FORMAS }, CTX);
  const plan = generarPago({ ...orden, id: 3, numero: 12 }, { ...CTX, cuentas: [CUENTAS[1]] }, "2026-12-05");
  assert.match(plan.error, /Deudores por Ventas/);
});

test("CFO — no entra en 'A rescatar del FCI' y en el resumen va aparte", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-12-04", formas: FORMAS }, CTX);
  const o = { ...orden, id: 3, numero: 12, estado: "borrador" };
  const s = sumasPagos([o]);
  assert.equal(s.cliente, 500000);
  assert.equal(s.rescatar, 200000);
  const t = totalesResumen([o]);
  assert.equal(t.inmediato, 200000);
  assert.equal(t.cliente, 500000);
  assert.equal(t.total, 700000);
  assert.equal(claseForma("cliente"), "cliente");
});

test("flujo — lo que viene cuenta solo lo que sale de la plata", () => {
  const o = { id: 3, numero: 12, proveedor_nombre: "EGGER", fecha: "2026-12-04", estado: "borrador", total: 700000, formas: FORMAS };
  assert.equal(ordenEnPlata(o), 200000);
  assert.equal(ordenEnPlata({ total: 100 }), 100);
  const p = flujoPrevisto({ hoy: "2026-12-04", ordenes: [o, { ...o, id: 4, numero: 13, total: 500000, formas: [FORMAS[0]] }] });
  const fila = p.filas.find((f) => f.id === "ordenes");
  assert.equal(fila.valores.reduce((s, v) => s + v, 0), -200000);
});

test("flujo — operaciones sin movimiento de fondos: cliente que paga al proveedor y compensaciones del período", () => {
  const ops = [
    { id: 1, fecha: "2026-12-05", tipo: TIPO_PAGO_POR_CLIENTE, descripcion: "OP 12", total_ars: 500000, cuenta_debe: PROV, cuenta_haber: DEU },
    { id: 2, fecha: "2026-11-10", tipo: "COMPENSACIÓN DE SALDOS", total_ars: 1000, cuenta_debe: PROV, cuenta_haber: DEU },
    { id: 3, fecha: "2026-12-06", tipo: "PAGO A PROVEEDORES", total_ars: 200000, cuenta_debe: PROV, cuenta_haber: "01.01.01.003.002" },
    { id: 4, fecha: "2026-12-07", tipo: TIPO_PAGO_POR_CLIENTE, total_ars: 9, cuenta_debe: PROV, cuenta_haber: DEU, anulada_at: "x" },
    { id: 5, fecha: "2026-10-31", tipo: "COMPENSACIÓN DE SALDOS", total_ars: 7, cuenta_debe: PROV, cuenta_haber: DEU },
  ];
  const r = operacionesSinFondos({ ops, cuentas: CUENTAS, meses: ["2026-11", "2026-12"] });
  assert.deepEqual(r.filas.map((f) => f.id), [2, 1]);
  assert.equal(r.total, 501000);
  assert.equal(r.porTipo[0].tipo, TIPO_PAGO_POR_CLIENTE);
});

test("tipo nuevo — CLIENTE PAGA A PROVEEDOR no mueve caja y tiene su leyenda", () => {
  const t = TIPOS_NUEVOS.find((x) => x.codigo === TIPO_PAGO_POR_CLIENTE);
  assert.ok(t);
  assert.equal(t.linea, null);
  assert.match(leyendaTipo({ codigo: TIPO_PAGO_POR_CLIENTE }), /proveedor/);
});

// tests/cc-saldo-ot-todos.test.jsx — 05/12 (pedido de Tadeo): el saldo de la
// cuenta corriente del cliente es lo pedido (todas sus OT) menos lo pagado en
// todos lados: Cuentas corrientes, Cuentas a cobrar y el Reporte financiero.
// Proveedores siguen con facturas cargadas menos pagos. Datos de mentira.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { cuentaOtAl, cuentasPorOt, resumirCliente, saldosClientesSegunOt } from "../app/lib/finanzasOtClientes.js";
import { saldosClientes } from "../app/lib/finanzasClientes.js";
import { cuentasPagarCobrar } from "../app/lib/finanzasCuentasPagarCobrar.js";
import { reporteFinanciero } from "../app/lib/finanzasReporte.js";

afterEach(() => cleanup());
const { default: FinanzasCuentasCorrientes } = await import("../app/components/FinanzasCuentasCorrientes.jsx");

const DEU = "01.01.02.001.001";
const PROV = "02.01.01.001.001";
const BANCO = "01.01.01.003.002";
const CLIENTES = [{ id: 1, nombre: "Paola Naranjo" }, { id: 2, nombre: "Sin OT" }];
// Dos OT entregadas sin venta anotada (cargadas antes de "desde"), una con IVA
const PROYECTOS = [
  { id: 201, ot: "M-7920", cliente: "Paola Naranjo", obra: "Depto 7D", estado: "cerrado", fecha_entrega: "2026-08-10", created_at: "2026-10-12T12:00:00Z" },
  { id: 202, ot: "M-7921", cliente: "Paola Naranjo", obra: "Depto 7D", estado: "cerrado", fecha_entrega: "2026-11-20", lleva_iva: true, created_at: "2026-10-12T12:00:00Z" },
];
const OPS = [
  { id: 1, fecha: "2026-11-25", tipo: "COBRO TRANSF", cliente_id: 1, entidad: "Paola Naranjo", total_ars: 1000, cuenta_debe: BANCO, cuenta_haber: DEU, estado: "confirmada" },
  { id: 2, fecha: "2026-11-01", tipo: "VENTA", cliente_id: 2, entidad: "Sin OT", total_ars: 300, cuenta_debe: DEU, cuenta_haber: "04.01.01.001.001", estado: "confirmada" },
  { id: 3, fecha: "2026-11-02", tipo: "COMPRA", proveedor_id: 7, entidad: "Herrajes", total_ars: 500, cuenta_debe: "05.01", cuenta_haber: PROV, estado: "confirmada" },
];
const otClientes = () => cuentasPorOt({
  proyectos: PROYECTOS, precios: new Map([["M-7920", 600], ["M-7921", 1000]]), materiales: new Map(),
  ops: OPS, cuentasDeu: new Set([DEU]), clientes: CLIENTES, hoy: "2026-12-05",
});

test("cuentaOtAl — lo pedido (OT con IVA, en su fecha) menos lo pagado; sin fecha de corte = resumirCliente", () => {
  const [c] = otClientes();
  const r = cuentaOtAl(c);
  assert.equal(r.vendido, 1810, "600 + 1000 × 1,21");
  assert.equal(r.cobrado, 1000);
  assert.equal(r.saldo, 810);
  assert.equal(r.saldo, resumirCliente(c).saldo);
  assert.equal(r.ultimo, "2026-11-25");
  const oct = cuentaOtAl(c, "2026-10-31");
  assert.deepEqual([oct.vendido, oct.cobrado, oct.saldo], [600, 0, 600], "al 31/10 solo estaba la primera OT");
});

test("saldosClientesSegunOt — el cliente con OT va por sus OT; el que no tiene, por el libro; guarda el del libro", () => {
  const libro = saldosClientes(OPS, new Set([DEU]), CLIENTES);
  assert.equal(libro.find((s) => s.clave === "c1").saldo, -1000, "en el libro: a favor por lo cobrado");
  const s = saldosClientesSegunOt(libro, otClientes());
  const paola = s.find((x) => x.clave === "c1");
  assert.deepEqual([paola.saldo, paola.porOt, paola.libro.saldo], [810, true, -1000]);
  const otro = s.find((x) => x.clave === "c2");
  assert.deepEqual([otro.saldo, otro.porOt], [300, false]);
  assert.equal(saldosClientesSegunOt(libro, null).find((x) => x.clave === "c1").saldo, -1000, "sin OT leídas, el libro");
  // Un cliente que solo está en las OT (sin movimientos en el libro) también aparece
  const soloOt = saldosClientesSegunOt([], otClientes());
  assert.deepEqual(soloOt.map((x) => [x.clave, x.saldo]), [["c1", 810]]);
});

test("Cuentas a cobrar — el saldo y la antigüedad salen de las OT", () => {
  const r = cuentasPagarCobrar({
    opsClientes: OPS, opsProveedores: OPS, cuentasDeu: new Set([DEU]), cuentasProv: new Set([PROV]),
    clientes: CLIENTES, proveedores: [{ id: 7, nombre: "Herrajes" }], hasta: "2026-12-05", otClientes: otClientes(),
  });
  const paola = r.a_cobrar.renglones.find((x) => x.clave === "c1");
  assert.equal(paola.saldo, 810);
  // El cobro de 1000 paga primero la OT de agosto (600) y 400 de la de noviembre (1210): quedan 810 de hace 15 días
  assert.equal(paola.tramos.d30, 810);
  assert.equal(paola.dias, 15);
  assert.equal(r.a_cobrar.a_favor, 0, "ya no figura a favor");
  assert.equal(r.a_pagar.total, 500, "proveedores: facturas cargadas menos pagos, como antes");
  const sinOt = cuentasPagarCobrar({
    opsClientes: OPS, opsProveedores: OPS, cuentasDeu: new Set([DEU]), cuentasProv: new Set([PROV]), clientes: CLIENTES, proveedores: [], hasta: "2026-12-05",
  });
  assert.equal(sinOt.a_cobrar.a_favor, 1000, "sin las OT queda el libro");
});

test("Reporte financiero — cuentas a cobrar con lo pedido menos lo pagado", () => {
  const base = {
    tipo: "mes", fecha: "2026-11-15", ops: OPS, cuentas: [{ codigo: DEU, nombre: "Deudores por Ventas" }, { codigo: PROV, nombre: "Proveedores" }],
    clientes: CLIENTES, proveedores: [{ id: 7, nombre: "Herrajes" }], hoy: "2026-12-05",
  };
  const con = reporteFinanciero({ ...base, otClientes: otClientes() });
  assert.equal(con.cuentas_a_cobrar.renglones.find((x) => x.nombre === "Paola Naranjo").saldo, 810);
  assert.equal(con.cuentas_a_cobrar.a_favor, 0);
  const sin = reporteFinanciero(base);
  assert.equal(sin.cuentas_a_cobrar.a_favor, 1000);
});

test("Cuentas corrientes — la lista y los totales usan el saldo por OT; la ficha también", async () => {
  const cs = otClientes();
  global.fetch = async (url) => {
    const u = String(url);
    const json = (d) => new Response(JSON.stringify(d), { status: 200 });
    if (u.includes("/api/finanzas/ot-clientes")) return json({ clientes: cs, materiales_pct: 30 });
    if (u.includes("/api/finanzas/clientes")) return json({ clientes: CLIENTES, operaciones: OPS.filter((o) => o.cliente_id), proyectos: PROYECTOS, cuentas_deudores: [DEU], tesoreria: [], cuentas: [] });
    if (u.includes("/api/finanzas/proveedores")) return json({ proveedores: [{ id: 7, nombre: "Herrajes" }], operaciones: OPS.filter((o) => o.proveedor_id), cuentas_proveedores: [PROV], cuentas: [] });
    if (u.includes("/api/finanzas/unificados")) return json({ pares: [] });
    return json({});
  };
  render(<FinanzasCuentasCorrientes />);
  const lista = await screen.findByRole("list", { name: "Cuentas corrientes" });
  await waitFor(() => assert.match(lista.textContent, /Paola Naranjo.*Nos debe \$\s?810,00/));
  assert.match(screen.getByText(/Nos deben/).textContent, /Nos deben \$\s?1\.110,00/, "810 de Paola + 300 del otro");
  assert.ok(screen.getByText(/lo pedido \(todas sus OT\) menos lo que pagó/));
  screen.getByRole("button", { name: /Paola Naranjo/ }).click();
  await waitFor(() => assert.ok(screen.getByText(/^Nos debe \$\s?810,00$/)));
  assert.match(screen.getByRole("note").textContent, /En la contabilidad: A favor \$\s?1\.000,00/);
});

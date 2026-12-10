// tests/cc-titulo-segun-ot.test.jsx — 05/12: el saldo grande de la ficha del
// cliente sale de sus OT (PRECIO del Plan menos lo cobrado), no solo de las
// ventas anotadas en el libro. Datos de mentira.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { cuentasPorOt } from "../app/lib/finanzasOtClientes.js";

afterEach(() => cleanup());

const { Ficha, saldoDelTitulo } = await import("../app/components/FinanzasClientes.jsx");

const DEU = "01.01.02.001.001";
const BANCO = "01.01.01.003.002";
const CLIENTES = [{ id: 1, nombre: "Paola Naranjo" }];
// Dos OT cargadas antes de la fecha "desde": no tienen venta anotada
const PROYECTOS = [
  { id: 201, ot: "M-7920", cliente: "Paola Naranjo", obra: "Depto 7D", estado: "cerrado", created_at: "2026-10-12T12:00:00Z" },
  { id: 202, ot: "M-7921", cliente: "Paola Naranjo", obra: "Depto 7D", estado: "cerrado", created_at: "2026-10-12T12:00:00Z" },
];
const OPS = [
  { id: 1, fecha: "2026-11-20", tipo: "COBRO TRANSF", cliente_id: 1, entidad: "Paola Naranjo", total_ars: 1499.84, cuenta_debe: BANCO, cuenta_haber: DEU },
];

test("saldo del título — con OT manda el saldo por OT; sin OT, el del libro", () => {
  const libro = { saldo: -1499.84, vendido: 0, cobrado: 1499.84 };
  assert.deepEqual(saldoDelTitulo(libro, null), { porOt: false, saldo: -1499.84, vendido: 0, cobrado: 1499.84, descontado: 0, difiere: false });
  const t = saldoDelTitulo(libro, { saldo: 0.16, valor: 1500, cobrado: 1499.84 });
  assert.deepEqual(t, { porOt: true, saldo: 0.16, vendido: 1500, cobrado: 1499.84, descontado: 0, difiere: true });
  assert.equal(saldoDelTitulo({ saldo: 0.16, vendido: 1500, cobrado: 1499.84 }, { saldo: 0.16, valor: 1500, cobrado: 1499.84 }).difiere, false);
});

test("ficha del cliente — el título dice lo que falta según sus OT y avisa que el libro no coincide", async () => {
  const cs = cuentasPorOt({
    proyectos: PROYECTOS, precios: new Map([["M-7920", 900], ["M-7921", 600]]), materiales: new Map(),
    ops: OPS, cuentasDeu: new Set([DEU]), clientes: CLIENTES,
  });
  global.fetch = async (url) => {
    if (String(url).includes("/api/finanzas/ot-clientes")) return new Response(JSON.stringify({ clientes: cs, materiales_pct: 30 }), { status: 200 });
    return new Response(JSON.stringify({}), { status: 200 });
  };
  const saldo = { clave: "c1", cliente_id: 1, nombre: "Paola Naranjo", vendido: 0, cobrado: 1499.84, saldo: -1499.84 };
  const datos = { clientes: CLIENTES, operaciones: OPS, proyectos: PROYECTOS, tesoreria: [], cuentas: [] };
  render(<Ficha saldo={saldo} datos={datos} cuentasDeu={new Set([DEU])} onCerrar={() => {}} onCambio={() => {}} />);
  // Mientras lee las OT, el del libro
  assert.ok(screen.getByText(/A favor \$\s?1\.499,84/));
  await waitFor(() => assert.ok(screen.getByText(/^Nos debe \$\s?0,16$/)));
  assert.match(screen.getByText(/Según sus OT \(sin IVA\)/).textContent, /Vendido \$\s?1\.500,00 · Cobrado \$\s?1\.499,84/);
  assert.match(screen.getByRole("note").textContent, /En la contabilidad: A favor \$\s?1\.499,84/);
  // La composición usa los mismos datos (una sola lectura)
  assert.ok(screen.getByText(/Según sus OT falta cobrar/).textContent.includes("0,16"));
});

// ─── 05/12, segunda parte: la lista de clientes con el saldo según sus OT ───

test("lista de clientes — saldosSegunOt: con OT manda el saldo por OT y guarda el del libro; sin OT, el libro", async () => {
  const { saldosSegunOt } = await import("../app/components/FinanzasClientes.jsx");
  const cs = cuentasPorOt({
    proyectos: PROYECTOS, precios: new Map([["M-7920", 900], ["M-7921", 600]]), materiales: new Map(),
    ops: OPS, cuentasDeu: new Set([DEU]), clientes: CLIENTES,
  });
  const libro = [
    { clave: "c1", cliente_id: 1, nombre: "Paola Naranjo", vendido: 0, cobrado: 1499.84, saldo: -1499.84 },
    { clave: "c2", cliente_id: 2, nombre: "Sin OT", vendido: 100, cobrado: 0, saldo: 100 },
  ];
  const filas = saldosSegunOt(libro, { clientes: cs });
  const paola = filas.find((s) => s.clave === "c1");
  const sinOt = filas.find((s) => s.clave === "c2");
  assert.equal(paola.saldo, 0.16);
  assert.equal(paola.porOt, true);
  assert.equal(paola.libro.saldo, -1499.84);
  assert.equal(sinOt.saldo, 100);
  assert.equal(sinOt.porOt, false);
  assert.deepEqual(saldosSegunOt(libro, null).map((s) => s.saldo).sort((a, b) => a - b), [-1499.84, 100], "mientras se leen las OT, el libro");
});

test("lista de clientes — el cliente con OT sin venta anotada aparece en 'Nos deben' con lo que falta según sus OT", async () => {
  const { default: FinanzasClientes } = await import("../app/components/FinanzasClientes.jsx");
  const cs = cuentasPorOt({
    proyectos: PROYECTOS, precios: new Map([["M-7920", 900], ["M-7921", 600]]), materiales: new Map(),
    ops: OPS, cuentasDeu: new Set([DEU]), clientes: CLIENTES,
  });
  const pedidos = [];
  global.fetch = async (url) => {
    const u = String(url);
    pedidos.push(u);
    if (u.includes("/api/finanzas/ot-clientes")) return new Response(JSON.stringify({ clientes: cs, materiales_pct: 30 }), { status: 200 });
    if (u.includes("/api/finanzas/clientes")) {
      return new Response(JSON.stringify({ clientes: CLIENTES, operaciones: OPS, proyectos: PROYECTOS, cuentas_deudores: [DEU], tesoreria: [], cuentas: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };
  render(<FinanzasClientes />);
  const lista = await screen.findByRole("list", { name: "Clientes" });
  await waitFor(() => assert.match(lista.textContent, /Paola Naranjo.*Nos debe \$\s?0,16/));
  assert.match(lista.textContent, /Según sus OT/);
  assert.ok(screen.getByText(/Los saldos salen de las OT/));
  // Al abrir la ficha no vuelve a leer las OT
  const antes = pedidos.filter((u) => u.includes("ot-clientes")).length;
  (await screen.findByRole("button", { name: /Paola Naranjo/ })).click();
  await waitFor(() => assert.ok(screen.getByText(/Según sus OT falta cobrar/)));
  assert.equal(pedidos.filter((u) => u.includes("ot-clientes")).length, antes);
});

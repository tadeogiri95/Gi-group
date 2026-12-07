// tests/finanzas-reparto-clientes.test.jsx — 07/12 (Tadeo: "una misma
// transferencia puede ser de 1 o más clientes"): repartir un ingreso entre
// varios clientes por porcentaje y reconocerlo junto al volver a subir el
// extracto.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import assert from "node:assert/strict";
import { esParte, importesReparto, marcaBase, marcaParte, operacionesRepartidas, partesDeLista, problemaReparto, sumaPct } from "../app/lib/finanzasReparto.js";
import { emparejarExtracto, repetidosEnCuenta } from "../app/lib/finanzasBanco.js";
import { RepartoClientes, pctIguales, quienDeValor, valorQuien } from "../app/components/FinanzasQuienEs.jsx";

afterEach(cleanup);

const BCO = "01.01.01.003.002";
const DEU = "01.01.02.001.001";

test("reparto — los importes suman justo el total y lo que sobra va al último", () => {
  assert.deepEqual(importesReparto(1000, [{ pct: 50 }, { pct: 50 }]), [500, 500]);
  assert.deepEqual(importesReparto(100.1, [{ pct: 50 }, { pct: 50 }]), [50.05, 50.05]);
  assert.deepEqual(importesReparto(100, [{ pct: 33.33 }, { pct: 33.33 }, { pct: 33.34 }]), [33.33, 33.33, 33.34]);
  assert.deepEqual(importesReparto(10, [{ pct: "33,33" }, { pct: "33,33" }, { pct: "33,34" }]), [3.33, 3.33, 3.34]);
  assert.deepEqual(importesReparto(-500, [{ pct: 100 }]), [500], "uno solo: todo");
  const i = importesReparto(1234567.89, [{ pct: 12.5 }, { pct: 37.5 }, { pct: 50 }]);
  assert.equal(Math.round(i.reduce((a, b) => a + b, 0) * 100), 123456789);
});

test("reparto — qué está mal, en castellano", () => {
  assert.equal(problemaReparto([{ cliente_id: 1, pct: 100 }]), "", "un cliente solo no es reparto");
  assert.equal(problemaReparto([{ cliente_id: 1, pct: "60" }, { cliente_id: 2, pct: "40" }]), "");
  assert.match(problemaReparto([{ cliente_id: 1, pct: 60 }, { cliente_id: "", pct: 40 }]), /Elegí el cliente/);
  assert.match(problemaReparto([{ cliente_id: 1, pct: 60 }, { cliente_id: 1, pct: 40 }]), /repetido/);
  assert.match(problemaReparto([{ cliente_id: 1, pct: 100 }, { cliente_id: 2, pct: 0 }]), /más de 0%/);
  assert.match(problemaReparto([{ cliente_id: 1, pct: 60 }, { cliente_id: 2, pct: 30 }]), /suman 90%/);
  assert.equal(sumaPct([{ pct: "33,33" }, { pct: "66,67" }]), 100);
});

test("reparto — las marcas de las partes", () => {
  assert.equal(marcaParte("abc:20260903:e100:x:1", 1), "abc:20260903:e100:x:1");
  assert.equal(marcaParte("abc:20260903:e100:x:1", 3), "abc:20260903:e100:x:1:p3");
  assert.equal(marcaBase("abc:20260903:e100:x:1:p3"), "abc:20260903:e100:x:1");
  assert.equal(marcaBase("abc:20260903:e100:x:1"), "abc:20260903:e100:x:1");
  assert.equal(esParte("abc:1:p2"), true);
  assert.equal(esParte("abc:1"), false);
});

test("reparto — una operación por cliente, en pesos y en dólares", () => {
  const op = { fecha: "2026-09-03", tipo: "COBRO", total: 1000, neto: 1000, total_ars: 1000, moneda: "ARS", cliente_id: 9, entidad: "X", descripcion: "Transf", origen: "banco", origen_id: "m:1", cuenta_debe: BCO, cuenta_haber: DEU };
  const ops = operacionesRepartidas(op, [{ cliente_id: 2, nombre: "BCG", pct: 25 }, { cliente_id: 3, nombre: "Arcor", pct: 75 }]);
  assert.deepEqual(ops.map((o) => [o.cliente_id, o.entidad, o.total, o.neto, o.total_ars, o.origen_id, o.descripcion]), [
    [2, "BCG", 250, 250, 250, "m:1", "Transf (25%)"],
    [3, "Arcor", 750, 750, 750, "m:1:p2", "Transf (75%)"],
  ]);
  const usd = operacionesRepartidas({ ...op, moneda: "USD", tipo_cambio: 1450, total: 100, total_ars: 145000 }, [{ cliente_id: 2, nombre: "BCG", pct: 50 }, { cliente_id: 3, nombre: "Arcor", pct: 50 }]);
  assert.deepEqual(usd.map((o) => [o.total, o.total_ars]), [[50, 72500], [50, 72500]]);
  assert.deepEqual(operacionesRepartidas(op, []), [op], "sin reparto queda igual");
  assert.deepEqual(partesDeLista([{ cliente_id: 2, pct: 50 }], []), { partes: null, error: "" });
});

test("extracto — un ingreso repartido se reconoce entero al volver a subir el extracto", () => {
  const mov = { fecha: "2026-09-03", descripcion: "Transf. recibida", importe: 1000 };
  const { filas: [f0] } = emparejarExtracto([mov], [], BCO);
  const parte1 = { id: 1, fecha: mov.fecha, total_ars: 700, cuenta_debe: BCO, cuenta_haber: DEU, origen: "banco", origen_id: f0.marca };
  const parte2 = { id: 2, fecha: mov.fecha, total_ars: 300, cuenta_debe: BCO, cuenta_haber: DEU, origen: "banco", origen_id: `${f0.marca}:p2` };
  const { filas, sin_banco } = emparejarExtracto([mov], [parte1, parte2], BCO);
  assert.equal(filas[0].op.id, 1);
  assert.equal(filas[0].ya, true);
  assert.deepEqual(filas[0].repartida.map((o) => o.id), [2]);
  assert.equal(filas[0].sospecha, null);
  assert.deepEqual(sin_banco, [], "las partes no quedan como 'no está en el banco'");
});

test("extracto — con otra marca (PDF en vez de CSV) las partes juntas también emparejan por importe", () => {
  const mov = { fecha: "2026-09-04", descripcion: "Transf. recibida otro texto", importe: 1000 };
  const parte1 = { id: 1, fecha: "2026-09-03", total_ars: 500, cuenta_debe: BCO, cuenta_haber: DEU, origen: "banco", origen_id: "zz:20260903:e100000:q:1" };
  const parte2 = { id: 2, fecha: "2026-09-03", total_ars: 500, cuenta_debe: BCO, cuenta_haber: DEU, origen: "banco", origen_id: "zz:20260903:e100000:q:1:p2" };
  const { filas, sin_banco } = emparejarExtracto([mov], [parte1, parte2], BCO);
  assert.deepEqual([filas[0].op?.id, filas[0].repartida?.map((o) => o.id)], [1, [2]]);
  assert.deepEqual(sin_banco, []);
});

test("repetidos — las partes 50% y 50% de un mismo ingreso no son repetidos", () => {
  const a = { id: 1, fecha: "2026-09-03", total_ars: 500, cuenta_debe: BCO, cuenta_haber: DEU, origen: "banco", origen_id: "m:1" };
  const b = { ...a, id: 2, origen_id: "m:1:p2" };
  assert.deepEqual(repetidosEnCuenta([a, b], BCO), []);
  const c = { ...a, id: 3, origen: "manual", origen_id: null };
  assert.deepEqual(repetidosEnCuenta([a, b, c], BCO).map((g) => g.ops.map((o) => o.id)), [[1, 2, 3]], "otro igual de otro lado sí");
});

test("elegir de quién es — cliente, proveedor o solo el nombre", () => {
  const clientes = [{ id: 2, nombre: "BCG" }];
  const proveedores = [{ id: 9, nombre: "VINY" }];
  assert.equal(valorQuien({ cliente_id: 2 }), "c2");
  assert.equal(valorQuien({ proveedor_id: 9 }), "p9");
  assert.equal(valorQuien({ entidad: "Alguien" }), "t");
  assert.equal(valorQuien({}), "");
  assert.deepEqual(quienDeValor("c2", { clientes, proveedores }), { cliente_id: 2, proveedor_id: null, entidad: "BCG" });
  assert.deepEqual(quienDeValor("p9", { clientes, proveedores }), { cliente_id: null, proveedor_id: 9, entidad: "VINY" });
  assert.deepEqual(quienDeValor("t", { entidad: "Alguien" }), { cliente_id: null, proveedor_id: null, entidad: "Alguien" });
  assert.deepEqual(quienDeValor("", {}), { cliente_id: null, proveedor_id: null, entidad: "" });
  assert.deepEqual(pctIguales(2), ["50", "50"]);
  assert.deepEqual(pctIguales(3), ["33,33", "33,33", "33,34"]);
});

test("pantalla — el reparto muestra cuánto lleva cada cliente y avisa si no suma 100%", () => {
  let partes = [{ cliente_id: "2", pct: "50" }, { cliente_id: "", pct: "50" }];
  const clientes = [{ id: 2, nombre: "BCG" }, { id: 3, nombre: "Arcor" }];
  const { rerender } = render(<RepartoClientes importe={1000} partes={partes} clientes={clientes} onChange={(p) => { partes = p; }} />);
  assert.ok(screen.getByRole("alert").textContent.includes("Elegí el cliente"));
  fireEvent.change(screen.getByLabelText("Porcentaje del cliente 1"), { target: { value: "70" } });
  assert.equal(partes[0].pct, "70");
  rerender(<RepartoClientes importe={1000} partes={[{ cliente_id: "2", pct: "70" }, { cliente_id: "3", pct: "20" }]} clientes={clientes} onChange={(p) => { partes = p; }} />);
  assert.ok(screen.getByRole("alert").textContent.includes("suman 90%"));
  rerender(<RepartoClientes importe={1000} partes={[{ cliente_id: "2", pct: "70" }, { cliente_id: "3", pct: "30" }]} clientes={clientes} onChange={(p) => { partes = p; }} />);
  assert.equal(screen.queryByRole("alert"), null);
  fireEvent.click(screen.getByText("＋ Otro cliente"));
  assert.deepEqual(partes.map((p) => p.pct), ["33,33", "33,33", "33,34"], "al sumar uno se reparte parejo");
  fireEvent.click(screen.getByText("Un solo cliente"));
  assert.equal(partes, null);
});

test("extracto — se corrige el cliente y se reparte un ingreso; se manda el reparto al cargar", async () => {
  const { default: SubirExtracto } = await import("../app/components/FinanzasExtracto.jsx");
  const pedidos = [];
  global.fetch = async (url, o = {}) => {
    if (o.body instanceof FormData) {
      return new Response(JSON.stringify({
        ok: true, archivo: "sep.csv", desde: "2026-09-03", hasta: "2026-09-04", control: null, reglas: 1,
        saldo_gypi: { saldo: 0, origenes: [] }, repetidos: [], sin_banco: [],
        clientes: [{ id: 2, nombre: "BCG", activo: true }, { id: 3, nombre: "Arcor", activo: true }],
        proveedores: [{ id: 9, nombre: "VINY" }],
        filas: [
          { fecha: "2026-09-03", descripcion: "Transf. recibida", importe: 1000, marca: "m1:1", op: null, pendiente: null, sugerencia: { tipo: "COBRO", contra: DEU, entidad: "BCG", cliente_id: 2 } },
          { fecha: "2026-09-04", descripcion: "Transf. enviada", importe: -500, marca: "m2:1", op: null, pendiente: null, sugerencia: { tipo: "PAGO", contra: "02.01", entidad: "Alguien" } },
        ],
      }), { status: 200 });
    }
    if (o.method === "POST") { pedidos.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true, cargadas: 2 }), { status: 200 }); }
    return new Response(JSON.stringify({ cargas: [] }), { status: 200 });
  };
  const datos = { cuentas: [{ codigo: DEU, nombre: "Deudores" }, { codigo: "02.01", nombre: "Proveedores" }], tipos: [{ codigo: "COBRO" }, { codigo: "PAGO" }] };
  render(<SubirExtracto caja={{ cuenta: BCO, nombre: "Credicoop" }} datos={datos} onCerrar={() => {}} onCargado={() => {}} />);
  fireEvent.change(screen.getByLabelText("Archivo del extracto"), { target: { files: [new File(["x"], "sep.csv")] } });
  const quien1 = await screen.findByRole("combobox", { name: "Cliente o proveedor del renglón 1" });
  assert.equal(quien1.value, "BCG", "arranca con lo que adivinó Gypi");
  // El egreso: el nombre que trajo el banco queda "(sin ficha)" y se corrige a un proveedor
  const quien2 = screen.getByRole("combobox", { name: "Cliente o proveedor del renglón 2" });
  assert.equal(quien2.value, "Alguien (sin ficha)");
  fireEvent.focus(quien2);
  fireEvent.change(quien2, { target: { value: "VINY" } });
  assert.equal(screen.getAllByText("➗ Repartir entre clientes").length, 1, "solo los ingresos se reparten");
  fireEvent.click(screen.getByText("➗ Repartir entre clientes"));
  const cli2 = screen.getByRole("combobox", { name: "Cliente 2 del renglón 1" });
  fireEvent.focus(cli2);
  fireEvent.change(cli2, { target: { value: "Arcor" } });
  fireEvent.change(screen.getByLabelText("Porcentaje del cliente 1 del renglón 1"), { target: { value: "70" } });
  assert.ok(screen.getByRole("button", { name: /Faltan 1 sin tipo, cuenta o reparto completo/ }), "no suma 100: no deja cargar");
  fireEvent.change(screen.getByLabelText("Porcentaje del cliente 2 del renglón 1"), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("button", { name: "Cargar 2 movimientos" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  const [f1, f2] = pedidos[0].filas;
  assert.deepEqual(f1.reparto, [{ cliente_id: 2, pct: 70 }, { cliente_id: 3, pct: 30 }]);
  assert.deepEqual([f2.proveedor_id, f2.cliente_id, f2.entidad, f2.reparto], [9, null, "VINY", null]);
});

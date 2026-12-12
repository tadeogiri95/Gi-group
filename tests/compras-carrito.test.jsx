// tests/compras-carrito.test.jsx — Pedir compras más rápido (auditoría 04/12,
// D1): carrito de varios artículos y "lo que falta para una OT".
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { agregarAlCarrito, faltanteDeOt, motivoSinSugerido } from "../app/lib/carritoCompras.js";

afterEach(() => cleanup());

const { CarritoPedido, FaltaOt } = await import("../app/components/PedirVarios.jsx");
const { olvidarOts } = await import("../app/hooks/useOts.js");

test("agregarAlCarrito — suma uno nuevo; si ya estaba no lo repite (y suma la cantidad si viene)", () => {
  let c = agregarAlCarrito([], { sku: "A", nombre: "Bisagra", unidad: "u" });
  c = agregarAlCarrito(c, { sku: "A", nombre: "Bisagra" });
  assert.equal(c.length, 1);
  c = agregarAlCarrito([{ sku: "A", nombre: "B", texto: "2,5" }], { sku: "A" }, 1);
  assert.equal(c[0].texto, "3,5");
  assert.deepEqual(agregarAlCarrito(c, null), c);
});

test("faltanteDeOt — falta menos retirado y pedido, sin pasarse de lo que no alcanza el stock", () => {
  const r = faltanteDeOt({
    necesidades: [
      { sku: "PLACA", nombre: "Placa", cantidad: 10 },
      { sku: "CANTO", cantidad: 50 },
      { sku: "TORN", cantidad: 100 },
      { sku: "NUEVO", nombre: "Nuevo", cantidad: 3 },
      { sku: "TERM", cantidad: 5, obra_terminada: true },
    ],
    movimientos: [
      { sku: "PLACA", cantidad: 4, tipo: "consumo" },
      { sku: "PLACA", cantidad: 1, tipo: "devolucion" },
      { sku: "PLACA", cantidad: 9, tipo: "consumo", anulado: true },
      { sku: "TORN", cantidad: 100, tipo: "consumo" },
    ],
    pedidos: [{ sku: "CANTO", cantidad: 50, estado: "en_oc" }, { sku: "PLACA", cantidad: 2, estado: "anulado" }],
    articulos: [
      { sku: "PLACA", nombre: "Placa 18", unidad: "UN", disponible: -4, en_transito: 1 },
      { sku: "CANTO", nombre: "Canto", disponible: -10 },
    ],
  });
  const por = Object.fromEntries(r.map((x) => [x.sku, x]));
  // Placa: falta 10 − (4 − 1) = 7; no alcanzan 4 → se sugieren 4
  assert.deepEqual([por.PLACA.falta, por.PLACA.sugerido, por.PLACA.enCamino], [7, 4, 1]);
  assert.equal(por.CANTO.sugerido, 0);
  assert.equal(motivoSinSugerido(por.CANTO), "ya está pedido");
  assert.equal(por.NUEVO.sugerido, 3, "no está en el stock: todo lo que falta");
  assert.equal(por.TORN, undefined, "ya se retiró todo");
  assert.equal(por.TERM, undefined, "obra terminada");
  assert.deepEqual(r.map((x) => x.sku), ["NUEVO", "PLACA", "CANTO"], "lo que hay que pedir, primero");
  assert.equal(motivoSinSugerido({ falta: 5, pedido: 0, sugerido: 0 }), "alcanza el stock");
});

const sinOpId = (b) => { const { op_id: opId, ...resto } = b; if (/^(pedido_crear|pedidos_crear|oc_crear)$/.test(b.accion)) assert.match(String(opId), /^[0-9a-f-]{36}$/, "D2 (12/12): va con su número de operación"); return resto; };

function mockCompras(datos = {}) {
  const enviados = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u === "/api/compras") {
      const b = JSON.parse(opts.body);
      enviados.push(sinOpId(b));
      return Response.json({ ok: true, creados: b.items.length });
    }
    const path = String(JSON.parse(opts?.body || "{}").path || "");
    const tabla = path.split("?")[0];
    return Response.json({ data: datos[tabla] || [] });
  };
  return { enviados };
}

const ARTS = [
  { sku: "PL18", nombre: "Placa melamina 18", unidad: "UN", foto_url: "https://x/p.jpg" },
  { sku: "BIS", nombre: "Bisagra cazoleta", unidad: "u" },
];

test("carrito — varios artículos en una pantalla, con foto, y un solo envío", async () => {
  const { enviados } = mockCompras();
  render(<CarritoPedido articulos={ARTS} ots={["M-1"]} onCancelar={() => {}} />);
  const buscar = screen.getByLabelText("Sumar material");
  fireEvent.change(buscar, { target: { value: "placa" } });
  fireEvent.click(screen.getByText("Placa melamina 18"));
  fireEvent.change(buscar, { target: { value: "bisagra" } });
  fireEvent.click(screen.getByText("Bisagra cazoleta"));
  assert.ok(screen.getByAltText("Foto de Placa melamina 18"));
  fireEvent.click(screen.getByText("Pedir 2 materiales"));
  assert.match(screen.getByRole("alert").textContent, /cantidad de Placa melamina 18/);
  fireEvent.change(screen.getByLabelText("Cantidad de Placa melamina 18"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Cantidad de Bisagra cazoleta"), { target: { value: "20" } });
  fireEvent.click(screen.getByLabelText("Quitar Bisagra cazoleta"));
  fireEvent.change(screen.getByLabelText("OT (opcional)"), { target: { value: "M-1" } });
  fireEvent.click(screen.getByText("Pedir 1 material"));
  await screen.findByText(/Cargué 1 pedido/);
  assert.deepEqual(enviados, [{ accion: "pedidos_crear", items: [{ sku: "PL18", cantidad: 3 }], ot: "M-1", para_fecha: null, notas: null }]);
});

test("falta para una OT — arma la lista, tilda lo sugerido y pide con la OT", async () => {
  olvidarOts();
  const { enviados } = mockCompras({
    necesidades_stock: [{ sku: "PL18", nombre: "Placa", cantidad: 10 }, { sku: "BIS", cantidad: 8 }],
    movimientos_stock: [{ sku: "PL18", cantidad: 4, tipo: "consumo" }],
    pedidos_compra: [{ sku: "BIS", cantidad: 8, estado: "pendiente" }],
    articulos_stock: [{ sku: "PL18", nombre: "Placa melamina 18", unidad: "UN", disponible: -2 }, { sku: "BIS", nombre: "Bisagra cazoleta", disponible: -8 }],
  });
  render(<FaltaOt ots={["M-7495"]} onCancelar={() => {}} />);
  fireEvent.change(screen.getByLabelText("OT"), { target: { value: "M-7495" } });
  fireEvent.click(screen.getByText("Ver qué falta"));
  const cant = await screen.findByLabelText("Cantidad de Placa melamina 18");
  assert.equal(cant.value, "2", "falta 6 pero solo no alcanzan 2");
  assert.equal(screen.getByLabelText("Pedir Placa melamina 18").checked, true);
  assert.equal(screen.getByLabelText("Pedir Bisagra cazoleta").checked, false, "ya está pedido");
  assert.ok(screen.getByText(/ya está pedido/));
  fireEvent.click(screen.getByText("Pedir 1 material"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual(enviados[0], { accion: "pedidos_crear", items: [{ sku: "PL18", cantidad: 2 }], ot: "M-7495", para_fecha: null, notas: null });
});

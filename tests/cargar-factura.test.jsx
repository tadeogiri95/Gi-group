// tests/cargar-factura.test.jsx — D2 de la auditoría del 28/11 (era I10 del
// 12/11): un solo "🧾 Cargar factura" para toda factura de compra, que
// pregunta de qué proveedor es y decide solo a dónde va.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  caminosFactura, caminoSugerido, esperaFactura, limpiarPedidoFactura, mismoProveedor, ordenesSinFactura, pedidoFactura, pedirFacturaEnCompras, proveedoresConOrden,
} from "../app/lib/cargarFactura.js";
import { VentanaCargarFactura } from "../app/components/CargarFactura.jsx";
import BotonCargar from "../app/components/FinanzasCargar.jsx";

afterEach(() => { cleanup(); limpiarPedidoFactura(); });

const ORDENES = [
  { id: 1, numero: 101, proveedor_nombre: "Maderera Sur S.A.", estado: "enviada", factura_numero: null, factura_fecha: null, created_at: "2026-11-20T10:00:00Z" },
  { id: 2, numero: 99, proveedor_nombre: "MADERERA SUR SA", estado: "recibida", factura_numero: "", factura_fecha: null, created_at: "2026-11-10T10:00:00Z" },
  { id: 3, numero: 98, proveedor_nombre: "Maderera Sur", estado: "recibida", factura_numero: "A-0001", factura_fecha: "2026-11-11", created_at: "2026-11-09T10:00:00Z" },
  { id: 4, numero: 97, proveedor_nombre: "Maderera Sur", estado: "anulada", created_at: "2026-11-08T10:00:00Z" },
  { id: 5, numero: 96, proveedor_nombre: "Herrajes Norte", estado: "borrador", created_at: "2026-11-07T10:00:00Z" },
];
const ids = (l) => l.map((c) => c.id);

test("Los caminos según quién carga", () => {
  assert.deepEqual(ids(caminosFactura({ comprador: true, oficina: true, finanzas: true, caja: true })), ["oc", "suelta", "gasto", "caja"]);
  assert.deepEqual(ids(caminosFactura({ comprador: true, oficina: true })), ["oc", "suelta"], "Administración: sin Finanzas");
  assert.deepEqual(ids(caminosFactura({ comprador: true })), ["oc"]);
  assert.deepEqual(ids(caminosFactura({ caja: true })), ["caja"]);
});

test("Qué OC esperan factura y de qué proveedor", () => {
  assert.equal(esperaFactura(ORDENES[0]), true, "enviada sin factura: la factura puede llegar antes");
  assert.equal(esperaFactura(ORDENES[2]), false, "ya tiene factura");
  assert.equal(esperaFactura(ORDENES[3]), false, "anulada");
  assert.equal(esperaFactura(ORDENES[4]), false, "borrador");
  assert.ok(mismoProveedor("Maderera Sur S.A.", "maderera sur"));
  assert.ok(mismoProveedor("MADERERA SUR SA", "Maderéra"), "con una parte del nombre alcanza");
  assert.equal(mismoProveedor("Maderera Sur", "Sur"), false, "muy corto: no adivina");
  assert.equal(mismoProveedor("Maderera Sur", ""), false);
  // Primero la que ya llegó (la factura suele venir con el material)
  assert.deepEqual(ordenesSinFactura(ORDENES, "maderera sur").map((o) => o.numero), [99, 101]);
  assert.deepEqual(ordenesSinFactura(ORDENES, ""), []);
  assert.deepEqual(proveedoresConOrden(ORDENES), ["Maderera Sur S.A."]);
});

test("Decide solo: con OC va a la OC; con un único otro camino, ese", () => {
  const todos = caminosFactura({ comprador: true, oficina: true, finanzas: true });
  assert.equal(caminoSugerido(todos, [ORDENES[0]]), "oc");
  assert.equal(caminoSugerido(todos, []), null, "varios caminos: elige la persona");
  assert.equal(caminoSugerido(caminosFactura({ comprador: true, oficina: true }), []), "suelta");
});

test("Lo elegido en Finanzas espera a Compras un minuto", () => {
  pedirFacturaEnCompras({ camino: "oc", ocId: 2 });
  assert.equal(pedidoFactura().ocId, 2);
  assert.equal(pedidoFactura(Date.now() + 61_000), null, "vence");
  limpiarPedidoFactura();
  assert.equal(pedidoFactura(), null);
});

test("Ventana: escribiendo el proveedor muestra sus OC esperando factura y lleva a la OC", () => {
  const elegidos = [];
  render(<VentanaCargarFactura caminos={caminosFactura({ comprador: true, oficina: true, finanzas: true })} ordenes={ORDENES} onElegir={(e) => elegidos.push(e)} onCerrar={() => {}} />);
  assert.ok(screen.getByRole("dialog", { name: "🧾 Cargar factura" }));
  fireEvent.change(screen.getByLabelText(/¿De qué proveedor es\?/), { target: { value: "Maderera sur" } });
  assert.match(screen.getByRole("status").textContent, /Encontré 2 órdenes de compra/);
  const oc = screen.getByRole("button", { name: /OC N° 99/ });
  fireEvent.click(oc);
  assert.deepEqual(elegidos, [{ proveedor: "Maderera sur", camino: "oc", ocId: 2 }]);
  assert.ok(screen.getByText("¿No es de esa orden?"));
});

test("Ventana: sin OC del proveedor, ofrece ver las órdenes sin factura y los otros caminos", () => {
  const elegidos = [];
  render(<VentanaCargarFactura caminos={caminosFactura({ comprador: true, oficina: true, finanzas: true })} ordenes={ORDENES} onElegir={(e) => elegidos.push(e)} onCerrar={() => {}} />);
  fireEvent.change(screen.getByLabelText(/¿De qué proveedor es\?/), { target: { value: "Pinturería Centro" } });
  assert.match(screen.getByRole("status").textContent, /no tiene órdenes de compra esperando factura/);
  fireEvent.click(screen.getByRole("button", { name: "✍️ Cargarla a mano" }));
  fireEvent.click(screen.getByRole("button", { name: /Un gasto o un servicio/ }));
  fireEvent.click(screen.getByRole("button", { name: "Ver todas las órdenes sin factura" }));
  assert.deepEqual(elegidos, [
    { proveedor: "Pinturería Centro", camino: "suelta", modo: "mano" },
    { proveedor: "Pinturería Centro", camino: "gasto" },
    { proveedor: "Pinturería Centro", camino: "oc", ocId: null },
  ]);
});

test("Ventana: quien no compra no ve la pregunta del proveedor, solo sus caminos", () => {
  render(<VentanaCargarFactura caminos={caminosFactura({ caja: true })} ordenes={[]} onElegir={() => {}} onCerrar={() => {}} />);
  assert.equal(screen.queryByLabelText(/¿De qué proveedor es\?/), null);
  assert.ok(screen.getByRole("button", { name: /La pagué con la caja/ }));
});

test("Finanzas → ➕ Cargar → 🧾 Factura o gasto pregunta primero; materiales sin orden siguen en Compras", async () => {
  global.fetch = async () => new Response(JSON.stringify({ tipos: [{ codigo: "X", activo: true }], cuentas: [], tesoreria: [], proveedores: [], proyectos: [], centros: [], operaciones: [] }), { status: 200 });
  const idos = [];
  render(<BotonCargar onIr={(d) => idos.push(d)} conCompras />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Llegó una factura" }));
  fireEvent.click(screen.getByText("🧾 Factura o gasto"));
  await screen.findByRole("dialog", { name: "🧾 Cargar factura" });
  fireEvent.change(screen.getByLabelText(/¿De qué proveedor es\?/), { target: { value: "Pinturería Centro" } });
  fireEvent.click(screen.getByRole("button", { name: "✍️ Cargarla a mano" }));
  assert.deepEqual(idos, ["inventario:compras"]);
  assert.deepEqual({ ...pedidoFactura(), hora: 0 }, { camino: "suelta", modo: "mano", proveedor: "Pinturería Centro", hora: 0 });
});

test("Finanzas sin Compras (o desde la ficha del proveedor): directo al gasto, como siempre", async () => {
  global.fetch = async () => new Response(JSON.stringify({ tipos: [{ codigo: "X", activo: true }], cuentas: [], tesoreria: [], proveedores: [], proyectos: [], centros: [], operaciones: [] }), { status: 200 });
  render(<BotonCargar onIr={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Llegó una factura" }));
  fireEvent.click(screen.getByText("🧾 Factura o gasto"));
  await waitFor(() => assert.equal(screen.queryByRole("dialog", { name: "🧾 Cargar factura" }), null));
});

test("Compras tiene el botón y termina lo que se eligió en Finanzas", () => {
  const compras = readFileSync(new URL("../app/components/ComprasScreen.jsx", import.meta.url), "utf8");
  assert.match(compras, /<BotonCargarFactura caminos=\{caminos\} onElegir=\{irAFactura\} \/>/);
  assert.match(compras, /const p = pedidoFactura\(\);/);
  assert.match(compras, /<FacturasSueltas abrir=\{abrirFactura\} \/>/);
  assert.match(compras, /aFactura=\{ocFactura\}/);
  const inicio = readFileSync(new URL("../app/components/FinanzasInicio.jsx", import.meta.url), "utf8");
  assert.match(inicio, /<BotonCargar .*onIr=\{onIr\} conCompras=\{conCompras\} \/>/);
});

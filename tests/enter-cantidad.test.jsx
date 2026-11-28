// tests/enter-cantidad.test.jsx — K1 de la auditoría del 28/11 (pedido de
// Tadeo): en la carga de ingresos y consumos, al elegir un artículo con
// Enter el cursor va a la cantidad de ESE artículo, y Enter en la cantidad
// vuelve al buscador para el próximo.
import "./helpers/domSetup.js";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const { default: MovimientosStock } = await import("../app/components/MovimientosStock.jsx");
const { ElegirArticulo } = await import("../app/components/FacturasSueltas.jsx");
const { enfocarLuego } = await import("../app/hooks/useTecladoLista.js");

const PLACA = { sku: "1.1.1", nombre: "Placa melamina blanca 18", unidad: "UN", activo: true };
const CANTO = { sku: "1.2.1", nombre: "Canto PVC blanco 22", unidad: "MT", activo: true };
const ARTS = [PLACA, CANTO];
const OFICINA = { id: "22222222-2222-2222-2222-222222222222", rol: "administrativo" };

beforeEach(() => {
  try { window.localStorage.clear(); } catch { /* nada */ }
  global.fetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
});
afterEach(() => cleanup());

const enfocado = () => document.activeElement;

test("Movimientos (tanda) — Enter elige el artículo y el cursor va a SU cantidad, no al buscador", async () => {
  render(<MovimientosStock usuario={OFICINA} articulos={ARTS} />);
  fireEvent.click(screen.getByText("📤 Cargar consumo"));
  const buscar = () => document.getElementById("mov-articulo");

  fireEvent.change(buscar(), { target: { value: "placa" } });
  fireEvent.keyDown(buscar(), { key: "Enter" });
  await waitFor(() => assert.equal(enfocado()?.getAttribute("aria-label"), `Cantidad de ${PLACA.nombre}`));

  // Escribe la cantidad y con Enter vuelve al buscador
  fireEvent.change(enfocado(), { target: { value: "3" } });
  fireEvent.keyDown(enfocado(), { key: "Enter" });
  await waitFor(() => assert.equal(enfocado()?.id, "mov-articulo"));

  // El segundo artículo: el cursor va a la cantidad del renglón nuevo
  fireEvent.change(buscar(), { target: { value: "canto" } });
  fireEvent.keyDown(buscar(), { key: "Enter" });
  await waitFor(() => assert.equal(enfocado()?.getAttribute("aria-label"), `Cantidad de ${CANTO.nombre}`));
  const cantidades = screen.getAllByLabelText(/^Cantidad de/);
  assert.equal(cantidades.length, 2);
  assert.equal(cantidades[0].value, "3", "la primera cantidad quedó");
});

test("Movimientos (tanda) — con el mismo artículo dos veces, el cursor va al renglón nuevo", async () => {
  render(<MovimientosStock usuario={OFICINA} articulos={ARTS} />);
  fireEvent.click(screen.getByText("📥 Cargar ingreso"));
  for (let i = 0; i < 2; i++) {
    fireEvent.change(document.getElementById("mov-articulo"), { target: { value: "placa" } });
    fireEvent.keyDown(document.getElementById("mov-articulo"), { key: "Enter" });
  }
  await waitFor(() => assert.equal(enfocado()?.getAttribute("data-cantidad-renglon"), "1"));
});

test("Movimientos (de a uno, ajuste) — al elegir, el cursor va a la cantidad", async () => {
  render(<MovimientosStock usuario={OFICINA} articulos={ARTS} />);
  fireEvent.click(screen.getByText("⚖️ Ajuste de inventario"));
  const buscar = document.getElementById("mov-articulo");
  fireEvent.change(buscar, { target: { value: "canto" } });
  fireEvent.keyDown(buscar, { key: "Enter" });
  await waitFor(() => assert.equal(enfocado()?.id, "mov-cantidad"));
});

test("enfocarLuego — espera a que aparezca el campo y deja marcado lo escrito", async () => {
  const div = document.createElement("div");
  document.body.appendChild(div);
  enfocarLuego("#campo-tarde");
  div.innerHTML = '<input id="campo-tarde" value="12">';
  await waitFor(() => assert.equal(enfocado()?.id, "campo-tarde"));
  assert.equal(enfocado().selectionStart, 0);
  div.remove();
  enfocarLuego("#no-existe"); // no rompe
});

test("Facturas sueltas — el buscador del renglón sigue eligiendo con Enter", () => {
  const elegidos = [];
  render(<ElegirArticulo articulos={ARTS} etiqueta="Artículo" onElegir={(a) => elegidos.push(a.sku)} />);
  const input = screen.getByLabelText("Artículo");
  fireEvent.change(input, { target: { value: "canto" } });
  fireEvent.keyDown(input, { key: "Enter" });
  assert.deepEqual(elegidos, ["1.2.1"]);
});

test("los 6 lugares de carga llevan el cursor a la cantidad al elegir", () => {
  const leer = (f) => readFileSync(new URL(`../app/components/${f}`, import.meta.url), "utf8");
  assert.match(leer("MovimientosStock.jsx"), /enfocarLuego\(varios \? `\[data-cantidad-renglon=/);
  assert.match(leer("MovimientosStock.jsx"), /enterVaA\("#mov-articulo"\)/);
  assert.match(leer("ComprasScreen.jsx"), /enfocarLuego\("#ped-cantidad"\)/);
  assert.match(leer("PedirParaProblema.jsx"), /enfocarLuego\(`\[id="pp-cant-/);
  assert.match(leer("RemitosFoto.jsx"), /enfocarLuego\(`\[data-rem-cantidad=/);
  assert.match(leer("FacturasSueltas.jsx"), /data-fs-cantidad="\$\{i\}"/);
});

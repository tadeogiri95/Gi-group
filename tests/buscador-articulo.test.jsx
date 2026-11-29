// tests/buscador-articulo.test.jsx — D1 de la auditoría del 28/11: un solo
// buscador de artículos para toda la app, con las mismas reglas.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import BuscadorArticulo from "../app/components/ui/BuscadorArticulo.jsx";

afterEach(() => cleanup());
const ARTS = [
  { sku: "1.1.1", nombre: "Placa melamina blanca 18", unidad: "UN", activo: true },
  { sku: "1.2.1", nombre: "Canto PVC blanco 22", unidad: "MT", activo: true },
  { sku: "9.9.9", nombre: "Placa vieja", unidad: "UN", activo: false },
  ...Array.from({ length: 25 }, (_, i) => ({ sku: `5.${i}`, nombre: `Tornillo ${i}`, unidad: "UN", activo: true })),
];

test("Busca por nombre o código, sin los dados de baja, y muestra la unidad", () => {
  render(<BuscadorArticulo articulos={ARTS} etiqueta="Artículo" onElegir={() => {}} />);
  fireEvent.change(screen.getByLabelText("Artículo"), { target: { value: "placa" } });
  const encontrados = screen.getAllByRole("button");
  assert.equal(encontrados.length, 1, "la placa vieja está dada de baja");
  assert.equal(encontrados[0].textContent, "Placa melamina blanca 18 · 1.1.1 · UN");
  fireEvent.change(screen.getByLabelText("Artículo"), { target: { value: "1.2.1" } });
  assert.match(screen.getByRole("button").textContent, /Canto PVC/);
});

test("Avisa cuántos más hay cuando no entran", () => {
  render(<BuscadorArticulo articulos={ARTS} etiqueta="Artículo" onElegir={() => {}} max={8} />);
  fireEvent.change(screen.getByLabelText("Artículo"), { target: { value: "tornillo" } });
  assert.equal(screen.getAllByRole("button").length, 8);
  assert.match(screen.getByRole("status").textContent, /Hay 17 más/);
});

test("Enter elige el primero, borra lo escrito y el cursor va a la cantidad (K1)", async () => {
  const elegidos = [];
  render(<><BuscadorArticulo articulos={ARTS} etiqueta="Artículo" onElegir={(a) => elegidos.push(a.sku)} irA="#cant" /><input id="cant" aria-label="Cantidad" /></>);
  const campo = screen.getByLabelText("Artículo");
  fireEvent.change(campo, { target: { value: "canto" } });
  fireEvent.keyDown(campo, { key: "Enter" });
  assert.deepEqual(elegidos, ["1.2.1"]);
  assert.equal(campo.value, "", "sin texto de la pantalla, se borra solo");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(document.activeElement === screen.getByLabelText("Cantidad"), true);
});

test("Con el texto de la pantalla, avisa cada cambio y Escape lo borra", () => {
  const textos = [];
  render(<BuscadorArticulo articulos={ARTS} etiqueta="Artículo" texto="placa" onTexto={(t) => textos.push(t)} onElegir={() => {}} />);
  fireEvent.keyDown(screen.getByLabelText("Artículo"), { key: "Escape" });
  assert.deepEqual(textos, [""]);
});

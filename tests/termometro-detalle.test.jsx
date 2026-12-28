// tests/termometro-detalle.test.jsx — 28/12, cambio 11 del plan de
// integración: cada número de "Lo que se cargó esta semana" lleva a su detalle.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { destinoTermometro } from "../app/lib/termometroUso.js";

const { default: TermometroUso } = await import("../app/components/TermometroUso.jsx");
afterEach(() => cleanup());

test("destinoTermometro: retiros, conteos y Mi caja llevan a su pantalla; los escaneos no", () => {
  assert.deepEqual(destinoTermometro("retiros"), { ir: "inventario:movimientos" });
  assert.deepEqual(destinoTermometro("conteos"), { ir: "inventario:stock-a-revisar" });
  assert.deepEqual(destinoTermometro("caja"), { ir: "finanzas:fin-tesoreria" });
  assert.equal(destinoTermometro("etapa-1"), null);
});

test("TermometroUso — tocar un número lleva a su pantalla", async () => {
  global.fetch = async () => Response.json({ renglones: [
    { id: "etapa-1", icono: "🔍", label: "Escaneos de Corte", ahora: 10, antes: 8 },
    { id: "retiros", icono: "📦", label: "Retiros de stock", ahora: 3, antes: 5 },
  ] });
  const destinos = [];
  render(<TermometroUso usuario={{ rol: "gerencial" }} goto={(d) => destinos.push(d)} />);
  const s = await screen.findByRole("region", { name: "Lo que se cargó esta semana" });
  assert.equal(within(s).queryByRole("button", { name: /Escaneos de Corte/ }), null, "los escaneos están en el mismo Inicio");
  fireEvent.click(within(s).getByRole("button", { name: /Retiros de stock/ }));
  assert.deepEqual(destinos, ["inventario:movimientos"]);
});

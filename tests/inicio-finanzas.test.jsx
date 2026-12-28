// tests/inicio-finanzas.test.jsx — 28/12, cambio 10: 💰 Finanzas en el
// Inicio de gerencia (solo el Dueño), con lo mismo que Finanzas → Inicio.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

const { default: InicioFinanzas } = await import("../app/components/InicioFinanzas.jsx");
afterEach(() => cleanup());

test("InicioFinanzas — cajas y bancos (pesos y dólares), lo del mes y cada número lleva a su pantalla", async () => {
  const destinos = [];
  render(<InicioFinanzas pedido={Promise.resolve({ saldo: { ARS: 1500000, USD: 1200 }, mes: { entro: 800000, salio: 900000 } })} goto={(d) => destinos.push(d)} />);
  const s = await screen.findByRole("region", { name: "Finanzas" });
  const botones = within(s).getAllByRole("button").map((b) => b.textContent);
  assert.match(botones[0], /^En cajas y bancos.*1\.500\.000.*1\.200/);
  assert.match(botones[1], /^Entró este mes.*800\.000/);
  assert.match(botones[3], /^Diferencia del mes.*-.*100\.000/);
  fireEvent.click(within(s).getByRole("button", { name: /En cajas y bancos/ }));
  fireEvent.click(within(s).getByRole("button", { name: /Diferencia/ }));
  assert.deepEqual(destinos, ["finanzas:fin-tesoreria", "finanzas:fin-flujo"]);
});

test("InicioFinanzas — sin permiso (sin pedido) o si falla, no aparece", async () => {
  render(<InicioFinanzas pedido={null} />);
  render(<InicioFinanzas pedido={Promise.resolve(null)} />);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(screen.queryByRole("region", { name: "Finanzas" }), null);
});

test("Inicio — una sola lectura de Finanzas, compartida con Para decidir hoy, y solo para el Dueño", () => {
  const d = readFileSync(new URL("../app/dashboard_gerencia.jsx", import.meta.url), "utf8");
  assert.match(d, /usuario\?\.rol === "gerencial" && conBoton\("finanzas", empresa, usuario\)/);
  assert.match(d, /pedidoFinanzas=\{pedidoFinanzas\}/);
  assert.match(d, /<InicioFinanzas pedido=\{pedidoFinanzas\}/);
  const p = readFileSync(new URL("../app/components/ParaDecidirHoy.jsx", import.meta.url), "utf8");
  assert.match(p, /\(pedidoFinanzas \|\| leerJson\("\/api\/finanzas\/inicio"\)\)/);
});

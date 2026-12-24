// tests/informes-juntos.test.jsx — N11 (auditoría 24/12): Finanzas → Informes
// de 7 a 4. Los otros 3 son pestañas de Resultados, Situación patrimonial y
// Flujo, y sus nombres viejos abren ese informe en esa pestaña.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup } from "@testing-library/react";
import { INFORMES_JUNTOS, INFORME_DE, pestanaInicial } from "../app/lib/finanzasInformesJuntos.js";
import { RENGLONES_JUNTOS } from "../app/lib/menuGestion.js";

afterEach(() => cleanup());
const leer = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8");
const { default: FinanzasInformeJunto } = await import("../app/components/FinanzasInformeJunto.jsx");

test("N11 — 4 informes; ninguna pantalla se pierde", () => {
  assert.deepEqual(RENGLONES_JUNTOS.find((r) => r.id === "fin-informes").hijos, ["fin-resultados", "fin-patrimonio", "fin-flujo", "fin-mayor"]);
  assert.deepEqual(INFORME_DE, { "fin-reporte": "fin-resultados", "fin-cxp": "fin-patrimonio", "fin-informe-tesoreria": "fin-flujo" });
  for (const [informe, partes] of Object.entries(INFORMES_JUNTOS)) assert.equal(partes[0].id, informe, "la primera pestaña es la suya");
});

test("N11 — abre en la pestaña pedida si es suya; si no, en la primera", () => {
  assert.equal(pestanaInicial("fin-flujo", "fin-informe-tesoreria"), "fin-informe-tesoreria");
  assert.equal(pestanaInicial("fin-flujo", "fin-cxp"), "fin-flujo");
  assert.equal(pestanaInicial("fin-resultados", null), "fin-resultados");
});

test("N11 — las pestañas arriba, la pedida marcada", () => {
  render(<FinanzasInformeJunto informe="fin-patrimonio" pedida="fin-cxp" />);
  const grupo = screen.getByRole("group", { name: "Qué ver" });
  const botones = [...grupo.querySelectorAll("button")];
  assert.deepEqual(botones.map((b) => b.textContent), ["⚖ Lo que tiene y lo que debe", "🗂 A cobrar y a pagar"]);
  assert.equal(botones[1].getAttribute("aria-pressed"), "true");
});

test("N11 — los nombres viejos abren su informe (avisos, enlaces, Cómo estamos)", () => {
  const boton = leer("components/screens/BotonGestionScreen.jsx");
  assert.match(boton, /"fin-cheques": "fin-banco", \.\.\.INFORME_DE,/);
  assert.match(boton, /<FinanzasInformeJunto key=\{`\$\{actual\.id\}:\$\{pedidaCruda\}`\} informe=\{actual\.id\} pedida=\{pedidaCruda\} \/>/);
  assert.doesNotMatch(boton, /actual\.id === "fin-(cxp|reporte|informe-tesoreria)"/);
});

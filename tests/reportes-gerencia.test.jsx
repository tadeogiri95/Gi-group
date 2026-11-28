// tests/reportes-gerencia.test.jsx — N2 de la auditoría del 28/11 (era M5 del
// 12/11): un solo lugar de Reportes. Producción → 📊 Reportes junta
// producción, compras, flota, maquinaria y la plata, cada área con su
// pestaña y el mismo reporte de su pantalla de siempre.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup } from "@testing-library/react";
import ReportesGerencia, { areasReportes, informesPlata } from "../app/components/ReportesGerencia.jsx";

afterEach(() => cleanup());
const todo = { modulos: ["proyectos", "actividad", "compras", "flota", "maquinaria", "finanzas"] };
const ids = (empresa, usuario) => areasReportes(empresa, usuario).map((a) => a.id);

test("Dueño: las cinco áreas, Producción primero", () => {
  assert.deepEqual(ids(todo, { rol: "gerencial" }), ["produccion", "compras", "flota", "maquinaria", "plata"]);
});

test("Supervisor: todo menos la plata (Finanzas es solo del Dueño)", () => {
  assert.deepEqual(ids(todo, { rol: "administrativo", solo_su_division: true }), ["produccion", "compras", "flota", "maquinaria"]);
});

test("Administración sin ser supervisor: sin Compras; operario: solo Producción", () => {
  assert.deepEqual(ids(todo, { rol: "administrativo" }), ["produccion", "flota", "maquinaria"]);
  assert.deepEqual(ids(todo, { rol: "operativo" }), ["produccion"]);
});

test("Lo que la empresa no tiene o apagó no aparece", () => {
  assert.deepEqual(ids({ modulos: ["proyectos", "actividad", "compras"] }, { rol: "gerencial" }), ["produccion", "compras"]);
  assert.deepEqual(ids({ ...todo, modulos_apagados: ["flota", "finanzas"] }, { rol: "gerencial" }), ["produccion", "compras", "maquinaria"]);
});

test("La plata: los 7 informes de Finanzas con su nombre de siempre", () => {
  assert.deepEqual(informesPlata().map((i) => i.label), ["Estado de Resultados", "Situación patrimonial", "Flujo de caja", "Cuentas a cobrar y pagar", "Informe Financiero Consolidado", "Reporte de Tesorería", "Mayor de cuentas"]);
});

test("Pantalla: pestañas por área para el Dueño; sin pestañas para quien solo ve Producción", () => {
  render(<ReportesGerencia empresa={todo} usuario={{ rol: "gerencial", empresa_id: "e1" }} />);
  const grupo = screen.getByRole("group", { name: "Reportes de" });
  assert.deepEqual([...grupo.querySelectorAll("button")].map((b) => b.textContent), ["🏭 Producción", "🛒 Compras", "🚚 Flota", "⚙️ Maquinaria", "💰 Plata"]);
  cleanup();
  render(<ReportesGerencia empresa={todo} usuario={{ rol: "operativo", empresa_id: "e1" }} />);
  assert.equal(screen.queryByRole("group", { name: "Reportes de" }), null);
});

test("Flota y Maquinaria abren directo en su reporte, sin las otras vistas", () => {
  const hub = readFileSync(new URL("../app/components/ReportesGerencia.jsx", import.meta.url), "utf8");
  assert.match(hub, /<FlotaScreen [^>]*vistaInicial="costos" soloReporte \/>/);
  assert.match(hub, /<MaquinariaScreen [^>]*vistaInicial="indicadores" soloReporte \/>/);
  for (const f of ["FlotaScreen", "MaquinariaScreen"]) {
    const src = readFileSync(new URL(`../app/components/${f}.jsx`, import.meta.url), "utf8");
    assert.match(src, /soloReporte = false \}/);
    assert.match(src, /\{!soloReporte && \(/);
  }
});

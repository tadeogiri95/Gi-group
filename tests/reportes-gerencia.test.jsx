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

test("Dueño: Hoy, Semana y Mes primero (cambio 6, 01/01), después los informes", () => {
  assert.deepEqual(ids(todo, { rol: "gerencial" }), ["hoy", "semana", "tablero", "produccion", "costo-ot", "compras", "flota", "maquinaria", "plata"]);
});

test("Supervisor: todo menos la plata (Finanzas es solo del Dueño)", () => {
  assert.deepEqual(ids(todo, { rol: "administrativo", solo_su_division: true }), ["hoy", "semana", "produccion", "costo-ot", "compras", "flota", "maquinaria"]);
});

test("Administración sin ser supervisor: sin Compras; operario: solo Producción", () => {
  assert.deepEqual(ids(todo, { rol: "administrativo" }), ["produccion", "flota", "maquinaria"]);
  assert.deepEqual(ids(todo, { rol: "operativo" }), ["produccion"]);
});

test("Lo que la empresa no tiene o apagó no aparece", () => {
  assert.deepEqual(ids({ modulos: ["proyectos", "actividad", "compras"] }, { rol: "gerencial" }), ["hoy", "semana", "produccion", "costo-ot", "compras"]);
  assert.deepEqual(ids({ modulos: ["actividad", "compras"] }, { rol: "gerencial" }), ["produccion", "compras"], "sin OT no hay presupuestado vs real");
  assert.deepEqual(ids({ ...todo, modulos_apagados: ["flota", "finanzas"] }, { rol: "gerencial" }), ["hoy", "semana", "produccion", "costo-ot", "compras", "maquinaria"]);
});

test("La plata: los 4 informes de Finanzas con su nombre de siempre (N11, 24/12)", () => {
  assert.deepEqual(informesPlata().map((i) => i.label), ["Estado de Resultados", "Situación patrimonial", "Flujo de caja", "Mayor de cuentas"]);
});

test("Pantalla: pestañas por área para el Dueño; sin pestañas para quien solo ve Producción", () => {
  render(<ReportesGerencia empresa={todo} usuario={{ rol: "gerencial", empresa_id: "e1" }} />);
  const grupo = screen.getByRole("group", { name: "Reportes de" });
  assert.deepEqual([...grupo.querySelectorAll("button")].map((b) => b.textContent), ["🟢 Hoy", "📈 Semana", "🎯 Mes", "🏭 Producción", "📐 Presupuestado vs real", "🛒 Compras", "🚚 Flota", "⚙️ Maquinaria", "💰 Plata"]);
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

test("A6 (20/12): Presupuestado vs real elige el período y usa el costo por OT", async () => {
  const { rangoPeriodo } = await import("../app/components/PresupuestadoVsReal.jsx");
  assert.deepEqual(rangoPeriodo("mes", "2026-12-20"), { desde: "2026-12-01", hasta: "2026-12-20" });
  assert.deepEqual(rangoPeriodo("anterior", "2026-12-20"), { desde: "2026-11-01", hasta: "2026-11-30" });
  assert.deepEqual(rangoPeriodo("3m", "2026-12-20"), { desde: "2026-10-01", hasta: "2026-12-20" });
  assert.deepEqual(rangoPeriodo("6m", "2026-02-10"), { desde: "2025-09-01", hasta: "2026-02-10" }, "cruza de año");
  assert.deepEqual(rangoPeriodo("anterior", "2026-01-15"), { desde: "2025-12-01", hasta: "2025-12-31" });
  assert.deepEqual(rangoPeriodo("anio", "2026-12-20"), { desde: "2026-01-01", hasta: "2026-12-20" });
});

test("cambio 6 (01/01): un solo ¿Cómo vamos? — Hoy son los escaneos, Semana el Panel (sale del menú), arranca en Semana", async () => {
  const hub = readFileSync(new URL("../app/components/ReportesGerencia.jsx", import.meta.url), "utf8");
  assert.match(hub, /actual === "hoy" && .*<EscaneosEnVivo empresaId=\{empresaId\} etapas=\{etapas\} \/>/);
  assert.match(hub, /actual === "semana" && <PanelProduccion \/>/);
  assert.match(hub, /areas\.some\(\(a\) => a\.id === "semana"\) \? "semana" : "produccion"/);
  const { BOTONES_GESTION } = await import("../app/lib/menuGestion.js");
  const op = (id) => BOTONES_GESTION.proyectos.opciones.find((o) => o.id === id);
  assert.equal(op("panel").enMenu, false, "el Panel sigue para los enlaces de las tarjetas");
  assert.equal(op("reportes").label, "¿Cómo vamos?");
  // Sin OT no hay Hoy ni Semana
  assert.deepEqual(ids({ modulos: ["actividad"] }, { rol: "gerencial" }), ["produccion"]);
});

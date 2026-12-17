// tests/que-me-toca-hoy.test.jsx — N8 (auditoría 17/12): "🎯 Qué me toca hoy"
// en el Inicio del operario (sus OT del plan según su puesto, el material y
// sus avisos).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup } from "@testing-library/react";
import { misEtapas, trabajoDelDia, materialOt, textoEtapa, textoMaterial } from "../app/lib/queMeTocaHoy.js";
import { hoyArg } from "../app/lib/dates.js";

afterEach(() => cleanup());

const { default: QueMeTocaHoy } = await import("../app/components/QueMeTocaHoy.jsx");
const HOY = "2026-12-17";
const PLAN = { items: [
  { ot: "7495", etapa: "e1", fecha: HOY, horas: 3.5, orden: 2 },
  { ot: "7480", etapa: "e1", fecha: HOY, horas: 2, orden: 1 },
  { ot: "7480", etapa: "e2", fecha: HOY, horas: 4, orden: 1 },
  { ot: "7501", etapa: "e9", fecha: HOY, horas: 6, orden: 3 },
  { ot: "7510", etapa: "e2", fecha: "2026-12-18", horas: 5, orden: 1 },
  { ot: "7400", etapa: "e1", fecha: "2026-12-16", horas: 5, orden: 1 },
] };
const NOMBRES = { e1: "Corte", e2: "Canteado", e9: "Armado" };

test("mis etapas — puesto 1°, 2° y 3°, sin 'otra línea'", () => {
  assert.deepEqual([...misEtapas({ puesto_planta: "e1", puesto_planta_2: "e2", puesto_planta_3: null })], ["e1", "e2"]);
  assert.equal(misEtapas({ puesto_planta: "otra_linea" }).size, 0);
  assert.equal(misEtapas({}).size, 0);
});

test("trabajo del día — solo lo de su puesto, en el orden del plan, con nombre y horas", () => {
  const t = trabajoDelDia(PLAN, HOY, { puesto_planta: "e1" }, NOMBRES);
  assert.equal(t.esHoy, true);
  assert.deepEqual(t.ots.map((o) => [o.ot, o.etapas.map(textoEtapa)]), [["7480", ["Corte 2 h"]], ["7495", ["Corte 3,5 h"]]]);
  // Con 2° puesto suma esa etapa en la misma OT
  const dos = trabajoDelDia(PLAN, HOY, { puesto_planta: "e1", puesto_planta_2: "e2" }, NOMBRES);
  assert.deepEqual(dos.ots[0].etapas.map(textoEtapa), ["Corte 2 h", "Canteado 4 h"]);
  // Sin puesto: todo el plan de hoy
  assert.equal(trabajoDelDia(PLAN, HOY, {}, NOMBRES).ots.length, 3);
});

test("trabajo del día — si hoy no tiene nada, lo próximo; otra línea o sin plan, nada", () => {
  const t = trabajoDelDia(PLAN, HOY, { puesto_planta: "e2", puesto_planta_2: "e7" }, NOMBRES);
  assert.equal(t.esHoy, true, "e2 tiene 7480 hoy");
  const prox = trabajoDelDia({ items: PLAN.items.filter((i) => i.ot !== "7480") }, HOY, { puesto_planta: "e2" }, NOMBRES);
  assert.deepEqual([prox.esHoy, prox.fecha, prox.ots[0].ot], [false, "2026-12-18", "7510"]);
  assert.equal(trabajoDelDia(PLAN, HOY, { puesto_planta: "otra_linea" }), null);
  assert.equal(trabajoDelDia(null, HOY, {}), null);
  assert.equal(trabajoDelDia(PLAN, HOY, { puesto_planta: "e5" }), null);
});

test("material — listo, falta (con nombres) o sin dato", () => {
  const falta = new Map([["7480", new Map([["A", 10], ["B", 2]])], ["7495", new Map()], ["7501", new Map([["C", 1]])]]);
  const articulos = new Map([["A", { stock: 4, nombre: "Canto blanco" }], ["B", { stock: 50, nombre: "Bisagra" }], ["C", { stock: 3, nombre: "Corredera" }]]);
  assert.deepEqual(materialOt("7480", { falta, articulos }), { estado: "falta", faltan: 1, nombres: ["Canto blanco"] });
  assert.equal(materialOt("7495", { falta, articulos }).estado, "listo", "todo retirado");
  assert.equal(materialOt("7501", { falta, articulos }).estado, "listo", "lo que falta retirar hay en stock");
  assert.equal(materialOt("9999", { falta, articulos }).estado, "sin_dato");
  assert.equal(textoMaterial({ estado: "falta", faltan: 3, nombres: ["A", "B", "C"] }), "🔴 Faltan 3 artículos: A, B…");
  assert.equal(textoMaterial({ estado: "listo" }), "✅ Material en stock");
  assert.equal(textoMaterial({ estado: "sin_dato" }), null);
});

test("tarjeta — sus OT de hoy con la etapa y sus avisos en la misma tarjeta", async () => {
  const hoy = hoyArg();
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/api/planificacion")) return Response.json({ plan: { division_id: null, items: [{ ot: "7480", etapa: "e1", fecha: hoy, horas: 2, orden: 1 }, { ot: "7501", etapa: "e9", fecha: hoy, horas: 6, orden: 2 }] } });
    const path = String(JSON.parse(opts?.body || "{}").path || u);
    if (path.includes("proyectos")) return Response.json({ data: [{ ot: "7480", cliente: "Pérez", obra: "Cocina", descripcion: "Bajo mesada" }] });
    return Response.json({ data: [] });
  };
  render(<QueMeTocaHoy usuario={{ puesto_planta: "e1" }} etapas={[{ codigo: 1, nombre: "Corte" }]} empresaId="e">
    {false}
    <div>🚚 Mis viajes</div>
  </QueMeTocaHoy>);
  await screen.findByText("Corte 2 h");
  assert.ok(screen.getByRole("region", { name: "Qué me toca hoy" }));
  assert.equal(screen.queryByText(/Armado/), null, "lo de otro puesto no aparece");
  assert.ok(screen.getByText("🚚 Mis viajes"));
});

test("tarjeta — sin plan ni avisos no aparece", async () => {
  global.fetch = async () => Response.json({ plan: null });
  const { container } = render(<QueMeTocaHoy usuario={{}} empresaId="e">{false}{false}</QueMeTocaHoy>);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(container.innerHTML, "");
});

test("inicio del operario — Qué me toca hoy reemplaza a Para hoy, arriba de los avisos y del plan", () => {
  const h = readFileSync(new URL("../app/components/screens/HomeEmp.jsx", import.meta.url), "utf8");
  assert.ok(!h.includes('aria-label="Para hoy"'));
  assert.ok(h.indexOf("<QueMeTocaHoy") < h.indexOf("<CarteleraAvisos"));
  assert.ok(h.indexOf("<QueMeTocaHoy") < h.indexOf("<PlanSemana"));
  assert.match(h, /conPlan=\{!demo && !usuario\?\.es_instalador && tieneModulo\(empresa, "proyectos"\)\}/);
});

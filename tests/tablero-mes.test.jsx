// tests/tablero-mes.test.jsx — A5 del manual de gerencia (20/12): los 8
// números de la reunión mensual con su semáforo.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup } from "@testing-library/react";
import { mesAnteriorDe, mesesHastaDe, finDeMesDe, saldoRubro, numerosTablero } from "../app/lib/tableroMes.js";
import { areasReportes } from "../app/components/ReportesGerencia.jsx";

afterEach(() => cleanup());
const { default: TableroMes } = await import("../app/components/TableroMes.jsx");

const SIT = { secciones: [
  { id: "AC", rubros: [{ codigo: "01.01.02", saldo: 1500000 }, { codigo: "01.01.04", saldo: 600000 }] },
  { id: "PC", rubros: [{ codigo: "02.01.02", saldo: 900000 }] },
] };
const MESES = [
  { entregas: 1000000, variables: 500000, mc_pct: 50, pe: 800000 },
  { entregas: 1000000, variables: 500000, mc_pct: 50, pe: 800000 },
  { entregas: 1000000, variables: 500000, mc_pct: 50, pe: 800000 },
  { entregas: 1000000, variables: 500000, mc_pct: 48, pe: 950000 },
];

test("meses — anterior, los últimos n y el fin de mes", () => {
  assert.equal(mesAnteriorDe("2027-01"), "2026-12");
  assert.deepEqual(mesesHastaDe("2026-02", 3), ["2025-12", "2026-01", "2026-02"]);
  assert.equal(finDeMesDe("2026-02"), "2026-02-28");
  assert.equal(saldoRubro(SIT, "02.01.02"), 900000);
  assert.equal(saldoRubro(null, "x"), 0);
});

test("los 8 números con su semáforo", () => {
  const n = numerosTablero({ meses: MESES, situacion: SIT, atrasadas: 2, horas: { actual: 30, anterior: 20 } });
  assert.deepEqual(n.map((x) => x.id), ["entregas", "margen", "equilibrio", "cobro", "pago", "stock", "atrasadas", "horas"]);
  const t = Object.fromEntries(n.map((x) => [x.id, x]));
  assert.equal(t.entregas.tono, "verde", "igual al promedio");
  assert.equal(t.margen.valor, "48 %");
  assert.equal(t.margen.tono, "amarillo", "2 puntos menos");
  assert.equal(t.equilibrio.tono, "amarillo", "cubre 1,05 veces");
  assert.equal(t.cobro.valor, "45 días");
  assert.equal(t.cobro.tono, "verde");
  assert.equal(t.pago.valor, "54 días");
  assert.equal(t.pago.tono, "verde", "se paga después de cobrar");
  assert.equal(t.stock.valor, "36 días");
  assert.equal(t.stock.tono, "amarillo");
  assert.equal(t.atrasadas.tono, "amarillo");
  assert.equal(t.horas.tono, "rojo", "50 % más que el mes anterior");
});

test("sin datos todo queda en gris, sin romperse", () => {
  const n = numerosTablero({});
  assert.equal(n.length, 8);
  assert.ok(n.every((x) => x.tono === "gris"));
  const malo = numerosTablero({ meses: [{ entregas: 500000, variables: 400000, mc_pct: 20, pe: 900000 }], atrasadas: 0 });
  assert.equal(malo.find((x) => x.id === "equilibrio").tono, "rojo");
  assert.match(malo.find((x) => x.id === "equilibrio").detalle, /Faltaron/);
  assert.equal(malo.find((x) => x.id === "atrasadas").tono, "verde");
});

test("pantalla — arma las 8 tarjetas con lo que traen las pantallas de siempre", async () => {
  global.fetch = async (u) => {
    const url = String(u);
    if (url.includes("/api/finanzas/resultados")) return Response.json({ meses: ["2026-11"], filas: [], config: {} });
    if (url.includes("/api/finanzas/patrimonio")) return Response.json({ situacion: SIT });
    if (url.includes("/api/reportes/indicadores-personal")) return new Response("{}", { status: 404 });
    return Response.json([]);
  };
  render(<TableroMes empresaId={null} />);
  const lista = await screen.findByRole("list", { name: "Los 8 números" });
  assert.equal(lista.querySelectorAll("li").length, 8);
  assert.ok(screen.getByRole("group", { name: "Qué mes" }));
});

test("está en Reportes, solo para el Dueño con Finanzas", () => {
  const empresa = { modulos: ["finanzas", "proyectos"], plan_activo: "pro" };
  const ids = (rol) => areasReportes(empresa, { rol }).map((a) => a.id);
  const src = readFileSync(new URL("../app/components/ReportesGerencia.jsx", import.meta.url), "utf8");
  assert.match(src, /\{ id: "tablero", label: "🎯 Tablero del mes" \}/);
  assert.ok(!ids("administrativo").includes("tablero"));
  if (ids("gerencial").includes("plata")) assert.ok(ids("gerencial").includes("tablero"));
});

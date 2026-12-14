// tests/finanzas-equilibrio.test.jsx — Budget 2027, parte 4 (13/12): el
// tablero "Equilibrio y márgenes" del Estado de Resultados.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { equilibrio, indicadores, partidasReales, partidasPresupuesto } from "../app/lib/finanzasEquilibrio.js";

afterEach(() => cleanup());

test("indicadores — los números del Budget 2027", () => {
  // Entregas 4.535, variables 46,7 %, fijos netos 1.455 (en millones)
  const x = indicadores({ entregas: 4535, variables: 4535 * 0.467, fijos: 1455, ganancias: 0, meses: 12 });
  assert.equal(x.mc_pct, 53.3);
  assert.equal(Math.round(x.pe), 2730);
  assert.ok(Math.abs(x.pe_mes - 227.5) < 1, "≈ 228 por mes");
  assert.ok(Math.abs(x.pe_semana - 52.5) < 0.5, "por mes × 12 ÷ 52");
  assert.equal(x.rentabilidad, 21.2);
  assert.equal(x.margen_seguridad, 39.8);
  // Metas del bono: 5 % → 3.012, 10 % → 3.360, 15 % → 3.799
  assert.deepEqual(x.metas.map((m) => Math.round(m.entregas)), [3012, 3360, 3799]);
  // Sin entregas o con margen negativo no hay equilibrio
  assert.equal(indicadores({ entregas: 0, variables: 10, fijos: 5, ganancias: 0 }).pe, null);
  const malo = indicadores({ entregas: 100, variables: 120, fijos: 5, ganancias: 0 });
  assert.equal(malo.pe, null);
  assert.equal(malo.metas[0].entregas, null);
});

const ESTADO = {
  meses: ["2027-01", "2027-02"],
  filas: [
    { tipo: "seccion", id: "ING", valores: [1000, 1000] },
    { tipo: "linea", seccion: "ING", origen: "ING", grupo: "ENT", nombre: "Entregas", valores: [1000, 800] },
    { tipo: "linea", seccion: "ING", origen: "ING", grupo: "NC", nombre: "NC", valores: [0, -0] },
    { tipo: "linea", seccion: "CMV", origen: "CMV", grupo: "MAT", nombre: "Materiales", valores: [400, 320] },
    { tipo: "linea", seccion: "CMV", origen: "CMV", grupo: "MOD", nombre: "Sueldos planta", valores: [200, 200] },
    { tipo: "linea", seccion: "COM", origen: "IMP", grupo: "IIBB", nombre: "IIBB", valores: [30, 24] },
    { tipo: "linea", seccion: "ADM", origen: "GO", grupo: "ADM", nombre: "Sueldos adm", valores: [100, 100] },
    { tipo: "linea", seccion: "OTR", origen: "ING", grupo: "ALQ", nombre: "Alquileres", valores: [20, 20] },
    { tipo: "linea", seccion: "FIN", origen: "FIN", grupo: "RENTA", nombre: "Intereses ganados", valores: [-10, -10] },
    { tipo: "linea", seccion: "GAN", origen: "IMP", grupo: "GAN", nombre: "Ganancias", valores: [70, 0] },
  ],
  config: { materiales_pct: 30, ponderador: {} },
};

test("equilibrio — variables, fijos netos de otros ingresos y ganancias aparte", () => {
  const e = equilibrio(partidasReales(ESTADO), 2);
  const ene = e.meses[0];
  assert.equal(ene.entregas, 1000);
  assert.equal(ene.variables, 430, "materiales + IIBB");
  assert.equal(ene.fijos, 270, "200 + 100 − 20 alquileres − 10 intereses");
  assert.equal(ene.rai, 300);
  assert.equal(ene.neto, 230);
  assert.equal(ene.pe, Math.round((270 / 0.57) * 100) / 100);
  assert.equal(e.total.entregas, 1800);
  // Con la mano de obra directa como variable, cambia
  const otra = equilibrio(partidasReales(ESTADO), 2, { CMV_MOD: "V" });
  assert.equal(otra.meses[0].variables, 630);
  assert.equal(otra.meses[0].fijos, 70);
});

test("partidasPresupuesto — mismo signo que el real", () => {
  const p = partidasPresupuesto(["2027-01"], [
    { mes: "2027-01", codigo: "ING_ENT", monto: 1000 },
    { mes: "2027-01", codigo: "ING_NC", monto: 50 },
    { mes: "2027-01", codigo: "CMV_MAT", monto: 400 },
    { mes: "2027-01", codigo: "GO_ADM_SUE", monto: 100 },
    { mes: "2027-01", codigo: "IMP_GAN", monto: 60 },
    { mes: "2027-02", codigo: "CMV_MAT", monto: 999 },
  ]);
  const e = equilibrio(p, 1).meses[0];
  assert.equal(e.entregas, 950);
  assert.equal(e.variables, 400);
  assert.equal(e.fijos, 100);
  assert.equal(e.ganancias, 60);
});

test("FinanzasResultados — Equilibrio y márgenes con real y presupuesto", async () => {
  const { default: FinanzasResultados } = await import("../app/components/FinanzasResultados.jsx");
  const datos = { ...ESTADO, filas: [...ESTADO.filas.map((f, k) => ({ ...f, id: `f${k}`, total: 0 }))], clasificado: true, sin_linea: [], hay_entregas: true, para_revisar: 0 };
  const PPTO = [
    { mes: "2027-01", codigo: "ING_ENT", monto: 1200 },
    { mes: "2027-01", codigo: "CMV_MAT", monto: 480 },
    { mes: "2027-01", codigo: "GO_ADM_SUE", monto: 300 },
  ];
  global.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith("/api/finanzas/resultados")) return new Response(JSON.stringify(datos), { status: 200 });
    if (u.startsWith("/api/finanzas/presupuesto?desde=")) return new Response(JSON.stringify({ renglones: PPTO }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, sin_link: true }), { status: 200 });
  };
  render(<FinanzasResultados />);
  await screen.findByText("Sueldos planta");
  fireEvent.click(screen.getByRole("button", { name: "Equilibrio y márgenes" }));
  const tabla = await screen.findByRole("table", { name: "Indicadores del lapso" });
  assert.ok(within(tabla).getByText("Presupuesto"));
  const fila = within(tabla).getByText("Entregas netas").closest("tr");
  assert.match(fila.textContent, /1\.800/);
  assert.match(fila.textContent, /1\.200/);
  assert.ok(screen.getByRole("table", { name: "Metas del bono" }));
  const meses = screen.getByRole("table", { name: "Equilibrio mes por mes" });
  assert.equal(meses.querySelectorAll("tbody tr").length, 2);
});

test("presupuestoDeDivision — lo suyo entero, lo compartido con el ponderador", async () => {
  const { presupuestoDeDivision } = await import("../app/lib/finanzasPresupuesto.js");
  const R = [
    { mes: "2027-01", codigo: "ING_ENT", concepto: "Entregas Madera", division: "Madera", monto: 1000 },
    { mes: "2027-01", codigo: "ING_ENT", concepto: "Entregas Aluminio", division: "Aluminio", monto: 500 },
    { mes: "2027-01", codigo: "CMV_MAT", concepto: "Materiales Madera", division: "Madera", monto: 400 },
    { mes: "2027-01", codigo: "GO_ADM_SUE", concepto: "Sueldos", monto: 300 },
  ];
  const m = presupuestoDeDivision(R, "MUEBLES", { MUEBLES: 80, ALUMINIO: 20 });
  assert.deepEqual(m.map((r) => [r.codigo, r.monto]), [["ING_ENT", 1000], ["CMV_MAT", 400], ["GO_ADM_SUE", 240]]);
  const a = presupuestoDeDivision(R, "ALUMINIO", { MUEBLES: 80, ALUMINIO: 20 });
  assert.deepEqual(a.map((r) => [r.codigo, r.monto]), [["ING_ENT", 500], ["GO_ADM_SUE", 60]]);
  assert.equal(presupuestoDeDivision(R, "", {}), R, "toda la empresa: todo");
});

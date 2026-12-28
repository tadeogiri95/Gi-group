// K2 (28/12): P1, margen de contribución por OT (solo costos variables).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { PCT_VENTAS, costosVariables, margenDeOt, margenPorMes, mesesHasta } from "../app/lib/margenContribucion.js";
import { METAS_BASE, indicadorMargen } from "../app/lib/indicadores.js";

const { default: IndicadorTarjeta } = await import("../app/components/IndicadorTarjeta.jsx");
afterEach(() => cleanup());

test("costos variables — materiales, de más, compras sin stock, lustrado y gastos; la mano de obra no", () => {
  const extras = { fuera: { total: 100 }, compras: { total: 50 }, lustrado: { total: 30 }, gastos: { total: 20 }, retrabajo: 99, instalacion: { reales: 40 } };
  assert.equal(costosVariables({ materiales: 800, extras }), 1000);
  assert.equal(costosVariables({}), 0);
});

test("margen de una OT — precio menos variables menos 3,2 % de impuestos y comisiones; sin precio no hay", () => {
  assert.equal(PCT_VENTAS, 3.2);
  assert.deepEqual(margenDeOt({ precio: 10000, variables: 4000 }), { precio: 10000, variables: 4000, ventas: 320, contribucion: 5680, pct: 56.8 });
  assert.equal(margenDeOt({ precio: null, variables: 10 }), null);
  assert.equal(margenDeOt({ precio: 0, variables: 10 }), null);
});

test("por mes — ponderado por el precio, cuenta las OT sin precio y ordena las peores", () => {
  assert.deepEqual(mesesHasta("2026-12-28", 3), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(mesesHasta("2027-01-05", 2), ["2026-12", "2027-01"]);
  const ots = [
    { ot: "A", cliente: "CEVT", mes: "2026-12", precio: 10000, variables: 4000 }, // 56,8 %
    { ot: "B", mes: "2026-12", precio: 30000, variables: 20000 }, // 30,1 %
    { ot: "C", mes: "2026-12", precio: null, variables: 500 },
    { ot: "D", mes: "2026-11", precio: 1000, variables: 100 },
  ];
  const [nov, dic] = margenPorMes(ots, ["2026-11", "2026-12"]);
  assert.equal(nov.valor, 86.8);
  assert.equal(dic.conPrecio, 2);
  assert.equal(dic.sinPrecio, 1);
  // (5680 + 9040) ÷ 40000
  assert.equal(dic.valor, 36.8);
  assert.deepEqual(dic.peores.map((o) => o.ot), ["B", "A"]);
});

test("tarjeta del margen — último mes con dato, meta 53,3 %, cambio contra el mes anterior y las OT más bajas", () => {
  const meses = margenPorMes([
    { ot: "A", cliente: "CEVT", mes: "2026-11", precio: 10000, variables: 4000 },
    { ot: "B", mes: "2026-11", precio: 30000, variables: 20000 },
    { ot: "D", mes: "2026-10", precio: 1000, variables: 100 },
    { ot: "E", mes: "2026-12", precio: null, variables: 1 },
  ], ["2026-10", "2026-11", "2026-12"]);
  const ind = indicadorMargen(meses, METAS_BASE);
  assert.equal(ind.valor, 36.8);
  assert.equal(ind.meta.bien, 53.3);
  assert.equal(ind.color, "mal");
  assert.equal(ind.cambio, -50);
  assert.equal(ind.periodoTexto, "Noviembre 2026");
  assert.match(ind.base, /la mano de obra no/);
  assert.deepEqual(ind.culpables.map((c) => c.texto), ["OT B", "OT A · CEVT"]);
  assert.equal(indicadorMargen([]), null);

  render(<ul><IndicadorTarjeta ind={ind} /></ul>);
  assert.ok(screen.getByRole("img", { name: /Últimos 3 meses/ }));
  assert.ok(screen.getByText(/contra el mes anterior/));
  fireEvent.click(screen.getByRole("button", { name: /Margen de contribución por OT/ }));
  assert.ok(screen.getByText(/OT B/));
});

// 28/12: Tadeo eligió que los materiales sigan al método del Estado de Resultados
test("materiales con el método del Estado de Resultados", async () => {
  const { metodoMargen, materialesDelMargen, textoMetodo, MARGEN_PCT, MARGEN_REAL, MARGEN_NECESIDADES } = await import("../app/lib/margenContribucion.js");
  assert.deepEqual(metodoMargen({ materiales_pct: 40 }), { metodo: MARGEN_PCT, pct: 40, compras: false });
  assert.deepEqual(metodoMargen({}), { metodo: MARGEN_PCT, pct: 30, compras: false });
  assert.equal(metodoMargen({ materiales_pct: 40, materiales_real: true }).metodo, MARGEN_REAL);
  assert.deepEqual(metodoMargen({ materiales_metodo: "compras" }), { metodo: MARGEN_REAL, pct: 30, compras: true });
  assert.equal(metodoMargen({ materiales_metodo: "necesidades" }).metodo, MARGEN_NECESIDADES);

  const pct = metodoMargen({ materiales_pct: 40 });
  assert.deepEqual(materialesDelMargen(pct, { precio: 10000, real: 999 }), { total: 4000, porPct: true });
  assert.deepEqual(materialesDelMargen(metodoMargen({ materiales_real: true }), { precio: 10000, real: 999 }), { total: 999, porPct: false });
  const nec = metodoMargen({ materiales_metodo: "necesidades", materiales_pct: 40 });
  assert.deepEqual(materialesDelMargen(nec, { precio: 10000, real: 999, necesidades: { total: 2500 } }), { total: 2500, porPct: false });
  assert.deepEqual(materialesDelMargen(nec, { precio: 10000, real: 999, necesidades: null }), { total: 4000, porPct: true });

  assert.match(textoMetodo(pct), /40 % del precio/);
  assert.match(textoMetodo(metodoMargen({ materiales_metodo: "compras" })), /no se reparte por OT/);

  const meses = margenPorMes([
    { ot: "A", mes: "2026-12", precio: 10000, variables: 4000, porPct: true },
    { ot: "B", mes: "2026-12", precio: 10000, variables: 3000 },
  ], ["2026-12"]);
  assert.equal(meses[0].porPct, 1);
  const ind = indicadorMargen(meses, METAS_BASE, nec);
  assert.match(ind.base, /necesidades del MRP/);
  assert.match(ind.base, /1 sin necesidades/);
});

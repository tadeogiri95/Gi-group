// K4 (28/12): indicadores de Finanzas en el Inicio (indicadoresFinanzas.js).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { indicadoresFinanzas, mesesFinanzas, MESES_LEIDOS, millones } from "../app/lib/indicadoresFinanzas.js";
import { METAS_BASE, metasDe, metasParaGuardar } from "../app/lib/indicadores.js";

const { default: IndicadorTarjeta } = await import("../app/components/IndicadorTarjeta.jsx");
afterEach(() => cleanup());

const M = 1e6;
const HOY = "2026-12-15";
const meses = mesesFinanzas(HOY); // 2026-04 … 2026-12
const linea = (seccion, origen, grupo, valores) => ({ tipo: "linea", seccion, origen, grupo, nombre: `${origen}_${grupo}`, valores });
// Cada mes cerrado: entregas 200, materiales 80 (variable), administración 60 (fijo) → MC 60 %, fijos 60
// Noviembre: administración sube a 90. Diciembre (a medias): entregas 120.
const ent = [200, 200, 200, 200, 200, 200, 200, 200, 120].map((v) => v * M);
const mat = [80, 80, 80, 80, 80, 80, 80, 80, 48].map((v) => v * M);
const adm = [60, 60, 60, 60, 60, 60, 60, 90, 30].map((v) => v * M);
const RES = { meses, config: {}, filas: [linea("ING", "ING", "ENT", ent), linea("CMV", "CMV", "MAT", mat), linea("ADM", "GO", "ADM", adm)] };

test("meses — se leen 9 hasta el mes en curso; millones cortos", () => {
  assert.equal(meses.length, MESES_LEIDOS);
  assert.equal(meses[0], "2026-04");
  assert.equal(meses[8], "2026-12");
  assert.equal(millones(228.44 * M), "$ 228,4 M");
});

test("sin presupuesto — equilibrio con los 3 meses anteriores, margen, neto y fijos contra el promedio", () => {
  const t = indicadoresFinanzas({ res: RES, hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["equilibrio", "mc", "ebitda", "neto", "fijos"]);
  const [eq, mc, ebitda, neto, fijos] = t;
  // Sin intereses, ganancias ni amortizaciones, el EBITDA es igual al neto
  assert.equal(ebitda.valor, 15);
  assert.deepEqual(ebitda.culpables, []);
  // Equilibrio de sep–nov: fijos promedio 70 ÷ MC (360/600 = 60 %) = 116,7. Proyección dic: 120 ÷ (15/31) = 248
  assert.equal(eq.valor, 212.6);
  assert.equal(eq.color, "bien");
  assert.match(eq.base, /3 meses anteriores/);
  assert.match(eq.periodoTexto, /Diciembre 2026, proyectado con 15 días/);
  assert.equal(eq.culpables[0].detalle, "$ 120 M");
  assert.equal(eq.serie.length, 6);
  // Noviembre: MC 60 %; neto (200 − 80 − 90) ÷ 200 = 15 %
  assert.equal(mc.valor, 60);
  assert.equal(mc.periodoTexto, "Noviembre 2026");
  assert.equal(mc.color, "bien");
  assert.deepEqual(mc.culpables.map((c) => c.texto), ["Materiales"]);
  assert.equal(neto.valor, 15);
  assert.equal(neto.cambio, -15);
  // Fijos: 90 contra el promedio 60 → 150 %, rojo; lo empuja Administración +30
  assert.equal(fijos.valor, 150);
  assert.equal(fijos.meta.menor, true);
  assert.equal(fijos.color, "mal");
  assert.deepEqual(fijos.culpables, [{ texto: "Administración", detalle: "+$ 30 M (+50 %)" }]);
});

test("con presupuesto — equilibrio y fijos contra el presupuesto del mes", () => {
  const renglones = meses.flatMap((mes) => [
    { mes, codigo: "ING_ENT", concepto: "Entregas", monto: 250 * M },
    { mes, codigo: "CMV_MAT", concepto: "Materiales", monto: 100 * M },
    { mes, codigo: "GO_ADM", concepto: "Administración", monto: 75 * M },
  ]);
  const [eq, mc, , , fijos] = indicadoresFinanzas({ res: RES, renglones, hoy: HOY });
  // Equilibrio del presupuesto: 75 ÷ 60 % = 125
  assert.match(eq.base, /\$ 125 M por mes \(del presupuesto\)/);
  assert.match(mc.base, /Presupuesto: 60 %/);
  assert.equal(fijos.valor, 120);
  assert.match(fijos.base, /el presupuesto/);
});

test("sin datos — nada; sin meses cerrados, solo el equilibrio sin referencia", () => {
  assert.deepEqual(indicadoresFinanzas({ res: { meses: [] }, hoy: HOY }), []);
  const soloDic = { meses, config: {}, filas: [linea("ING", "ING", "ENT", [0, 0, 0, 0, 0, 0, 0, 0, 50 * M])] };
  const t = indicadoresFinanzas({ res: soloDic, hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["equilibrio"]);
  assert.equal(t[0].valor, null);
  assert.match(t[0].base, /Sin meses cerrados/);
});

test("metas — el equilibrio admite más de 100 %; se guardan solo las cambiadas", () => {
  assert.equal(METAS_BASE.equilibrio.bien, 110);
  assert.equal(metasDe({ equilibrio: { bien: 130, atencion: 105 } }).equilibrio.bien, 130);
  assert.deepEqual(metasParaGuardar({ ...metasDe(null), neto: { bien: 12, atencion: 6 } }), { neto: { bien: 12, atencion: 6 } });
});

test("tarjeta — se ve el número y al tocar, qué lo empuja y el botón al Estado de Resultados", () => {
  const fijos = indicadoresFinanzas({ res: RES, hoy: HOY }).find((x) => x.id === "fijos");
  const destinos = [];
  render(<ul><IndicadorTarjeta ind={fijos} goto={(d) => destinos.push(d)} /></ul>);
  assert.ok(screen.getByText(/Lejos de la meta/));
  fireEvent.click(screen.getByRole("button", { name: /Gastos fijos contra lo esperado/ }));
  assert.ok(screen.getByText(/Administración/));
  fireEvent.click(screen.getByRole("button", { name: "Ver el detalle" }));
  assert.deepEqual(destinos, ["finanzas:fin-resultados"]);
});

// K5 (28/12): días de caja, cobro, pago, stock y ciclo de caja
test("días — saldos a cada fin de mes contra el mes promedio; primera semana en rojo", async () => {
  const { cortesDe, indicadoresCaja } = await import("../app/lib/indicadoresCaja.js");
  const cortes = cortesDe(meses, HOY);
  assert.deepEqual(cortes.slice(-2), ["2026-11-30", "2026-12-15"]);
  // Hoy: caja 70 M; los clientes deben 100 M; a proveedores 40 M; stock 60 M
  const rubros = { "01.01.01": 70 * M, "01.01.02": 100 * M, "02.01.02": -40 * M, "01.01.04": 60 * M };
  const pat = cortes.map((hasta) => ({ hasta, rubros }));
  const previsto = { semanas: ["2026-12-14", "2026-12-21", "2026-12-28"], saldo: [50 * M, -5 * M, 10 * M] };
  const t = indicadoresCaja({ res: RES, cortes: pat, previsto, hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["caja", "cobro", "pago", "stock", "ciclo"]);
  const [caja, cobro, pago, stock, ciclo] = t;
  // Mes promedio sep–nov: entregas 200, variables 80, gastos (80 + 70) = 150
  assert.equal(caja.valor, 14);
  assert.equal(caja.color, "mal");
  assert.deepEqual(caja.culpables[1], { texto: "Primera semana en rojo", detalle: "la del 21/12 ($ -5 M)" });
  assert.equal(cobro.valor, 15);
  assert.equal(cobro.color, "bien");
  assert.equal(pago.valor, 15);
  assert.equal(pago.color, "mal");
  assert.equal(stock.valor, 23);
  assert.equal(ciclo.valor, 23);
  assert.equal(ciclo.meta.menor, true);
  assert.equal(caja.unidad, "días");
  assert.match(caja.periodoTexto, /Hoy, 15\/12/);
  assert.deepEqual(indicadoresCaja({ res: RES, cortes: [], hoy: HOY }), []);
});

test("días — la tarjeta dice días, no puntos", async () => {
  const { indicadoresCaja } = await import("../app/lib/indicadoresCaja.js");
  const { textoCambio } = await import("../app/lib/indicadores.js");
  assert.equal(textoCambio(-3, METAS_BASE.cobro, "mes", "días").texto, "▼ 3 días contra el mes anterior");
  assert.equal(textoCambio(-3, METAS_BASE.cobro, "mes", "días").mejor, true);
  const rubros = { "01.01.01": 300 * M, "01.01.02": 100 * M, "02.01.02": -40 * M };
  const t = indicadoresCaja({ res: RES, cortes: [{ hasta: "2026-12-15", rubros }], hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["caja", "cobro", "pago", "ciclo"], "sin stock valuado no hay días de stock");
  render(<ul><IndicadorTarjeta ind={t[0]} /></ul>);
  assert.ok(screen.getByText(/60 días/));
});

test("EBITDA — antes del neto: neto + ganancias + financieros + amortizaciones", () => {
  const amo = Array(9).fill(5 * M);
  const fin = Array(9).fill(4 * M);
  const gan = Array(9).fill(10 * M);
  const res = { ...RES, filas: [...RES.filas,
    { ...linea("CMV", "CMV", "CIF", amo), linea: "CMV_CIF_DEP" },
    { ...linea("FIN", "FIN", "INT", fin), linea: "FIN_INT" },
    { ...linea("GAN", "IMP", "GAN", gan), linea: "IMP_GAN" },
  ] };
  const t = indicadoresFinanzas({ res, hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["equilibrio", "mc", "ebitda", "neto", "fijos"]);
  const ebitda = t[2];
  const neto = t[3];
  // Noviembre: 200 − 80 − 5 − 90 − 4 = 21 antes de ganancias; neto 11 (5,5 %); EBITDA 21 + 4 + 5 = 30 (15 %)
  assert.equal(neto.valor, 5.5);
  assert.equal(ebitda.valor, 15);
  assert.equal(ebitda.color, "atencion");
  assert.equal(ebitda.periodoTexto, "Noviembre 2026");
  assert.deepEqual(ebitda.culpables.map((c) => c.texto), ["Amortizaciones", "Intereses y gastos financieros", "Impuesto a las ganancias"]);
  assert.equal(ebitda.culpables[0].detalle, "2,5 % de lo entregado");
  // Con presupuesto: 250 − 100 − 75 − 10 (amortizaciones) = 65 antes de ganancias; EBITDA 75 ÷ 250 = 30 %
  const renglones = meses.flatMap((mes) => [
    { mes, codigo: "ING_ENT", concepto: "Entregas", monto: 250 * M },
    { mes, codigo: "CMV_MAT", concepto: "Materiales", monto: 100 * M },
    { mes, codigo: "CMV_CIF_DEP", concepto: "Amortizaciones", monto: 10 * M },
    { mes, codigo: "GO_ADM", concepto: "Administración", monto: 75 * M },
  ]);
  const conP = indicadoresFinanzas({ res, renglones, hoy: HOY }).find((x) => x.id === "ebitda");
  assert.match(conP.base, /Presupuesto: 30 %/);
});

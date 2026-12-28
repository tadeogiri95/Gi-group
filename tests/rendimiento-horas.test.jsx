// K3 (28/12): P3, horas reales contra presupuestadas de las OT cerradas.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";
import { rendimientoPorMes } from "../app/lib/rendimientoHoras.js";
import { METAS_BASE, indicadorHoras, metasDe } from "../app/lib/indicadores.js";

const { default: IndicadorTarjeta } = await import("../app/components/IndicadorTarjeta.jsx");
afterEach(() => cleanup());

const lado = (valor) => ({ valor });
const horas = (p, r, filas = []) => ({ total: { presupuestadas: lado(p), reales: lado(r) }, filas: filas.map(([etapa, nombre, fp, fr]) => ({ etapa, nombre, presupuestadas: lado(fp), reales: lado(fr) })) });
const OTS = [
  { ot: "A", cliente: "CEVT", mes: "2026-11", horas: horas(100, 130, [["corte", "Corte", 40, 45], ["armado", "Armado", 60, 85]]) },
  { ot: "B", mes: "2026-11", horas: horas(50, 45, [["corte", "Corte", 20, 15], ["armado", "Armado", 30, 30]]) },
  { ot: "C", mes: "2026-11", horas: horas(null, 10) },
  { ot: "D", mes: "2026-11", horas: null },
  { ot: "E", mes: "2026-10", horas: horas(10, 10) },
];

test("rendimiento por mes — suma de reales ÷ presupuestadas, etapas y OT con más horas de más", () => {
  const [oct, nov, dic] = rendimientoPorMes(OTS, ["2026-10", "2026-11", "2026-12"]);
  assert.equal(oct.valor, 100);
  assert.equal(nov.valor, 117, "175 ÷ 150");
  assert.equal(nov.conHoras, 2);
  assert.equal(nov.sinHoras, 2);
  assert.deepEqual(nov.etapas.map((x) => [x.etapa, x.demas, x.pct]), [["armado", 25, 128], ["corte", 0, 100]]);
  assert.deepEqual(nov.peores, [{ ot: "A", cliente: "CEVT", demas: 30, pct: 130 }], "la que tardó menos no es culpable");
  assert.equal(dic.valor, null);
});

test("tarjeta de horas — más es peor: meta hasta 110 %, color, etapa que más se pasó y culpables", () => {
  const ind = indicadorHoras(rendimientoPorMes(OTS, ["2026-10", "2026-11", "2026-12"]), METAS_BASE);
  assert.equal(ind.valor, 117);
  assert.equal(ind.color, "atencion");
  assert.equal(ind.cambio, 17);
  assert.match(ind.base, /La etapa que más se pasó: Armado, 25 h de más \(128 %\)/);
  assert.match(ind.base, /2 sin horas/);
  assert.deepEqual(ind.culpables, [{ texto: "OT A · CEVT", detalle: "30 h de más (130 %)" }]);
  assert.equal(indicadorHoras([]), null);
  // Metas: con "más es peor", el amarillo tiene que ser mayor o igual que el verde
  assert.deepEqual(metasDe({ horas: { bien: 115, atencion: 105 } }).horas, METAS_BASE.horas);
  assert.equal(metasDe({ horas: { bien: 105, atencion: 120 } }).horas.bien, 105);

  render(<ul><IndicadorTarjeta ind={ind} /></ul>);
  assert.ok(screen.getByText(/Meta hasta 110 %/));
  assert.ok(screen.getByText(/▲ 17 puntos contra el mes anterior/));
  assert.ok(screen.getByText("Cerca de la meta"));
});

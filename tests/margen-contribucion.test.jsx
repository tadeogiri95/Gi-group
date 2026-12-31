// P1, margen de contribución por OT. 31/12 (Tadeo: "todos los indicadores
// deben ser coherentes y consistentes entre sí"): es el mismo margen del mes
// de Finanzas, abierto por OT.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { margenPorOtDelEstado, mesesHasta, textoMetodo } from "../app/lib/margenContribucion.js";
import { estadoResultados } from "../app/lib/finanzasResultados.js";
import { equilibrio, partidasReales } from "../app/lib/finanzasEquilibrio.js";
import { METAS_BASE, indicadorMargen } from "../app/lib/indicadores.js";
import { indicadoresFinanzas } from "../app/lib/indicadoresFinanzas.js";

const { default: IndicadorTarjeta } = await import("../app/components/IndicadorTarjeta.jsx");
afterEach(() => cleanup());

const CUENTAS = [
  { codigo: "ENT", nombre: "Entregas", rubro: "RESULTADO", linea_eerr: "ING_ENT" },
  { codigo: "MAT", nombre: "Materias Primas", rubro: "ACTIVO CORRIENTE", linea_eerr: "CMV_MAT" },
  { codigo: "TER", nombre: "Trabajos de terceros", rubro: "RESULTADO", linea_eerr: "CMV_TER" },
  { codigo: "CIF", nombre: "Costos indirectos", rubro: "RESULTADO", linea_eerr: "CMV_CIF" },
  { codigo: "SUE", nombre: "Sueldos de planta", rubro: "RESULTADO", linea_eerr: "CMV_MOD_SUE" },
  { codigo: "DEB", nombre: "Impuesto débitos y créditos", rubro: "RESULTADO", linea_eerr: "IMP_DEB" },
  { codigo: "CLI", nombre: "Deudores por ventas", rubro: "ACTIVO CORRIENTE" },
  { codigo: "BCO", nombre: "Banco", rubro: "ACTIVO CORRIENTE" },
];
let id = 0;
const op = (fecha, debe, haber, neto, extra = {}) => ({ id: ++id, fecha, cuenta_debe: debe, cuenta_haber: haber, neto, total: neto, total_ars: neto, ...extra });
const PROYECTOS = [
  { id: 1, ot: "M-1", cliente: "CEVT" },
  { id: 2, ot: "M-2", cliente: "Gómez" },
  { id: 3, ot: "A-3", cliente: "Pérez" },
  { id: 4, ot: "M-4" },
];
const OPS = [
  // Noviembre: M-1 por 1.000.000 y M-2 por 3.000.000 (con la entrega de Gypi)
  op("2026-11-05", "CLI", "ENT", 1000000, { proyecto_id: 1, origen: "entrega_ot" }),
  op("2026-11-20", "CLI", "ENT", 3000000, { proyecto_id: 2, origen: "entrega_ot" }),
  // Terceros sin OT y uno cargado a M-2; costos de fábrica sin OT; impuesto
  op("2026-11-10", "TER", "BCO", 300000),
  op("2026-11-11", "TER", "BCO", 100000, { proyecto_id: 2 }),
  op("2026-11-12", "CIF", "BCO", 200000),
  op("2026-11-13", "DEB", "BCO", 40000),
  // La mano de obra es fija: no entra
  op("2026-11-30", "SUE", "BCO", 900000),
  // Las compras de materiales no cuentan con el %: va el % de lo entregado
  op("2026-11-15", "MAT", "BCO", 777777),
  // Diciembre (en curso): M-4 por 500.000
  op("2026-12-03", "CLI", "ENT", 500000, { proyecto_id: 4, origen: "entrega_ot" }),
];
// A-3 entregada en noviembre sin precio: valor estimado
const ESTIMADAS = [{ proyecto_id: 3, ot: "A-3", fecha: "2026-11-25", valor: 1000000 }];
// Como Gi Group: los costos de fábrica marcados variables
const MARCAS = { CMV_CIF: "V" };
const estado = (extra = {}) => estadoResultados({ ops: OPS, cuentas: CUENTAS, proyectos: PROYECTOS, desde: "2026-11", hasta: "2026-12", materialesPct: 40, entregasEstimadas: ESTIMADAS, ...extra });

test("mesesHasta y el texto del método", () => {
  assert.deepEqual(mesesHasta("2026-12-28", 3), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(mesesHasta("2027-01-05", 2), ["2026-12", "2027-01"]);
  assert.match(textoMetodo({ metodo: "pct", pct: 40 }), /40 % de lo entregado/);
  assert.match(textoMetodo({ metodo: "necesidades", pct: 40 }), /necesidades del MRP/);
  assert.match(textoMetodo({ metodo: "compras", pct: 30 }), /promedio de compras/);
});

test("el estado abre por OT: entregas, materiales con el método y lo cargado a cada una", () => {
  const r = estado();
  const m2 = r.por_ot.find((o) => o.ot === "M-2");
  assert.deepEqual(m2.entregas, [3000000, 0]);
  assert.deepEqual(m2.materiales, [1200000, 0]);
  assert.equal(m2.cliente, "Gómez");
  assert.deepEqual(m2.costos, [{ rubro: "CMV_TER", niif: "CMV", valores: [100000, 0] }]);
  assert.equal(r.por_ot.find((o) => o.ot === "A-3").estimada, true);
});

test("31/12 — la suma de las OT da exactamente el margen del mes de Finanzas", () => {
  const r = estado();
  const meses = margenPorOtDelEstado(r, { marcas: MARCAS, hoy: "2026-12-31" });
  const global = equilibrio(partidasReales(r), r.meses.length, MARCAS).meses;
  const [nov, dic] = meses;
  // Entregas 5.000.000; variables = 40 % de materiales (2.000.000) + terceros 400.000 + fábrica 200.000 + impuesto 40.000
  assert.equal(global[0].mc_pct, 47.2);
  assert.equal(nov.valor, global[0].mc_pct);
  assert.equal(nov.ots, 2);
  assert.equal(nov.estimadas, 1);
  assert.equal(nov.venta, 5000000);
  // Lo de ninguna OT (terceros 300.000 + fábrica 200.000 + impuesto 40.000) ÷ lo entregado
  assert.equal(nov.otrosPct, 10.8);
  // M-2: 3.000.000 − 1.200.000 − 100.000 − 10,8 % = 45,9 %; M-1 y A-3: 49,2 %
  assert.deepEqual(nov.peores.map((o) => [o.ot, o.pct, o.estimada]), [["M-2", 45.9, false], ["M-1", 49.2, false], ["A-3", 49.2, true]]);
  // Diciembre todavía no terminó: no cuenta, como en Finanzas
  assert.equal(dic.cerrado, false);
  assert.equal(dic.valor, null);

  // Con la tarjeta de Finanzas: el mismo número y el mismo mes
  const fin = indicadoresFinanzas({ res: { ...r, config: { comportamiento: MARCAS } }, hoy: "2026-12-31" }).find((t) => t.id === "mc");
  const ind = indicadorMargen(meses, METAS_BASE, { metodo: r.materiales_metodo, pct: 40 });
  assert.equal(ind.valor, fin.valor);
  assert.equal(ind.periodoTexto, "Noviembre 2026");
  assert.equal(ind.meta.bien, METAS_BASE.mc.bien);
});

test("también coincide con el costo de fábrica fijo (de entrada) y con el promedio de compras", () => {
  const marcas = {};
  const r = estado();
  assert.equal(margenPorOtDelEstado(r, { marcas, hoy: "2026-12-31" })[0].valor, equilibrio(partidasReales(r), 2, marcas).meses[0].mc_pct);
  const c = estado({ materialesMetodo: "compras" });
  const [nov] = margenPorOtDelEstado(c, { hoy: "2026-12-31" });
  assert.equal(nov.valor, equilibrio(partidasReales(c), 2, {}).meses[0].mc_pct);
});

test("tarjeta — mismo margen que Finanzas, las OT con menor margen y los artículos sin precio", () => {
  const r = { ...estado(), materiales_sin_precio: [{ sku: "X", ots: ["M-2"] }, { sku: "Y", ots: ["M-9"] }] };
  const meses = margenPorOtDelEstado(r, { marcas: MARCAS, hoy: "2026-12-31" });
  assert.equal(meses[0].sinPrecioArt, 1);
  const ind = indicadorMargen(meses, METAS_BASE, { metodo: "pct", pct: 40 });
  assert.equal(ind.color, "atencion");
  assert.match(ind.base, /mismo margen del mes de Finanzas/);
  assert.match(ind.base, /3 OT entregadas \(1 con valor estimado\)/);
  assert.match(ind.base, /10,8 % de lo entregado/);
  assert.match(ind.base, /La mano de obra no/);
  assert.match(ind.base, /1 artículo de estas OT no tiene precio y cuenta \$ 0/);
  assert.equal(ind.tituloCulpables, "Las OT con menor margen (las que lo bajan)");
  assert.deepEqual(ind.culpables.map((c) => c.texto), ["OT M-2 · Gómez", "OT M-1 · CEVT", "OT A-3 · Pérez"]);
  assert.match(ind.culpables[2].detalle, /valor estimado/);
  assert.equal(indicadorMargen([]), null);

  render(<ul><IndicadorTarjeta ind={ind} /></ul>);
  fireEvent.click(screen.getByRole("button", { name: /Margen de contribución por OT/ }));
  assert.ok(screen.getByText(/Las OT con menor margen/));
  assert.ok(screen.getByText(/OT M-2/));
});

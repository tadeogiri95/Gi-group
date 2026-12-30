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
  // 29/12: el cobro sale de las cuentas corrientes por OT: A tiene 3 OT
  // entregadas de 200 M (sep, oct, nov) y pagó 500 M → debe 100 M; B pagó una
  // seña de 30 M de una OT sin entregar (no resta)
  const clientes = [
    { nombre: "A", ots: ["2026-09-10", "2026-10-10", "2026-11-10"].map((fecha) => ({ fecha, valor: 200 * M, entregada: true, lleva_iva: false })), cobros: [{ fecha: "2026-11-20", importe: 500 * M }] },
    { nombre: "B", ots: [{ fecha: "2026-12-01", valor: 90 * M, entregada: false }], cobros: [{ fecha: "2026-12-02", importe: 30 * M }] },
  ];
  // 29/12: el stock es el inventario valorizado de Materiales (60 M), no el del libro
  const inventario = cortes.map((fecha) => ({ fecha, total: 60 * M, sin_precio: 2, negativos: 0 }));
  // 29/12: el pago, con la deuda de cada proveedor (40 M) contra lo comprado (80 M por mes);
  // 25 M a favor nuestro y 3 pagos sin proveedor van aparte
  const proveedores = { debemos: 40 * M, a_favor: 25 * M, favor: [{ nombre: "EXA", saldo: 20 * M }], sin_proveedor: { cantidad: 3, total: 9 * M } };
  const compras = { "2026-09": 80 * M, "2026-10": 80 * M, "2026-11": 80 * M };
  // 29/12: la caja es solo caja y bancos (70 M); el rubro tiene además 30 M de títulos
  const disponible = { total: 70 * M, cajas: 20 * M, bancos: 50 * M };
  const cortesPat = pat.map((c) => ({ ...c, rubros: { ...c.rubros, "01.01.01": 100 * M, "01.01.04": 999 * M, "02.01.02": 999 * M }, proveedores, disponible }));
  const t = indicadoresCaja({ res: RES, cortes: cortesPat, compras, clientes, inventario, previsto, hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["caja", "cobro", "pago", "stock", "ciclo"]);
  const [caja, cobro, pago, stock, ciclo] = t;
  // Mes promedio sep–nov: entregas 200, variables 80, gastos (80 + 70) = 150
  assert.equal(caja.valor, 14);
  assert.equal(caja.color, "mal");
  assert.deepEqual(caja.culpables, [
    { texto: "En cajas", detalle: "$ 20 M" }, { texto: "En bancos", detalle: "$ 50 M" },
    { texto: "Inversiones y cheques (no cuentan)", detalle: "$ 30 M" },
    { texto: "Primera semana en rojo", detalle: "la del 21/12 ($ -5 M)" },
  ]);
  assert.match(caja.base, /^Solo la plata en caja y bancos/);
  assert.equal(cobro.valor, 15);
  assert.equal(cobro.color, "bien");
  assert.deepEqual(cobro.culpables[0], { texto: "Los clientes deben de lo entregado", detalle: "$ 100 M" });
  assert.match(cobro.culpables.at(-1).texto, /Adelantaron/);
  assert.match(cobro.base, /\$ 200 M entregados por mes/);
  // El saldo del libro ya no cuenta: sin las cuentas por OT no hay días de cobro
  assert.ok(!indicadoresCaja({ res: RES, cortes: pat, hoy: HOY }).some((x) => x.id === "cobro"));
  assert.equal(pago.valor, 15);
  assert.equal(pago.color, "mal");
  assert.deepEqual(pago.culpables.map((x) => x.texto), ["Se les debe a proveedores", "A favor nuestro (adelantos o acopio), no resta", "EXA (a favor)", "Pagos sin proveedor (3): asignalos para que bajen la deuda"]);
  assert.match(pago.base, /\$ 80 M comprados a proveedores por mes/);
  assert.equal(stock.valor, 23);
  assert.deepEqual(stock.culpables, [{ texto: "Stock en Materiales, valorizado", detalle: "$ 60 M" }, { texto: "Artículos sin precio (no suman)", detalle: "2" }]);
  assert.match(stock.base, /\$ 80 M de materiales por mes, como los calcula el Estado de Resultados/);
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
  const t = indicadoresCaja({ res: RES, cortes: [{ hasta: "2026-12-15", rubros, disponible: { total: 300 * M, cajas: 0, bancos: 300 * M } }], hoy: HOY });
  assert.deepEqual(t.map((x) => x.id), ["caja"], "sin stock de Materiales, cuentas por OT ni cuentas de proveedores: solo la caja");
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
  assert.deepEqual(ebitda.culpables.map((c) => c.texto), ["Amortizaciones", "Pérdida financiera (intereses y gastos de banco, menos lo ganado)", "Impuesto a las ganancias"]);
  assert.equal(ebitda.culpables[0].detalle, "$ 5 M (2,5 % de lo entregado)");
  assert.match(ebitda.tituloCulpables, /no se cuenta/);
  // Operativo de noviembre: 200 − 80 − 5 − 90 = 25; + 5 de amortizaciones = 30
  assert.match(ebitda.base, /Resultado operativo del Estado de Resultados \$ 25 M más amortizaciones \$ 5 M = \$ 30 M/);
  assert.match(ebitda.base, /No cuenta el resultado financiero/);
  // Una ganancia financiera también queda afuera: se le resta al neto
  const conGanancia = { ...res, filas: res.filas.map((f) => (f.linea === "FIN_INT" ? { ...f, valores: Array(9).fill(-4 * M) } : f)) };
  const e2 = indicadoresFinanzas({ res: conGanancia, hoy: HOY }).find((x) => x.id === "ebitda");
  // Noviembre: 200 − 80 − 5 − 90 + 4 = 29 antes de ganancias; EBITDA 29 − 4 + 5 = 30 (15 %), igual que con pérdida
  assert.equal(e2.valor, 15);
  assert.match(e2.culpables[1].texto, /^Ganancia financiera/);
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

test("días de pago — la deuda real proveedor por proveedor; lo a favor y los pagos sin proveedor, aparte", async () => {
  const { deudaProveedoresAl, comprasPorMes } = await import("../app/lib/finanzasProveedores.js");
  const prov = new Set(["02.01.02.001.001"]);
  const P = "02.01.02.001.001";
  const ops = [
    { fecha: "2026-10-01", tipo: "COMPRAS", proveedor_id: 1, total_ars: 100, cuenta_debe: "05", cuenta_haber: P },
    { fecha: "2026-10-05", tipo: "PAGO A PROVEEDORES", proveedor_id: 1, total_ars: 30, cuenta_debe: P, cuenta_haber: "01" },
    { fecha: "2026-10-06", tipo: "PAGO A PROVEEDORES", proveedor_id: 2, total_ars: 50, cuenta_debe: P, cuenta_haber: "01" },
    { fecha: "2026-10-07", tipo: "PAGO A PROVEEDORES", total_ars: 40, cuenta_debe: P, cuenta_haber: "01" },
    { fecha: "2026-11-01", tipo: "SALDO INICIAL", proveedor_id: 1, total_ars: 10, cuenta_debe: "03", cuenta_haber: P },
    { fecha: "2026-12-01", tipo: "COMPRAS", proveedor_id: 2, total_ars: 80, cuenta_debe: "05", cuenta_haber: P },
  ];
  const d = deudaProveedoresAl(ops, prov, [{ id: 2, nombre: "EXA" }], "2026-11-30");
  assert.equal(d.debemos, 80, "70 del proveedor 1 más su saldo inicial; el pago sin proveedor no lo baja");
  assert.equal(d.a_favor, 50);
  assert.deepEqual(d.favor, [{ nombre: "EXA", saldo: 50 }]);
  assert.deepEqual(d.sin_proveedor, { cantidad: 1, total: 40 });
  assert.equal(deudaProveedoresAl(ops, prov, [], "").a_favor, 0, "en diciembre EXA facturó y ya no está a favor");
  assert.deepEqual(comprasPorMes(ops, prov), { "2026-10": 100, "2026-12": 80 }, "el saldo inicial no es compra");
});

test("días de caja — solo cajas y bancos de Tesorería; una caja-cuenta corriente en negativo no resta", async () => {
  const { cajaYBancos } = await import("../app/lib/finanzasPatrimonio.js");
  const saldos = new Map([["C1", 100], ["C2", -40], ["B1", 500], ["F1", 900], ["P1", 700]]);
  const tes = [{ cuenta: "C1", tipo: "caja" }, { cuenta: "C2", tipo: "caja" }, { cuenta: "B1", tipo: "banco" }, { cuenta: "F1", tipo: "fci" }, { cuenta: "P1", tipo: "plazo_fijo" }];
  assert.deepEqual(cajaYBancos(saldos, tes, ["C2"]), { total: 600, cajas: 100, bancos: 500 });
  assert.deepEqual(cajaYBancos(saldos, tes), { total: 560, cajas: 60, bancos: 500 }, "una caja común en negativo sí resta");
});

// tests/finanzas-equilibrio.test.jsx — Budget 2027, parte 4 (13/12): el
// tablero "Equilibrio y márgenes" del Estado de Resultados.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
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
  // Tramos como las metas del Budget: 5 % → 3.012, 10 % → 3.360, 15 % → 3.799
  const conMetas = indicadores({ entregas: 4535, variables: 4535 * 0.467, fijos: 1455, ganancias: 0, meses: 12, tramos: [{ rentabilidad: 5, bono: 0.5 }, { rentabilidad: 10, bono: 1 }, { rentabilidad: 15, bono: 1.5 }] });
  assert.deepEqual(conMetas.tramos.map((m) => Math.round(m.entregas)), [3012, 3360, 3799]);
  // Con 21,2 % se alcanza el más alto: 1,5 % de 4.535
  assert.equal(conMetas.bono_tramo, 15);
  assert.equal(Math.round(conMetas.bono_monto * 100) / 100, 68.03);
  assert.equal(Math.round(conMetas.tramos[0].bono_mes * 100) / 100, Math.round((3012.42 / 12) * 0.005 * 100) / 100);
  // Sin entregas o con margen negativo no hay equilibrio
  assert.equal(indicadores({ entregas: 0, variables: 10, fijos: 5, ganancias: 0 }).pe, null);
  const malo = indicadores({ entregas: 100, variables: 120, fijos: 5, ganancias: 0 });
  assert.equal(malo.pe, null);
  assert.equal(malo.tramos[0].entregas, null);
  assert.equal(malo.bono_monto, 0);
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

test("FinanzasResultados — Equilibrio y márgenes con real y presupuesto", async (t) => {
  // Fecha fija: los datos son de diciembre 2026 a febrero 2027 y la pantalla
  // arranca en el mes de hoy (sin esto la prueba se rompió el 01/01/2027).
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-17T15:00:00Z") });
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
  assert.ok(screen.getByRole("table", { name: "Tramos del bono" }));
  const meses = screen.getByRole("table", { name: "Equilibrio mes por mes" });
  assert.equal(meses.querySelectorAll("tbody tr").length, 2);
  const bono = screen.getByRole("table", { name: "Bono mes por mes" });
  assert.equal(bono.querySelectorAll("tbody tr").length, 2);
  assert.match(bono.querySelector("tfoot").textContent, /Total del lapso/);
  // El gráfico muestra real y presupuesto: dos barras por mes
  const grafico = screen.getByRole("img", { name: /reales y presupuestadas/ });
  assert.equal(grafico.querySelectorAll("rect").length, 4);
  assert.ok(screen.getByText("Entregas presupuestadas"));
});

test("Bono mes por mes — cada mes por separado; el del lapso es la suma", async () => {
  const { equilibrio } = await import("../app/lib/finanzasEquilibrio.js");
  const tramos = [{ rentabilidad: 10, bono: 0.5 }, { rentabilidad: 20, bono: 1 }];
  // Enero: 1000 entregas, 400 variables, 300 fijos → 30 % (tramo 20 %, bono 10)
  // Febrero: 500 entregas, 200 variables, 300 fijos → 0 % (sin bono)
  const partidas = [
    { i: 0, niif: "ING", rubro: "ING_ENT", v: 1000 }, { i: 0, niif: "CMV", rubro: "CMV_MAT", v: 400 }, { i: 0, niif: "GO", rubro: "GO_ADM", v: 300 },
    { i: 1, niif: "ING", rubro: "ING_ENT", v: 500 }, { i: 1, niif: "CMV", rubro: "CMV_MAT", v: 200 }, { i: 1, niif: "GO", rubro: "GO_ADM", v: 300 },
  ];
  const r = equilibrio(partidas, 2, {}, tramos);
  assert.equal(r.meses[0].bono_tramo, 20);
  assert.equal(r.meses[0].bono_monto, 10);
  assert.equal(r.meses[0].siguiente, null);
  assert.equal(r.meses[1].bono_tramo, null);
  // Febrero: para 10 % hacía falta 300 ÷ (60 % − 10 %) = 600; faltaron 100
  assert.equal(r.meses[1].siguiente.rentabilidad, 10);
  assert.equal(r.meses[1].siguiente.entregas, 600);
  assert.equal(r.meses[1].siguiente.falta, 100);
  // El lapso (20 % en conjunto) daría 1 % de 1500 = 15; mes por mes da 10
  assert.equal(r.total.rentabilidad, 20);
  assert.equal(r.total.bono_monto, 10);
  assert.equal(r.total.bono_meses, 1);
  assert.deepEqual(r.total.tramos.map((t) => t.meses_alcanzado), [1, 1]);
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

test("validarBonos y tramosBono", async () => {
  const { validarBonos, tramosBono, BONOS_DE_ENTRADA } = await import("../app/lib/finanzasBonos.js");
  assert.deepEqual(validarBonos([{ rentabilidad: "15", bono: "1" }, { rentabilidad: "10", bono: "0,5" }, { rentabilidad: "", bono: "" }]).bonos, [{ rentabilidad: 10, bono: 0.5 }, { rentabilidad: 15, bono: 1 }]);
  assert.match(validarBonos([{ rentabilidad: 10, bono: 1 }, { rentabilidad: 10, bono: 2 }]).error, /dos tramos/);
  assert.match(validarBonos([{ rentabilidad: 0, bono: 1 }]).error, /rentabilidad/);
  assert.match(validarBonos([{ rentabilidad: 10, bono: "x" }]).error, /bono/);
  assert.deepEqual(tramosBono(null), BONOS_DE_ENTRADA);
  assert.deepEqual(tramosBono([{ rentabilidad: 8, bono: 2 }]), [{ rentabilidad: 8, bono: 2 }]);
  const { configResultados } = await import("../app/lib/finanzasResultados.js");
  assert.deepEqual(configResultados({ bonos: [{ rentabilidad: 8, bono: 2 }] }).bonos, [{ rentabilidad: 8, bono: 2 }]);
  assert.equal("bonos" in configResultados({}), false);
});

test("⚙ Tramos del bono — se editan y se guardan", async () => {
  const { default: ConfigBonos } = await import("../app/components/FinanzasBonos.jsx");
  const pedidos = [];
  global.fetch = async (url, opts = {}) => { pedidos.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  let guardado = false;
  render(<ConfigBonos valor={null} onCerrar={() => {}} onGuardado={() => { guardado = true; }} />);
  assert.equal(screen.getByLabelText("Rentabilidad del tramo 1").value, "10");
  assert.equal(screen.getByLabelText("Bono del tramo 1").value, "0,5");
  fireEvent.change(screen.getByLabelText("Bono del tramo 3"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "➕ Agregar tramo" }));
  fireEvent.change(screen.getByLabelText("Rentabilidad del tramo 4"), { target: { value: "25" } });
  fireEvent.change(screen.getByLabelText("Bono del tramo 4"), { target: { value: "2,5" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(guardado);
  assert.deepEqual(pedidos[0].bonos, [{ rentabilidad: 10, bono: 0.5 }, { rentabilidad: 15, bono: 1 }, { rentabilidad: 20, bono: 2 }, { rentabilidad: 25, bono: 2.5 }]);
});

test("presupuesto al día y ritmo del mes", async () => {
  const { avanceDelMes, presupuestoAlDia, ritmoDelMes } = await import("../app/lib/finanzasPresupuesto.js");
  assert.equal(avanceDelMes("2027-01", "2027-02-10"), 1);
  assert.equal(avanceDelMes("2027-03", "2027-02-10"), 0);
  assert.equal(avanceDelMes("2027-02", "2027-02-14"), 0.5, "febrero de 28 días");
  const R = [{ mes: "2027-01", codigo: "ING_ENT", monto: 1000 }, { mes: "2027-02", codigo: "ING_ENT", monto: 1000 }, { mes: "2027-02", codigo: "GO_ADM_SUE", monto: 300 }];
  assert.deepEqual(presupuestoAlDia(R, "2027-02-14").map((r) => r.monto), [1000, 500, 150]);
  assert.deepEqual(presupuestoAlDia(R, "2026-12-14").map((r) => r.monto), [1000, 1000, 300], "los meses que vienen quedan enteros");
  const estado = { meses: ["2027-01", "2027-02"], filas: [{ tipo: "seccion", id: "ING", valores: [900, 600] }] };
  const r = ritmoDelMes(estado, R, "2027-02-14");
  assert.equal(r.esperado, 500);
  assert.equal(r.estado, "rapido");
  assert.equal(r.desvio, 20);
  assert.equal(r.proyeccion, 1200);
  assert.equal(ritmoDelMes({ ...estado, filas: [{ tipo: "seccion", id: "ING", valores: [0, 510] }] }, R, "2027-02-14").estado, "a_ritmo");
  assert.equal(ritmoDelMes({ ...estado, filas: [{ tipo: "seccion", id: "ING", valores: [0, 300] }] }, R, "2027-02-14").estado, "lento");
  assert.equal(ritmoDelMes(estado, R, "2027-05-01"), null, "mes en curso fuera del lapso");
});

test("FinanzasResultados — ritmo del mes en curso", async () => {
  const { default: FinanzasResultados } = await import("../app/components/FinanzasResultados.jsx");
  const { hoyAr } = await import("../app/lib/finanzasOperaciones.js");
  const mes = hoyAr().slice(0, 7);
  const datos = { meses: [mes], filas: [{ tipo: "seccion", id: "ING", nombre: "Ingresos por entregas", valores: [100], total: 100 }, { tipo: "linea", id: "x", seccion: "ING", origen: "ING", grupo: "ENT", nombre: "Entregas Generales", valores: [100], total: 100 }], config: { materiales_pct: 30, ponderador: {} }, clasificado: true, sin_linea: [], hay_entregas: true, para_revisar: 0 };
  global.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith("/api/finanzas/resultados")) return new Response(JSON.stringify(datos), { status: 200 });
    if (u.startsWith("/api/finanzas/presupuesto?desde=")) return new Response(JSON.stringify({ renglones: [{ mes, codigo: "ING_ENT", monto: 1000000 }] }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, sin_link: true }), { status: 200 });
  };
  render(<FinanzasResultados />);
  await screen.findByText("Entregas Generales");
  fireEvent.click(screen.getByRole("button", { name: "Real vs Presupuesto" }));
  const ritmo = await screen.findByRole("region", { name: "Ritmo del mes" });
  assert.match(ritmo.textContent, /Atrasados/);
  assert.match(ritmo.textContent, /Esperado al día/);
  assert.ok(screen.getByLabelText("Presupuesto al día").checked);
});

test("controlPresupuesto — rubros de los dos lados, solo de uno y códigos desconocidos", async () => {
  const { controlPresupuesto } = await import("../app/lib/finanzasControl.js");
  const estado = {
    meses: ["2027-01"],
    filas: [
      { tipo: "linea", seccion: "ING", origen: "ING", grupo: "ENT", total: 1000 },
      { tipo: "linea", seccion: "CMV", origen: "CMV", grupo: "MAT", total: 400 },
      { tipo: "linea", seccion: "ADM", origen: "GO", grupo: "SER", total: 50 },
      { tipo: "resultado", id: "RDO_NETO", total: 550 },
    ],
    sin_linea: [{ codigo: "9", total: 30 }],
  };
  const R = [
    { mes: "2027-01", codigo: "ING_ENT", concepto: "Entregas", monto: 1200 },
    { mes: "2027-01", codigo: "CMV_MAT", concepto: "Materiales", monto: 480 },
    { mes: "2027-01", codigo: "GO_ADM_SUE", concepto: "Sueldos", monto: 100 },
    { mes: "2027-01", codigo: "XX_RARO", concepto: "Algo", monto: 7 },
    { mes: "2027-02", codigo: "GO_SER", concepto: "Fuera", monto: 9 },
  ];
  const c = controlPresupuesto(estado, R);
  const por = Object.fromEntries(c.rubros.map((r) => [r.rubro, r]));
  assert.equal(por.CMV_MAT.estado, "ambos");
  assert.equal(por.GO_SER.estado, "solo_real");
  assert.equal(por.GO_ADM.estado, "solo_ppto");
  assert.equal(por.GO_ADM.nombre, "Administración");
  assert.deepEqual(c.desconocidos, [{ codigo: "XX_RARO", concepto: "Algo", monto: 7 }]);
  assert.equal(c.suma_real, 550);
  assert.equal(c.resultado_real, 550);
  assert.equal(c.suma_ppto, 620);
  assert.deepEqual(c.sin_linea, { cantidad: 1, total: 30 });
});

test("FinanzasControl — muestra rubros y avisos", async () => {
  const { default: FinanzasControl } = await import("../app/components/FinanzasControl.jsx");
  render(<FinanzasControl datos={{ ...ESTADO, filas: ESTADO.filas.map((f) => ({ ...f, total: f.valores.reduce((a, b) => a + b, 0) })), sin_linea: [] }} renglones={[{ mes: "2027-01", codigo: "ING_ENT", monto: 1000 }, { mes: "2027-01", codigo: "GO_SEG", monto: 5 }]} onCerrar={() => {}} />);
  const tabla = screen.getByRole("table", { name: "Control por rubro" });
  assert.match(within(tabla).getByText(/^Seguros/).closest("tr").textContent, /sin movimientos reales/);
  assert.match(within(tabla).getByText(/^Mano de obra directa/).closest("tr").textContent, /sin presupuesto/);
  assert.ok(screen.getByText(/Todas las cuentas con movimientos tienen su renglón/));
});

test("Simulador del mes — base de los meses y cómo da con otras entregas", async () => {
  const { baseSimulacion, simularMes } = await import("../app/lib/finanzasEquilibrio.js");
  const meses = [
    { entregas: 1000, variables: 400, fijos: 300, rai: 300, ganancias: 90 },
    { entregas: 500, variables: 200, fijos: 300, rai: 0, ganancias: 0 },
    { entregas: 100, variables: 40, fijos: 100, rai: -40, ganancias: 0 },
  ];
  const b = baseSimulacion(meses, [0, 1]);
  assert.deepEqual(b, { meses: 2, entregas: 750, variables_pct: 40, fijos: 300, ganancias_pct: 30 });
  assert.equal(baseSimulacion([{ entregas: 0, variables: 0, fijos: 0, rai: 0, ganancias: 0 }]), null);
  const tramos = [{ rentabilidad: 10, bono: 0.5 }, { rentabilidad: 20, bono: 1 }];
  const s = simularMes({ entregas: 1000, variables_pct: 40, fijos: 300, ganancias_pct: 30, tramos });
  assert.equal(s.rai, 300);
  assert.equal(s.ganancias, 90);
  assert.equal(s.neto, 210);
  assert.equal(s.pe, 500);
  assert.equal(s.bono_tramo, 20);
  assert.equal(s.bono_monto, 10);
  // Con pérdida no hay ganancias ni bono; dice cuánto falta para el primer tramo
  const p = simularMes({ entregas: 400, variables_pct: 40, fijos: 300, ganancias_pct: 30, tramos });
  assert.equal(p.ganancias, 0);
  assert.equal(p.bono_tramo, null);
  // 10 % neta con 30 % de ganancias = 14,29 % antes: 300 ÷ (60 % − 14,29 %) = 656,25
  assert.equal(p.siguiente.falta, 256.25);
});

test("Simulador del mes — el mes elegido, con su presupuesto de base", async () => {
  const { default: FinanzasSimulador, mesSiguiente } = await import("../app/components/FinanzasSimulador.jsx");
  const { equilibrio } = await import("../app/lib/finanzasEquilibrio.js");
  assert.equal(mesSiguiente("2026-12"), "2027-01");
  assert.equal(mesSiguiente("2027-03"), "2027-04");
  const pedidos = [];
  global.fetch = async (url) => {
    const u = String(url);
    pedidos.push(u);
    const renglones = u.includes("desde=2027-01")
      ? [{ mes: "2027-01", codigo: "ING_ENT", monto: 2000 }, { mes: "2027-01", codigo: "CMV_MAT", monto: 800 }, { mes: "2027-01", codigo: "GO_ADM_SUE", monto: 600 }]
      : [];
    return new Response(JSON.stringify({ renglones }), { status: 200 });
  };
  const partidas = [
    { i: 0, niif: "ING", rubro: "ING_ENT", v: 1000 }, { i: 0, niif: "CMV", rubro: "CMV_MAT", v: 400 }, { i: 0, niif: "GO", rubro: "GO_ADM", v: 300 },
  ];
  const tramos = [{ rentabilidad: 10, bono: 0.5 }, { rentabilidad: 20, bono: 1 }];
  const real = equilibrio(partidas, 1, {}, tramos);
  render(<FinanzasSimulador real={real} meses={["2026-11"]} enCurso="2026-12" tramos={tramos} />);
  // De entrada, el mes que viene con su presupuesto: 2000 − 800 − 600 = 600
  await screen.findByRole("heading", { name: /enero de 2027/i });
  const tabla = await screen.findByRole("table", { name: "Cómo se arma el mes simulado" });
  await waitFor(() => assert.match(within(tabla).getByText("= Resultado antes de ganancias").closest("tr").lastChild.textContent, /^600$/));
  assert.ok(pedidos.some((u) => u.includes("desde=2027-01&hasta=2027-01")));
  fireEvent.change(screen.getByLabelText("Entregas del mes"), { target: { value: "1000" } });
  assert.match(within(tabla).getByText("= Resultado antes de ganancias").closest("tr").lastChild.textContent, /^-?0$/);
  // Otro mes sin presupuesto: avisa y usa el promedio real (1000 − 400 − 300 = 300)
  fireEvent.change(screen.getByLabelText("Mes a simular"), { target: { value: "2027-05" } });
  await screen.findByText(/No hay presupuesto cargado para mayo de 2027/);
  const t2 = screen.getByRole("table", { name: "Cómo se arma el mes simulado" });
  assert.match(within(t2).getByText("= Resultado antes de ganancias").closest("tr").lastChild.textContent, /^300$/);
});

test("Tramos con la rentabilidad neta (después de ganancias)", async () => {
  const { indicadores } = await import("../app/lib/finanzasEquilibrio.js");
  const tramos = [{ rentabilidad: 10, bono: 0.5 }, { rentabilidad: 20, bono: 1 }, { rentabilidad: 25, bono: 1.5 }];
  // Resultado 300 (30 %), ganancias 90 → neto 210 (21 %): llega al 20, no al 25
  const x = indicadores({ entregas: 1000, variables: 400, fijos: 300, ganancias: 90, tramos });
  assert.equal(x.rentabilidad, 30);
  assert.equal(x.rentabilidad_neta, 21);
  assert.equal(x.bono_tramo, 20);
  assert.equal(x.bono_monto, 10);
  // 20 % neta = 28,57 % antes de ganancias: 300 ÷ (60 % − 28,57 %) = 954,55
  assert.equal(x.tramos[1].entregas, 954.55);
  assert.equal(x.siguiente.rentabilidad, 25);
  // Sin ganancias anotadas, usa la tasa que le pasan (la del lapso)
  const y = indicadores({ entregas: 1000, variables: 400, fijos: 300, ganancias: 0, tramos, tasaGanancias: 0.3 });
  assert.equal(y.tramos[1].entregas, 954.55);
  assert.equal(y.bono_tramo, 25, "sin ganancias en el mes, neta = antes de ganancias (30 %)");
});

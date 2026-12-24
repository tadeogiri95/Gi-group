// tests/planificacion-paneles.test.js — Equivalencia por paneles en la
// planificación (Tadeo, 02/12, como su archivo "Capacidad de producción 2026"):
// cada proceso cuenta los paneles que pasan por él × min por panel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarParametros, parametrosFaltantes, calculoProceso } from "../app/lib/planificacion.js";
import { horasOt, panelesOt, panelesPorOt, leerPiezasPlan } from "../app/lib/cargaPlanta.js";

const ETAPAS = { corte: 1, canteado: 2, mecanizado: 3, armado: 4 };
const BASE = {
  min_placa: 6, min_metro_canto: 1, min_mecanizado: 3, min_armado_gabinete: 60, eficiencia: 80, personas_canteadora: 1,
  min_panel_corte: 1.5, min_panel_canto: 1.2, min_panel_mecanizado: 2, min_panel_armado: 3, etapas: ETAPAS,
};
const PROYECTO = { ot: "M-1", placas: 10, fondos: 0, metros_canto: 100, placas_mecanizadas: 20, total_modulos: 5, descripcion: "COCINA" };

test("parámetros — sin tocar, se calcula como antes y la mezcla viene con la del archivo", () => {
  const p = normalizarParametros({});
  assert.equal(p.modo_calculo, "medidas");
  assert.equal(p.unidad_panel, "min");
  assert.equal(p.perforado_ensamble, true);
  assert.equal(p.paneles_por_placa, 14.9);
  assert.deepEqual([p.pct_paneles_canto, p.pct_paneles_mecanizado, p.pct_paneles_armado], [76, 67, 67]);
  assert.equal(normalizarParametros({ modo_calculo: "otro" }).modo_calculo, "medidas");
  assert.equal(normalizarParametros({ perforado_ensamble: false }).perforado_ensamble, false);
  assert.equal(calculoProceso(p, "corte"), "por placa");
  assert.equal(calculoProceso({ modo_calculo: "paneles" }, "corte"), "por panel (todos)");
});

test("faltantes — con Paneles piden los tiempos por panel y no los de placas", () => {
  const medidas = parametrosFaltantes(normalizarParametros({ eficiencia: 80 }));
  assert.ok(medidas.includes("Tiempo de corte por placa"));
  assert.ok(!medidas.some((t) => t.startsWith("Tiempo por panel")));
  const paneles = parametrosFaltantes(normalizarParametros({ eficiencia: 80, modo_calculo: "paneles", min_panel_corte: 1 }));
  assert.ok(!paneles.includes("Tiempo de corte por placa"));
  assert.ok(paneles.includes("Tiempo por panel de Canto"));
  assert.ok(!paneles.includes("Tiempo por panel de Corte"));
});

test("modo medidas — las horas no cambian", () => {
  const h = horasOt(PROYECTO, normalizarParametros(BASE));
  assert.equal(h.paneles, null);
  assert.equal(h.etapas.corte.gente, 1); // 10 placas × 6 min
  assert.equal(h.etapas.armado.gente, 5); // 5 gabinetes × 60 min
});

test("sin despiece — paneles = placas × paneles por placa y cada proceso su %", () => {
  const params = normalizarParametros({ ...BASE, modo_calculo: "paneles", paneles_por_placa: 10, pct_paneles_canto: 50, pct_paneles_mecanizado: 20, pct_paneles_armado: 40 });
  const pn = panelesOt(PROYECTO, params, null);
  assert.deepEqual(pn, { total: 100, corte: 100, canteado: 50, mecanizado: 20, armado: 40, origen: "estimado" });
  const h = horasOt(PROYECTO, params);
  assert.equal(h.etapas.corte.gente, 2.5); // 100 × 1,5 min
  assert.equal(h.etapas.canteado.gente, 1); // 50 × 1,2
  assert.equal(h.etapas.mecanizado.gente, 40 / 60); // 20 × 2
  assert.equal(h.etapas.armado.gente, 2); // 40 × 3
});

// Despiece: 4 piezas sueltas con corte; 3 con canto en módulo; 2 con CNC (una en módulo); 1 especial (45°, etapa 5)
const PIEZAS = [
  { ot: "M-1", etapas: ["1"], modulo: null },
  { ot: "M-1", etapas: ["1", "2"], modulo: "GB1" },
  { ot: "M-1", etapas: ["1", "2"], modulo: "GB1" },
  { ot: "M-1", etapas: ["1", "2", "3"], modulo: "GB1" },
  { ot: "M-1", etapas: ["1", "3"], modulo: null },
  { ot: "M-1", etapas: ["1", "5"], modulo: null },
  { ot: "M-2", etapas: ["1"], modulo: null },
];

test("con despiece — se cuentan las piezas de cada proceso", () => {
  const paneles = panelesPorOt(PIEZAS, ETAPAS);
  assert.equal(paneles.porOt.get("M-1").total, 6);
  const sinPerforado = normalizarParametros({ ...BASE, modo_calculo: "paneles", perforado_ensamble: false });
  // CNC: la 4.ª y la 5.ª; especial: la 6.ª
  assert.deepEqual(panelesOt(PROYECTO, sinPerforado, paneles), { total: 6, corte: 6, canteado: 3, mecanizado: 3, armado: 3, origen: "despiece" });
  // Con perforado: además las de módulo sin CNC (2.ª y 3.ª)
  const conPerforado = normalizarParametros({ ...BASE, modo_calculo: "paneles" });
  assert.equal(panelesOt(PROYECTO, conPerforado, paneles).mecanizado, 5);
  // Sin módulos en el despiece: el armado va con el %
  assert.equal(panelesOt({ ot: "M-2" }, conPerforado, paneles).armado, 0.67);
  const h = horasOt(PROYECTO, sinPerforado, { paneles });
  assert.equal(h.sinDatos, false);
  assert.equal(h.etapas.corte.gente, 6 * 1.5 / 60);
});

test("con despiece — un proceso que no se escanea por pieza va con el %", () => {
  // Nadie tiene la etapa 2 (canto) ni la 3 (CNC)
  const paneles = panelesPorOt([{ ot: "M-1", etapas: ["1"], modulo: "A" }, { ot: "M-1", etapas: ["1"], modulo: null }], ETAPAS);
  const params = normalizarParametros({ ...BASE, modo_calculo: "paneles", pct_paneles_canto: 50, pct_paneles_mecanizado: 50 });
  const pn = panelesOt(PROYECTO, params, paneles);
  assert.equal(pn.canteado, 1);
  assert.equal(pn.mecanizado, 1);
  assert.equal(pn.armado, 1);
  // Con los lados de canto cargados (209), el canto sale de ahí
  const conLados = panelesPorOt([{ ot: "M-1", etapas: ["1"], lados: 2 }, { ot: "M-1", etapas: ["1"], lados: 0 }, { ot: "M-1", etapas: ["1"], lados: 0 }], ETAPAS);
  assert.equal(panelesOt(PROYECTO, params, conLados).canteado, 1);
});

test("leerPiezasPlan — sin el resumen (260): con Paneles lee todas las piezas; sin la 209, sin lados", async () => {
  const urls = [];
  const leer = async (url) => {
    if (url.startsWith("piezas_plan_resumen")) throw new Error("relation piezas_plan_resumen does not exist");
    urls.push(url); if (url.includes("lados")) throw new Error("column lados does not exist"); return { data: [{ ot: "1" }] };
  };
  assert.deepEqual(await leerPiezasPlan(leer, "empresa_id=eq.E&", { modo_calculo: "paneles" }), [{ ot: "1" }]);
  assert.deepEqual(urls, ["piezas_ot?empresa_id=eq.E&select=ot,modulo,etapas,lados", "piezas_ot?empresa_id=eq.E&select=ot,modulo,etapas"]);
  urls.length = 0;
  await leerPiezasPlan(leer, "", { modo_calculo: "medidas" });
  assert.deepEqual(urls, ["piezas_ot?modulo=not.is.null&select=ot,modulo"]);
  assert.deepEqual(await leerPiezasPlan(async () => { throw new Error("x"); }, "", null), []);
});

test("⚙ Parámetros — elegir Paneles muestra los tiempos por panel y cambia de unidad", async () => {
  await import("./helpers/domSetup.js");
  const { render, screen, fireEvent, cleanup } = await import("@testing-library/react");
  const React = await import("react");
  global.fetch = async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  const { default: ParametrosPlan } = await import("../app/components/planificacion/ParametrosPlan.jsx");
  const cfg = normalizarParametros({ ...BASE, min_panel_armado: 3 });
  render(React.createElement(ParametrosPlan, { empresaId: "E", cfg, divisiones: [], etapas: [], onGuardado: () => {} }));
  assert.ok(screen.getByLabelText(/Tiempo de corte por placa/));
  assert.equal(screen.queryByText("🧩 Tiempos por panel"), null, "con Placas no se ve");
  fireEvent.click(screen.getByRole("button", { name: "Paneles" }));
  assert.ok(screen.getByText("🧩 Tiempos por panel"));
  assert.equal(screen.queryByLabelText(/Tiempo de corte por placa/), null, "con Paneles no se usa");
  const armado = () => document.getElementById("plan-min_panel_armado");
  assert.equal(armado().value, "3");
  fireEvent.click(screen.getByRole("button", { name: "Paneles por hora" }));
  assert.equal(armado().value, "20", "3 min por panel = 20 paneles por hora");
  assert.ok(screen.getByText(/Contar el perforado de ensamble/));
  cleanup();
});

test("cuello de toda la carga — horas de cada proceso ÷ máquinas, con todas las OT (como el archivo)", async () => {
  const { cuelloTodaLaCarga } = await import("../app/lib/cargaPlanta.js");
  const params = normalizarParametros({ eficiencia: 80, maquinas_corte: 1, maquinas_cnc: 2, max_armadores_ot: 4, ots_armado_paralelo: 1 });
  const ot = (corte, canteado, mecanizado, armado) => ({ etapas: {
    corte: { gente: corte, maquina: corte }, canteado: { gente: canteado, maquina: canteado },
    mecanizado: { gente: mecanizado, maquina: mecanizado }, armado: { gente: armado, maquina: armado },
  } });
  // 36 h de reloj por semana y máquina; horas efectivas ÷ 0,8
  const r = cuelloTodaLaCarga({ ots: [ot(16, 8, 40, 48), ot(12.8, 0, 40, 0)], params, horasSemana: 36, personas: 10 });
  const sem = Object.fromEntries(r.procesos.map((p) => [p.id, Math.round(p.semanas * 100) / 100]));
  // Corte 28,8/0,8 = 36 h ÷ 1 = 1 sem; CNC 80/0,8 = 100 h ÷ 2 = 1,39; Armado 60 h ÷ 4 = 0,42
  assert.deepEqual(sem, { corte: 1, canteado: 0.28, mecanizado: 1.39, armado: 0.42 });
  assert.equal(r.cuello.id, "mecanizado");
  // Con una CNC parada, el CNC tarda el doble
  assert.equal(Math.round(cuelloTodaLaCarga({ ots: [ot(0, 0, 28.8, 0)], params, horasSemana: 36, paradas: { mecanizado: 1 } }).cuello.semanas * 100) / 100, 1);
  assert.equal(cuelloTodaLaCarga({ ots: [], params, horasSemana: 36 }).cuello, null);
});

test("período entre fechas — al revés se dan vuelta, vacías van con hoy, máximo 2 años", async () => {
  const { periodoEntreFechas, diasDelPeriodo } = await import("../app/lib/cargaPlanta.js");
  assert.deepEqual(periodoEntreFechas("2026-12-20", "2026-12-01", "2026-12-02"), { tipo: "rango", desde: "2026-12-01", hasta: "2026-12-20" });
  assert.deepEqual(periodoEntreFechas("", "2026-12-10", "2026-12-02"), { tipo: "rango", desde: "2026-12-02", hasta: "2026-12-10" });
  assert.equal(periodoEntreFechas("2026-01-01", "2030-01-01", "2026-01-01").hasta, "2028-01-01");
  assert.equal(diasDelPeriodo("2026-01-01", "2026-06-30").length, 181, "más de 2 meses también");
});

test("tablero de la carga — la carga de la planta es la del cuello, no la de la gente; avisa el desbalanceo", async () => {
  await import("./helpers/domSetup.js");
  const { render, screen, cleanup } = await import("@testing-library/react");
  const React = await import("react");
  const { TableroCarga } = await import("../app/components/planificacion/ResumenPlan.jsx");
  const carga = {
    necesarias: 58, disponibles: 100, extra: 0, uso: 0.58,
    maquinas: [
      { id: "corte", nombre: "Seccionadora", cantidad: 1, paradas: 0, necesarias: 45, disponibles: 40, extra: 5, uso: 1.125 },
      { id: "mecanizado", nombre: "CNC", cantidad: 2, paradas: 0, necesarias: 30, disponibles: 80, extra: 0, uso: 0.375 },
    ],
    armado: { activo: true, nombre: "Armado", personas: 4, necesarias: 20, disponibles: 160, extra: 0, uso: 0.125 },
  };
  render(React.createElement(TableroCarga, { carga }));
  assert.match(screen.getByLabelText("Carga de la línea").textContent, /113 %/);
  assert.match(screen.getByLabelText("Cuello de botella").textContent, /SeccionadoraFaltan 5 h en el período/);
  assert.match(screen.getByLabelText("Gente ocupada").textContent, /58 %.*42 h ociosas.*Línea desbalanceada: sobra gente y falta Seccionadora/);
  cleanup();
});

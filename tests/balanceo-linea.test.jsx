// tests/balanceo-linea.test.jsx — Producción → ⚖️ Balanceo (Tadeo, 03/12):
// simulador de balanceo de línea (app/lib/balanceoLinea.js).
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  simularBalanceo, sugerencia, cambiarEtapa, limpiarEscenario, conTotal, escenarioActual, jornadaPlanta,
} from "../app/lib/balanceoLinea.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { opcionesBoton } from "../app/lib/menuGestion.js";

// 1000 paneles: todos se cortan, 760 llevan canto, 670 mecanizado, 670 a armado
const ESC = {
  horasDia: 9, diasSemana: 5, eficiencia: 80, factorCanteadora: 0.5, total: 1000,
  mezcla: { corte: 1, canteado: 0.76, mecanizado: 0.67, armado: 0.67 },
  etapas: [
    { id: "corte", nombre: "Corte", activo: true, paneles: 1000, minPanel: 1.5, puestos: 1, personasPorPuesto: 1 },
    { id: "canteado", nombre: "Canteado", activo: true, paneles: 760, minPanel: 1.2, puestos: 1, personasPorPuesto: 1 },
    { id: "mecanizado", nombre: "Mecanizado", activo: true, paneles: 670, minPanel: 2, puestos: 2, personasPorPuesto: 1 },
    { id: "armado", nombre: "Armado", activo: true, paneles: 670, minPanel: 3, puestos: 4, personasPorPuesto: 1 },
  ],
};
const cerca = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test("simularBalanceo — el cuello es la etapa con más minutos por panel de la carga y marca el ritmo", () => {
  const r = simularBalanceo(ESC);
  // Ciclos (min de reloj por panel de la carga): corte 1,5/0,8 = 1,875; canto 1,2×0,76/0,8 = 1,14;
  // CNC 2×0,67/2/0,8 = 0,8375; armado 3×0,67/4/0,8 = 0,628
  assert.equal(r.cuello.id, "corte");
  cerca(r.etapas.find((e) => e.id === "canteado").ciclo, 1.14);
  cerca(r.ritmoDia, 540 / 1.875);
  cerca(r.diasCarga, 1000 / (540 / 1.875));
  cerca(r.semanasCarga, r.diasCarga / 5);
  assert.equal(r.etapas.find((e) => e.id === "corte").uso, 1);
  assert.equal(r.personas, 8);
  assert.ok(r.balance > 0 && r.balance < 1);
  // Horas que espera Armado = (horas del cuello − las suyas) × sus 4 puestos
  const corte = r.etapas.find((e) => e.id === "corte"), armado = r.etapas.find((e) => e.id === "armado");
  cerca(armado.espera, (corte.horas - armado.horas) * 4);
});

test("simularBalanceo — 2 personas en la canteadora tardan el % de Parámetros; la meta marca qué etapas no llegan", () => {
  const lento = cambiarEtapa(ESC, "canteado", { minPanel: 4 });
  assert.equal(simularBalanceo(lento).cuello.id, "canteado");
  const doble = cambiarEtapa(lento, "canteado", { personasPorPuesto: 2 });
  const r = simularBalanceo(doble);
  cerca(r.etapas.find((e) => e.id === "canteado").minEfectivo, 2);
  assert.equal(r.personas, 9);
  // Meta 400 paneles por día → 540/400 = 1,35 min por panel
  const m = simularBalanceo(ESC, { metaDia: 400 });
  cerca(m.takt, 1.35);
  const corte = m.etapas.find((e) => e.id === "corte");
  assert.equal(corte.llega, false);
  assert.equal(corte.puestosMeta, 2);
  assert.equal(m.etapas.find((e) => e.id === "armado").llega, true);
});

test("sugerencia — un puesto más en el cuello y de dónde sacar a la persona", () => {
  const lento = cambiarEtapa(ESC, "canteado", { minPanel: 4 });
  const s = sugerencia(lento);
  assert.equal(s.etapa, "canteado");
  assert.match(s.texto, /2ª persona/);
  assert.ok(s.ritmoDespues > s.ritmoAntes);
  assert.equal(s.de.id, "armado");
  assert.ok(s.de.ritmo > s.ritmoAntes);
  // Etapas sin trabajo no cuentan; sin trabajo, sin sugerencia
  assert.equal(sugerencia({ ...ESC, total: 0, etapas: ESC.etapas.map((e) => ({ ...e, paneles: 0 })) }), null);
});

test("limpiarEscenario y conTotal — lo recordado en el navegador vuelve limpio", () => {
  const g = limpiarEscenario({ horasDia: 99, eficiencia: "x", etapas: [{ id: "armado", puestos: 6.4, minPanel: -3 }, { id: "canteado", personasPorPuesto: 2 }] }, ESC);
  assert.equal(g.horasDia, 24);
  assert.equal(g.eficiencia, 80);
  assert.equal(g.etapas.find((e) => e.id === "armado").puestos, 6);
  assert.equal(g.etapas.find((e) => e.id === "armado").minPanel, 0);
  assert.equal(g.etapas.find((e) => e.id === "canteado").personasPorPuesto, 2);
  assert.equal(limpiarEscenario(null, ESC), ESC);
  const t = conTotal(ESC, 500);
  assert.equal(t.total, 500);
  assert.equal(t.etapas.find((e) => e.id === "canteado").paneles, 380);
  assert.equal(limpiarEscenario({ ...t, etapas: t.etapas }, ESC).total, 500);
});

test("escenarioActual — paneles de las OT, tiempos de Parámetros o calculados, puestos y jornada", () => {
  const params = normalizarParametros({ min_panel_corte: 1.5, min_metro_canto: 1, maquinas_cnc: 2, personas_canteadora: 2, eficiencia: 85 });
  const proyectos = [{ id: 1, ot: "100", placas: 10, fondos: 0, metros_canto: 50 }];
  const operarios = Array.from({ length: 10 }, (_, i) => ({ id: i, rol: "operativo", diagrama: { lun: { in: "07:00", out: "16:00" }, mar: { in: "07:00", out: "16:00" } } }));
  const e = escenarioActual({ proyectos, params, operarios });
  assert.equal(e.ots, 1);
  cerca(e.total, 149);
  const corte = e.etapas.find((x) => x.id === "corte");
  assert.equal(corte.minPanel, 1.5);
  assert.equal(corte.origenTiempo, "parametros");
  assert.equal(e.etapas.find((x) => x.id === "mecanizado").puestos, 2);
  assert.equal(e.etapas.find((x) => x.id === "canteado").personasPorPuesto, 2);
  assert.equal(e.eficiencia, 85);
  assert.deepEqual(jornadaPlanta(operarios), { horasDia: 9, diasSemana: 2 });
  assert.deepEqual(jornadaPlanta([]), { horasDia: 9, diasSemana: 5 });
});

test("Balanceo — pestaña de Producción solo para gerencia", () => {
  const empresa = { modulos: ["proyectos"] };
  assert.ok(opcionesBoton("proyectos", empresa, { rol: "gerencial" }).some((o) => o.id === "balanceo"));
  assert.ok(!opcionesBoton("proyectos", empresa, { rol: "administrativo" }).some((o) => o.id === "balanceo"));
  const boton = readFileSync(new URL("../app/components/screens/BotonGestionScreen.jsx", import.meta.url), "utf8");
  assert.match(boton, /actual\.id === "balanceo" && <BalanceoLinea empresaId=\{empresaId\} \/>/);
});

test("Balanceo — la pantalla arranca con la carga real y simula sin guardar en la base", async () => {
  const { render, screen, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: BalanceoLinea } = await import("../app/components/BalanceoLinea.jsx");
  const { AuthContext } = await import("../app/context/AuthContext.jsx");
  const pedidos = [];
  // Todo pasa por /api/data: { method, path } en el cuerpo
  global.fetch = async (url, o = {}) => {
    const { method, path: u = String(url) } = JSON.parse(o.body || "{}");
    pedidos.push(`${method || "GET"} ${u}`);
    const data = u.includes("config_sistema") ? [{ valor: { min_panel_corte: 1.5, min_panel_canto: 4, min_panel_mecanizado: 2, min_panel_armado: 3, maquinas_cnc: 2, personas_canteadora: 1, eficiencia: 80 } }]
      : u.startsWith("proyectos?") ? [{ id: 1, ot: "100", estado: "en_proceso", placas: 20, fondos: 0, metros_canto: 80 }]
        : u.startsWith("empleados?") ? Array.from({ length: 8 }, (_, i) => ({ id: i, rol: "operativo", activo: true, diagrama: { lun: { in: "07:00", out: "16:00" } } }))
          : [];
    return Response.json({ data });
  };
  try { localStorage.clear(); } catch { /* */ }
  render(<AuthContext.Provider value={{ divisiones: [], etapas: [] }}><BalanceoLinea empresaId="e1" /></AuthContext.Provider>);
  const resultado = await screen.findByLabelText("Resultado");
  assert.match(resultado.textContent, /Frena Canteado/);
  assert.ok(screen.getByLabelText("Sugerencia").textContent.includes("2ª persona"));
  fireEvent.click(screen.getByRole("button", { name: "Una persona más por máquina en Canteado" }));
  assert.match(screen.getByRole("group", { name: "Personas por máquina en Canteado" }).textContent, /2 personas por máquina/);
  // 11/12: la cuenta de personas de la línea (sin puestos cargados, todos hacen de todo)
  assert.match(screen.getByLabelText("Personas").textContent, /Hay 8 operarios/);
  assert.ok(screen.getByRole("button", { name: /Volver a los números de hoy/ }));
  assert.match(screen.getByLabelText("Hoy contra lo simulado").textContent, /Paneles por día de la línea/);
  assert.ok(pedidos.every((p) => p.startsWith("GET")), "no escribe nada en la base");
  cleanup();
});

test("Balanceo — sin los que están de vacaciones esta semana (12/12)", async () => {
  const { render, screen, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: BalanceoLinea } = await import("../app/components/BalanceoLinea.jsx");
  const { AuthContext } = await import("../app/context/AuthContext.jsx");
  const { hoyArg } = await import("../app/lib/dates.js");
  const { diasHabilesSemana } = await import("../app/lib/balanceoLinea.js");
  const semana = diasHabilesSemana(hoyArg());
  global.fetch = async (url, o = {}) => {
    const { path: u = String(url) } = JSON.parse(o.body || "{}");
    const data = u.includes("config_sistema") ? [{ valor: { min_panel_corte: 1.5, min_panel_canto: 4, min_panel_mecanizado: 2, min_panel_armado: 3, eficiencia: 80 } }]
      : u.startsWith("proyectos?") ? [{ id: 1, ot: "100", estado: "en_proceso", placas: 20, fondos: 0, metros_canto: 80 }]
        : u.startsWith("empleados?") ? Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, nombre: `Op ${i}`, rol: "operativo", activo: true, diagrama: { lun: { in: "07:00", out: "16:00" } } }))
          : u.startsWith("solicitudes?") ? [
            { empleado_id: "e0", tipo: "vacaciones", estado: "aprobado", fecha: semana[0], fecha_hasta: semana[4] },
            { empleado_id: "e1", tipo: "ausencia", estado: "aprobado", fecha: semana[2] },
          ]
            : [];
    return Response.json({ data });
  };
  try { localStorage.clear(); } catch { /* */ }
  render(<AuthContext.Provider value={{ divisiones: [], etapas: [] }}><BalanceoLinea empresaId="e1" /></AuthContext.Provider>);
  await screen.findByLabelText("Resultado");
  assert.match(screen.getByLabelText("Personas").textContent, /Hay 7 operarios/);
  assert.ok(screen.getByText(/No se cuentan: Op 0 \(5 de 5 días\)/));
  assert.ok(screen.getByText(/Faltan algún día pero se cuentan: Op 1 \(1 día\)/));
  fireEvent.click(screen.getByRole("button", { name: "Con todo el personal" }));
  assert.match(screen.getByLabelText("Personas").textContent, /Hay 8 operarios/);
  cleanup();
});

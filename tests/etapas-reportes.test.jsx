// tests/etapas-reportes.test.jsx — Etapas configurables, parte 4 (09/12): el
// Balanceo, el Panel de control, el informe de producción y el lead time usan
// las etapas de Configuración → Etapas (las que tienen "Se planifica"). Sin
// tildes, todo como antes (lo cubren los tests de cada pantalla).
import { test } from "node:test";
import assert from "node:assert/strict";
import { conProcesos, PLAN_VACIO } from "../app/lib/etapasProduccion.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { escenarioActual, simularBalanceo, sugerencia, limpiarEscenario, conTotal, puestoDe } from "../app/lib/balanceoLinea.js";
import { aLaVezPorEtapa, cargaDeSemana, atrasadasPlan } from "../app/lib/panelProduccion.js";
import { calcularInforme } from "../app/lib/informeProduccion.js";
import { leadTimeProcesos, leadTimeDelPeriodo } from "../app/lib/leadTimeHoras.js";
import { avancePorProceso } from "../app/lib/informePdf.js";

const plan = (extra) => ({ ...PLAN_VACIO, planifica: true, ...extra });
// Seccionado (2 máquinas, paneles), Lijado (máquina nueva con 2 personas, paneles con canto), Armado (gente) y Embalaje (gente, por OT)
const ETAPAS = [
  { id: "a", codigo: 1, nombre: "Seccionado", orden: 1, plan: plan({ id_plan: "corte", calculo: "paneles", paneles: "todos", min_unidad: 1, puestos: 2 }) },
  { id: "b", codigo: 5, nombre: "Lijado", orden: 2, plan: plan({ calculo: "paneles", paneles: "con_canto", min_unidad: 2, personas_maquina: 2 }) },
  { id: "c", codigo: 3, nombre: "Armado", orden: 3, plan: plan({ id_plan: "armado", calculo: "paneles", paneles: "modulo", min_unidad: 3, tipo_puesto: "gente", max_por_ot: 3, ot_a_la_vez: 2 }) },
  { id: "d", codigo: 7, nombre: "Embalaje", orden: 4, plan: plan({ calculo: "ot", min_unidad: 60, tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1 }) },
];
const BASE = normalizarParametros({ eficiencia: 100, paneles_por_placa: 10, pct_paneles_canto: 50, pct_paneles_armado: 80 });
const P = conProcesos(BASE, ETAPAS, []);
const OT = { id: 1, ot: "7000", placas: 10, fondos: 0, metros_canto: 60, total_modulos: 4 };
// 10 operarios sin puesto: 4 en las máquinas (2 seccionadoras + el Lijado con 2) y 6 para Armado
const OPERARIOS = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, rol: "operativo", activo: true }));

test("Balanceo — las etapas del escenario son las de la línea configurada", () => {
  const esc = escenarioActual({ proyectos: [OT], params: P, operarios: OPERARIOS });
  assert.deepEqual(esc.etapas.map((e) => e.id), ["corte", "e5", "armado", "e7"]);
  assert.deepEqual(esc.etapas.map((e) => e.nombre), ["Seccionado", "Lijado", "Armado", "Embalaje"]);
  const [corte, lijado, armado, embalaje] = esc.etapas;
  assert.equal(esc.total, 100, "10 placas × 10 paneles");
  assert.equal(corte.paneles, 100);
  assert.equal(lijado.paneles, 50, "los paneles con canto (50 %)");
  assert.equal(armado.paneles, 80);
  assert.equal(corte.minPanel, 1, "el tiempo por panel de la etapa");
  assert.equal(lijado.minPanel, 2);
  assert.equal(corte.puestos, 2);
  assert.equal(lijado.personasPorPuesto, 2, "la máquina nueva lleva 2 personas");
  assert.equal(lijado.dosPersonas, false, "no es la canteadora de siempre: no se cambia a 1 persona");
  assert.equal(armado.tipo, "gente");
  assert.equal(armado.puestos, 6, "2 OT a la vez × hasta 3 personas");
  assert.equal(embalaje.origenTiempo, "calculado", "por OT: los minutos por panel salen de la carga");
  assert.equal(embalaje.minPanel, 0.6, "60 min ÷ 100 paneles");
  assert.deepEqual(puestoDe(lijado), { uno: "máquina", varios: "máquinas" });
  assert.deepEqual(puestoDe(armado), { uno: "persona", varios: "personas" });
  assert.deepEqual(puestoDe({ id: "corte" }), { uno: "seccionadora", varios: "seccionadoras" }, "escenario viejo sin legacy");
});

test("Balanceo — simular, sugerir y recordar con etapas nuevas", () => {
  const esc = escenarioActual({ proyectos: [OT], params: P, operarios: OPERARIOS });
  const r = simularBalanceo(esc);
  // Ciclos: Seccionado 1×1/2 = 0,5; Lijado 2×0,5 = 1; Armado 3×0,8/6 = 0,4; Embalaje 0,6×1/2 = 0,3
  assert.equal(r.cuello.id, "e5");
  assert.equal(r.etapas.find((e) => e.id === "e5").personas, 2, "1 máquina × 2 personas");
  const s = sugerencia(esc);
  assert.equal(s.etapa, "e5");
  assert.equal(s.texto, "una máquina más");
  assert.ok(s.ritmoDespues > s.ritmoAntes);
  assert.equal(s.de?.id, "e7", "la persona sale de la etapa de gente que más espera (Embalaje)");
  const guardado = { ...esc, etapas: esc.etapas.map((e) => (e.id === "e5" ? { ...e, puestos: 2, personasPorPuesto: 1 } : e)) };
  const limpio = limpiarEscenario(guardado, esc);
  assert.equal(limpio.etapas[1].puestos, 2);
  // 11/12: las personas por máquina se pueden simular en cualquier etapa de máquinas
  assert.equal(limpio.etapas[1].personasPorPuesto, 1, "lo simulado se recuerda");
  assert.equal(limpiarEscenario({ etapas: [{ id: "e5", personasPorPuesto: 40 }] }, esc).etapas[1].personasPorPuesto, 10, "hasta 10 por máquina");
  assert.equal(conTotal(esc, 200).etapas[1].paneles, 100);
});

test("Panel de control — a la vez, carga de la semana y atrasadas por etapa configurada", () => {
  const a = aLaVezPorEtapa(P, 4);
  assert.deepEqual(Object.keys(a), ["corte", "e5", "armado", "e7"]);
  assert.equal(a.corte.personas, 2);
  assert.equal(a.e5.personas, 2);
  assert.match(a.e5.que, /1 máquina con 2 personas cada una/);
  assert.equal(a.armado.personas, 4, "hasta 6, pero hay 4 personas");
  assert.match(a.armado.que, /2 OT a la vez con hasta 3 personas/);
  assert.equal(a.e7.personas, 2);
  const semana = { desde: "2026-12-07", hasta: "2026-12-13" };
  const items = [{ etapa: "e5", fecha: "2026-12-08", horas: 30 }, { etapa: "corte", fecha: "2026-12-08", horas: 5 }];
  const c = cargaDeSemana(items, semana, { gente: 200, maquina: 20, personas: 4 }, P);
  assert.deepEqual(c.porEtapa.map((f) => f.etapa), ["corte", "e5", "armado", "e7"]);
  assert.equal(c.cuello.etapa, "e5", "30 h contra 20 h × 2 personas");
  assert.equal(c.cuello.nombre, "Lijado");
  const vivo = new Map([["7000", { ot: "7000", tarde: true, diasTarde: 2, fin: "2026-12-20", procesos: [{ etapa: "e7", horas: 3, completo: false }] }]]);
  const at = atrasadasPlan(vivo, new Map(), "2026-12-09", P);
  assert.equal(at.masHoras.etapa, "e7");
  assert.equal(at.masHoras.nombre, "Embalaje");
});

test("Informe y lead time — los procesos de la línea, en su orden", () => {
  const periodo = { tipo: "semana", desde: "2026-12-07", hasta: "2026-12-13" };
  const items = [
    { ot: "7000", etapa: "e7", fecha: "2026-12-08", horas: 1 },
    { ot: "7000", etapa: "corte", fecha: "2026-12-08", horas: 1 },
  ];
  const avance = [{ ot: "7000", etapa: 7, estado: "terminada", terminada_at: "2026-12-08T15:00:00Z" }];
  const r = calcularInforme({ periodo, items, etapasCodigo: P.etapas, avance, procesos: P.procesos });
  assert.deepEqual(r.linea.map((q) => q.id), ["corte", "e5", "armado", "e7"]);
  const ot = r.ots.find((o) => o.ot === "7000");
  assert.deepEqual(ot.procesos.map((q) => q.etapa), ["corte", "e7"]);
  assert.equal(ot.procesos[1].nombre, "Embalaje");
  assert.equal(ot.procesos[1].hecho, 100);
  assert.deepEqual(avancePorProceso(r.ots, r.linea).map((p) => p.nombre), ["Seccionado", "Embalaje"]);
  // Un informe guardado antes (sin linea) igual muestra los procesos nuevos
  assert.deepEqual(avancePorProceso(r.ots).map((p) => p.id), ["corte", "e7"]);

  const piezas = [{ ot: "7000", etapa: 1, total: 10, pasaron: 10, primer_paso: "2026-12-07T12:00:00Z", ultimo_paso: "2026-12-07T15:00:00Z" }];
  const manual = [{ ot: "7000", etapa: 7, pct: 100, created_at: "2026-12-08T15:00:00Z" }];
  const lead = leadTimeProcesos({ etapasCodigo: P.etapas, piezas, manual, procesos: P.procesos, ahora: new Date("2026-12-09T12:00:00Z") });
  const o = lead.get("7000");
  assert.deepEqual(o.procesos.map((q) => q.etapa), ["corte", "e7"]);
  assert.equal(o.fin, "2026-12-08T15:00:00Z", "la OT termina con el último proceso de la línea (Embalaje)");
  const del = leadTimeDelPeriodo(lead, periodo, new Map(), P.procesos);
  assert.deepEqual(del.promedios.map((x) => x.nombre), ["Seccionado", "Embalaje", "OT completa"]);
});

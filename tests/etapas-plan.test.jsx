// tests/etapas-plan.test.jsx — Etapas configurables, parte 2 (09/12): con
// etapas que tienen el tilde "Se planifica", las horas de cada OT, el plan, la
// carga y el Gantt salen de esas etapas, en su orden. Sin tildes, todo igual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conProcesos, procesosDe, procesosLegacy, PLAN_VACIO } from "../app/lib/etapasProduccion.js";
import { normalizarParametros, procesosDeEmpresa } from "../app/lib/planificacion.js";
import { horasOt, cargaPeriodo, cuelloTodaLaCarga, personasMaquinas, personalPlanta, usaPaneles } from "../app/lib/cargaPlanta.js";
import { secuenciar, duracion } from "../app/lib/secuencia.js";
import { trabajoDelPeriodo, genteHorasExtra } from "../app/lib/planAutomatico.js";
import { etapasDelPlan, paramsPlanta, itemsConFuera, personalGantt } from "../app/lib/ganttPlan.js";
import { planPorDia } from "../app/lib/planGuardado.js";
import { planProduccionBody } from "../app/lib/schemas.ts";

const plan = (extra) => ({ ...PLAN_VACIO, planifica: true, ...extra });
// Corte (2 seccionadoras), Canteado (1 máquina × 2 personas), Armado (gente) y Embalaje (gente, tiempo por OT)
const ETAPAS = [
  { id: "a", codigo: 1, nombre: "Seccionado", orden: 1, plan: plan({ id_plan: "corte", calculo: "placas", min_unidad: 6, puestos: 2 }) },
  { id: "b", codigo: 2, nombre: "Canteado", orden: 2, plan: plan({ id_plan: "canteado", calculo: "metros_canto", min_unidad: 1, personas_maquina: 2 }) },
  { id: "c", codigo: 3, nombre: "Armado", orden: 3, plan: plan({ id_plan: "armado", calculo: "gabinetes", min_unidad: 30, tipo_puesto: "gente", max_por_ot: 3, ot_a_la_vez: 1 }) },
  { id: "d", codigo: 7, nombre: "Embalaje", orden: 4, plan: plan({ calculo: "ot", min_unidad: 120, tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1 }) },
  { id: "e", codigo: 9, nombre: "Lustre", orden: 5 },
];
const BASE = normalizarParametros({ eficiencia: 100, min_placa: 99, maquinas_corte: 1 });
const P = conProcesos(BASE, ETAPAS, []);
const OT = { id: 1, ot: "7000", placas: 10, fondos: 0, metros_canto: 60, total_modulos: 4 };

test("conProcesos — sin tildes devuelve los mismos parámetros", () => {
  const sin = ETAPAS.map((e) => ({ ...e, plan: null }));
  assert.equal(conProcesos(BASE, sin, []), BASE);
  assert.equal(procesosDe(BASE)[0].legacy, true);
  assert.deepEqual(procesosDe(BASE).map((q) => q.id), ["corte", "canteado", "mecanizado", "armado"]);
});

test("conProcesos — la línea configurada, con sus códigos", () => {
  assert.deepEqual(P.procesos.map((q) => q.id), ["corte", "canteado", "armado", "e7"]);
  assert.deepEqual(P.etapas, { corte: 1, canteado: 2, armado: 3, e7: 7 });
  assert.deepEqual(procesosDeEmpresa(ETAPAS, {}, P).map((q) => q.nombre), ["Seccionado", "Canteado", "Armado", "Embalaje"]);
  assert.deepEqual(etapasDelPlan({}, ETAPAS, []), P.etapas);
});

test("horasOt — unidades × minutos de cada etapa, con la gente de cada máquina", () => {
  const h = horasOt(OT, P);
  assert.deepEqual(Object.keys(h.etapas), ["corte", "canteado", "armado", "e7"]);
  assert.equal(h.etapas.corte.maquina, 1, "10 placas × 6 min = 60 min (no usa min_placa de Parámetros)");
  assert.equal(h.etapas.canteado.maquina, 1);
  assert.equal(h.etapas.canteado.gente, 2, "la canteadora ocupa a 2 personas");
  assert.equal(h.etapas.armado.gente, 2, "4 gabinetes × 30 min");
  assert.equal(h.etapas.e7.gente, 2, "120 min por OT");
  assert.equal(h.total, 7);
  assert.equal(h.completo, 7);
  // Lo terminado no suma
  const avance = [{ ot: "7000", etapa: 7, estado: "terminada" }];
  assert.equal(horasOt(OT, P, { avance }).etapas.e7.gente, 0);
});

test("horasOt — por paneles, cada etapa cuenta los suyos", () => {
  const etapas = [
    { ...ETAPAS[0], plan: plan({ id_plan: "corte", calculo: "paneles", paneles: "todos", min_unidad: 1 }) },
    { ...ETAPAS[1], plan: plan({ id_plan: "canteado", calculo: "paneles", paneles: "con_canto", min_unidad: 1 }) },
  ];
  const p = conProcesos(normalizarParametros({ paneles_por_placa: 10, pct_paneles_canto: 50 }), etapas, []);
  assert.ok(usaPaneles(p));
  const h = horasOt(OT, p);
  assert.equal(h.etapas.corte.maquina * 60, 100, "10 placas × 10 paneles");
  assert.equal(h.etapas.canteado.maquina * 60, 50, "el 50 % lleva canto");
});

test("duracion y secuenciar — máquinas reparten entre puestos; las etapas de gente van después en su orden", () => {
  assert.equal(duracion("corte", 2, P), 1, "2 seccionadoras");
  assert.equal(duracion("canteado", 2, P), 1, "1 máquina × 2 personas");
  assert.equal(duracion("e7", 2, P), 2);
  const t = secuenciar([{ clave: "x", horas: { corte: 2, canteado: 2, armado: 3, e7: 2 } }], { params: P, personal: { armadores: 3, maxPorOt: 3, paralelo: 1 } });
  const tr = t.get("x");
  assert.deepEqual(tr.map((x) => x.etapa), ["corte", "canteado", "armado", "e7"]);
  assert.deepEqual(tr.map((x) => [x.t0, x.t1]), [[0, 1], [1, 2], [2, 3], [3, 4]], "Embalaje: 2 h de gente con 2 personas");
});

test("secuenciar — una etapa de gente entre dos máquinas espera a la anterior y la siguiente la espera", () => {
  const etapas = [
    { codigo: 1, nombre: "Corte", plan: plan({ id_plan: "corte", calculo: "placas", min_unidad: 1 }) },
    { codigo: 5, nombre: "Lijado", plan: plan({ calculo: "ot", min_unidad: 60, tipo_puesto: "gente", max_por_ot: 1 }) },
    { codigo: 6, nombre: "Pintura", plan: plan({ calculo: "ot", min_unidad: 60 }) },
  ];
  const p = conProcesos(BASE, etapas, []);
  const t = secuenciar([{ clave: "x", horas: { corte: 1, e5: 1, e6: 1 } }], { params: p }).get("x");
  assert.deepEqual(t.map((x) => [x.etapa, x.t0, x.t1]), [["corte", 0, 1], ["e5", 1, 2], ["e6", 2, 3]]);
});

test("cargaPeriodo y cuelloTodaLaCarga — máquinas y etapas de gente configuradas", () => {
  const h = horasOt(OT, P);
  const c = cargaPeriodo({ ots: [h], params: P, capacidad: { gente: 40, maquina: 8, personas: 5 } });
  assert.deepEqual(c.maquinas.map((m) => [m.id, m.nombre, m.cantidad]), [["corte", "Seccionado", 2], ["canteado", "Canteado", 1]]);
  assert.deepEqual(c.gentes.map((g) => [g.id, g.personas]), [["armado", 3], ["e7", 2]]);
  assert.equal(c.armado.id, "armado");
  assert.equal(c.necesarias, 7);
  const t = cuelloTodaLaCarga({ ots: [h], params: P, horasSemana: 40, personas: 5 });
  assert.deepEqual(t.procesos.map((x) => x.id), ["corte", "canteado", "armado", "e7"]);
});

test("personal — las máquinas configuradas piden su gente", () => {
  assert.deepEqual(personasMaquinas(P), { corte: 2, canteado: 2 });
  assert.deepEqual(personasMaquinas(BASE), { corte: 1, canteado: 2, mecanizado: 2 }, "las de siempre");
  const ops = [1, 2, 3, 4, 5, 6].map((i) => ({ id: i, rol: "operativo", activo: true, puesto_planta: null }));
  assert.equal(personalPlanta(ops, P).armadores, 2, "6 − 4 en máquinas");
  const g = personalGantt(ops.map((o) => ({ ...o, diagrama: { lun: { in: "08:00", out: "16:00" } } })), [], P);
  assert.equal(g.maxPorOt, 3);
  assert.deepEqual(Object.keys(g.ayudantes), ["corte", "canteado"]);
});

test("procesosLegacy — las 4 de siempre con lo de Parámetros", () => {
  const l = procesosLegacy(normalizarParametros({ maquinas_corte: 2, maquinas_cnc: 3, personas_canteadora: 2, sin_proceso: ["mecanizado"] }));
  assert.deepEqual(l.map((q) => [q.id, q.puestos, q.personas_maquina, q.activo]),
    [["corte", 2, 1, true], ["canteado", 1, 2, true], ["mecanizado", 3, 1, false], ["armado", null, 1, true]]);
});

test("plan — período, horas extra, Gantt y guardado con etapas nuevas", () => {
  const segs = [{ id: 1, ot: "7000", etapa: "e7", fecha: "2026-12-10", gente: 2, maquina: 2 }];
  assert.equal(trabajoDelPeriodo(segs, "2026-12-01", "2026-12-31", 100, P).etapas.e7.gente, 2);
  assert.equal(trabajoDelPeriodo(segs, "2026-12-01", "2026-12-31").etapas.e7.gente, 2, "una etapa que no está en la lista igual se cuenta");
  assert.equal(genteHorasExtra([{ fecha: "2026-12-10", horas: 2 }], segs, 8, P)[0].procesos[0].nombre, "Embalaje");
  assert.deepEqual(itemsConFuera([], ["7001"], "2026-12-09", P).map((i) => i.etapa), ["corte", "canteado", "armado", "e7"]);
  assert.equal(paramsPlanta(P).procesos.length, 4, "no pierde las etapas al normalizar");
  assert.equal(paramsPlanta({}, ETAPAS, []).procesos.length, 4);
  const dias = planPorDia([{ ot: "7000", etapa: "e7", fecha: "2026-12-10", horas: 2 }], null, { e7: "Embalaje" });
  assert.equal(dias[0].ots[0].etapas[0].nombre, "Embalaje");
  const item = (etapa) => ({ tipo: "horizonte", desde: "2026-12-09", hasta: "2026-12-10", estado: "confirmado", horas_necesarias: 1, horas_disponibles: 1, horas_extra: 0, items: [{ ot: "7000", etapa, fecha: "2026-12-10", horas: 1, orden: 0 }] });
  assert.ok(planProduccionBody.safeParse(item("e7")).success);
  assert.ok(planProduccionBody.safeParse(item("armado")).success);
  assert.ok(!planProduccionBody.safeParse(item("pintura")).success);
});

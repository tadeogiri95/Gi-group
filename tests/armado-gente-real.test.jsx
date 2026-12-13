// tests/armado-gente-real.test.jsx — Tadeo, 13/12: el paso ③ de
// Planificación, "Qué frena toda la carga" y el Panel de control cuentan en
// Armado (y en cada etapa de gente) solo a los que de verdad están ahí, igual
// que el Gantt y el Balanceo; antes topeaban con todos los operarios.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { cargaPeriodo, cuelloTodaLaCarga, personasPorEtapaGente, operariosDePlanta } from "../app/lib/cargaPlanta.js";
import { aLaVezPorEtapa, cargaDeSemana } from "../app/lib/panelProduccion.js";
import { personalGantt } from "../app/lib/ganttPlan.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { conProcesos } from "../app/lib/etapasProduccion.js";

const HORARIO = { lun: { in: "08:00", out: "17:00" } };
const op = (id, puesto, extra = {}) => ({ id, rol: "operativo", activo: true, division: "muebles", puesto_planta: puesto, diagrama: HORARIO, ...extra });
const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }];
// 9 operarios: 1 corte, 2 canteadora, 1 CNC y 5 que arman (4 de Armado + 1 sin puesto)
const OPS = [op(1, "corte"), op(2, "canteado"), op(3, "canteado"), op(4, "mecanizado"), op(5, "armado"), op(6, "armado"), op(7, "armado"), op(8, "armado"), op(9, null)];
const P = normalizarParametros({ division_id: "d1", maquinas_corte: 1, personas_canteadora: 2, maquinas_cnc: 1, max_armadores_ot: 4, ots_armado_paralelo: 2 });
const ot = { etapas: { corte: { gente: 0, maquina: 0 }, canteado: { gente: 0, maquina: 0 }, mecanizado: { gente: 0, maquina: 0 }, armado: { gente: 100, maquina: 100 } } };

test("personasPorEtapaGente: Armado con los 5 armadores, no con los 9 operarios", () => {
  assert.deepEqual(personasPorEtapaGente(OPS, P), { armado: 5 });
  assert.equal(personasPorEtapaGente([], P), null);
  // El mismo número que usa el Gantt
  assert.equal(personalGantt(OPS, DIVS, P).armadores, 5);
});

test("Paso ③: Armado puede 5 personas (tope 4 × 2 = 8, pero hay 5)", () => {
  const capacidad = { gente: 405, maquina: 45, personas: 9, personasEtapa: personasPorEtapaGente(OPS, P) };
  const c = cargaPeriodo({ ots: [ot], params: P, capacidad });
  assert.equal(c.armado.personas, 5);
  assert.equal(c.armado.disponibles, 45 * 5);
  // Sin las personas por etapa, como antes (todos los operarios)
  const antes = cargaPeriodo({ ots: [ot], params: P, capacidad: { gente: 405, maquina: 45, personas: 9 } });
  assert.equal(antes.armado.personas, 8);
});

test("Qué frena toda la carga: Armado con 5 puestos", () => {
  const r = cuelloTodaLaCarga({ ots: [ot], params: P, horasSemana: 45, personas: personasPorEtapaGente(OPS, P) });
  const armado = r.procesos.find((q) => q.id === "armado");
  assert.equal(armado.puestos, 5);
  assert.equal(r.cuello.id, "armado");
});

test("Panel de control: Armado a la vez con los armadores que hay", () => {
  const personas = personasPorEtapaGente(OPS, P);
  assert.equal(aLaVezPorEtapa(P, personas).armado.personas, 5);
  assert.equal(aLaVezPorEtapa(P, 9).armado.personas, 8, "con un número, como antes");
  const s = { desde: "2026-12-14", hasta: "2026-12-20" };
  const items = [{ etapa: "armado", fecha: "2026-12-14", horas: 45 }];
  const semana = cargaDeSemana(items, s, { gente: 405, maquina: 45, personas: 9, personasEtapa: personas }, P);
  assert.equal(semana.porEtapa.find((f) => f.etapa === "armado").pct, 20, "45 h de 45 × 5");
});

test("Etapa de gente configurada: Instalación con el único instalador, no con todos", () => {
  const etapas = [
    { codigo: 1, nombre: "Corte", activa: true, orden: 1, plan: { planifica: true, calculo: "placas", min_unidad: 6, tipo_puesto: "maquina", puestos: 1, personas_maquina: 1, id_plan: "corte" } },
    { codigo: 4, nombre: "Armado", activa: true, orden: 4, plan: { planifica: true, calculo: "gabinetes", min_unidad: 60, tipo_puesto: "gente", max_por_ot: 4, ot_a_la_vez: 1, id_plan: "armado" } },
    { codigo: 6, nombre: "Instalación", activa: true, orden: 6, plan: { planifica: true, calculo: "gabinetes", min_unidad: 30, tipo_puesto: "gente", max_por_ot: 3, ot_a_la_vez: 2 } },
  ];
  const pc = conProcesos(normalizarParametros({ division_id: "d1" }), etapas, DIVS);
  const ops = operariosDePlanta([op(1, "corte"), op(2, "armado"), op(3, "armado"), op(4, null), op(5, null, { es_instalador: true })], DIVS, DIVS[0], pc);
  const personas = personasPorEtapaGente(ops, pc);
  assert.deepEqual(personas, { armado: 3, e6: 1 });
  const c = cargaPeriodo({ ots: [], params: pc, capacidad: { gente: 45, maquina: 9, personas: 5, personasEtapa: personas } });
  assert.equal(c.gentes.find((g) => g.id === "e6").personas, 1);
});

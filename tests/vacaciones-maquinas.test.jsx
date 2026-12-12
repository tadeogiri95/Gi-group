// tests/vacaciones-maquinas.test.jsx — Vacaciones de los operarios de máquina y
// de las otras etapas de gente en el Gantt y la Planificación (Tadeo, 12/12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { personalGantt } from "../app/lib/ganttPlan.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { secuenciar, calendario } from "../app/lib/secuencia.js";
import { conDiasFuera } from "../app/lib/capacidadReal.js";

const HORARIO = { lun: { in: "08:00", out: "16:00" } };
const op = (id, puesto) => ({ id, rol: "operativo", activo: true, division: "muebles", puesto_planta: puesto, diagrama: HORARIO });
const DIVS = [{ id: 1, nombre: "muebles", label: "Muebles" }];
const cal = calendario("2026-12-14", [0, 8, 8, 8, 8, 8, 0]); // lunes 14
const P = normalizarParametros({ maquinas_corte: 1 });

test("personalGantt — cuenta por etapa a los de máquina que no vienen", () => {
  const sols = [
    { empleado_id: 1, tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-14", fecha_hasta: "2026-12-15" },
    { empleado_id: 3, tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-16" },
  ];
  const ops = conDiasFuera([op(1, "corte"), op(2, "canteado"), op(3, "armado"), op(4, "mecanizado")], sols);
  const g = personalGantt(ops, DIVS, P);
  assert.deepEqual([...g.fueraEtapa.corte], [["2026-12-14", 1], ["2026-12-15", 1]]);
  assert.equal(g.fueraEtapa.armado, undefined, "los armadores van por `ausentes`, como antes");
  assert.deepEqual([...g.ausentes], [["2026-12-16", 1]]);
  assert.equal(g.porPuesto.corte, 1);
  // Sin vacaciones de máquina, nada nuevo
  assert.equal(personalGantt([op(1, "corte")], DIVS, P).fueraEtapa, undefined);
});

test("Gantt — el único de Corte de vacaciones el lunes: Corte arranca el martes", () => {
  const ots = [{ clave: "A", horas: { corte: 4, canteado: 0, mecanizado: 0, armado: 0 } }];
  const base = { armadores: 1, maxPorOt: 4, paralelo: 1, ayudantes: {}, porPuesto: { corte: 1 } };
  const sin = secuenciar(ots, { params: P, personal: base, cal }).get("A")[0];
  assert.deepEqual([sin.t0, sin.t1], [0, 4]);
  const con = secuenciar(ots, { params: P, personal: { ...base, fueraEtapa: { corte: new Map([["2026-12-14", 1]]) } }, cal }).get("A")[0];
  assert.deepEqual([con.t0, con.t1], [8, 12], "sin nadie el lunes, la máquina no trabaja");
});

test("Gantt — 2 CNC con 2 operarios y 1 de vacaciones: ese día rinde la mitad", () => {
  const P2 = normalizarParametros({ maquinas_cnc: 2 });
  const ots = [{ clave: "A", horas: { corte: 0, canteado: 0, mecanizado: 24, armado: 0 } }];
  const base = { armadores: 1, maxPorOt: 4, paralelo: 1, ayudantes: {}, porPuesto: { mecanizado: 2 } };
  const sin = secuenciar(ots, { params: P2, personal: base, cal }).get("A")[0];
  assert.equal(sin.t1, 12, "24 h de gente entre 2 CNC = 12 h");
  const con = secuenciar(ots, { params: P2, personal: { ...base, fueraEtapa: { mecanizado: new Map([["2026-12-14", 1]]) } }, cal }).get("A")[0];
  assert.equal(con.t1, 16, "lunes 1 CNC (8 h de gente) y martes 2 CNC (16 h en 8 h)");
});

test("Gantt — una etapa de gente nueva descuenta a los suyos que no vienen", () => {
  const P3 = {
    ...normalizarParametros({}),
    procesos: [
      { id: "armado", nombre: "Armado", tipo_puesto: "gente", max_por_ot: 4, ot_a_la_vez: 1 },
      { id: "lustre", nombre: "Lustre", tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1 },
    ],
    etapas: {},
  };
  const ots = [{ clave: "A", horas: { lustre: 16 } }];
  const base = { armadores: 1, maxPorOt: 2, paralelo: 1, ayudantes: {}, porEtapa: { lustre: 2 } };
  const sin = secuenciar(ots, { params: P3, personal: base, cal }).get("A").find((x) => x.etapa === "lustre");
  assert.equal(sin.t1, 8);
  const con = secuenciar(ots, { params: P3, personal: { ...base, fueraEtapa: { lustre: new Map([["2026-12-14", 1]]) } }, cal }).get("A").find((x) => x.etapa === "lustre");
  assert.equal(con.t1, 12, "el lunes 1 solo (8 h) y el martes los 2 (4 h)");
  // Y personalGantt la arma desde las fichas
  const ops = conDiasFuera([op(1, "armado"), op(2, "lustre"), op(3, "lustre")], [{ empleado_id: 2, tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-14" }]);
  assert.deepEqual([...personalGantt(ops, [], P3).fueraEtapa.lustre], [["2026-12-14", 1]]);
});

// ─── Balanceo: los que faltan esta semana (12/12) ──────────────────────────
import { diasHabilesSemana, sinLosQueFaltan } from "../app/lib/balanceoLinea.js";
import { ausenciasDe } from "../app/lib/capacidadReal.js";

test("diasHabilesSemana — lunes a viernes de la semana de hoy", () => {
  assert.deepEqual(diasHabilesSemana("2026-12-12"), ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"], "sábado 12: su semana");
  assert.deepEqual(diasHabilesSemana("2026-12-14")[0], "2026-12-14");
});

test("sinLosQueFaltan — el que falta 3 o más días no se cuenta; el resto sí, con aviso", () => {
  const ops = [{ ...op(1, "corte"), nombre: "Juan" }, { ...op(2, "armado"), nombre: "Ana" }, { ...op(3, "armado"), nombre: "Luis" }];
  const sols = [
    { empleado_id: 1, tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-14", fecha_hasta: "2026-12-25" },
    { empleado_id: 2, tipo: "ausencia", estado: "aprobado", fecha: "2026-12-15" },
  ];
  const r = sinLosQueFaltan(ops, ausenciasDe(sols, ops), "2026-12-16");
  assert.deepEqual(r.quedan.map((e) => e.id), [2, 3]);
  assert.deepEqual(r.fuera, [{ nombre: "Juan", dias: 5 }]);
  assert.deepEqual(r.parcial, [{ nombre: "Ana", dias: 1 }]);
  assert.equal(sinLosQueFaltan(ops, new Map(), "2026-12-16").quedan.length, 3);
});

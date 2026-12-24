// tests/personal-disponible.test.jsx — Tadeo, 10/12: Gantt, Trello, Planificación
// y Balanceo usan solo la gente que hay: operarios de la división del plan,
// con un puesto de esa línea o sin puesto fijo. Cada máquina se usa solo si
// alcanzan los operarios de su puesto; las etapas de gente sin nadie las hacen
// los sin puesto (nunca gente que no existe).
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { conPersonalDisponible, personalPlanta, personasEtapaGente, operariosDePlanta } from "../app/lib/cargaPlanta.js";
import { paramsPlanta, personalGantt } from "../app/lib/ganttPlan.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { procesosDe } from "../app/lib/etapasProduccion.js";
import { duracion } from "../app/lib/secuencia.js";

const HORARIO = { lun: { in: "08:00", out: "16:00" } };
const op = (id, puesto, division = "muebles") => ({ id, rol: "operativo", activo: true, division, puesto_planta: puesto, diagrama: HORARIO });
const DIVS = [{ id: 1, nombre: "muebles", label: "Muebles" }, { id: 2, nombre: "puertas", label: "Puertas" }];

test("Las 4 de siempre — 2 CNC con 1 operario de CNC se planifica 1 CNC; canteadora de 2 con 1 persona", () => {
  const P = normalizarParametros({ maquinas_corte: 1, maquinas_cnc: 2, personas_canteadora: 2 });
  const ops = [op(1, "corte"), op(2, "canteado"), op(3, "mecanizado"), op(4, "armado"), op(5, null)];
  const out = conPersonalDisponible(P, ops);
  assert.equal(out.maquinas_cnc, 1);
  assert.equal(out.personas_canteadora, 1);
  assert.equal(out.maquinas_corte, 1);
  assert.equal(P.maquinas_cnc, 2, "no toca los parámetros guardados");
  assert.equal(duracion("mecanizado", 10, out), 10, "con 1 CNC tarda el doble que con 2");
  assert.equal(duracion("mecanizado", 10, P), 5);
});

test("Sin puestos cargados o con gente de sobra, todo como antes", () => {
  const P = normalizarParametros({ maquinas_cnc: 2, personas_canteadora: 2 });
  const sinPuestos = [op(1, null), op(2, null), op(3, null)];
  assert.equal(conPersonalDisponible(P, sinPuestos), P);
  const completos = [op(1, "corte"), op(2, "canteado"), op(3, "canteado"), op(4, "mecanizado"), op(5, "mecanizado")];
  assert.equal(conPersonalDisponible(P, completos), P);
  assert.equal(conPersonalDisponible(P, []), P);
});

test("Nadie en el puesto de una máquina: queda 1 máquina con 1 persona (y el aviso de Parámetros)", () => {
  const P = normalizarParametros({ maquinas_cnc: 2, personas_canteadora: 2 });
  const out = conPersonalDisponible(P, [op(1, "corte"), op(2, "armado")]);
  assert.equal(out.maquinas_cnc, 1);
  assert.equal(out.personas_canteadora, 1);
  assert.ok(personalPlanta([op(1, "corte"), op(2, "armado")], P).avisos.length > 0);
});

test("Etapas configuradas — la máquina se limita a los de su puesto", () => {
  const P = {
    ...normalizarParametros({}),
    procesos: [
      { id: "corte", nombre: "Corte", tipo_puesto: "maquina", puestos: 1, personas_maquina: 1 },
      { id: "e5", nombre: "Lustre", tipo_puesto: "maquina", puestos: 3, personas_maquina: 1 },
      { id: "armado", nombre: "Armado", tipo_puesto: "gente", max_por_ot: 4, ot_a_la_vez: 1 },
    ],
    etapas: {},
  };
  const out = conPersonalDisponible(P, [op(1, "corte"), op(2, "e5"), op(3, "armado")]);
  assert.equal(procesosDe(out).find((q) => q.id === "e5").puestos, 1);
  assert.equal(procesosDe(P).find((q) => q.id === "e5").puestos, 3);
});

test("Etapa de gente sin nadie asignado: la hacen los sin puesto, no gente inventada", () => {
  const P = {
    ...normalizarParametros({}),
    procesos: [
      { id: "corte", nombre: "Corte", tipo_puesto: "maquina", puestos: 1, personas_maquina: 1 },
      { id: "armado", nombre: "Armado", tipo_puesto: "gente", max_por_ot: 4, ot_a_la_vez: 1 },
      { id: "e7", nombre: "Embalaje", tipo_puesto: "gente", max_por_ot: 5, ot_a_la_vez: 2 },
    ],
    etapas: {},
  };
  const ops = [op(1, "corte"), op(2, "armado"), op(3, null)];
  const p = personalPlanta(ops, P);
  assert.equal(personasEtapaGente(p, "e7"), 1, "el único sin puesto, no 5 × 2");
  assert.equal(personasEtapaGente(p, "armado"), 2);
  assert.deepEqual(personalGantt(ops, [], P).porEtapa, { e7: 1 });
  assert.deepEqual(personalGantt([...ops, op(4, "e7"), op(5, "e7")], [], P).porEtapa, { e7: 2 }, "con gente en el puesto, esa");
});

test("Otra división y otra línea no cuentan para las máquinas", () => {
  const P = normalizarParametros({ maquinas_cnc: 2 });
  const ops = [op(1, "corte"), op(2, "canteado"), op(3, "canteado"), op(4, "mecanizado"), op(5, "mecanizado", "puertas"), op(6, "otra_linea")];
  assert.deepEqual(operariosDePlanta(ops, DIVS, DIVS[0]).map((e) => e.id), [1, 2, 3, 4]);
  const out = paramsPlanta(P, null, DIVS, ops);
  assert.equal(out.maquinas_cnc, 1, "el de CNC de Puertas no suma");
});

// ─── Vacaciones y ausencias de los armadores en el Gantt (10/12) ───────────
import { secuenciar, calendario } from "../app/lib/secuencia.js";
import { conDiasFuera } from "../app/lib/capacidadReal.js";
import { fuentePersonal } from "./helpers/fuentePersonal.js";

test("Gantt — un armador de vacaciones el lunes hace que Armado tarde más", () => {
  const P = normalizarParametros({ max_armadores_ot: 4, ots_armado_paralelo: 1 });
  const cal = calendario("2026-12-14", [0, 8, 8, 8, 8, 8, 0]); // lunes 14
  const ots = [{ clave: "A", horas: { corte: 0, canteado: 0, mecanizado: 0, armado: 16 } }];
  const base = { armadores: 2, maxPorOt: 4, paralelo: 1, ayudantes: {} };
  const sin = secuenciar(ots, { params: P, personal: base, cal }).get("A")[0];
  assert.equal(sin.t1, 8, "2 armadores: 16 h de gente en 8 h");
  const con = secuenciar(ots, { params: P, personal: { ...base, ausentes: new Map([["2026-12-14", 1]]) }, cal }).get("A")[0];
  assert.equal(con.t1, 12, "el lunes arma 1 solo (8 h) y el martes los 2 (4 h)");
  const todos = secuenciar(ots, { params: P, personal: { ...base, ausentes: new Map([["2026-12-14", 2]]) }, cal }).get("A")[0];
  assert.equal(todos.t0, 8, "sin nadie el lunes, arranca el martes");
  assert.equal(todos.t1, 16);
});

test("personalGantt — cuenta los armadores ausentes por día (no los de máquinas)", () => {
  const sols = [
    { empleado_id: 3, tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-14", fecha_hasta: "2026-12-15" },
    { empleado_id: 1, tipo: "ausencia", estado: "aprobado", fecha: "2026-12-14" },
    { empleado_id: 4, tipo: "vacaciones", estado: "pendiente", fecha: "2026-12-14" },
  ];
  const ops = conDiasFuera([op(1, "corte"), op(2, "canteado"), op(3, "armado"), op(4, null), op(5, "mecanizado")], sols);
  assert.deepEqual(ops[2].dias_fuera, ["2026-12-14", "2026-12-15"]);
  const g = personalGantt(ops, DIVS, normalizarParametros({}));
  assert.deepEqual([...g.ausentes], [["2026-12-14", 1], ["2026-12-15", 1]], "el de Corte no cuenta; la pendiente tampoco");
  assert.equal(personalGantt([op(1, "armado")], DIVS, normalizarParametros({})).ausentes, undefined);
});

// ─── 2° y 3° puesto (10/12, migración 236) ─────────────────────────────────
const op3 = (id, p1, p2 = null, p3 = null) => ({ ...op(id, p1), puesto_planta_2: p2, puesto_planta_3: p3 });

test("2° puesto — 2 CNC y 3 operarios de CNC: el que tiene secundario pasa a él", () => {
  const P = normalizarParametros({ maquinas_cnc: 2, personas_canteadora: 1 });
  const ops = [op3(1, "corte"), op3(2, "canteado"), op3(3, "mecanizado", "armado"), op3(4, "mecanizado"), op3(5, "mecanizado")];
  const p = personalPlanta(ops, P);
  assert.equal(p.porPuesto.mecanizado, 2, "se quedan los 2 que no tienen otro puesto");
  assert.equal(p.porPuesto.armado, 1);
  assert.equal(p.puestoDe.get(ops[2]), "armado");
  assert.deepEqual(p.movidos.map((m) => [m.operario.id, m.de, m.a]), [[3, "mecanizado", "armado"]]);
  assert.equal(personalGantt(ops, [], P).ayudantes.mecanizado, 2, "solo los 2 de la CNC pasan a Armado cuando se libera");
});

test("3° puesto — si en el secundario tampoco hace falta, va al terciario", () => {
  const P = normalizarParametros({ maquinas_cnc: 1, maquinas_corte: 1, personas_canteadora: 2 });
  const ops = [op3(1, "corte"), op3(2, "mecanizado"), op3(3, "mecanizado", "corte", "canteado"), op3(4, "canteado"), op3(5, "armado")];
  const p = personalPlanta(ops, P);
  assert.equal(p.puestoDe.get(ops[2]), "canteado", "Corte ya tiene a su operario; a la canteadora le faltaba 1");
  assert.equal(p.porPuesto.canteado, 2);
  assert.equal(p.porPuesto.corte, 1);
  assert.deepEqual(p.avisos, []);
});

test("Sin otro puesto que lo necesite, se queda en su máquina como antes", () => {
  const P = normalizarParametros({ maquinas_cnc: 1, maquinas_corte: 1, personas_canteadora: 1 });
  const ops = [op3(1, "corte"), op3(2, "canteado"), op3(3, "mecanizado"), op3(4, "mecanizado", "corte")];
  const p = personalPlanta(ops, P);
  assert.equal(p.porPuesto.mecanizado, 2);
  assert.deepEqual(p.movidos, []);
});

test("La máquina que falta se cubre con el que sobra en otra", () => {
  const P = normalizarParametros({ maquinas_cnc: 2, maquinas_corte: 1, personas_canteadora: 1 });
  const ops = [op3(1, "corte"), op3(2, "corte", "mecanizado"), op3(3, "canteado"), op3(4, "mecanizado")];
  const out = conPersonalDisponible(P, ops);
  assert.equal(out.maquinas_cnc, 2, "el segundo de Corte maneja la otra CNC");
});

test("Ficha y API — 2° y 3° puesto con la migración 236", async () => {
  const { readFileSync } = await import("node:fs");
  const ficha = fuentePersonal();
  assert.match(ficha, /puesto_planta_2/);
  assert.match(ficha, /Puesto terciario/);
  const api = readFileSync("app/api/empleados/route.js", "utf8");
  assert.match(api, /"puesto_planta_2", "puesto_planta_3"/);
  assert.match(readFileSync("supabase/migrations/236_puestos_secundarios.sql", "utf8"), /add column if not exists puesto_planta_3/);
});

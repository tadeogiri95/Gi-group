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

// tests/etapa-sin-gente.test.jsx — Tadeo, 13/12: una etapa de personas (por
// ejemplo Embalaje) sin nadie con ese puesto la hacen los sin puesto fijo, con
// aviso; sin ellos, aviso en rojo. Gantt, Planificación y Balanceo dicen lo mismo.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { personalPlanta, operariosDePlanta } from "../app/lib/cargaPlanta.js";
import { personalGantt } from "../app/lib/ganttPlan.js";
import { escenarioActual, cuentaPersonas } from "../app/lib/balanceoLinea.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { conProcesos } from "../app/lib/etapasProduccion.js";

const HORARIO = { lun: { in: "08:00", out: "17:00" } };
const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }];
const op = (id, puesto) => ({ id, nombre: `Op ${id}`, rol: "operativo", activo: true, division: "muebles", puesto_planta: puesto, diagrama: HORARIO });
const ETAPAS = [
  { codigo: 1, nombre: "Corte", activa: true, orden: 1, plan: { planifica: true, calculo: "paneles", min_unidad: 1, tipo_puesto: "maquina", puestos: 1, personas_maquina: 1, id_plan: "corte" } },
  { codigo: 4, nombre: "Armado", activa: true, orden: 4, plan: { planifica: true, calculo: "paneles", paneles: "todos", min_unidad: 2, tipo_puesto: "gente", max_por_ot: 4, ot_a_la_vez: 1, id_plan: "armado" } },
  { codigo: 5, nombre: "Embalaje", activa: true, orden: 5, plan: { planifica: true, calculo: "paneles", paneles: "todos", min_unidad: 1, tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1 } },
];
const P = conProcesos(normalizarParametros({ division_id: "d1", paneles_por_placa: 10 }), ETAPAS, DIVS);
const OT = { id: "p1", ot: "M-1", placas: 10, fondos: 0, metros_canto: 0, division: "muebles" };
const opsDe = (emp) => operariosDePlanta(emp, DIVS, DIVS[0], P);

test("Embalaje sin nadie con el puesto: lo hace el sin puesto, con aviso; Gantt y Balanceo igual", () => {
  const emp = [op(1, "corte"), op(2, "armado"), op(3, null)];
  const p = personalPlanta(opsDe(emp), P);
  assert.deepEqual(p.sinNadie, [{ id: "e5", nombre: "Embalaje", sinPuesto: 1 }]);
  assert.ok(p.avisos.some((a) => /Embalaje: nadie tiene este puesto; la hace el único sin puesto fijo/.test(a)));
  assert.equal(personalGantt(emp, DIVS, P).porEtapa.e5, 1);
  const esc = escenarioActual({ proyectos: [OT], params: P, operarios: opsDe(emp) });
  const emb = esc.etapas.find((e) => e.id === "e5");
  assert.equal(emb.puestos, 1);
  assert.equal(emb.sinGente, false);
  assert.equal(emb.deSinPuesto, 1);
  // 3 personas: corte 1 + armado 2 (el de Armado y el sin puesto); Embalaje no suma otra
  assert.deepEqual(cuentaPersonas(esc), { hay: 3, usa: 3, faltan: 0, sobran: 0 });
});

test("Embalaje sin nadie y sin gente sin puesto: aviso en rojo y el Balanceo en 0", () => {
  const emp = [op(1, "corte"), op(2, "armado")];
  const p = personalPlanta(opsDe(emp), P);
  assert.deepEqual(p.sinNadie, [{ id: "e5", nombre: "Embalaje", sinPuesto: 0 }]);
  assert.ok(p.avisos.some((a) => /Embalaje: no hay nadie que la pueda hacer/.test(a)));
  const esc = escenarioActual({ proyectos: [OT], params: P, operarios: opsDe(emp) });
  const emb = esc.etapas.find((e) => e.id === "e5");
  assert.equal(emb.puestos, 0);
  assert.equal(emb.sinGente, true);
});

test("Con alguien en el puesto, sin aviso", () => {
  const p = personalPlanta(opsDe([op(1, "corte"), op(2, "armado"), op(3, "e5")]), P);
  assert.deepEqual(p.sinNadie, []);
});

test("Planificación y Balanceo muestran el aviso", () => {
  assert.match(readFileSync("app/components/planificacion/CargaPlan.jsx", "utf8"), /sinNadie\.map/);
  assert.match(readFileSync("app/components/BalanceoLinea.jsx", "utf8"), /e\.deSinPuesto > 0/);
});

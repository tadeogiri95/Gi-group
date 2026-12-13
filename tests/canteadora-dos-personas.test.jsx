// tests/canteadora-dos-personas.test.jsx — Tadeo, 13/12: "la pegadora de canto
// puede reducir el tiempo por panel a 50 % si se trabaja con 2 personas; la de
// corte y el CNC no. Es una posibilidad, no un requisito". La 2ª persona va
// solo si la canteadora la necesita.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { operariosDePlanta, conPersonalDisponible, conSegundaPersona, cargaDeHoras, horasOt, personalPlanta } from "../app/lib/cargaPlanta.js";
import { cargaDeItems } from "../app/lib/ganttPlan.js";
import { escenarioActual, simularBalanceo } from "../app/lib/balanceoLinea.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { conProcesos, resumenPlanEtapa, factorDosPersonas } from "../app/lib/etapasProduccion.js";
import { formDePlan, planDelForm } from "../app/lib/etapasForm.js";

const HORARIO = { lun: { in: "08:00", out: "17:00" } };
const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }];
const op = (id, p1, p2 = null) => ({ id, nombre: `Op ${id}`, rol: "operativo", activo: true, division: "muebles", puesto_planta: p1, puesto_planta_2: p2, diagrama: HORARIO });
const etapas = (minCanto, pctCorte = null) => [
  { codigo: 1, nombre: "Corte", activa: true, orden: 1, plan: { planifica: true, calculo: "paneles", paneles: "todos", min_unidad: 1, tipo_puesto: "maquina", puestos: 1, personas_maquina: 1, pct_dos_personas: pctCorte, id_plan: "corte" } },
  { codigo: 2, nombre: "Canto", activa: true, orden: 2, plan: { planifica: true, calculo: "paneles", paneles: "todos", min_unidad: minCanto, tipo_puesto: "maquina", puestos: 1, personas_maquina: 1, pct_dos_personas: 50, id_plan: "canteado" } },
  { codigo: 4, nombre: "Armado", activa: true, orden: 4, plan: { planifica: true, calculo: "paneles", paneles: "todos", min_unidad: 1, tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1, id_plan: "armado" } },
];
const paramsDe = (minCanto, pctCorte) => conProcesos(normalizarParametros({ division_id: "d1", paneles_por_placa: 10 }), etapas(minCanto, pctCorte), DIVS);
const OT = { id: "p1", ot: "M-1", placas: 10, fondos: 0, metros_canto: 0, division: "muebles" }; // 100 paneles
const opsDe = (emp, P) => operariosDePlanta(emp, DIVS, DIVS[0], P);
const canto = (P) => P.procesos.find((q) => q.id === "canteado");
// Corte 1, Canto 1, y 3 armadores (Armado entran 2): el 3° tiene Canto de 2° puesto
const EMP = [op(1, "corte"), op(2, "canteado"), op(3, "armado"), op(4, "armado"), op(5, "armado", "canteado")];

test("Canto es el cuello: suma la 2ª persona (la que sobra en Armado) y tarda la mitad", () => {
  const P = paramsDe(2);
  const ops = opsDe(EMP, P);
  const carga = cargaDeHoras([horasOt(OT, conPersonalDisponible(P, ops, false), {})]);
  assert.equal(Math.round(carga.canteado.maquina * 60), 200, "con 1 persona: 2 min × 100 paneles");
  const D = conPersonalDisponible(P, ops, carga);
  assert.equal(canto(D).personas_maquina, 2);
  const h = horasOt(OT, D, {});
  assert.equal(Math.round(h.etapas.canteado.maquina * 60), 100, "con 2 personas: la mitad de la máquina");
  assert.equal(Math.round(h.etapas.canteado.gente * 60), 200, "y 2 personas ocupadas");
  assert.equal(personalPlanta(ops, D).porPuesto.canteado, 2, "el 5 pasa a Canto");
});

test("Canto no es el cuello: trabaja con 1 (la 2ª persona no adelanta nada)", () => {
  const P = paramsDe(0.5);
  const ops = opsDe(EMP, P);
  const carga = cargaDeHoras([horasOt(OT, conPersonalDisponible(P, ops, false), {})]);
  const D = conPersonalDisponible(P, ops, carga);
  assert.equal(canto(D).personas_maquina, 1);
  assert.equal(Math.round(horasOt(OT, D, {}).etapas.canteado.maquina * 60), 50);
});

test("Sin carga: la 2ª solo si se quedaría sin hacer nada (2 de Canto sin otro puesto)", () => {
  const P = paramsDe(0.5);
  const dos = [op(1, "corte"), op(2, "canteado"), op(6, "canteado"), op(3, "armado")];
  assert.equal(canto(conPersonalDisponible(P, opsDe(dos, P))).personas_maquina, 2);
  assert.equal(canto(conPersonalDisponible(P, opsDe(EMP, P))).personas_maquina, 1, "el 5 arma: no se lo saca");
  assert.equal(canto(conSegundaPersona(P, opsDe([op(1, "corte"), op(2, "canteado"), op(3, "armado")], P), { canteado: { maquina: 99, gente: 99 } })).personas_maquina, 1, "sin nadie más para Canto");
});

test("Corte y CNC (sin 'Con 2 personas tarda'): una 2ª persona no se suma ni acelera", () => {
  const P = paramsDe(0.5);
  const corte = P.procesos.find((q) => q.id === "corte");
  assert.equal(factorDosPersonas({ ...corte, personas_maquina: 2 }), 1);
  const dosCorte = [op(1, "corte"), op(7, "corte"), op(2, "canteado"), op(3, "armado")];
  const D = conPersonalDisponible(P, opsDe(dosCorte, P), { corte: { maquina: 50, gente: 50 } });
  assert.equal(D.procesos.find((q) => q.id === "corte").personas_maquina, 1);
});

test("Balanceo: con Canto de cuello arranca con 2 personas y el − + cambia el tiempo", () => {
  const P = paramsDe(2);
  const esc = escenarioActual({ proyectos: [OT], params: P, operarios: opsDe(EMP, P) });
  const e = esc.etapas.find((x) => x.id === "canteado");
  assert.equal(e.dosPersonas, true);
  assert.equal(e.factorDos, 0.5);
  assert.equal(e.personasPorPuesto, 2);
  assert.equal(e.minPanel, 2, "el tiempo de Configuración, con 1 persona");
  const r = simularBalanceo(esc);
  assert.equal(r.etapas.find((x) => x.id === "canteado").minEfectivo, 1);
  const corte = esc.etapas.find((x) => x.id === "corte");
  assert.equal(corte.dosPersonas, false);
});

test("Gantt: la carga sale de lo que le falta al plan confirmado", () => {
  const c = cargaDeItems([{ etapa: "canteado", fecha: "2026-12-10", horas: 5 }, { etapa: "canteado", fecha: "2026-12-14", horas: 3 }, { etapa: "e4", fecha: "2026-12-15", horas: 2 }], "2026-12-13");
  assert.deepEqual(c, { canteado: { maquina: 3, gente: 3 }, e4: { maquina: 2, gente: 2 } });
});

test("Configuración → Etapas: se carga y se muestra 'Con 2 personas tarda'", () => {
  const f = { ...formDePlan(etapas(1.84)[1].plan), pct_dos_personas: "50" };
  const { plan, error } = planDelForm(f);
  assert.equal(error, undefined);
  assert.equal(plan.pct_dos_personas, 50);
  assert.match(resumenPlanEtapa(plan), /1 máquina \(con 2 personas, 50 %\)/);
  assert.equal(planDelForm({ ...f, pct_dos_personas: "" }).plan.pct_dos_personas, null);
  assert.match(planDelForm({ ...f, pct_dos_personas: "150" }).error, /Con 2 personas tarda/);
});

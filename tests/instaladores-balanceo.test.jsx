// tests/instaladores-balanceo.test.jsx — Tadeo, 11/12: el Balanceo (y toda la
// planificación) cuenta a los instaladores cuando la línea tiene una etapa que
// pueden hacer; cada persona es de su puesto 1° y pasa al 2° o 3° solo si en
// el suyo sobra gente; nunca se saca gente de donde no la hay. Los puestos de
// la ficha salen de todas las etapas definidas.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { operariosDePlanta, personalPlanta, puestosPlanta, idInstalacion } from "../app/lib/cargaPlanta.js";
import { escenarioActual, simularBalanceo, sugerencia, textoGente, cambiarEtapa, cuentaPersonas, personasDe } from "../app/lib/balanceoLinea.js";
import { normalizarParametros } from "../app/lib/planificacion.js";

const HORARIO = { lun: { in: "08:00", out: "16:00" } };
const DIVS = [{ id: 1, nombre: "muebles", label: "Muebles" }, { id: 2, nombre: "puertas", label: "Puertas" }];
const op = (id, puesto, extra = {}) => ({ id, rol: "operativo", activo: true, division: "muebles", puesto_planta: puesto, diagrama: HORARIO, ...extra });
const linea = (conInstalacion = true) => ({
  procesos: [
    { id: "corte", nombre: "Corte", tipo_puesto: "maquina", puestos: 1, personas_maquina: 1, calculo: "paneles", paneles: "todos", min_unidad: 1, activo: true },
    { id: "armado", nombre: "Armado", tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1, calculo: "paneles", paneles: "modulo", min_unidad: 2, activo: true },
    ...(conInstalacion ? [{ id: "e9", nombre: "Instalación", tipo_puesto: "gente", max_por_ot: 2, ot_a_la_vez: 1, calculo: "paneles", paneles: "modulo", min_unidad: 3, activo: true }] : []),
  ],
});

test("idInstalacion — la etapa de Instalación de la línea, por el nombre", () => {
  assert.equal(idInstalacion(linea()), "e9");
  assert.equal(idInstalacion(linea(false)), null);
});

test("operariosDePlanta — instaladores: en su puesto, o en Instalación si se planifica", () => {
  const gente = [
    op(1, "armado", { es_instalador: true }), // armador que también instala
    op(2, null, { es_instalador: true }), // instalador sin puesto
    op(3, "e9"), // Instalación como puesto 1°
    op(4, "e12", { puesto_planta_2: "armado" }), // Lustre (no se planifica), 2° Armado
    op(5, "e12"), // solo Lustre: no cuenta
    op(6, null), // sin puesto: hace de todo
    op(7, "armado", { division: "puertas" }), // otra división
    op(8, "otra_linea"),
  ];
  const conInst = operariosDePlanta(gente, DIVS, DIVS[0], linea());
  assert.deepEqual(conInst.map((e) => [e.id, e.puesto_planta]), [[1, "armado"], [2, "e9"], [3, "e9"], [4, "armado"], [6, null]]);
  const sinInst = operariosDePlanta(gente, DIVS, DIVS[0], linea(false));
  assert.deepEqual(sinInst.map((e) => e.id), [1, 4, 6], "sin la etapa, el instalador sin puesto y el de Instalación no cuentan");
  // Sin la línea, como antes: sin instaladores
  assert.deepEqual(operariosDePlanta(gente, DIVS, DIVS[0]).map((e) => e.id), [3, 4, 5, 6]);
});

test("personalPlanta — Armado 1° e Instalación 2°: es armador; pasa solo si en Armado sobra gente", () => {
  const P = linea();
  // Armado entra 2 (2 por OT × 1 OT): con 2 armadores no sobra nadie
  const pocos = [op(1, "corte"), op(2, "armado", { puesto_planta_2: "e9" }), op(3, "armado"), op(4, "e9")];
  const a = personalPlanta(pocos, P);
  assert.equal(a.porPuesto.armado, 2);
  assert.equal(a.porPuesto.e9, 1);
  assert.equal(a.movidos.length, 0);
  // Con 3 armadores sobra 1: pasa el que tiene Instalación de 2°
  const muchos = [...pocos, op(5, "armado")];
  const b = personalPlanta(muchos, P);
  assert.equal(b.porPuesto.armado, 2);
  assert.equal(b.porPuesto.e9, 2);
  assert.deepEqual(b.movidos.map((m) => [m.operario.id, m.de, m.a]), [[2, "armado", "e9"]]);
  // Los sin puesto ocupan Armado primero: con 1 sin puesto también sobra el del 2° puesto
  const c = personalPlanta([...pocos, op(6, null)], P);
  assert.equal(c.porPuesto.e9, 2);
  assert.equal(c.armadores, 2);
});

test("Balanceo — Instalación con su gente real; sin nadie queda en 0 (no se inventa)", () => {
  const P = linea();
  const ops = operariosDePlanta([op(1, "corte"), op(2, "armado"), op(3, "armado"), op(4, null, { es_instalador: true })], DIVS, DIVS[0], P);
  const esc = escenarioActual({ proyectos: [], params: P, operarios: ops });
  const inst = esc.etapas.find((e) => e.id === "e9");
  assert.equal(inst.puestos, 1);
  assert.equal(inst.gente.instaladores, 1);
  assert.equal(textoGente(inst.gente), "Ocupa 1 persona · tiene 1 hoy · 1 es instalador.");
  // Sin nadie en Instalación
  const sinNadie = escenarioActual({ proyectos: [], params: P, operarios: [op(1, "corte"), op(2, "armado")] });
  const e9 = sinNadie.etapas.find((e) => e.id === "e9");
  assert.equal(e9.puestos, 0);
  assert.equal(e9.sinGente, true);
});

test("Balanceo — la sugerencia no saca gente de una etapa donde nadie puede hacer el cuello", () => {
  const P = linea();
  const etapa = (id, extra) => ({ id, nombre: id, activo: true, tipo: "gente", paneles: 100, minPanel: 1, puestos: 3, personasPorPuesto: 1, ...extra });
  const base = { horasDia: 8, diasSemana: 5, eficiencia: 100, total: 100, etapas: [
    etapa("armado", { minPanel: 1, puestos: 4, gente: { total: 4, instaladores: 0, vienen: {}, pasan: {} } }),
    etapa("e9", { minPanel: 6, puestos: 1, gente: { total: 1, instaladores: 1, vienen: {}, pasan: {} } }),
  ] };
  assert.equal(sugerencia(base).de, null, "nadie de Armado tiene Instalación como puesto");
  base.etapas[0].gente.pasan = { e9: 1 };
  assert.equal(sugerencia(base).de?.id, "armado");
  void P;
});

test("puestosPlanta — con las etapas de la empresa, también las que no se planifican", () => {
  const procesos = [{ id: "corte", nombre: "Corte", codigo: 1 }, { id: "armado", nombre: "Armado", codigo: 4 }];
  const etapas = [{ codigo: 1, nombre: "Corte", orden: 1 }, { codigo: 4, nombre: "Armado", orden: 4 }, { codigo: 9, nombre: "Instalación", orden: 9 }, { codigo: 7, nombre: "Vieja", activa: false }];
  const lista = puestosPlanta(procesos, etapas);
  assert.deepEqual(lista.map((p) => p.id), ["corte", "armado", "e9", "otra_linea"]);
  assert.equal(lista.find((p) => p.id === "e9").fuera, true);
  assert.deepEqual(puestosPlanta().map((p) => p.id), ["corte", "canteado", "mecanizado", "armado", "otra_linea"]);
});

test("Balanceo — la persona que pasa de Canto al CNC se descuenta de Canto y se ve en las dos", () => {
  // 2 CNC con 1 operario de CNC y 2 de Canto (la canteadora pide 1): el que
  // sobra en Canto y tiene CNC de 2° pasa al CNC
  const P = normalizarParametros({ maquinas_corte: 1, maquinas_cnc: 2, personas_canteadora: 1 });
  const ops = [op(1, "corte"), op(2, "canteado"), op(3, "canteado", { puesto_planta_2: "mecanizado" }), op(4, "mecanizado"), op(5, "armado")];
  const esc = escenarioActual({ proyectos: [], params: P, operarios: ops });
  const cant = esc.etapas.find((e) => e.id === "canteado");
  const cnc = esc.etapas.find((e) => e.id === "mecanizado");
  assert.equal(cant.gente.total, 1);
  assert.deepEqual(cant.gente.van, { mecanizado: 1 });
  assert.equal(cnc.puestos, 2);
  assert.deepEqual(cnc.gente.vienen, { canteado: 1 });
  const nombres = { canteado: "Canto", mecanizado: "CNC" };
  assert.equal(textoGente(cant.gente, (id) => nombres[id], 1), "Ocupa 1 persona · tiene 1 hoy · 1 pasó a CNC (sobraba acá).");
  assert.equal(textoGente(cnc.gente, (id) => nombres[id], 2), "Ocupa 2 personas · tiene 2 hoy · 1 vino de Canto (sobraba ahí).");
  // La cuenta de la línea: 5 hay y 5 se usan
  assert.deepEqual(cuentaPersonas(esc), { hay: 5, usa: 5, faltan: 0, sobran: 0 });
  // Con 2 personas en la canteadora el escenario usa gente que no hay
  assert.equal(cuentaPersonas(cambiarEtapa(esc, "canteado", { personasPorPuesto: 2 })).faltan, 1);
});

test("Balanceo — personas por máquina en cualquier etapa de máquinas", () => {
  assert.equal(personasDe({ tipo: "maquina", id: "e5", personasPorPuesto: 3 }), 3);
  assert.equal(personasDe({ tipo: "maquina", id: "e5", personasPorPuesto: 50 }), 10);
  assert.equal(personasDe({ tipo: "maquina", id: "canteado", legacy: true, dosPersonas: true, personasPorPuesto: 3 }), 1, "la canteadora de siempre: 1 o 2");
  assert.equal(personasDe({ tipo: "gente", id: "armado", personasPorPuesto: 4 }), 1);
  // Una 2ª persona en el CNC usa más gente pero no cambia el ritmo
  const base = { horasDia: 8, diasSemana: 5, eficiencia: 100, total: 100, personasHay: 3, etapas: [
    { id: "mecanizado", nombre: "CNC", activo: true, legacy: true, tipo: "maquina", paneles: 100, minPanel: 2, puestos: 1, personasPorPuesto: 1 },
    { id: "armado", nombre: "Armado", activo: true, legacy: true, tipo: "gente", paneles: 100, minPanel: 1, puestos: 2, personasPorPuesto: 1 },
  ] };
  const a = simularBalanceo(base);
  const b = simularBalanceo(cambiarEtapa(base, "mecanizado", { personasPorPuesto: 2 }));
  assert.equal(b.ritmoDia, a.ritmoDia);
  assert.equal(b.gente.usa, 4);
  assert.equal(b.gente.faltan, 1);
});

test("Balanceo — la sugerencia toma primero a alguien que sobra y tiene el puesto; si no hay, avisa que falta", () => {
  const etapa = (id, extra) => ({ id, nombre: id, activo: true, tipo: "gente", paneles: 100, minPanel: 1, puestos: 2, personasPorPuesto: 1, ...extra });
  const esc = { horasDia: 8, diasSemana: 5, eficiencia: 100, total: 100, personasHay: 6, etapas: [
    etapa("armado", { puestos: 2, gente: { total: 3, instaladores: 0, vienen: {}, van: {}, pasan: { e9: 1 } } }),
    etapa("e9", { minPanel: 6, puestos: 1, gente: { total: 1, instaladores: 1, vienen: {}, van: {}, pasan: {} } }),
    etapa("e7", { minPanel: 0.5, puestos: 2, gente: { total: 2, instaladores: 0, vienen: {}, van: {}, pasan: {} } }),
  ] };
  const s = sugerencia(esc);
  assert.equal(s.de?.id, "armado");
  assert.equal(s.de?.libre, true, "en Armado sobra 1 (tiene 3, ocupa 2)");
  // Sin nadie que sobre ni que pueda: falta una persona
  const justo = { ...esc, personasHay: 5, etapas: esc.etapas.map((e) => (e.id === "armado" ? { ...e, gente: { ...e.gente, total: 2, pasan: {} } } : e)) };
  const t = sugerencia(justo);
  assert.equal(t.de, null);
  assert.equal(t.faltaGente, true);
});

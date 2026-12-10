// tests/etapas-trello-ot.test.jsx — Etapas configurables, parte 5 (09/12): el
// Trello, las horas por etapa de la OT, el puesto de cada operario, el
// retrabajo y los ajustes de tiempo con las etapas de Configuración → Etapas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conProcesos, PLAN_VACIO } from "../app/lib/etapasProduccion.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { tableroEtapas, columnasTablero, COLUMNAS_TABLERO, promediosTerminadas } from "../app/lib/tableroEtapas.js";
import { leadTimeProcesos } from "../app/lib/leadTimeHoras.js";
import { presupuestoAutomatico, realesAutomaticas, tablaHoras, esEtapaHoras } from "../app/lib/horasOt.js";
import { personalPlanta, puestosPlanta, esPuestoPlanta, PUESTOS_PLANTA } from "../app/lib/cargaPlanta.js";
import { personalGantt } from "../app/lib/ganttPlan.js";
import { validarRetrabajo } from "../app/lib/retrabajo.js";
import { validarAjuste, nombreEtapa } from "../app/lib/ajustesTiempo.js";

const plan = (extra) => ({ ...PLAN_VACIO, planifica: true, ...extra });
// Seccionado (máquina), Lijado (máquina nueva), Armado (gente) y Embalaje (gente nueva, por OT)
const ETAPAS = [
  { id: "a", codigo: 1, nombre: "Seccionado", orden: 1, plan: plan({ id_plan: "corte", calculo: "placas", min_unidad: 6 }) },
  { id: "b", codigo: 5, nombre: "Lijado", orden: 2, plan: plan({ calculo: "placas", min_unidad: 3 }) },
  { id: "c", codigo: 3, nombre: "Armado", orden: 3, plan: plan({ id_plan: "armado", calculo: "gabinetes", min_unidad: 30, tipo_puesto: "gente", max_por_ot: 3 }) },
  { id: "d", codigo: 7, nombre: "Embalaje", orden: 4, plan: plan({ calculo: "ot", min_unidad: 60, tipo_puesto: "gente", max_por_ot: 2 }) },
];
const P = conProcesos(normalizarParametros({ eficiencia: 100 }), ETAPAS, []);
const AHORA = new Date("2026-12-09T20:00:00Z");

test("Trello — una columna por etapa de la línea, y la OT termina con la última", () => {
  assert.deepEqual(COLUMNAS_TABLERO.map((c) => c.id), ["corte", "canteado", "mecanizado", "armado", "lustrador", "instalacion", "terminadas"], "sin etapas configuradas, como siempre");
  assert.deepEqual(columnasTablero(P.procesos).map((c) => c.nombre), ["Seccionado", "Lijado", "Armado", "Embalaje", "🎨 Lustrador", "Instalación", "Terminadas"]);
  const piezas = [
    { ot: "7000", etapa: 1, total: 10, pasaron: 10, primer_paso: "2026-12-08T12:00:00Z", ultimo_paso: "2026-12-08T14:00:00Z" },
    { ot: "7000", etapa: 5, total: 10, pasaron: 4, primer_paso: "2026-12-09T12:00:00Z", ultimo_paso: "2026-12-09T13:00:00Z" },
  ];
  const lead = leadTimeProcesos({ etapasCodigo: P.etapas, piezas, procesos: P.procesos, ahora: AHORA });
  const t = tableroEtapas({ proyectos: [{ ot: "7000", estado: "abierto" }], lead, etapasCodigo: P.etapas, procesos: P.procesos, ahora: AHORA });
  assert.deepEqual(t.columnas.map((c) => c.id), ["corte", "e5", "armado", "e7", "lustrador", "instalacion", "terminadas"]);
  const tarjeta = t.porOt.get("7000");
  assert.equal(tarjeta.columna, "e5", "va en Lijado, la etapa nueva");
  assert.deepEqual(tarjeta.procesos.map((q) => q.nombre), ["Seccionado", "Lijado", "Armado", "Embalaje"]);
  const prom = promediosTerminadas([{ procesos: [{ etapa: "e7", horas: 2 }], horas: 10 }], P.procesos);
  assert.equal(prom[0].nombre, "Embalaje");
});

test("Horas de la OT — presupuesto y reales por etapa configurada", () => {
  const ot = { ot: "7000", placas: 10, fondos: 0, metros_canto: 0, total_modulos: 4 };
  const pres = presupuestoAutomatico(ot, P);
  assert.deepEqual(Object.keys(pres), ["corte", "e5", "armado", "e7"]);
  assert.equal(pres.e5, 0.5, "10 placas × 3 min");
  assert.equal(pres.e7, 1, "60 min por OT");
  const leadTime = { procesos: [{ etapa: "e7", horas: 2, fin: "2026-12-09T15:00:00Z" }] };
  const reales = realesAutomaticas({ etapasCodigo: P.etapas, leadTime, pasos: [{ etapa: 7, empleado_id: 1 }, { etapa: 7, empleado_id: 2 }], procesos: P.procesos });
  assert.equal(reales.e7.total, 4, "2 h × 2 personas");
  const tabla = tablaHoras({ presupuesto: pres, reales, manuales: [{ etapa: "e5", presupuestadas: 3 }], procesos: P.procesos });
  assert.deepEqual(tabla.filas.map((f) => f.nombre), ["Seccionado", "Lijado", "Armado", "Embalaje"]);
  assert.equal(tabla.filas[1].presupuestadas.valor, 3, "a mano en una etapa nueva");
  assert.ok(esEtapaHoras("e5"));
  assert.ok(esEtapaHoras("total"));
  assert.equal(esEtapaHoras("lustre"), false);
});

test("Puestos — uno por etapa de la línea; cada etapa de gente con su gente", () => {
  assert.deepEqual(puestosPlanta(null), PUESTOS_PLANTA);
  assert.deepEqual(puestosPlanta(P.procesos).map((p) => p.id), ["corte", "e5", "armado", "e7", "otra_linea"]);
  assert.ok(esPuestoPlanta("e7"));
  assert.equal(esPuestoPlanta("lustre"), false);
  const op = (id, puesto) => ({ id, rol: "operativo", activo: true, puesto_planta: puesto, diagrama: { lun: { in: "08:00", out: "16:00" } } });
  const ops = [op(1, "corte"), op(2, "e5"), op(3, "armado"), op(4, "armado"), op(5, "e7"), op(6, null), op(7, "mecanizado")];
  const p = personalPlanta(ops, P);
  assert.equal(p.porPuesto.e5, 1);
  assert.equal(p.porPuesto.e7, 1);
  assert.equal(p.sinPuesto, 2, "sin puesto y el de Mecanizado (que no está en la línea)");
  assert.equal(p.armadores, 4, "los 2 de Armado más los 2 sin puesto");
  const g = personalGantt(ops, [], P, ETAPAS);
  assert.deepEqual(g.porEtapa, { e7: 1 }, "Embalaje con su persona");
  assert.equal(g.armadores, 4);
});

test("Retrabajo y ajustes — aceptan las etapas configuradas", () => {
  const r = { ot: "7000", etapa: "e5", horas: 2, motivo: "pieza_mal_procesada" };
  assert.equal(validarRetrabajo(r), null);
  assert.equal(validarRetrabajo({ ...r, etapa: "lustre" }), "Proceso inválido");
  const a = { ot: "7000", etapa: "e7", tipo: "faltan", motivo: "otros", detalle: "falta cartón", horas: 1 };
  assert.equal(validarAjuste(a), null);
  assert.equal(validarAjuste({ ...a, tipo: "corrimiento", dias: 1 }), null, "se puede correr como cualquier proceso de producción");
  assert.equal(nombreEtapa("e7", ETAPAS), "Embalaje");
  assert.equal(nombreEtapa("e7", P.procesos), "Embalaje");
  assert.equal(nombreEtapa("canteado"), "Canteado");
});

test("Fusible del MRP — cierra con la etapa de la línea que corta o cantea, con su nombre", async () => {
  const { etapasFusible, cerradosPorEtapa, cerradosParaPlanilla } = await import("../app/lib/fusibleEtapas.js");
  // Sin etapas configuradas: Corte y Canto de siempre
  assert.deepEqual(etapasFusible(normalizarParametros({}), { corte: 1, canteado: 2 }), { codigos: { corte: 1, canteado: 2 }, nombres: { corte: "Corte", canteado: "Canto" } });
  // Seccionado (ligada a Corte) cierra placas; el canto lo cierra la que se calcula por metros de canto
  const etapas = [...ETAPAS, { id: "f", codigo: 9, nombre: "Enchapado", orden: 2, plan: plan({ calculo: "metros_canto", min_unidad: 1 }) }];
  const conCanto = conProcesos(normalizarParametros({}), etapas, []);
  const f = etapasFusible(conCanto, conCanto.etapas);
  assert.deepEqual(f, { codigos: { corte: 1, canteado: 9 }, nombres: { corte: "Seccionado", canteado: "Enchapado" } });
  // Sin ninguna que cantee, los cantos no se cierran
  assert.equal(etapasFusible(P, P.etapas).codigos.canteado, null);
  const necesidades = new Map([["A", new Map([["P1", 10]])]]);
  const articulos = new Map([["P1", { sku: "P1", nombre: "MELAMINA MDF 18 MM BLANCO", familia: "Placas, chapas, mallas y paneles", division: "MADERA" }]]);
  const c = cerradosPorEtapa({ necesidades, articulos, codigos: f.codigos, nombres: f.nombres, piezas: [{ ot: "A", etapa: 1, total: 5, pasaron: 5 }] });
  assert.equal(c[0].nombreEtapa, "Seccionado");
  assert.equal(cerradosParaPlanilla(c)[0].texto, "SÍ · Seccionado");
});

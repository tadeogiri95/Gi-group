// tests/etapas-produccion.test.jsx — Etapas de producción configurables
// (09/12, parte 1; migración 231): cada etapa dice si se planifica y cómo;
// sin ninguna con el tilde, Gypi sigue con las 4 de siempre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  etapasDePlanta, normalizarPlanEtapa, errorPlanEtapa, planesDeParametros, traerDeParametros,
  resumenPlanEtapa, idPlanDe, ordenarEtapas, PLAN_VACIO,
} from "../app/lib/etapasProduccion.js";
import { formDePlan, planDelForm, cambiarTiempoEn, cambiosEtapa, ETAPA_NUEVA } from "../app/lib/etapasForm.js";
import { configPatchBody, configPostBody } from "../app/lib/schemas.ts";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

const ETAPAS = [
  { id: "a", codigo: 1, nombre: "Corte", orden: 1 },
  { id: "b", codigo: 2, nombre: "Canteado", orden: 2 },
  { id: "c", codigo: 3, nombre: "CNC", orden: 3 },
  { id: "d", codigo: 4, nombre: "Armado", orden: 4 },
  { id: "e", codigo: 5, nombre: "Lustre", orden: 5 },
];
const CFG = { min_placa: 6, min_metro_canto: 0.5, min_mecanizado: 2, min_armado_gabinete: 30, maquinas_corte: 1, maquinas_cnc: 2, personas_canteadora: 2, pct_tiempo_canteadora_2: 50, max_armadores_ot: 4, ots_armado_paralelo: 2 };

test("normalizarPlanEtapa — lo inválido vuelve al valor de siempre", () => {
  assert.deepEqual(normalizarPlanEtapa(null), PLAN_VACIO);
  const p = normalizarPlanEtapa({ planifica: true, calculo: "nada", min_unidad: -1, puestos: 2.5, max_por_ot: 6, id_plan: "pintura" });
  assert.equal(p.planifica, true);
  assert.equal(p.calculo, "paneles");
  assert.equal(p.min_unidad, null);
  assert.equal(p.puestos, 1);
  assert.equal(p.max_por_ot, 6);
  assert.equal(p.id_plan, null);
});

test("errorPlanEtapa — con el tilde pide el tiempo y números en rango", () => {
  assert.equal(errorPlanEtapa({ planifica: false }), "");
  assert.match(errorPlanEtapa({ ...PLAN_VACIO, planifica: true }), /tiempo/i);
  assert.equal(errorPlanEtapa({ ...PLAN_VACIO, planifica: true, min_unidad: 1.5 }), "");
  assert.match(errorPlanEtapa({ ...PLAN_VACIO, planifica: true, min_unidad: 1, puestos: 0 }), /máquinas/);
});

test("etapasDePlanta — sin tildes, las 4 de siempre con los Parámetros", () => {
  const linea = etapasDePlanta(ETAPAS, CFG, []);
  assert.deepEqual(linea.map((e) => e.id), ["corte", "canteado", "mecanizado", "armado"]);
  assert.deepEqual(linea.map((e) => e.codigo), [1, 2, 3, 4]);
  assert.ok(linea.every((e) => !e.configurada));
  const [corte, canto, cnc, armado] = linea;
  assert.equal(corte.calculo, "placas");
  assert.equal(corte.min_unidad, 6);
  assert.equal(canto.calculo, "metros_canto");
  // Tadeo, 13/12: el tiempo es con 1 persona; la 2ª es opcional (tarda el 50 %)
  assert.equal(canto.min_unidad, 0.5);
  assert.equal(canto.personas_maquina, 1);
  assert.equal(canto.pct_dos_personas, 50);
  assert.equal(cnc.puestos, 2);
  assert.equal(armado.tipo_puesto, "gente");
  assert.equal(armado.max_por_ot, 4);
  assert.equal(armado.ot_a_la_vez, 2);
});

test("etapasDePlanta — un proceso apagado en Parámetros no aparece", () => {
  const linea = etapasDePlanta(ETAPAS, { ...CFG, sin_proceso: ["mecanizado"] }, []);
  assert.deepEqual(linea.map((e) => e.id), ["corte", "canteado", "armado"]);
});

test("planesDeParametros — por paneles usa los min por panel y qué paneles cuenta", () => {
  const p = planesDeParametros({ ...CFG, modo_calculo: "paneles", min_panel_corte: 1.5, min_panel_canto: 1.2, min_panel_mecanizado: 2, min_panel_armado: 3 });
  assert.equal(p.corte.paneles, "todos");
  assert.equal(p.canteado.paneles, "con_canto");
  assert.equal(p.canteado.min_unidad, 1.2, "con 1 persona");
  assert.equal(p.mecanizado.paneles, "con_mecanizado");
  assert.equal(p.armado.paneles, "modulo");
  assert.equal(p.armado.min_unidad, 3);
});

test("etapasDePlanta — con tildes manda la configuración, en el orden de la línea", () => {
  const plan = (extra) => ({ ...PLAN_VACIO, planifica: true, min_unidad: 1, ...extra });
  const etapas = [
    { ...ETAPAS[0], plan: plan({ id_plan: "corte" }) },
    { ...ETAPAS[1], plan: plan({ id_plan: "canteado" }) },
    { ...ETAPAS[2] },
    { ...ETAPAS[3], plan: plan({ id_plan: "armado", tipo_puesto: "gente" }), orden: 9 },
    { ...ETAPAS[4], plan: plan({ calculo: "ot", min_unidad: 120 }) },
  ];
  const linea = etapasDePlanta(etapas, CFG, []);
  assert.deepEqual(linea.map((e) => e.id), ["corte", "canteado", "e5", "armado"]);
  assert.ok(linea.every((e) => e.configurada));
  assert.equal(linea[2].nombre, "Lustre");
  // Con ruta en la división que se planifica, manda la ruta
  const divisiones = [{ id: "m", clave: "muebles", label: "Muebles", ruta_etapas: [1, 2, 4, 5] }];
  assert.deepEqual(etapasDePlanta(etapas, { ...CFG, division_id: "m" }, divisiones).map((e) => e.id), ["corte", "canteado", "armado", "e5"]);
});

test("etapasDePlanta — dos etapas ligadas al mismo proceso: la segunda va con su código", () => {
  const plan = { ...PLAN_VACIO, planifica: true, min_unidad: 1, id_plan: "corte" };
  const linea = etapasDePlanta([{ ...ETAPAS[0], plan }, { ...ETAPAS[4], plan }], CFG, []);
  assert.deepEqual(linea.map((e) => e.id), ["corte", "e5"]);
});

test("traerDeParametros — pone lo de hoy en las etapas que hacen de cada proceso", () => {
  const lista = traerDeParametros(ETAPAS, CFG, []);
  assert.deepEqual(lista.map((x) => x.etapa.codigo), [1, 2, 3, 4]);
  assert.ok(lista.every((x) => x.plan.planifica && x.plan.id_plan));
  const despues = ETAPAS.map((e) => ({ ...e, plan: lista.find((x) => x.etapa.id === e.id)?.plan }));
  const linea = etapasDePlanta(despues, CFG, []);
  assert.deepEqual(linea.map((e) => e.id), ["corte", "canteado", "mecanizado", "armado"]);
  assert.deepEqual(linea.map((e) => e.min_unidad), etapasDePlanta(ETAPAS, CFG, []).map((e) => e.min_unidad), "mismos números que antes");
});

test("resumenPlanEtapa e idPlanDe", () => {
  assert.equal(resumenPlanEtapa(null), "");
  assert.equal(resumenPlanEtapa({ ...PLAN_VACIO, planifica: true, paneles: "con_canto", min_unidad: 1.2, personas_maquina: 2 }),
    "Paneles (los que llevan canto) · 1,2 min por panel · 1 máquina × 2 personas");
  assert.equal(idPlanDe({ codigo: 7, plan: null }), "e7");
  assert.equal(idPlanDe({ codigo: 7, plan: { id_plan: "armado" } }), "armado");
  assert.deepEqual(ordenarEtapas([{ codigo: 2, orden: 1 }, { codigo: 1, orden: 1 }], null).map((e) => e.codigo), [1, 2]);
});

test("formulario — paneles por hora se guarda como minutos por panel", () => {
  let f = { ...formDePlan(null), planifica: true, tiempo: "40", tiempo_en: "hora" };
  assert.equal(planDelForm(f).plan.min_unidad, 1.5);
  f = cambiarTiempoEn(f, "min");
  assert.equal(f.tiempo, "1,5");
  assert.equal(planDelForm({ ...f, tiempo: "" }).error, "Falta el tiempo por unidad.");
  assert.match(planDelForm({ ...f, tiempo: "abc" }).error, /número/);
  assert.deepEqual(planDelForm(formDePlan(null)), { plan: null }, "sin tocar no se guarda nada");
  assert.deepEqual(formDePlan({ planifica: true, min_unidad: 1.5 }).tiempo, "1,5");
});

test("cambiosEtapa — el plan se manda solo si cambió", () => {
  const original = { codigo: 1, nombre: "Corte", icon: "🪚", color: "#000000", plan: null };
  const form = { ...ETAPA_NUEVA, codigo: 1, nombre: "Corte", icon: "🪚", color: "#000000" };
  assert.deepEqual(cambiosEtapa(original, form, null), {});
  const plan = { ...PLAN_VACIO, planifica: true, min_unidad: 2 };
  assert.deepEqual(cambiosEtapa(original, form, plan), { plan });
  assert.deepEqual(cambiosEtapa({ ...original, plan }, form, plan), {});
});

test("API — el plan de la etapa pasa la validación y lo raro no", () => {
  const plan = { ...PLAN_VACIO, planifica: true, min_unidad: 2 };
  assert.ok(configPatchBody.safeParse({ action: "update_etapa", id: "00000000-0000-4000-8000-000000000000", plan }).success);
  assert.ok(configPatchBody.safeParse({ action: "update_etapa", id: "00000000-0000-4000-8000-000000000000", plan: null }).success);
  assert.ok(!configPatchBody.safeParse({ action: "update_etapa", id: "00000000-0000-4000-8000-000000000000", plan: { ...plan, calculo: "x" } }).success);
  assert.ok(!configPatchBody.safeParse({ action: "update_etapa", id: "00000000-0000-4000-8000-000000000000", plan: { ...plan, otra: 1 } }).success);
  assert.ok(configPostBody.safeParse({ action: "add_etapa", nombre: "Lustre", plan }).success);
});

test("migración 231 — columna plan, controles aflojados y chequeo de la base", () => {
  const sql = readFileSync(new URL("../supabase/migrations/231_etapas_planificacion.sql", import.meta.url), "utf8");
  assert.match(sql, /add column if not exists plan jsonb/);
  for (const t of ["plan_produccion_items", "horas_ot", "ajustes_tiempo_ot", "avisos_fin_proceso"]) assert.ok(sql.includes(`'${t}'`), t);
  assert.match(sql, /puesto_planta/);
  assert.match(sql, /do \$mig\$/);
  assert.ok(MIGRACIONES.some((m) => m.n === 231 && m.tablas.etapas?.includes("plan")));
});

// tests/arranque-por-lote.test.jsx — Tadeo, 28/12: "una vez que está cortado
// el primer panel ya puede seguir la secuencia". Con "lote de paneles" en la
// etapa, arranca cuando la anterior hizo ese lote y no termina antes que ella.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conProcesos, PLAN_VACIO, normalizarPlanEtapa } from "../app/lib/etapasProduccion.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { secuenciar, horasDeLote } from "../app/lib/secuencia.js";
import { formDePlan, planDelForm } from "../app/lib/etapasForm.js";

const plan = (extra) => ({ ...PLAN_VACIO, planifica: true, calculo: "paneles", ...extra });
const etapas = (lote) => [
  { id: "a", codigo: 1, nombre: "Corte", orden: 1, plan: plan({ min_unidad: 1.2 }) },
  { id: "b", codigo: 10, nombre: "Canto", orden: 2, plan: plan({ min_unidad: 1.2, lote_paneles: lote }) },
  { id: "c", codigo: 2, nombre: "Armado", orden: 3, plan: plan({ min_unidad: 2.4, tipo_puesto: "gente", max_por_ot: 2, lote_paneles: lote }) },
];
const BASE = normalizarParametros({ eficiencia: 100 });
const P = (lote) => conProcesos(BASE, etapas(lote), []);
// 100 paneles: Corte 2 h, Canto 2 h, Armado 4 h de gente (2 personas = 2 h)
const OT = [{ clave: "x", horas: { e1: 2, e10: 2, e2: 4 } }];
const personal = { armadores: 2, maxPorOt: 2, paralelo: 1 };

test("sin lote: cada etapa espera que la anterior termine (como siempre)", () => {
  const t = secuenciar(OT, { params: P(null), personal }).get("x");
  assert.deepEqual(t.map((r) => [r.etapa, r.t0, r.t1]), [["e1", 0, 2], ["e10", 2, 4], ["e2", 4, 6]]);
});

test("con lote de 10 paneles: arranca con el primer carro y no termina antes que la anterior", () => {
  const p = P(10);
  // 10 paneles de Corte = 10 × 1,2 min = 0,2 h
  assert.equal(horasDeLote(p.procesos[0], 10, p), 0.2);
  const t = secuenciar(OT, { params: p, personal }).get("x");
  const [corte, canto, armado] = t;
  assert.deepEqual([corte.t0, corte.t1], [0, 2]);
  assert.ok(Math.abs(canto.t0 - 0.2) < 1e-9, `canto arranca a las 0,2 h (${canto.t0})`);
  // mismo ritmo que el corte: termina 0,2 h después del último panel cortado
  assert.ok(Math.abs(canto.t1 - 2.2) < 1e-9, `canto termina 2,2 (${canto.t1})`);
  assert.ok(Math.abs(armado.t0 - 0.4) < 1e-9, `armado arranca a las 0,4 h (${armado.t0})`);
  // armado (2 h con 2 personas) no puede terminar antes que el canto + su último lote (10 × 2,4 / 2 = 0,2 h)
  assert.ok(Math.abs(armado.t1 - 2.4) < 1e-9, `armado termina 2,4 (${armado.t1})`);
});

test("una etapa más lenta que la anterior no espera de más: termina por su propio tiempo", () => {
  const OT2 = [{ clave: "y", horas: { e1: 1, e10: 3, e2: 0 } }];
  const t = secuenciar(OT2, { params: P(10), personal }).get("y");
  assert.ok(Math.abs(t[1].t0 - 0.2) < 1e-9);
  assert.ok(Math.abs(t[1].t1 - 3.2) < 1e-9);
});

test("la máquina sigue haciendo una OT a la vez", () => {
  const dos = [{ clave: "x", horas: { e1: 2, e10: 2 } }, { clave: "z", horas: { e1: 1, e10: 1 } }];
  const m = secuenciar(dos, { params: P(10), personal });
  const cantoZ = m.get("z")[1];
  assert.ok(cantoZ.t0 >= m.get("x")[1].t1 - 1e-9, "el canto de z espera que la canteadora termine x");
});

test("el lote se guarda desde Configuración → Etapas y se valida", () => {
  assert.equal(normalizarPlanEtapa(plan({ lote_paneles: 30 })).lote_paneles, 30);
  assert.equal(normalizarPlanEtapa(plan({ lote_paneles: 0 })).lote_paneles, null);
  const f = formDePlan(plan({ min_unidad: 1, lote_paneles: 30 }));
  assert.equal(f.lote_paneles, "30");
  assert.equal(planDelForm({ ...f, lote_paneles: "" }).plan.lote_paneles, null);
  assert.equal(planDelForm({ ...f, lote_paneles: "25" }).plan.lote_paneles, 25);
  assert.match(planDelForm({ ...f, lote_paneles: "2,5" }).error, /sin decimales/);
});

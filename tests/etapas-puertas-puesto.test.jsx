// tests/etapas-puertas-puesto.test.jsx — Puestos del catálogo en la planta,
// parte 2 (Tadeo, 21/12): la etapa se crea desde la ficha del puesto; las
// etapas de Puertas (garlopa, cepilladora, prensa) trabajan solo en las OT de
// Puertas y se calculan por panel (cada puerta con su marco = 1 panel).
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock } from "./helpers/mockFetch.js";
import { aplicaATipo, conProcesos, normalizarPlanEtapa, PLAN_VACIO, resumenPlanEtapa } from "../app/lib/etapasProduccion.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { horasOt } from "../app/lib/cargaPlanta.js";
import { escenarioActual } from "../app/lib/balanceoLinea.js";
import { formDePlan, planDelForm } from "../app/lib/etapasForm.js";
import { configPostBody } from "../app/lib/schemas.ts";

const { default: NuevaEtapaPuesto, nombreEtapaDePuesto, rutaConEtapa } = await import("../app/components/NuevaEtapaPuesto.jsx");
const { setToken } = await import("../app/lib/supabase.js");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const plan = (extra) => ({ ...PLAN_VACIO, planifica: true, ...extra });
const ETAPAS = [
  { id: "a", codigo: 1, nombre: "Seccionado", orden: 1, plan: plan({ id_plan: "corte", calculo: "placas", min_unidad: 6, puestos: 1 }) },
  { id: "b", codigo: 3, nombre: "Armado", orden: 3, plan: plan({ id_plan: "armado", calculo: "gabinetes", min_unidad: 30, tipo_puesto: "gente", tipos_ot: ["puertas"], tipos_modo: "menos" }) },
  { id: "c", codigo: 8, nombre: "Garlopa", orden: 2, plan: plan({ calculo: "paneles", paneles: "puertas", min_unidad: 10, tipos_ot: ["puertas"] }) },
];
const P = conProcesos(normalizarParametros({ eficiencia: 100 }), ETAPAS, []);
const PUERTAS = { id: 1, ot: "8001", descripcion: "Puertas de ingreso", placas: 2, fondos: 0, metros_canto: 0, total_modulos: 6 };
const COCINA = { id: 2, ot: "8002", descripcion: "Cocina", placas: 2, fondos: 0, metros_canto: 0, total_modulos: 4 };

test("tipos de OT: solo, menos y todas; se guardan solo si hay alguno", () => {
  assert.equal(aplicaATipo({}, "cocina"), true);
  assert.equal(aplicaATipo({ tipos_ot: ["puertas"] }, "puertas"), true);
  assert.equal(aplicaATipo({ tipos_ot: ["puertas"] }, "cocina"), false);
  assert.equal(aplicaATipo({ tipos_ot: ["puertas"] }, null), false);
  assert.equal(aplicaATipo({ tipos_ot: ["puertas"], tipos_modo: "menos" }, "cocina"), true);
  assert.deepEqual(normalizarPlanEtapa({ planifica: true }), { ...PLAN_VACIO, planifica: true }, "lo de antes, igual");
  assert.deepEqual(normalizarPlanEtapa({ tipos_ot: ["puertas", "nada"], tipos_modo: "x" }).tipos_ot, ["puertas"]);
  assert.equal(normalizarPlanEtapa({ tipos_ot: ["puertas"] }).tipos_modo, "solo");
  assert.equal(normalizarPlanEtapa({ paneles: "puertas" }).paneles, "puertas");
  assert.match(resumenPlanEtapa(normalizarPlanEtapa(ETAPAS[2].plan)), /solo Puertas/);
  // Formulario de ida y vuelta
  const f = formDePlan(ETAPAS[2].plan);
  assert.deepEqual(planDelForm(f).plan.tipos_ot, ["puertas"]);
  assert.equal(planDelForm(formDePlan(ETAPAS[0].plan)).plan.tipos_ot, undefined);
  assert.ok(configPostBody.safeParse({ action: "add_etapa", nombre: "Garlopa", plan: normalizarPlanEtapa(ETAPAS[2].plan) }).success);
});

test("horas: garlopa solo en Puertas, por puerta (con su marco); Armado no en Puertas", () => {
  const hp = horasOt(PUERTAS, P);
  assert.equal(hp.tipo, "puertas");
  assert.equal(hp.etapas.e8.maquina * 60, 60, "6 puertas × 10 min");
  assert.equal(hp.etapas.armado.gente, 0, "Armado está marcado 'menos Puertas'");
  assert.equal(hp.etapas.corte.maquina * 60, 12, "el corte sigue igual en Puertas");
  const hc = horasOt(COCINA, P);
  assert.equal(hc.etapas.e8.maquina, 0, "la garlopa no trabaja en la cocina");
  assert.equal(hc.etapas.armado.gente, 2);
  // Balanceo: los paneles de la garlopa son las puertas
  const esc = escenarioActual({ proyectos: [PUERTAS, COCINA], params: { ...P, paneles_por_placa: 5 }, operarios: [] });
  const garlopa = esc.etapas.find((e) => e.id === "e8");
  assert.ok(garlopa, JSON.stringify(esc.etapas.map((e) => e.id)));
  assert.equal(garlopa.paneles, 6);
});

test("crear la etapa desde el puesto: nombre, ruta después de la elegida", async () => {
  assert.equal(nombreEtapaDePuesto("Operario de garlopa"), "Garlopa");
  assert.equal(nombreEtapaDePuesto("Armador de puertas"), "Armador de puertas");
  assert.deepEqual(rutaConEtapa([1, 2, 3], 8, 1), [1, 8, 2, 3]);
  assert.deepEqual(rutaConEtapa([1, 2, 3], 8, null), [1, 2, 3, 8]);
  const pedidos = [];
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/api/config-empresa") && o.method === "POST", respond: (u, o) => { pedidos.push(JSON.parse(o.body)); return { status: 200, body: { etapa: { id: "n", codigo: 8, nombre: "Garlopa", orden: 2 } } }; } },
    { match: (u, o) => u.includes("/api/config-empresa") && o.method === "PATCH", respond: (u, o) => { pedidos.push(JSON.parse(o.body)); return { status: 200, body: { division: {} } }; } },
  ]);
  let creada = null;
  render(<NuevaEtapaPuesto puesto={{ nombre: "Operario de garlopa" }} etapas={ETAPAS.slice(0, 2)}
    divisiones={[{ id: "d1", clave: "muebles", label: "Muebles", ruta_etapas: [1, 3] }, { id: "d2", clave: "aluminio", label: "Aluminio" }]}
    onCreada={(e, r) => { creada = { e, r }; }} onCancelar={() => {}} />);
  assert.equal(screen.getByLabelText("Nombre de la etapa").value, "Garlopa");
  fireEvent.change(screen.getByLabelText("Va después de"), { target: { value: "1" } });
  fireEvent.click(screen.getByText("Puertas (cada una con su marco = 1 panel)"));
  fireEvent.click(screen.getByText("Solo estos tipos"));
  fireEvent.change(screen.getByLabelText("Tiempo"), { target: { value: "10" } });
  fireEvent.click(screen.getByText("Crear la etapa"));
  await waitFor(() => assert.ok(creada));
  assert.equal(pedidos[0].action, "add_etapa");
  assert.equal(pedidos[0].plan.paneles, "puertas");
  assert.deepEqual(pedidos[0].plan.tipos_ot, ["puertas"]);
  assert.deepEqual(pedidos[1], { action: "update_division", id: "d1", ruta_etapas: [1, 8, 3] });
  assert.equal(pedidos.length, 2, "Aluminio no tiene ruta: no se toca");
  assert.deepEqual(creada.r, { d1: [1, 8, 3] });
});

test("pantallas: botón en el puesto, aviso al borrar la etapa, esquema acepta los campos", () => {
  assert.match(readFileSync(new URL("../app/components/PuestosScreen.jsx", import.meta.url), "utf8"), /Crear etapa nueva para este puesto/);
  assert.match(readFileSync(new URL("../app/admin_empresa_screen.js", import.meta.url), "utf8"), /su gente queda sin etapa/);
  assert.match(readFileSync(new URL("../app/lib/schemas.ts", import.meta.url), "utf8"), /tipos_modo: z\.enum/);
});

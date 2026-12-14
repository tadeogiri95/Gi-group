// tests/finanzas-excluidas.test.jsx — 14/12: cuentas excluidas del Estado de
// Resultados (y del presupuesto, el equilibrio y el simulador).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { estadoResultados, configResultados } from "../app/lib/finanzasResultados.js";
import { alternarFila, clavePresupuesto, presupuestoSinExcluidas, validarExcluidas, claveDeLinea } from "../app/lib/finanzasExcluidas.js";

afterEach(() => cleanup());

const CUENTAS = [
  { codigo: "04.01", nombre: "Entregas", rubro: "RESULTADO", linea_eerr: "ING_ENT" },
  { codigo: "04.02", nombre: "Sueldos Administración", rubro: "RESULTADO", linea_eerr: "GO_ADM_SUE" },
  { codigo: "04.03", nombre: "Comisiones Bancarias", rubro: "RESULTADO", linea_eerr: "FIN_COM" },
];
const op = (fecha, debe, haber, total, extra = {}) => ({ id: Math.random(), fecha, cuenta_debe: debe, cuenta_haber: haber, neto: 0, total, total_ars: total, ...extra });
const OPS = [
  op("2026-10-05", "01", "04.01", 1000, { neto: 1000, proyecto_id: 1, origen: "entrega_ot" }),
  op("2026-10-31", "04.02", "02", 300),
  op("2026-10-10", "04.03", "01", 50),
];

test("claves y validación", () => {
  assert.equal(claveDeLinea("04.02|", { cuenta: "04.02" }), "c:04.02");
  assert.equal(claveDeLinea("entregas|plan|MUEBLES", { cuenta: null }), "x:entregas|plan");
  assert.equal(claveDeLinea("materiales|estimado", { cuenta: null }), "x:materiales|estimado");
  assert.equal(clavePresupuesto({ codigo: "GO_ADM_SUE", concepto: " Sueldos " }), "p:GO_ADM_SUE|Sueldos");
  assert.deepEqual(validarExcluidas(["c:2", "c:1", "c:1", ""]).excluidas, ["c:1", "c:2"]);
  assert.match(validarExcluidas(["z:1"]).error, /no vino bien/);
  assert.match(validarExcluidas("x").error, /no vino bien/);
  assert.deepEqual(configResultados({ excluidas: ["c:04.03"] }).excluidas, ["c:04.03"]);
  assert.equal("excluidas" in configResultados({ excluidas: [] }), false);
});

test("estado de resultados — la cuenta excluida no entra en nada", () => {
  const todo = estadoResultados({ ops: OPS, cuentas: CUENTAS, hasta: "2026-10", materialesPct: 0 });
  const sin = estadoResultados({ ops: OPS, cuentas: CUENTAS, hasta: "2026-10", materialesPct: 0, excluidas: ["c:04.03"] });
  const oct = (r, id) => r.filas.find((f) => f.id === id).valores[11];
  assert.equal(oct(todo, "FIN"), 50);
  assert.equal(oct(sin, "FIN"), 0);
  assert.equal(oct(todo, "RDO_NETO"), 650);
  assert.equal(oct(sin, "RDO_NETO"), 700);
  assert.ok(!sin.filas.some((f) => f.cuenta === "04.03"));
  assert.deepEqual(sin.excluidas, [{ clave: "c:04.03", nombre: "Comisiones Bancarias", linea: "FIN_COM", seccion: "FIN", total: 50 }]);
  assert.equal(todo.filas.find((f) => f.cuenta === "04.02").clave, "c:04.02");
});

test("presupuesto — arrastra el renglón de la misma línea y se puede destildar", () => {
  const filas = [
    { clave: "c:04.02", linea: "GO_ADM_SUE" },
    { clave: "c:04.05", linea: "GO_ADM_SUE" },
    { clave: "c:04.03", linea: "FIN_COM" },
  ];
  const ppto = [{ codigo: "GO_ADM_SUE", concepto: "Sueldos" }, { codigo: "FIN_COM", concepto: "Comisiones" }];
  let l = alternarFila([], "c:04.03", filas, ppto);
  assert.deepEqual(l, ["c:04.03", "p:FIN_COM|Comisiones"]);
  // Queda otra cuenta de sueldos: el presupuesto de sueldos sigue
  l = alternarFila(l, "c:04.02", filas, ppto);
  assert.ok(!l.includes("p:GO_ADM_SUE|Sueldos"));
  l = alternarFila(l, "c:04.05", filas, ppto);
  assert.ok(l.includes("p:GO_ADM_SUE|Sueldos"));
  // Volver a incluir una devuelve el presupuesto
  l = alternarFila(l, "c:04.02", filas, ppto);
  assert.ok(!l.includes("p:GO_ADM_SUE|Sueldos"));
  const renglones = [{ codigo: "FIN_COM", concepto: "Comisiones", monto: 5 }, { codigo: "GO_ADM_SUE", concepto: "Sueldos", monto: 9 }];
  assert.deepEqual(presupuestoSinExcluidas(renglones, ["p:FIN_COM|Comisiones"]).map((r) => r.codigo), ["GO_ADM_SUE"]);
  assert.equal(presupuestoSinExcluidas(renglones, []), renglones);
});

test("🚫 Excluir cuentas — se tilda y se guarda con el presupuesto de la línea", async () => {
  const { default: ConfigExcluidas } = await import("../app/components/FinanzasExcluidas.jsx");
  const pedidos = [];
  global.fetch = async (url, init) => {
    const u = String(url);
    if (init?.method === "POST") { pedidos.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    if (u.startsWith("/api/finanzas/presupuesto")) return new Response(JSON.stringify({ renglones: [{ mes: "2026-10", codigo: "FIN_COM", concepto: "Comisiones bancarias", monto: 40 }] }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
  const datos = estadoResultados({ ops: OPS, cuentas: CUENTAS, hasta: "2026-10", materialesPct: 0 });
  let guardado = false;
  render(<ConfigExcluidas datos={{ ...datos, config: {} }} onCerrar={() => {}} onGuardado={() => { guardado = true; }} />);
  await screen.findByLabelText("Excluir del presupuesto Comisiones bancarias");
  fireEvent.click(screen.getByLabelText("Excluir Comisiones Bancarias"));
  assert.equal(screen.getByLabelText("Excluir del presupuesto Comisiones bancarias").checked, true);
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.ok(guardado));
  assert.deepEqual(pedidos[0], { accion: "config", excluidas: ["c:04.03", "p:FIN_COM|Comisiones bancarias"] });
});

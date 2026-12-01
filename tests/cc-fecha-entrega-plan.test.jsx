// tests/cc-fecha-entrega-plan.test.jsx — Cuenta corriente de clientes (01/12,
// sin migración): la OT entregada va con la ENTREGA del Plan, no con el día
// en que entró a Gypi (todas decían 12/10/26). Datos de mentira.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { cuentasPorOt, fechaEntregaOt, fechaPlanOt, resumirCliente } from "../app/lib/finanzasOtClientes.js";
import { textoFechaOt } from "../app/components/FinanzasOtClientes.jsx";

const DEU = "01.01.02.001.001";
const CARGA = "2026-10-12T15:00:00Z";

test("fecha del Plan — ENTREGA, si no el fin de la SEMANA, si no nada", () => {
  assert.equal(fechaPlanOt({ fecha_entrega: "2026-03-15", fecha_objetivo: "2026-03-20" }), "2026-03-15");
  assert.equal(fechaPlanOt({ fecha_entrega: null, fecha_objetivo: "2026-05-08T00:00:00" }), "2026-05-08");
  assert.equal(fechaPlanOt({}), "");
});

test("fecha de entrega — manda la del Plan; si es posterior a la que anotó Gypi, la de Gypi", () => {
  assert.equal(fechaEntregaOt("2026-03-15", "2026-10-12"), "2026-03-15");
  assert.equal(fechaEntregaOt("2026-03-15", ""), "2026-03-15");
  assert.equal(fechaEntregaOt("2026-12-20", "2026-11-02"), "2026-11-02");
  assert.equal(fechaEntregaOt("", "2026-11-02"), "2026-11-02");
  assert.equal(fechaEntregaOt("", undefined), "");
});

test("cuenta por OT — las entregadas en distintos meses ya no salen todas el día que entraron a Gypi", () => {
  const [c] = cuentasPorOt({
    proyectos: [
      { id: 1, ot: "7001", cliente: "Gabriel Ejemplo", obra: "Casa A", estado: "cerrado", created_at: CARGA, fecha_entrega: "2026-03-15" },
      { id: 2, ot: "7002", cliente: "Gabriel Ejemplo", obra: "Casa A", estado: "cerrado", created_at: CARGA, fecha_entrega: null, fecha_objetivo: "2026-06-26" },
      { id: 3, ot: "7003", cliente: "Gabriel Ejemplo", obra: "Casa B", estado: "cerrado", created_at: CARGA },
      { id: 4, ot: "7004", cliente: "Gabriel Ejemplo", obra: "Casa B", estado: "activo", created_at: CARGA, fecha_entrega: "2026-12-18" },
    ],
    precios: new Map([["7001", 100], ["7002", 200], ["7003", 300], ["7004", 400]]),
    ops: [],
    cuentasDeu: new Set([DEU]),
    clientes: [],
    entregas: new Map([["p1", "2026-10-12"], ["p3", "2026-11-02"]]),
  });
  const por = Object.fromEntries(c.ots.map((o) => [o.ot, o]));
  assert.deepEqual([por["7001"].fecha, por["7001"].entrega], ["2026-03-15", "2026-03-15"]);
  assert.deepEqual([por["7002"].fecha, por["7002"].entrega], ["2026-06-26", "2026-06-26"]);
  assert.deepEqual([por["7003"].fecha, por["7003"].entrega], ["2026-11-02", "2026-11-02"], "sin fecha en el Plan: la que anotó Gypi");
  assert.deepEqual([por["7004"].fecha, por["7004"].entrega, por["7004"].prevista, por["7004"].carga], ["2026-10-12", "", "2026-12-18", "2026-10-12"]);
  // El "desde" usa la fecha de entrega: desde abril sale la de marzo
  const r = resumirCliente(c, { desde: "2026-04-01" });
  assert.deepEqual(r.ots.map((o) => o.ot).sort(), ["7002", "7003", "7004"]);
});

test("pantalla — la entregada dice cuándo se entregó; la pendiente, cuándo se cargó y la entrega prevista", () => {
  assert.equal(textoFechaOt({ entregada: true, entrega: "2026-03-15", fecha: "2026-03-15" }), "Entregada el 15/03/26");
  assert.equal(textoFechaOt({ entregada: true, entrega: "" }), "Entregada");
  assert.equal(textoFechaOt({ entregada: false, fecha: "2026-10-12", carga: "2026-10-12", prevista: "2026-12-18" }), "Cargada el 12/10/26 · entrega prevista 18/12/26");
  assert.equal(textoFechaOt({ entregada: false, fecha: "2026-10-12" }), "Cargada el 12/10/26");
});

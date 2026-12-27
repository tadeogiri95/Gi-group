// tests/sueldos-formas.test.jsx — 27/12, cambio 2 del plan de integración:
// pagar sueldos con varias formas a la vez. Una forma paga parte de varios
// sueldos y cada sueldo se completa con varias formas. Ej. de Tadeo: un
// cliente que nos debe $ 3 M le transfiere $ 500.000 a 6 empleados y a cada
// uno se le termina de pagar con efectivo o con otra transferencia.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { completarConForma, formaVacia, pagosConFormas, repartirIgual, resumenFormas, ultimosNumeros } from "../app/lib/sueldosFormas.js";
import { leerConfigSueldos, pagadoPorEmpleado } from "../app/lib/finanzasSueldos.js";
import { operacionesSinFondos } from "../app/lib/finanzasFlujo.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/sueldos/route.js");
const { default: FinanzasSueldos } = await import("../app/components/FinanzasSueldos.jsx");

const E = "88888888-8888-8888-8888-888888888888";
const EMP = "99999999-9999-9999-9999-999999999999";
const PROD = "04.02.01.007.001";
const APAGAR = "02.01.03.001.001";
const BANCO = "01.01.01.003.002";
const CAJA = "01.01.01.001.005";
const DEU = "01.01.02.001.001";
const PROV = "02.01.01.001.001";
const CUENTAS = [
  { codigo: PROD, nombre: "Sueldos, Jornales y Contribuciones" },
  { codigo: APAGAR, nombre: "Sueldos A Pagar" },
  { codigo: BANCO, nombre: "Banco Credicoop" },
  { codigo: CAJA, nombre: "Caja Manuel" },
  { codigo: DEU, nombre: "Deudores por Ventas" },
  { codigo: PROV, nombre: "Proveedores" },
];
const TESORERIA = [
  { cuenta: BANCO, nombre: "Credicoop", tipo: "banco", moneda: "ARS", activa: true },
  { cuenta: CAJA, nombre: "Caja de Manuel", tipo: "caja", moneda: "ARS", activa: true },
  { cuenta: "01.01.01.009.001", nombre: "Caja dólares", tipo: "caja", moneda: "USD", activa: true },
];
const CLIENTES = [{ id: 31, nombre: "CEVT", activo: true }, { id: 32, nombre: "Otro", activo: false }];
const SEIS = ["e1", "e2", "e3", "e4", "e5", "e6"];
const EMPLEADOS = SEIS.map((id, i) => ({ id, nombre: `Empleado ${i + 1}`, activo: true }));
const LIQ = {
  id: 7, empresa_id: E, periodo: "Diciembre 2026", fecha: "2026-12-31", estado: "confirmada",
  renglones: SEIS.map((id, i) => ({ empleado_id: id, nombre: `Empleado ${i + 1}`, valores: { basico: 900000 } })),
};
const POR_EMPLEADO = SEIS.map((id, i) => ({ empleado_id: id, nombre: `Empleado ${i + 1}`, total: 900000 }));
const ctxBase = (extra = {}) => ({
  liq: LIQ, porEmpleado: POR_EMPLEADO, pagado: {}, existentes: [], tesoreria: TESORERIA, clientes: CLIENTES, cuentaAPagar: APAGAR, cuentaDeudores: DEU, ...extra,
});
const cada = (v, lista = SEIS) => Object.fromEntries(lista.map((e) => [e, v]));

// ─── Reglas ───

test("el ejemplo de Tadeo: un cliente paga $ 500.000 a 6 empleados y cada uno se completa con banco o efectivo", () => {
  const formas = [
    { tipo: "cliente", cliente_id: 31, montos: cada("500.000") },
    { tipo: "caja", cuenta: BANCO, montos: cada("400.000", ["e1", "e2", "e3"]) },
    { tipo: "caja", cuenta: CAJA, montos: cada("400000", ["e4", "e5", "e6"]) },
  ];
  const { ops, errores } = pagosConFormas({ fecha: "2027-01-05", formas }, ctxBase());
  assert.deepEqual(errores, []);
  assert.equal(ops.length, 12, "6 del cliente + 3 del banco + 3 de la caja");
  const cliente = ops.filter((o) => o.cliente_id);
  assert.equal(cliente.length, 6);
  assert.deepEqual([...new Set(cliente.map((o) => `${o.cuenta_debe}>${o.cuenta_haber}`))], [`${APAGAR}>${DEU}`], "baja Sueldos a Pagar y lo que nos debe el cliente");
  assert.equal(cliente.reduce((s, o) => s + o.total, 0), 3000000);
  assert.match(cliente[0].descripcion, /lo paga CEVT/);
  assert.deepEqual(ops.filter((o) => o.cuenta_haber === BANCO).map((o) => o.origen_id), ["l7:e1:2", "l7:e2:2", "l7:e3:2"], "segundo pago de cada uno");
  // Todos quedan pagados
  assert.deepEqual(pagadoPorEmpleado(7, ops), cada(900000));
  // No mueve caja: sale en "Operaciones sin movimiento de fondos"
  const sin = operacionesSinFondos({ ops: cliente.map((o, i) => ({ ...o, id: i + 1 })), cuentas: CUENTAS, meses: ["2027-01"] });
  assert.equal(sin.total, 3000000);
});

test("no deja pagar de más, ni cajas en dólares, ni clientes inactivos, ni formas vacías", () => {
  const de = (formas, extra) => pagosConFormas({ fecha: "2027-01-05", formas }, ctxBase(extra)).errores;
  assert.match(de([{ tipo: "cliente", cliente_id: 31, montos: { e1: 500000 } }, { tipo: "caja", cuenta: BANCO, montos: { e1: 500000 } }])[0], /Empleado 1: le falta cobrar \$ 900\.000,00 y se le asignan \$ 1\.000\.000,00/);
  assert.match(de([{ tipo: "caja", cuenta: BANCO, montos: { e1: 900000 } }], { pagado: { e1: 100000 } })[0], /le falta cobrar \$ 800\.000/);
  assert.match(de([{ tipo: "caja", cuenta: "01.01.01.009.001", montos: { e1: 1 } }])[0], /en pesos/);
  assert.match(de([{ tipo: "cliente", cliente_id: 32, montos: { e1: 1 } }])[0], /elegí el cliente/);
  assert.match(de([{ tipo: "cliente", cliente_id: 31, montos: { e1: 1 } }], { cuentaDeudores: null })[0], /Deudores por Ventas/);
  assert.match(de([{ tipo: "caja", cuenta: BANCO, montos: {} }])[0], /Forma 1: no tiene importes/);
  assert.match(de([{ tipo: "caja", cuenta: BANCO, montos: { otro: 5 } }])[0], /no está en la liquidación/);
  assert.match(de([])[0], /al menos una forma/);
  assert.match(pagosConFormas({ fecha: "", formas: [{ tipo: "caja", cuenta: BANCO, montos: { e1: 1 } }] }, ctxBase()).errores[0], /fecha/);
});

test("numeración: sigue después del pago más alto (aunque esté anulado)", () => {
  const existentes = [
    { origen: "pago_sueldo", origen_id: "l7:e1:1" }, { origen: "pago_sueldo", origen_id: "l7:e1:3", anulada_at: "x" },
    { origen: "pago_sueldo", origen_id: "l7:e1:a2026-12" }, { origen: "pago_sueldo", origen_id: "l70:e2:9" },
  ];
  assert.deepEqual(ultimosNumeros(7, existentes), { e1: 3 });
  const { ops } = pagosConFormas({ fecha: "2027-01-05", formas: [{ tipo: "caja", cuenta: BANCO, montos: { e1: 1, e2: 1 } }] }, ctxBase({ existentes }));
  assert.deepEqual(ops.map((o) => o.origen_id), ["l7:e1:4", "l7:e2:1"]);
});

test("pantalla: partes iguales entre los tildados, completar lo que falta y el resumen", () => {
  const pend = SEIS.map((id) => ({ empleado_id: id, falta: 900000 }));
  let formas = [{ ...formaVacia("cliente", 1), total: "3.000.000" }, formaVacia("caja", 2)];
  formas[0] = { ...formas[0], montos: repartirIgual(formas, 0, pend, SEIS) };
  assert.deepEqual(Object.values(formas[0].montos), Array(6).fill("500000"));
  formas[1] = { ...formas[1], montos: completarConForma(formas, 1, pend) };
  assert.deepEqual(Object.values(formas[1].montos), Array(6).fill("400000"));
  const r = resumenFormas(formas, pend);
  assert.deepEqual([r.total, r.porForma[0].sinRepartir, r.porEmpleado.e3.queda], [5400000, 0, 0]);
  // Con 4 tildados: $ 750.000 a cada uno (no pasa lo que les falta)
  const otra = [{ ...formaVacia("cliente", 1), total: "3.000.000" }];
  assert.deepEqual(Object.values(repartirIgual(otra, 0, pend, ["e1", "e2", "e3", "e4"])), ["750000", "750000", "750000", "750000"]);
  // Si a uno le falta menos, se le pone lo que le falta y lo que sobra pasa al último
  const poco = [{ empleado_id: "e1", falta: 100000 }, { empleado_id: "e2", falta: 900000 }];
  const m = repartirIgual([{ ...formaVacia("caja", 1), total: "1.000.000" }], 0, poco, ["e1", "e2"]);
  assert.deepEqual(m, { e1: "100000", e2: "900000" });
});

// ─── Servidor ───

function mockApi({ pagos = [] } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?") && u.includes(`id=eq.${EMP}`), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: EMPLEADOS }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: CLIENTES }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_liquidaciones"), respond: () => ({ status: 200, body: [LIQ] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") { escrito.push({ tabla: "fin_operaciones", metodo: "POST", body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        if (o?.method === "PATCH") { escrito.push({ tabla: "fin_operaciones", metodo: "PATCH", url: decodeURIComponent(u), body: JSON.parse(o.body) }); return { status: 200, body: [{ id: 1 }] }; }
        const uno = u.match(/[?&]id=eq\.(\d+)/);
        return { status: 200, body: uno ? pagos.filter((x) => String(x.id) === uno[1]) : pagos };
      },
    },
  ]);
  return escrito;
}
const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (rol, body) => api.POST(new Request("http://localhost/api/finanzas/sueldos", {
  method: "POST", headers: { Authorization: `Bearer ${await token(rol)}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

test("/api/finanzas/sueldos — pagar_formas: todo junto al libro, con lo ya pagado en cuenta", async () => {
  mockApi();
  assert.equal((await pedir("administrativo", { accion: "pagar_formas", id: 7 })).status, 403, "solo el Dueño");
  const ya = [{ id: 50, origen: "pago_sueldo", origen_id: "l7:e1:1", total_ars: 500000, total: 500000 }];
  let escrito = mockApi({ pagos: ya });
  const mucho = await pedir("gerencial", { accion: "pagar_formas", id: 7, fecha: "2027-01-05", formas: [{ tipo: "caja", cuenta: BANCO, montos: { e1: 500000 } }] });
  assert.equal(mucho.status, 400, "a e1 le faltan 400.000");
  assert.equal(escrito.length, 0);
  escrito = mockApi({ pagos: ya });
  const r = await pedir("gerencial", {
    accion: "pagar_formas", id: 7, fecha: "2027-01-05",
    formas: [{ tipo: "cliente", cliente_id: 31, montos: { e1: 400000, e2: 500000 } }, { tipo: "caja", cuenta: CAJA, montos: { e2: "400.000" } }],
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).pagos, 3);
  const ops = escrito.find((x) => x.tabla === "fin_operaciones").body;
  assert.deepEqual(ops.map((o) => [o.cuenta_debe, o.cuenta_haber, o.total, o.cliente_id ?? null, o.origen_id, o.empresa_id]), [
    [APAGAR, DEU, 400000, 31, "l7:e1:2", E], [APAGAR, DEU, 500000, 31, "l7:e2:1", E], [APAGAR, CAJA, 400000, null, "l7:e2:2", E],
  ]);
});

test("/api/finanzas/sueldos — un pago que hizo un cliente no se corrige: se anula", async () => {
  mockApi({ pagos: [{ id: 60, origen: "pago_sueldo", origen_id: "l7:e1:1", cliente_id: 31, total: 1, total_ars: 1, cuenta_haber: DEU }] });
  const r = await pedir("gerencial", { accion: "corregir_pago", op_id: 60, importe: 1, cuenta: BANCO, fecha: "2027-01-05" });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /lo hizo un cliente/);
});

// ─── Pantalla ───

test("Sueldos — 🧩 Varias formas: cliente en partes iguales, efectivo completa y se manda todo junto", async () => {
  const { conceptos, areas } = leerConfigSueldos(null, CUENTAS);
  const pagoCliente = { id: 70, fecha: "2026-12-20", entidad: "Empleado 6", origen: "pago_sueldo", origen_id: "l7:e6:1", cliente_id: 31, total: 100000, total_ars: 100000, cuenta_haber: DEU };
  const datos = {
    conceptos, areas, config_guardada: true, cuentas: CUENTAS, cuentas_area: [], cuenta_a_pagar: APAGAR, empleados: EMPLEADOS,
    tesoreria: TESORERIA, liquidaciones: [LIQ], pagos: [pagoCliente], clientes: [{ id: 31, nombre: "CEVT", saldo: 3000000 }],
  };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (!o.method || o.method === "GET") return new Response(JSON.stringify(datos), { status: 200 });
    enviados.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ ok: true, pagos: 12 }), { status: 200 });
  };
  render(<FinanzasSueldos />);
  fireEvent.click(await screen.findByText("Diciembre 2026"));
  // El pago que hizo el cliente se ve con su nombre y sin ✏ (se anula y se carga de nuevo)
  assert.ok(await screen.findByText("Empleado 6 · lo paga CEVT"));
  assert.equal(screen.queryByRole("button", { name: "Corregir el pago a Empleado 6" }), null);

  fireEvent.click(screen.getByRole("button", { name: /Varias formas/ }));
  const grilla = await screen.findByTestId("sueldos-varias-formas");
  fireEvent.change(within(grilla).getByLabelText("Caja o banco (forma 1)"), { target: { value: CAJA } });
  fireEvent.click(within(grilla).getByRole("button", { name: "＋ Lo paga un cliente" }));
  fireEvent.change(within(grilla).getByLabelText("Cliente que paga (forma 2)"), { target: { value: "31" } });
  fireEvent.change(within(grilla).getByLabelText("Monto total de la forma 2"), { target: { value: "3.000.000" } });
  fireEvent.click(within(grilla).getAllByRole("button", { name: /Partes iguales/ })[1]);
  assert.equal(within(grilla).getByLabelText("Empleado 1: importe de CEVT").value, "500000");
  assert.equal(within(grilla).getByLabelText("Empleado 6: importe de CEVT").value, "500000");
  fireEvent.click(within(grilla).getAllByRole("button", { name: /Lo que falta/ })[0]);
  assert.equal(within(grilla).getByLabelText("Empleado 1: importe de Caja de Manuel").value, "400000");
  assert.equal(within(grilla).getByLabelText("Empleado 6: importe de Caja de Manuel").value, "300000", "a Empleado 6 ya le pagaron 100.000");
  assert.equal(within(grilla).getAllByText("✓ pagado").length, 6);
  fireEvent.click(within(grilla).getByRole("button", { name: /Pagar \$ 5\.300\.000,00 \(12 pagos\)/ }));
  await waitFor(() => assert.equal(enviados.length, 1));
  const b = enviados[0];
  assert.deepEqual([b.accion, b.id, b.formas.length, b.formas[0].tipo, b.formas[0].cuenta, b.formas[1].tipo, b.formas[1].cliente_id], ["pagar_formas", 7, 2, "caja", CAJA, "cliente", 31]);
  assert.equal(b.formas[1].montos.e3, "500000");
});

// tests/cc-ajuste-saldos-varios.test.jsx — 18/12 (pedido de Tadeo): ajustar
// de una vez el saldo de varias cuentas corrientes (clientes o proveedores),
// cada una con su saldo, sobre todo las que están en 0.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { operacionAjusteSaldo, operacionesAjusteVarios, origenIdAjuste, MAX_AJUSTES_VARIOS } from "../app/lib/finanzasAjusteSaldo.js";
import { conProveedoresSinMovimientos, saldosProveedores } from "../app/lib/finanzasProveedores.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiClientes = await import("../app/api/finanzas/clientes/route.js");
const apiProveedores = await import("../app/api/finanzas/proveedores/route.js");
const { default: AjusteVarios } = await import("../app/components/FinanzasAjusteVarios.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PROV = "02.01.02.001.001";
const DEUD = "01.01.02.001.001";
const VENTAS = "04.01.01.001.001";
const AREA = "03.03.01.001.001";
const CUENTAS = [
  { codigo: PROV, nombre: "Proveedores", activa: true }, { codigo: DEUD, nombre: "Deudores por Ventas", activa: true },
  { codigo: VENTAS, nombre: "Ventas", activa: true },
];
const ctx = { cuentaCc: DEUD, cuentaAjuste: AREA };
const base = { lado: "cliente", fecha: "2026-12-18", motivo: "Saldo inicial que faltaba" };

test("operacionesAjusteVarios — un ajuste por cuenta, cada una con su saldo; las que ya tienen ese saldo se saltan", () => {
  const saldos = new Map([["c1", { nombre: "Ana", saldo: 0 }], ["c2", { nombre: "Beto", saldo: 0 }], ["c3", { nombre: "Caro", saldo: 500 }]]);
  const r = operacionesAjusteVarios({ ...base, saldos, items: [{ clave: "c1", saldoNuevo: 1000 }, { clave: "c2", saldoNuevo: -300 }, { clave: "c3", saldoNuevo: 500 }, { clave: "c1", saldoNuevo: 9 }] }, ctx);
  assert.deepEqual(r.errores, []);
  assert.deepEqual(r.sinCambio, ["Caro"]);
  assert.equal(r.ops.length, 2, "Caro ya está en 500 y c1 repetido cuenta una vez");
  assert.deepEqual([r.ops[0].cliente_id, r.ops[0].cuenta_debe, r.ops[0].cuenta_haber, r.ops[0].total], [1, DEUD, AREA, 1000]);
  assert.deepEqual([r.ops[1].cliente_id, r.ops[1].cuenta_debe, r.ops[1].cuenta_haber, r.ops[1].total], [2, AREA, DEUD, 300]);
  assert.deepEqual(r.diferencias, [1000, -300]);
  assert.ok(r.ops.every((o) => o.origen === "ajuste_saldo" && /Saldo inicial que faltaba/.test(o.descripcion)));
});

test("operacionesAjusteVarios — errores: sin motivo, sin tildar, cuenta que no existe, todas sin cambio, demasiadas", () => {
  const saldos = new Map([["c1", { nombre: "Ana", saldo: 0 }]]);
  assert.match(operacionesAjusteVarios({ ...base, saldos, motivo: "", items: [{ clave: "c1", saldoNuevo: 5 }] }, ctx).errores[0], /Ana: .*motivo/);
  assert.match(operacionesAjusteVarios({ ...base, saldos, items: [] }, ctx).errores[0], /Tildá/);
  assert.match(operacionesAjusteVarios({ ...base, saldos, items: [{ clave: "c9", saldoNuevo: 5 }] }, ctx).errores[0], /no encontré/);
  assert.match(operacionesAjusteVarios({ ...base, saldos, items: [{ clave: "c1", saldoNuevo: 0 }] }, ctx).errores[0], /ya tienen ese saldo/);
  assert.match(operacionesAjusteVarios({ ...base, saldos, items: [{ clave: "c1", saldoNuevo: "x" }] }, ctx).errores[0], /Ana: .*cuánto/);
  const muchas = Array.from({ length: MAX_AJUSTES_VARIOS + 1 }, (_, i) => ({ clave: `c${i}`, saldoNuevo: 1 }));
  assert.match(operacionesAjusteVarios({ ...base, saldos, items: muchas }, ctx).errores[0], /muchas/);
});

test("origen_id — cada ajuste lleva una marca propia (el índice único chocaba con el segundo ajuste de la misma cuenta)", () => {
  const d = { lado: "proveedor", clave: "p12", nombre: "X", saldoActual: 0, saldoNuevo: 100, fecha: "2026-12-18", motivo: "Saldo real" };
  const a = operacionAjusteSaldo(d, { cuentaCc: PROV, cuentaAjuste: AREA }).op.origen_id;
  const b = operacionAjusteSaldo(d, { cuentaCc: PROV, cuentaAjuste: AREA }).op.origen_id;
  assert.match(a, /^p12:/);
  assert.notEqual(a, b);
  assert.equal(origenIdAjuste("p12", "abc"), "p12:abc");
  assert.ok(origenIdAjuste("e" + "X".repeat(200)).length <= 60);
  const saldos = new Map([["p1", { nombre: "A", saldo: 0 }], ["p2", { nombre: "B", saldo: 0 }]]);
  const r = operacionesAjusteVarios({ lado: "proveedor", fecha: "2026-12-18", motivo: "Saldo real", saldos, items: [{ clave: "p1", saldoNuevo: 1 }, { clave: "p2", saldoNuevo: 2 }] }, { cuentaCc: PROV, cuentaAjuste: AREA });
  assert.equal(new Set(r.ops.map((o) => o.origen_id)).size, 2);
  // El cliente con OT lleva la marca "según OT"; el proveedor no
  const cli = operacionesAjusteVarios({ lado: "cliente", fecha: "2026-12-18", motivo: "Saldo real", saldos: new Map([["c1", { nombre: "A", saldo: 500, porOt: true }], ["c2", { nombre: "B", saldo: 0 }]]), items: [{ clave: "c1", saldoNuevo: 0 }, { clave: "c2", saldoNuevo: 10 }] }, { cuentaCc: DEUD, cuentaAjuste: AREA });
  assert.match(cli.ops[0].origen_id, /^c1:ot-/);
  assert.doesNotMatch(cli.ops[1].origen_id, /:ot-/);
  assert.doesNotMatch(r.ops[0].origen_id, /:ot-/);
});

test("conProveedoresSinMovimientos — suma con $0 los proveedores activos que nunca tuvieron movimientos", () => {
  const ops = [{ fecha: "2026-11-01", proveedor_id: 5, total_ars: 800, cuenta_debe: "05.01", cuenta_haber: PROV }];
  const lista = conProveedoresSinMovimientos(saldosProveedores(ops, new Set([PROV]), [{ id: 5, nombre: "Sur" }]), [{ id: 5, nombre: "Sur" }, { id: 6, nombre: "Norte", activo: true }, { id: 7, nombre: "Viejo", activo: false }]);
  assert.deepEqual(lista.map((s) => [s.clave, s.deuda]), [["p5", 800], ["p6", 0]]);
});

/* ─── Las rutas ─────────────────────────────────────────────────────── */

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;
const pedir = async (api, url, body) => api.POST(new Request(`http://localhost${url}`, {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
}));

function mockApi({ ops = [] } = {}) {
  const escrito = { cuentas: [], ops: [] };
  const lista = (body) => ({ status: 200, body });
  const post = (dest) => (u, o) => {
    if (o?.method !== "POST") return null;
    const body = JSON.parse(o.body);
    const filas = Array.isArray(body) ? body : [body];
    dest.push(...filas);
    return { status: 201, body: filas.map((f, i) => ({ id: 90 + i, ...f })) };
  };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => lista([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => lista([{ id: EMP, nombre: "Tadeo" }]) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: (u, o) => post(escrito.cuentas)(u, o) || lista(CUENTAS) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => lista([{ id: 7, nombre: "Felipe", activo: true }, { id: 8, nombre: "Gala", activo: true }]) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => lista([{ id: 5, nombre: "Carpintería Sur", activo: true }, { id: 6, nombre: "Herrajes Norte", activo: true }]) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: (u, o) => post(escrito.ops)(u, o) || lista(ops) },
  ]);
  return escrito;
}

test("/api/finanzas/clientes ajuste_saldo_varios — anota un ajuste por cliente con el saldo de hoy del servidor", async () => {
  const escrito = mockApi({ ops: [{ id: 1, fecha: "2026-11-01", cliente_id: 7, total_ars: 1500, cuenta_debe: DEUD, cuenta_haber: VENTAS }] });
  const res = await pedir(apiClientes, "/api/finanzas/clientes", { accion: "ajuste_saldo_varios", items: [{ clave: "c7", saldo_nuevo: 1000 }, { clave: "c8", saldo_nuevo: 2000 }], fecha: "2026-12-18", motivo: "Saldo real" });
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual([d.ajustados, d.neto, d.cuenta_creada], [2, 1500, AREA]);
  assert.equal(escrito.cuentas.length, 1, "la cuenta del ajuste se crea una sola vez");
  assert.deepEqual(escrito.ops.map((o) => [o.cliente_id, o.cuenta_debe, o.cuenta_haber, o.total]), [[7, AREA, DEUD, 500], [8, DEUD, AREA, 2000]]);
});

test("/api/finanzas/proveedores ajuste_saldo_varios — un proveedor sin movimientos se puede ajustar; con un error no se anota nada", async () => {
  const escrito = mockApi();
  const res = await pedir(apiProveedores, "/api/finanzas/proveedores", { accion: "ajuste_saldo_varios", items: [{ clave: "p6", saldo_nuevo: 700 }], fecha: "2026-12-18", motivo: "Deuda vieja" });
  assert.equal(res.status, 200);
  assert.deepEqual(escrito.ops.map((o) => [o.proveedor_id, o.cuenta_debe, o.cuenta_haber, o.total]), [[6, AREA, PROV, 700]]);
  const mal = mockApi();
  const r2 = await pedir(apiProveedores, "/api/finanzas/proveedores", { accion: "ajuste_saldo_varios", items: [{ clave: "p6", saldo_nuevo: 700 }, { clave: "p99", saldo_nuevo: 1 }], fecha: "2026-12-18", motivo: "Deuda vieja" });
  assert.equal(r2.status, 400);
  assert.equal(mal.ops.length + mal.cuentas.length, 0, "si una falla, no se anota ninguna ni se crea la cuenta");
});

/* ─── La pantalla ───────────────────────────────────────────────────── */

test("⚖ Ajustar varios saldos — filtra las en 0, tilda, pone el mismo saldo a todas y manda uno por cuenta", async () => {
  const pedidos = [];
  global.fetch = async (u, o) => {
    if (o?.method === "POST") { pedidos.push({ url: String(u), body: JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true, ajustados: 2 }), { status: 200 }); }
    return new Response("{}", { status: 200 });
  };
  let hecho = 0;
  const filas = [{ clave: "p5", nombre: "Sur", saldo: 800 }, { clave: "p6", nombre: "Norte", saldo: 0 }, { clave: "p7", nombre: "Este", saldo: 0 }];
  render(<AjusteVarios lado="proveedor" filas={filas} onCerrar={() => {}} onHecho={() => { hecho += 1; }} />);
  assert.equal(screen.queryByLabelText("Ajustar Sur"), null, "arranca mostrando solo las que están en 0");
  fireEvent.click(screen.getByRole("button", { name: "Tildar las que se ven" }));
  fireEvent.change(screen.getByLabelText("Saldo para todas"), { target: { value: "1.000" } });
  fireEvent.click(screen.getByRole("button", { name: "Poner en las 2 tildadas" }));
  fireEvent.change(screen.getByLabelText("Queda en (Este)"), { target: { value: "250" } });
  fireEvent.change(screen.getByLabelText("Para qué lado (Este)"), { target: { value: "favor" } });
  assert.match(screen.getByRole("status").textContent, /Se ajustan 2/);
  fireEvent.click(screen.getByRole("button", { name: "Ajustar 2 cuentas" }));
  await waitFor(() => assert.match(screen.getByRole("alert").textContent, /motivo/));
  fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Deuda vieja del libro" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajustar 2 cuentas" }));
  await waitFor(() => assert.equal(hecho, 1));
  assert.equal(pedidos[0].url, "/api/finanzas/proveedores");
  assert.equal(pedidos[0].body.accion, "ajuste_saldo_varios");
  assert.deepEqual(pedidos[0].body.items, [{ clave: "p6", saldo_nuevo: 1000 }, { clave: "p7", saldo_nuevo: -250 }]);
  assert.ok(pedidos[0].body.op_id, "lleva número de operación");
});

test("📒 Cuentas corrientes — el botón ⚖ Ajustar varios saldos está a la vista y cambia entre clientes y proveedores", async () => {
  const { default: FinanzasCuentasCorrientes } = await import("../app/components/FinanzasCuentasCorrientes.jsx");
  const ok = (body) => new Response(JSON.stringify(body), { status: 200 });
  global.fetch = async (u) => {
    const url = String(u);
    if (url.includes("/api/finanzas/clientes")) return ok({ cuentas: [], clientes: [{ id: 1, nombre: "Gómez" }], operaciones: [], cuentas_deudores: ["DEU"], ventas_ot: {} });
    if (url.includes("/api/finanzas/proveedores")) return ok({ cuentas: [], proveedores: [{ id: 7, nombre: "Herrajes Norte", activo: true }], operaciones: [], cuentas_proveedores: ["PRV"] });
    return ok({ pares: [], clientes: [] });
  };
  render(<FinanzasCuentasCorrientes />);
  fireEvent.click((await screen.findAllByRole("button", { name: "⚖ Ajustar varios saldos" }))[0]);
  assert.ok(await screen.findByLabelText("Ajustar Gómez"), "arranca con los clientes en 0");
  fireEvent.click(screen.getByRole("button", { name: "🏭 Proveedores" }));
  assert.ok(await screen.findByLabelText("Ajustar Herrajes Norte"), "el proveedor sin movimientos aparece con $0");
  assert.equal(screen.queryByLabelText("Ajustar Gómez"), null);
});

test("cuenta por OT — los ⚖ ajustes van aparte de lo cobrado; los que suben, solo si se hicieron según OT (18/12)", async () => {
  const { cuentasPorOt, resumirCliente, cuentaOtAl } = await import("../app/lib/finanzasOtClientes.js");
  const BANCO = "01.01.01.002.001";
  const ops = [
    { id: 10, fecha: "2026-11-01", cliente_id: 5, entidad: "Hotel", proyecto_id: 1, total_ars: 2000, cuenta_debe: BANCO, cuenta_haber: DEUD, origen: "cobro" },
    { id: 11, fecha: "2026-12-18", cliente_id: 5, entidad: "Hotel", proyecto_id: null, total_ars: 8000, cuenta_debe: AREA, cuenta_haber: DEUD, origen: "ajuste_saldo" },
    { id: 12, fecha: "2026-12-18", cliente_id: 5, entidad: "Hotel", proyecto_id: null, total_ars: 1500, cuenta_debe: DEUD, cuenta_haber: AREA, origen: "ajuste_saldo", origen_id: "c5:ot-abc" },
    // Un ajuste viejo que subió el saldo del libro (sin marca): ya está en el valor de la OT, no suma otra vez
    { id: 13, fecha: "2026-11-20", cliente_id: 5, entidad: "Hotel", proyecto_id: null, total_ars: 9999, cuenta_debe: DEUD, cuenta_haber: AREA, origen: "ajuste_saldo", origen_id: "c5" },
  ];
  const [c] = cuentasPorOt({
    proyectos: [{ id: 1, ot: "7001", cliente: "Hotel", cliente_id: 5, estado: "", created_at: "2026-10-01T12:00:00Z" }],
    precios: new Map([["7001", 10000]]), ops, cuentasDeu: new Set([DEUD]), clientes: [{ id: 5, nombre: "Hotel" }],
  });
  assert.deepEqual(c.cobros.map((x) => [x.id, x.importe, Boolean(x.ajuste)]), [[10, 2000, false], [11, 8000, true], [12, -1500, true]]);
  const al = cuentaOtAl(c);
  assert.deepEqual([al.vendido, al.cobrado, al.ajustado, al.saldo], [10000, 2000, 6500, 1500]);
  const r = resumirCliente(c);
  assert.deepEqual([r.cobrado, r.ajustado, r.saldo], [2000, 6500, 1500]);
});

test("/api/finanzas/clientes ajuste_saldo_varios — si no se pueden leer las OT, ajusta desde la contabilidad sin romperse", async () => {
  const mod = await import("../app/lib/finanzasAjusteSaldoServidor.js");
  assert.equal(typeof mod.ajustarSaldosVarios, "function");
  // Sin poder leer las OT (mock sin esas tablas) usa el saldo de la contabilidad, sin romperse
  const escrito = mockApi();
  const res = await pedir(apiClientes, "/api/finanzas/clientes", { accion: "ajuste_saldo_varios", items: [{ clave: "c7", saldo_nuevo: 100 }], fecha: "2026-12-18", motivo: "Saldo real" });
  assert.equal(res.status, 200);
  assert.equal(escrito.ops[0].total, 100);
});

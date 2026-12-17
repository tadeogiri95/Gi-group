// tests/finanzas-para-ordenar.test.jsx — A3 de la auditoría del 17/12: la
// bandeja "Asientos para ordenar" (proveedores que cobraron sin factura
// devengada) arriba de 📆 Devengamiento, con 🧾 Devengar como gasto o
// ⏳ Es un anticipo, y su aviso en el Inicio de Finanzas.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { leerAnticipos, proveedoresParaOrdenar, textoParaOrdenar } from "../app/lib/finanzasParaOrdenar.js";
import { pendientesFinanzas } from "../app/lib/finanzasInicio.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/para-ordenar/route.js");
const { default: FinanzasParaOrdenar } = await import("../app/components/FinanzasParaOrdenar.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");

const PROV = "02.01.02.001.001";
const BANCO = "01.01.01.003.002";
const op = (id, fecha, total, debe, haber, proveedor_id) => ({ id, fecha, total_ars: total, cuenta_debe: debe, cuenta_haber: haber, proveedor_id });
const OPS = [
  op(1, "2026-11-01", 1000, "04.01", PROV, 5), op(2, "2026-11-10", 1500, PROV, BANCO, 5), // EDENOR: 500 a favor
  op(3, "2026-12-02", 300, PROV, BANCO, 6), op(4, "2026-12-09", 200, PROV, BANCO, 6), // ESTUDIO: 500 a favor, último pago 09/12
  op(5, "2026-11-01", 800, "04.01", PROV, 7), op(6, "2026-11-05", 800, PROV, BANCO, 7), // al día
  op(7, "2026-11-05", 0.5, PROV, BANCO, 8), // redondeo
];
const PROVEEDORES = [
  { id: 5, nombre: "EDENOR", fin_tipo: "LUZ" }, { id: 6, nombre: "ESTUDIO PEREZ" }, { id: 7, nombre: "EGGER" }, { id: 8, nombre: "OTRO" },
];

test("lista: solo los que tienen saldo a favor, del mayor al menor, con su último pago", () => {
  const items = proveedoresParaOrdenar({ ops: OPS, cuentasProv: new Set([PROV]), proveedores: PROVEEDORES });
  assert.deepEqual(items.map((x) => [x.nombre, x.a_favor, x.ultimo_pago, x.fin_tipo]), [
    ["EDENOR", 500, "2026-11-10", "LUZ"],
    ["ESTUDIO PEREZ", 500, "2026-12-09", ""],
  ]);
});

test("anticipo: deja de aparecer hasta que el saldo a favor pase lo marcado", () => {
  const base = { ops: OPS, cuentasProv: new Set([PROV]), proveedores: PROVEEDORES };
  assert.deepEqual(proveedoresParaOrdenar({ ...base, anticipos: leerAnticipos({ 5: { monto: 500 } }) }).map((x) => x.proveedor_id), [6]);
  assert.deepEqual(proveedoresParaOrdenar({ ...base, anticipos: leerAnticipos({ 5: { monto: 300 } }) }).map((x) => x.proveedor_id), [5, 6], "pagó más después del anticipo");
  assert.deepEqual(leerAnticipos({ x: { monto: 1 }, 9: { monto: 0 }, 4: { monto: "12.5", fecha: "2026-12-17T00:00" } }), { 4: { monto: 12.5, fecha: "2026-12-17", quien: "" } });
  assert.deepEqual(leerAnticipos(null), {});
});

test("Inicio de Finanzas: el aviso lleva a Devengamiento", () => {
  const [p] = pendientesFinanzas({ hoy: "2026-12-17", paraOrdenar: 2 });
  assert.deepEqual([p.id, p.ir, p.cantidad, p.tono], ["para_ordenar", "fin-devengamiento", 2, "ambar"]);
  assert.equal(p.texto, textoParaOrdenar(2));
  assert.equal(pendientesFinanzas({ hoy: "2026-12-17" }).length, 0);
});

// ─── Servidor ───

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (rol, metodo, body) => api[metodo](new Request("http://localhost/api/finanzas/para-ordenar", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi({ config = null } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ url: u, metodo: o.method, body: JSON.parse(o.body) }); return { status: 200, body: [{}] }; }
        return { status: 200, body: config ? [{ valor: config }] : [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: () => ({ status: 200, body: OPS }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: [{ codigo: PROV, nombre: "Proveedores", activa: true }, { codigo: "04.01", nombre: "Electricidad", activa: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: [{ codigo: "LUZ", nombre: "Electricidad", cuenta_debe: "04.01", activo: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO, nombre: "Banco", tipo: "banco", moneda: "ARS" }] }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: (u) => ({ status: 200, body: u.includes("id=eq.99") ? [] : PROVEEDORES }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return escrito;
}

test("/api/finanzas/para-ordenar — solo el Dueño; lista con conceptos", async () => {
  mockApi();
  for (const rol of ["administrativo", "operativo"]) assert.equal((await pedir(rol, "GET")).status, 403, rol);
  const res = await pedir("gerencial", "GET");
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.items.map((x) => x.proveedor_id), [5, 6]);
  assert.deepEqual(d.conceptos.map((c) => c.codigo), ["LUZ"]);
});

test("/api/finanzas/para-ordenar — marcar y quitar un anticipo", async () => {
  let escrito = mockApi();
  assert.equal((await pedir("gerencial", "POST", { accion: "anticipo", proveedor_id: 6, monto: 500 })).status, 200);
  assert.equal(escrito[0].metodo, "POST");
  assert.deepEqual([escrito[0].body.clave, escrito[0].body.valor["6"].monto], ["finanzas_anticipos", 500]);
  escrito = mockApi({ config: { 6: { monto: 500 } } });
  assert.equal((await pedir("gerencial", "POST", { accion: "quitar_anticipo", proveedor_id: 6 })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.valor], ["PATCH", {}]);
  mockApi();
  assert.equal((await pedir("gerencial", "POST", { accion: "anticipo", proveedor_id: 99, monto: 1 })).status, 404, "proveedor de otra empresa");
  assert.equal((await pedir("gerencial", "POST", { accion: "anticipo", proveedor_id: 6, monto: 0 })).status, 400);
  assert.equal((await pedir("administrativo", "POST", { accion: "anticipo", proveedor_id: 6, monto: 5 })).status, 403);
});

// ─── Pantalla ───

function mockPantalla() {
  const pedidos = [];
  global.fetch = async (url, o) => {
    const u = String(url);
    if (o?.method === "POST") { pedidos.push({ url: u, ...JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    return new Response(JSON.stringify({
      ok: true, items: [{ proveedor_id: 5, nombre: "EDENOR", a_favor: 500, ultimo_pago: "2026-11-10", fin_tipo: "LUZ" }],
      conceptos: [{ codigo: "LUZ", nombre: "Electricidad", cuenta_debe: "04.01" }], centros: [],
    }), { status: 200 });
  };
  return pedidos;
}

test("pantalla: devengar como gasto manda el gasto del mes del último pago", async () => {
  const pedidos = mockPantalla();
  render(<ToastProvider><FinanzasParaOrdenar /></ToastProvider>);
  await screen.findByText("🧹 Asientos para ordenar (1)");
  assert.match(screen.getByText(/^Queda:/).textContent, /Electricidad \(noviembre 2026\) a Proveedores · EDENOR/);
  fireEvent.click(screen.getByRole("button", { name: "🧾 Devengar como gasto" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  const g = pedidos[0];
  assert.match(g.url, /\/api\/finanzas\/operaciones/);
  assert.deepEqual([g.accion, g.gasto.tipo, g.gasto.neto, g.gasto.fecha_factura, g.gasto.mes, g.gasto.proveedor_id, g.gasto.pagado], ["gasto", "LUZ", 500, "2026-11-10", "2026-11", 5, false]);
  assert.ok(g.op_id);
});

test("pantalla: es un anticipo guarda el monto; sin nada para ordenar no se ve", async () => {
  const pedidos = mockPantalla();
  render(<ToastProvider><FinanzasParaOrdenar /></ToastProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "⏳ Es un anticipo" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual([pedidos[0].accion, pedidos[0].proveedor_id, pedidos[0].monto], ["anticipo", 5, 500]);
  cleanup();
  global.fetch = async () => new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 });
  const { container } = render(<ToastProvider><FinanzasParaOrdenar /></ToastProvider>);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(container.textContent, "");
});

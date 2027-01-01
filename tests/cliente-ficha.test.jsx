// tests/cliente-ficha.test.jsx — N13 (auditoría 25/12): una sola ficha del
// cliente desde Comercial, Cuentas corrientes, Agenda y Cliente y proveedor.
// La plata la ve solo quien entra a Finanzas. Datos de mentira.
process.env.JWT_SECRET ||= "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const { filasDelCliente, idsDelCliente, otsParaMostrar, textoOts } = await import("../app/lib/clienteFicha.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/clientes/ficha/route.js");
const { default: ClientesComercial } = await import("../app/components/ClientesComercial.jsx");
const { default: FinanzasPersonas } = await import("../app/components/FinanzasPersonas.jsx");
const { default: FinanzasUnificados } = await import("../app/components/FinanzasUnificados.jsx");

afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
// Lo prendido y apagado se recuerda por empresa: la que no tiene Presupuestero es otra
const E2 = "33333333-3333-3333-3333-333333333333";
const EMP = "22222222-2222-2222-2222-222222222222";
const CLIENTES = [
  { id: 1, nombre: "Aguilar Cecilia", telefono: "351 555", alias: ["CECI AGUILAR"], activo: true },
  { id: 2, nombre: "Aguilar C.", activo: false, unido_a: 1 },
  { id: 3, nombre: "Hotel Norte", activo: true },
];
const PROYECTOS = [
  { id: 12, ot: "7003", cliente: "Aguilar Cecilia", cliente_id: 1, obra: "Casa Sur", descripcion: "Cocina", estado: "activo", fecha_objetivo: "2027-01-15" },
  { id: 11, ot: "7002", cliente: "AGUILAR C.", cliente_id: 2, obra: "", descripcion: "Placard", estado: "cerrado", fecha_objetivo: "2026-01-15" },
  { id: 10, ot: "7001", cliente: "ceci aguilar", cliente_id: null, descripcion: "Baño", estado: "activo" },
  { id: 9, ot: "7000", cliente: "Hotel Norte", cliente_id: null, descripcion: "Recepción", estado: "activo" },
];

// ─── Reglas ───

test("reglas — suma lo del repetido unido y lo que solo tiene el nombre; lo de otro cliente no", () => {
  assert.deepEqual(idsDelCliente(2, CLIENTES), { id: 1, ids: [1, 2] });
  const ots = otsParaMostrar(filasDelCliente(PROYECTOS, 1, CLIENTES));
  assert.deepEqual(ots.map((o) => [o.ot, o.detalle, o.terminada, o.fecha]), [["7003", "Casa Sur · Cocina", false, "2027-01-15"], ["7001", "Baño", false, null], ["7002", "Placard", true, null]]);
  assert.equal(textoOts(ots), "3 OT: 2 en curso y 1 terminada");
  assert.equal(textoOts([]), "Todavía no tiene OT.");
});

// ─── Servidor ───

const ok = (body) => () => ({ status: 200, body });
function mockApi({ apagado = null, area = null } = {}) {
  const pedidas = [];
  global.fetch = createFetchMock([
    { match: (u) => { pedidas.push(decodeURIComponent(u)); return false; } },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: ok([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: ok(apagado ? [{ modulo: apagado, activo: true, apagado: true }] : []) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: ok([{ area }]) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: ok([]) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: ok(CLIENTES) },
    { match: (u) => u.includes("/rest/v1/fin_personas"), respond: ok([{ id: 5, nombre: "Aguilar Cecilia", cliente_id: 1, direccion: "Calle 1", activo: true }]) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: ok([]) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: ok(PROYECTOS) },
    { match: (u) => u.includes("/rest/v1/presupuestos"), respond: ok([{ id: 1, codigo: "P-2026-225", cliente: "Aguilar Cecilia", cliente_id: 1, fecha: "2026-12-01", estado: "enviado", total: 500 }, { id: 2, codigo: "P-2026-226", cliente: "Hotel Norte", cliente_id: null, fecha: "2026-12-01", estado: "enviado", total: 9 }]) },
  ]);
  return pedidas;
}
const pedir = async (id, rol = "administrativo", empresaId = E) => api.GET(new Request(`http://localhost/api/clientes/ficha?id=${id}`, {
  headers: { Authorization: `Bearer ${(await signAccessToken({ empleadoId: EMP, empresaId, legajo: 7, rol })).token}` },
}));

test("GET /api/clientes/ficha — datos de la agenda, OT sin precios y presupuestos, siempre de su empresa", async () => {
  const pedidas = mockApi();
  const res = await pedir(2);
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual([d.cliente.cliente_id, d.cliente.nombre, d.cliente.telefono, d.cliente.direccion], [1, "Aguilar Cecilia", "351 555", "Calle 1"], "el repetido abre el que quedó");
  assert.deepEqual(d.ots.map((o) => o.ot), ["7003", "7001", "7002"]);
  assert.deepEqual(d.presupuestos.map((p) => p.codigo), ["P-2026-225"]);
  const tablas = pedidas.filter((u) => /rest\/v1\/(fin_clientes|fin_personas|proyectos|presupuestos|proveedores)/.test(u));
  assert.ok(tablas.length >= 5 && tablas.every((u) => u.includes(`empresa_id=eq.${E}`)));
  assert.equal(pedidas.some((u) => u.includes("fin_operaciones")), false, "sin plata");
});

test("GET — quién entra: Diseño sí, otro operario no; sin Presupuestero, el Dueño sin presupuestos", async () => {
  mockApi({ area: "Diseño" });
  assert.equal((await pedir(1, "operario")).status, 200);
  mockApi({ area: "Producción" });
  assert.equal((await pedir(1, "operario")).status, 403);
  mockApi({ apagado: "presupuestos" });
  const d = await (await pedir(1, "gerencial", E2)).json();
  assert.equal(d.presupuestos, null);
  assert.equal(d.ots.length, 3);
  mockApi({ apagado: "presupuestos" });
  assert.equal((await pedir(1, "administrativo", E2)).status, 403, "sin Presupuestero ni Finanzas no hay ficha");
  mockApi();
  assert.equal((await pedir(77)).status, 404);
  assert.equal((await pedir("1;drop")).status, 400);
});

// ─── Pantallas ───

const DEU = "01.01.02.001.001";
const FICHA = {
  ok: true, cliente: { clave: "a5", cliente_id: 1, nombre: "Aguilar Cecilia", telefono: "351 555", direccion: "Calle 1" },
  ots: otsParaMostrar(filasDelCliente(PROYECTOS, 1, CLIENTES)), presupuestos: [{ id: 1, codigo: "P-2026-225", fecha: "2026-12-01", estado: "enviado", total: 500 }],
};
const FINANZAS = {
  cuentas: [{ codigo: DEU, nombre: "Deudores por Ventas" }], clientes: CLIENTES, tesoreria: [], proyectos: PROYECTOS, detalles_pago: {}, cuentas_deudores: [DEU], ventas_ot: {},
  operaciones: [{ id: 1, fecha: "2026-12-01", tipo: "VENTA", cliente_id: 1, entidad: "Aguilar Cecilia", total_ars: 1000, total: 1000, moneda: "ARS", cuenta_debe: DEU, cuenta_haber: "04", estado: "confirmada" }],
};
const UNIFICADOS = { unificadas: [{ cliente_id: 1, proveedor_id: 10, cliente: "Aguilar Cecilia", proveedor: "AGUILAR", nos_debe: 1000, le_debemos: 0, neto: 1000, compensable: 0 }], sugeridas: [], clientes: [], proveedores: [], pares: [] };

function mockPantalla({ ficha = FICHA } = {}) {
  const pedidas = [];
  const rutas = [
    ["/api/clientes/ficha", ficha], ["/api/finanzas/clientes", FINANZAS], ["/api/finanzas/ot-clientes", { clientes: [] }], ["/api/finanzas/unificados", UNIFICADOS],
    ["/api/finanzas/personas", { agenda: [{ clave: "a5", nombre: "Aguilar Cecilia", cliente_id: 1, persona_id: 5, alias: [] }, { clave: "p9", nombre: "Maderas", proveedor_id: 9, alias: [] }], repetidos: [] }],
    ["/api/presupuestos?clientes=1", { clientes: [FICHA.cliente] }], ["/api/presupuestos", { presupuestos: [] }],
  ];
  global.fetch = async (u) => {
    pedidas.push(String(u));
    const r = rutas.find(([x]) => String(u).includes(x));
    return new Response(JSON.stringify(r?.[1] || { error: "no anda" }), { status: r?.[1] ? 200 : 500 });
  };
  return pedidas;
}

test("Comercial — quien no ve la plata: datos, OT y presupuestos, y nada de Finanzas", async () => {
  const pedidas = mockPantalla();
  const vistos = [];
  render(<ClientesComercial onVerPresupuestos={(n) => vistos.push(n)} />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir la ficha de Aguilar Cecilia" }));
  const dialogo = await screen.findByRole("dialog");
  assert.ok(await within(dialogo).findByText(/3 OT: 2 en curso/));
  assert.ok(within(dialogo).getByText(/Calle 1/));
  assert.equal(within(dialogo).queryByRole("button", { name: /Cobrar/ }), null);
  fireEvent.click(within(dialogo).getByRole("button", { name: "Presupuestos (1)" }));
  assert.ok(within(dialogo).getByText("P-2026-225"));
  fireEvent.click(within(dialogo).getByRole("button", { name: /Abrir en Presupuestos/ }));
  assert.deepEqual(vistos, ["Aguilar Cecilia"]);
  assert.equal(pedidas.some((u) => u.includes("/api/finanzas")), false);
});

const revisarCompleta = async () => {
  assert.ok(await screen.findByRole("button", { name: /Cobrar/ }, { timeout: 5000 }));
  const dialogo = screen.getByRole("button", { name: /Cobrar/ }).closest('[role="dialog"]');
  assert.ok(within(dialogo).getAllByText(/Nos debe \$ 1\.000,00/).length);
  assert.ok(await within(dialogo).findByText(/Calle 1/));
  assert.equal(within(dialogo).getAllByText(/351 555/).length, 1, "el teléfono sale una sola vez");
  fireEvent.click(within(dialogo).getByRole("button", { name: "Todas sus OT (3)" }));
  assert.ok(within(dialogo).getByText("Terminada"));
  fireEvent.click(within(dialogo).getByRole("button", { name: "Presupuestos (1)" }));
  assert.ok(within(dialogo).getByText("P-2026-225"));
};

test("la misma ficha con saldo y cobros se abre desde Comercial, Agenda y Cliente y proveedor", async () => {
  mockPantalla();
  render(<ClientesComercial conCuenta />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir la ficha de Aguilar Cecilia" }));
  await revisarCompleta();
  cleanup();
  render(<FinanzasPersonas />);
  fireEvent.click(await screen.findByText("Maderas"));
  assert.equal(screen.queryByRole("button", { name: /Ver su ficha/ }), null, "un proveedor no");
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  fireEvent.click(screen.getByText("Aguilar Cecilia"));
  fireEvent.click(screen.getByRole("button", { name: /Ver su ficha/ }));
  await revisarCompleta();
  cleanup();
  render(<FinanzasUnificados onCerrar={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir la ficha de Aguilar Cecilia" }));
  await revisarCompleta();
});

test("si no se leen los datos nuevos, la cuenta del cliente se ve igual", async () => {
  mockPantalla({ ficha: null });
  render(<ClientesComercial conCuenta />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir la ficha de Aguilar Cecilia" }));
  assert.ok(await screen.findByRole("button", { name: /Cobrar/ }, { timeout: 5000 }));
  await waitFor(() => assert.equal(screen.queryByRole("button", { name: /^Presupuestos \(/ }), null));
});

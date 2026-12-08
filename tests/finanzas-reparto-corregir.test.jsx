// tests/finanzas-reparto-corregir.test.jsx — 07/12 parte 2 (Tadeo: "no puedo
// corregir el proveedor o cliente"): desde la ficha de cualquier movimiento
// se cambia de quién es y un ingreso ya cargado se reparte entre clientes.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { operacionCorregida, quienCorregido } from "../app/lib/finanzasCorregir.js";
import { porQueNoRepartir, repartoDeOperacion } from "../app/lib/finanzasReparto.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/operaciones/route.js");
const { Detalle } = await import("../app/components/FinanzasMovimientos.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const BANCO = "01.01.01.003.002";
const DEU = "01.01.02.001.001";
const CLIENTES = [{ id: 2, nombre: "BCG", activo: true }, { id: 3, nombre: "Arcor", activo: true }, { id: 4, nombre: "Viejo", unido_a: 2 }];
const PROVEEDORES = [{ id: 9, nombre: "VINY", activo: true }];
const TESORERIA = [{ cuenta: BANCO, nombre: "Credicoop", tipo: "banco", moneda: "ARS" }];
const cobro = {
  id: 7, fecha: "2026-11-05", tipo: "COBRO", neto: 1000, iva: 0, otros_impuestos: 0, total: 1000, total_ars: 1000, moneda: "ARS",
  cuenta_debe: BANCO, cuenta_haber: DEU, descripcion: "Transf. recibida", origen: "banco", origen_id: "m:1", cliente_id: 2, entidad: "BCG",
  historial: [], updated_at: "2026-11-05T10:00:00+00:00",
};

test("quienCorregido — cliente, proveedor o ninguno, con el nombre de la lista", () => {
  const ctx = { clientes: CLIENTES, proveedores: PROVEEDORES };
  assert.deepEqual(quienCorregido(cobro, { cliente_id: 3 }, ctx), { campos: { cliente_id: 3, proveedor_id: null, entidad: "Arcor" } });
  assert.deepEqual(quienCorregido(cobro, { proveedor_id: 9 }, ctx), { campos: { cliente_id: null, proveedor_id: 9, entidad: "VINY" } });
  assert.deepEqual(quienCorregido(cobro, {}, ctx), { campos: { cliente_id: null, proveedor_id: null, entidad: null } });
  assert.match(quienCorregido(cobro, { cliente_id: 99 }, ctx).error, /no está/);
  assert.match(quienCorregido(cobro, { cliente_id: 2, proveedor_id: 9 }, ctx).error, /no los dos/);
  // Solo el nombre (sin ficha) y no se tocó: queda el nombre
  assert.deepEqual(quienCorregido({ entidad: "Alguien" }, { entidad: "Alguien" }, ctx).campos.entidad, "Alguien");
});

test("operacionCorregida — cambiar solo de quién es cuenta como cambio y queda en el historial", () => {
  const { campos, detalle, errores } = operacionCorregida(cobro, { quien: { cliente_id: 3 } }, { clientes: CLIENTES, proveedores: PROVEEDORES });
  assert.deepEqual(errores, []);
  assert.deepEqual([campos.cliente_id, campos.proveedor_id, campos.entidad, campos.total], [3, null, "Arcor", 1000]);
  assert.deepEqual(detalle, [{ campo: "cliente_id", antes: 2, despues: 3 }, { campo: "entidad", antes: "BCG", despues: "Arcor" }]);
  assert.deepEqual(operacionCorregida(cobro, { quien: { cliente_id: 2 } }, { clientes: CLIENTES }).errores, ["No cambiaste nada."]);
});

test("repartoDeOperacion — la misma pasa a ser la del primero y las demás son nuevas", () => {
  const partes = [{ cliente_id: 2, nombre: "BCG", pct: 60 }, { cliente_id: 3, nombre: "Arcor", pct: 40 }];
  const { campos, detalle, nuevas } = repartoDeOperacion(cobro, partes);
  assert.deepEqual([campos.cliente_id, campos.total, campos.total_ars, campos.descripcion], [2, 600, 600, "Transf. recibida (60%)"]);
  assert.deepEqual(detalle.map((d) => d.campo), ["total", "descripcion"]);
  assert.deepEqual(nuevas.map((o) => [o.cliente_id, o.entidad, o.total, o.origen, o.origen_id, o.cuenta_debe, o.id]), [[3, "Arcor", 400, "banco", "m:1:p2", BANCO, undefined]]);
  const aMano = repartoDeOperacion({ ...cobro, origen: "libro", origen_id: "L1" }, partes).nuevas[0];
  assert.deepEqual([aMano.origen, aMano.origen_id], ["manual", null]);
  assert.equal(porQueNoRepartir(cobro, [BANCO]), null);
  assert.match(porQueNoRepartir({ ...cobro, iva: 21 }, [BANCO]), /IVA/);
  assert.match(porQueNoRepartir({ ...cobro, cuenta_debe: DEU, cuenta_haber: BANCO }, [BANCO]), /ingreso/);
});

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (rol, metodo, body, q = "") => api[metodo](new Request(`http://localhost/api/finanzas/operaciones${q}`, {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi({ op = cobro, fallaPost = false, patchVacio = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: CLIENTES }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: PROVEEDORES }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: [{ codigo: BANCO }, { codigo: DEU }] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") {
          const body = JSON.parse(o.body);
          escrito.push({ url: decodeURIComponent(u), metodo: o.method, body });
          if (o.method === "POST" && fallaPost) return { status: 500, body: { message: "se cortó" } };
          if (o.method === "PATCH" && patchVacio && !("anulada_at" in body) && escrito.filter((x) => x.metodo === "PATCH").length === 1) return { status: 200, body: [] };
          return { status: 201, body: (Array.isArray(body) ? body : [body]).map((b, i) => ({ id: 100 + i, ...b })) };
        }
        if (/[?&]id=eq\./.test(u)) return { status: 200, body: op ? [op] : [] };
        return { status: 200, body: [] };
      },
    },
    { match: () => true, respond: () => ({ status: 200, body: [] }) },
  ]);
  return escrito;
}

test("/api/finanzas/operaciones corregir — cambia de quién es en su lugar, con el historial", async () => {
  const escrito = mockApi();
  const r = await pedir("gerencial", "POST", { accion: "corregir", id: 7, cambios: { quien: { cliente_id: 3 } } });
  assert.equal(r.status, 200);
  assert.equal(escrito.length, 1);
  assert.deepEqual([escrito[0].body.cliente_id, escrito[0].body.proveedor_id, escrito[0].body.entidad], [3, null, "Arcor"]);
  assert.deepEqual(escrito[0].body.historial[0].cambios.map((c) => c.campo), ["cliente_id", "entidad"]);
  mockApi();
  assert.equal((await pedir("gerencial", "POST", { accion: "corregir", id: 7, cambios: { quien: { cliente_id: 4 } } })).status, 400, "uno unido a otro no se elige");
});

test("/api/finanzas/operaciones repartir — una por cliente; si las nuevas fallan, la original vuelve", async () => {
  const escrito = mockApi();
  const r = await pedir("gerencial", "POST", { accion: "repartir", id: 7, partes: [{ cliente_id: 2, pct: 70 }, { cliente_id: 3, pct: 30 }] });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).partes, 2);
  const [patch, post] = escrito;
  assert.equal(patch.metodo, "PATCH");
  assert.match(patch.url, /id=eq\.7&.*updated_at=eq\./);
  assert.deepEqual([patch.body.cliente_id, patch.body.total, patch.body.total_ars], [2, 700, 700]);
  assert.equal(patch.body.historial.length, 1);
  assert.equal(post.metodo, "POST");
  const nuevas = Array.isArray(post.body) ? post.body : [post.body];
  assert.deepEqual(nuevas.map((o) => [o.cliente_id, o.total, o.origen_id, o.empresa_id, o.cargada_por_nombre]), [[3, 300, "m:1:p2", E, "Tadeo"]]);

  const fallo = mockApi({ fallaPost: true });
  assert.equal((await pedir("gerencial", "POST", { accion: "repartir", id: 7, partes: [{ cliente_id: 2, pct: 50 }, { cliente_id: 3, pct: 50 }] })).status, 500);
  const ultimo = fallo.at(-1);
  assert.deepEqual([ultimo.metodo, ultimo.body.total, ultimo.body.cliente_id], ["PATCH", 1000, 2], "vuelve a como estaba");

  mockApi();
  assert.equal((await pedir("gerencial", "POST", { accion: "repartir", id: 7, partes: [{ cliente_id: 2, pct: 50 }, { cliente_id: 3, pct: 40 }] })).status, 400);
  mockApi({ op: { ...cobro, iva: 210 } });
  assert.equal((await pedir("gerencial", "POST", { accion: "repartir", id: 7, partes: [{ cliente_id: 2, pct: 50 }, { cliente_id: 3, pct: 50 }] })).status, 400);
  mockApi({ op: { ...cobro, origen: "cobro" } });
  assert.equal((await pedir("gerencial", "POST", { accion: "repartir", id: 7, partes: [{ cliente_id: 2, pct: 50 }, { cliente_id: 3, pct: 50 }] })).status, 400, "lo de Cobrar se corrige en Clientes");
  const nadie = mockApi();
  assert.equal((await pedir("administrativo", "POST", { accion: "repartir", id: 7, partes: [] })).status, 403);
  assert.equal(nadie.length, 0);
});

test("/api/finanzas/operaciones GET quienes — clientes (sin los unidos), proveedores y cajas", async () => {
  mockApi();
  const d = await (await pedir("gerencial", "GET", null, "?quienes=1")).json();
  assert.deepEqual(d.clientes.map((c) => c.id), [2, 3]);
  assert.deepEqual(d.proveedores.map((p) => p.id), [9]);
  assert.deepEqual(d.tesoreria.map((t) => t.cuenta), [BANCO]);
});

const DATOS = { cuentas: [{ codigo: BANCO, nombre: "Credicoop" }, { codigo: DEU, nombre: "Deudores" }], tipos: [{ codigo: "COBRO" }], clientes: CLIENTES, proveedores: PROVEEDORES, tesoreria: TESORERIA };

test("Detalle — ✏ Corregir cambia el cliente", async () => {
  const pedidos = [];
  global.fetch = async (u, o = {}) => { pedidos.push({ u: String(u), body: o.body ? JSON.parse(o.body) : null }); return new Response(JSON.stringify({ ok: true, operacion: { id: 7 }, en_su_lugar: true }), { status: 200 }); };
  let listo = 0;
  render(<Detalle op={cobro} datos={DATOS} onCerrar={() => {}} onAnulada={() => { listo += 1; }} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir" }));
  const quien = screen.getByRole("combobox", { name: "Cliente o proveedor" });
  assert.equal(quien.value, "BCG");
  fireEvent.focus(quien);
  fireEvent.change(quien, { target: { value: "Arcor" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
  await waitFor(() => assert.equal(listo, 1));
  const p = pedidos.find((x) => x.body?.accion === "corregir");
  assert.deepEqual(p.body.cambios.quien, { cliente_id: 3 });
});

test("Detalle — ✏ Corregir reparte un ingreso entre clientes", async () => {
  const pedidos = [];
  global.fetch = async (u, o = {}) => { pedidos.push({ u: String(u), body: o.body ? JSON.parse(o.body) : null }); return new Response(JSON.stringify({ ok: true, operacion: { id: 7 }, partes: 2 }), { status: 200 }); };
  let listo = 0;
  render(<Detalle op={cobro} datos={DATOS} onCerrar={() => {}} onAnulada={() => { listo += 1; }} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir" }));
  fireEvent.click(screen.getByRole("button", { name: "➗ Repartir entre clientes" }));
  const cli2 = screen.getByRole("combobox", { name: "Cliente 2" });
  fireEvent.focus(cli2);
  fireEvent.change(cli2, { target: { value: "Arcor" } });
  fireEvent.change(screen.getByLabelText("Porcentaje del cliente 1"), { target: { value: "75" } });
  fireEvent.change(screen.getByLabelText("Porcentaje del cliente 2"), { target: { value: "25" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
  await waitFor(() => assert.equal(listo, 1));
  const p = pedidos.filter((x) => x.body);
  assert.equal(p.length, 1, "sin otros cambios, solo reparte");
  assert.deepEqual(p[0].body, { accion: "repartir", id: 7, partes: [{ cliente_id: 2, pct: 75 }, { cliente_id: 3, pct: 25 }] });
});

test("Detalle — un egreso no se reparte (solo se cambia el proveedor)", () => {
  global.fetch = async () => new Response("{}", { status: 200 });
  render(<Detalle op={{ ...cobro, cuenta_debe: DEU, cuenta_haber: BANCO, cliente_id: null, proveedor_id: 9, entidad: "VINY" }} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir" }));
  assert.equal(screen.getByRole("combobox", { name: "Cliente o proveedor" }).value, "VINY");
  assert.equal(screen.queryByRole("button", { name: "➗ Repartir entre clientes" }), null);
});

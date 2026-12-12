// tests/compras-pedidos-sin-repetidos.test.jsx — D2 (auditoría 12/12,
// migración 238): un pedido de material, una tanda de pedidos o las órdenes de
// compra que se arman se graban una sola vez aunque lleguen dos veces.
import "./helpers/domSetup.js";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { comprasBody } from "../app/lib/schemas.ts";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/compras/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const OP = "8a3f0c52-6a7e-4c7b-9f0e-2b1d3c4e5f60";
const PLACA = { sku: "1.1.2", nombre: "Placa MDF 18", unidad: "placas", division: "MUEBLES" };
const ALUAR = { id: 1, nombre: "Aluar", activo: true };

const SQL = readFileSync(new URL("../supabase/migrations/238_op_id_pedidos_oc.sql", import.meta.url), "utf8");

test("migración 238 — columna e índice único por empresa en pedidos y órdenes de compra", () => {
  for (const t of ["pedidos_compra", "ordenes_compra"]) {
    assert.match(SQL, new RegExp(`alter table public\\.${t} add column if not exists op_id text`));
    assert.match(SQL, new RegExp(`create unique index if not exists ${t}_op_id\\s+on public\\.${t} \\(empresa_id, op_id\\) where op_id is not null`));
  }
  assert.ok(MIGRACIONES.some((m) => m.n === 238 && m.tablas.pedidos_compra?.includes("op_id") && m.tablas.ordenes_compra?.includes("op_id")));
});

test("validación — pedido, tanda y OC aceptan el número de operación, solo con forma de uuid", () => {
  const ok = (b) => comprasBody.safeParse(b).success;
  const linea = { proveedor_id: 1, descripcion: "Perfil", unidad: "MT", cantidad: 2, precio_unitario: 10 };
  for (const b of [
    { accion: "pedido_crear", sku: "1.1.2", cantidad: 3 },
    { accion: "pedidos_crear", items: [{ sku: "1.1.2", cantidad: 3 }] },
    { accion: "oc_crear", lineas: [linea] },
  ]) {
    assert.equal(ok({ ...b, op_id: OP }), true, b.accion);
    assert.equal(ok({ ...b, op_id: "x" }), false, b.accion);
    assert.equal(ok(b), true, `${b.accion} sin número sigue andando`);
  }
});

/** previos: filas ya grabadas con op_id; sin238: la columna no está; carrera: la base dice que el número ya está. */
function mock({ previos = {}, sin238 = false, carrera = null } = {}) {
  const escrito = [];
  const tabla = (nombre) => ({
    match: (u) => u.includes(`/rest/v1/${nombre}?`) || u.endsWith(`/rest/v1/${nombre}`),
    respond: (u, o) => {
      if (!o.method || o.method === "GET") {
        if (u.includes("op_id=")) return { status: 200, body: escrito.some((x) => x.tabla === nombre) && carrera === nombre ? [{ id: 55, op_id: `${OP}-1`, numero: 9, proveedor_nombre: "Aluar" }] : previos[nombre] || [] };
        if (nombre === "proveedores") return { status: 200, body: [ALUAR] };
        if (nombre === "ordenes_compra") return { status: 200, body: [{ numero: 7 }] };
        return { status: 200, body: [] };
      }
      const body = JSON.parse(o.body);
      const lista = Array.isArray(body) ? body : [body];
      if (sin238 && lista.some((f) => "op_id" in f)) return { status: 400, body: { code: "PGRST204", message: `Could not find the 'op_id' column of '${nombre}' in the schema cache` } };
      escrito.push({ tabla: nombre, metodo: o.method, body });
      if (carrera === nombre && o.method === "POST") return { status: 409, body: { code: "23505", message: `duplicate key value violates unique constraint "${nombre}_op_id"` } };
      return { status: 201, body: lista.map((f, i) => ({ id: 100 + i, ...f })) };
    },
  });
  global.fetch = createFetchMock([
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ id: EMP, legajo: 7, nombre: "Ana Jefa", division: "MUEBLES" }] }) },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: () => ({ status: 200, body: [PLACA, { ...PLACA, sku: "1.1.3", nombre: "Placa MDF 15" }] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: [{ ot: "M-7495" }] }) },
    tabla("pedidos_compra"),
    tabla("ordenes_compra_items"),
    tabla("ordenes_compra"),
    tabla("proveedores"),
  ]);
  return escrito;
}

const req = async (body) => new Request("http://localhost/api/compras", {
  method: "POST",
  headers: { Authorization: `Bearer ${(await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token}`, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const PEDIDO = { accion: "pedido_crear", sku: PLACA.sku, cantidad: 4, ot: "M-7495", op_id: OP };
const TANDA = { accion: "pedidos_crear", items: [{ sku: "1.1.2", cantidad: 3 }, { sku: "1.1.3", cantidad: 1 }], op_id: OP };
const OCS = { accion: "oc_crear", lineas: [{ proveedor_id: 1, descripcion: "Perfil", unidad: "MT", cantidad: 2, precio_unitario: 10 }, { proveedor_id: null, descripcion: "Bisagras", unidad: "u", cantidad: 10, precio_unitario: null }], op_id: OP };

test("pedido_crear — graba con su número; si ya estaba, responde ya: true y no graba otro", async () => {
  let escrito = mock();
  let res = await api.POST(await req(PEDIDO));
  assert.equal(res.status, 200);
  assert.equal(escrito[0].body.op_id, `${OP}-1`);
  escrito = mock({ previos: { pedidos_compra: [{ id: 9, sku: PLACA.sku, op_id: `${OP}-1`, estado: "pendiente" }] } });
  res = await api.POST(await req(PEDIDO));
  const data = await res.json();
  assert.deepEqual([res.status, data.ya, data.pedido.id], [200, true, 9]);
  assert.deepEqual(escrito, [], "no se graba nada");
});

test("pedido_crear — dos iguales a la vez: la base frena el segundo y responde el que quedó", async () => {
  mock({ carrera: "pedidos_compra" });
  const res = await api.POST(await req(PEDIDO));
  const data = await res.json();
  assert.deepEqual([res.status, data.ya, data.pedido.id], [200, true, 55]);
});

test("pedido_crear — sin la 238 graba como antes, sin el número", async () => {
  const escrito = mock({ sin238: true });
  const res = await api.POST(await req(PEDIDO));
  assert.equal(res.status, 200);
  assert.equal(escrito.length, 1);
  assert.equal("op_id" in escrito[0].body, false);
});

test("pedidos_crear — un número por renglón; la misma tanda dos veces no se graba de nuevo", async () => {
  let escrito = mock();
  let res = await api.POST(await req(TANDA));
  assert.equal(res.status, 200);
  assert.deepEqual(escrito[0].body.map((f) => f.op_id), [`${OP}-1`, `${OP}-2`]);
  escrito = mock({ previos: { pedidos_compra: [{ id: 1, op_id: `${OP}-1` }, { id: 2, op_id: `${OP}-2` }] } });
  res = await api.POST(await req(TANDA));
  assert.deepEqual(await res.json(), { ok: true, ya: true, creados: 2 });
  assert.deepEqual(escrito, []);
});

test("oc_crear — una OC por proveedor con su número; reintento devuelve las que ya estaban", async () => {
  let escrito = mock();
  let res = await api.POST(await req(OCS));
  assert.equal(res.status, 200);
  const ocs = escrito.filter((x) => x.tabla === "ordenes_compra" && x.metodo === "POST");
  assert.deepEqual(ocs.map((x) => [x.body.proveedor_nombre, x.body.op_id]), [["Aluar", `${OP}-1`], ["A cotizar", `${OP}-2`]]);
  escrito = mock({ previos: { ordenes_compra: [{ id: 101, numero: 8, proveedor_nombre: "Aluar", op_id: `${OP}-1` }] } });
  res = await api.POST(await req(OCS));
  const data = await res.json();
  assert.deepEqual([data.ya, data.ordenes], [true, [{ id: 101, numero: 8, proveedor_nombre: "Aluar" }]]);
  assert.deepEqual(escrito, [], "no se arma ninguna OC");
});

test("oc_crear — sin la 238 arma las OC como antes", async () => {
  const escrito = mock({ sin238: true });
  const res = await api.POST(await req(OCS));
  assert.equal(res.status, 200);
  const ocs = escrito.filter((x) => x.tabla === "ordenes_compra" && x.metodo === "POST");
  assert.equal(ocs.length, 2);
  assert.ok(ocs.every((x) => !("op_id" in x.body)));
});

test("pantallas — pedir, pegar, carrito, pedir para un problema y armar OC mandan su número y lo olvidan al guardar", () => {
  for (const [archivo, canal] of [
    ["ComprasScreen.jsx", "pedido"], ["ComprasScreen.jsx", "pedidos-pegados"], ["PedirVarios.jsx", "pedidos-varios"],
    ["PedirParaProblema.jsx", "pedido-problema"], ["AComprar.jsx", "oc-armar"],
  ]) {
    const src = readFileSync(new URL(`../app/components/${archivo}`, import.meta.url), "utf8");
    assert.match(src, new RegExp(`conOpId\\("${canal}"`), `${archivo} ${canal}`);
    assert.match(src, new RegExp(`olvidarOp\\("${canal}"\\)`), `${archivo} ${canal}`);
  }
});

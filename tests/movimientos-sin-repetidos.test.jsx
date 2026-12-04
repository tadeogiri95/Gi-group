// tests/movimientos-sin-repetidos.test.jsx — B3 (auditoría 04/12, migración
// 227): un retiro, las placas cortadas o una tanda llegan dos veces (señal
// cortada, doble toque) y se graban una sola vez, por el número de operación.
import "./helpers/domSetup.js";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { movimientoStockBody } from "../app/lib/schemas.ts";
import { opIdPara, conOpId, olvidarOp } from "../app/lib/operacionUnica.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/movimientos/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const ART = { sku: "1.3.2.21.155", nombre: "Melamina blanca 18", unidad: "UN", division: "MUEBLES", activo: true };
const OP = "0b5c1f7e-4d1a-4c2b-9a77-1f2e3d4c5b6a";

/** Base de mentira que guarda los movimientos y respeta el índice único de la 227. */
function mockBase({ sinColumna = false, carrera = false } = {}) {
  const filas = [];
  const posts = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: () => ({ status: 200, body: [ART] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: [{ ot: "M-7495" }] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Juan Pérez" }] }) },
    {
      match: (u) => u.includes("/rest/v1/movimientos_stock"),
      respond: (u, o) => {
        if (!o.method || o.method === "GET") {
          if (sinColumna && u.includes("op_id")) return { status: 400, body: { code: "42703", message: "column movimientos_stock.op_id does not exist" } };
          const d = decodeURIComponent(u);
          const ids = [...d.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
          return { status: 200, body: filas.filter((f) => ids.includes(f.op_id)) };
        }
        const body = JSON.parse(o.body);
        const lista = Array.isArray(body) ? body : [body];
        posts.push(lista);
        if (sinColumna && lista.some((f) => "op_id" in f)) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'op_id' column of 'movimientos_stock' in the schema cache" } };
        // Otro pedido igual llegó primero, entre la búsqueda y el guardado
        if (carrera) { filas.push(...lista.map((f, i) => ({ id: 100 + i, ...f }))); return { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint \"movimientos_stock_op_id\" (op_id)" } }; }
        if (lista.some((f) => f.op_id && filas.some((x) => x.op_id === f.op_id))) return { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint \"movimientos_stock_op_id\" (op_id)" } };
        const nuevas = lista.map((f) => ({ id: filas.length + 1, ...f }));
        filas.push(...nuevas);
        return { status: 201, body: nuevas };
      },
    },
  ]);
  return { filas, posts };
}

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "operativo" })).token;
const req = (t, body) => new Request("http://localhost/api/stock/movimientos", {
  method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const RETIRO = { accion: "registrar", tipo: "consumo", sku: ART.sku, cantidad: 2, ot: "M-7495", op_id: OP };

test("retiro que llega dos veces — se graba una vez y la segunda responde ya", async () => {
  const { filas } = mockBase();
  const t = await token();
  const r1 = await api.POST(req(t, RETIRO));
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.equal(d1.ya, undefined);
  const r2 = await api.POST(req(t, RETIRO));
  const d2 = await r2.json();
  assert.equal(r2.status, 200);
  assert.equal(d2.ya, true);
  assert.equal(d2.movimiento.id, d1.movimiento.id);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].op_id, OP);
});

test("retiro — dos pedidos a la vez: el índice único frena el segundo y no es un error", async () => {
  const { filas } = mockBase({ carrera: true });
  const res = await api.POST(req(await token(), RETIRO));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ya, true);
  assert.equal(filas.length, 1);
});

test("retiro sin la migración 227 — se graba como antes, sin el número", async () => {
  const { posts } = mockBase({ sinColumna: true });
  const res = await api.POST(req(await token(), RETIRO));
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.equal(posts.at(-1)[0].op_id, undefined);
});

test("retiro sin número de operación — igual que siempre (dos pedidos, dos retiros)", async () => {
  const { filas } = mockBase();
  const t = await token();
  const { op_id: _sin, ...sinOp } = RETIRO;
  await api.POST(req(t, sinOp));
  await api.POST(req(t, sinOp));
  assert.equal(filas.length, 2);
});

test("tanda (placas cortadas) que llega dos veces — una sola vez, cada renglón con su número", async () => {
  const { filas } = mockBase();
  const t = await token();
  const tanda = { accion: "registrar_varios", tipo: "consumo", motivo_sin_ot: "Uso general del taller", renglones: [{ sku: ART.sku, cantidad: 3 }, { sku: ART.sku, cantidad: 1 }], op_id: OP };
  assert.equal((await api.POST(req(t, tanda))).status, 200);
  const r2 = await api.POST(req(t, tanda));
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).ya, true);
  assert.deepEqual(filas.map((f) => f.op_id), [`${OP}-1`, `${OP}-2`]);
});

test("validación — el número de operación es un UUID", () => {
  assert.equal(movimientoStockBody.safeParse(RETIRO).success, true);
  assert.equal(movimientoStockBody.safeParse({ ...RETIRO, op_id: "x" }).success, false);
});

test("opIdPara — el mismo mientras el pedido no cambia; nuevo al cambiar o después de guardar", () => {
  const a = opIdPara("prueba", { sku: "1", cantidad: 2 });
  assert.equal(opIdPara("prueba", { sku: "1", cantidad: 2 }), a, "el reintento repite el número");
  const b = opIdPara("prueba", { sku: "1", cantidad: 3 });
  assert.notEqual(b, a, "otra cantidad = otro pedido");
  olvidarOp("prueba");
  assert.notEqual(opIdPara("prueba", { sku: "1", cantidad: 3 }), b, "después de guardar, el igual es otro retiro");
  assert.match(conOpId("otra", { x: 1 }).op_id, /^[0-9a-f-]{36}$/);
});

test("pantallas — Retirar material, Placas cortadas y Movimientos mandan el número y lo olvidan al guardar", () => {
  for (const [archivo, canal] of [["RetirarMaterial", "retiro"], ["PlacasCortadas", "placas"], ["MovimientosStock", "tanda"], ["MovimientosStock", "movimiento"]]) {
    const src = readFileSync(`app/components/${archivo}.jsx`, "utf8");
    assert.match(src, new RegExp(`conOpId\\("${canal}"`), `${archivo} ${canal}`);
    assert.match(src, new RegExp(`olvidarOp\\("${canal}"\\)`), `${archivo} ${canal}`);
  }
});

test("migración 227 — columna e índice único, idempotente y en el chequeo de la base", () => {
  const sql = readFileSync("supabase/migrations/227_op_id_movimientos.sql", "utf8");
  assert.match(sql, /add column if not exists op_id text/);
  assert.match(sql, /create unique index if not exists movimientos_stock_op_id/);
  assert.match(sql, /do \$mig\$/);
  const m = MIGRACIONES.find((x) => x.n === 227);
  assert.deepEqual(m.tablas, { movimientos_stock: ["op_id"] });
});

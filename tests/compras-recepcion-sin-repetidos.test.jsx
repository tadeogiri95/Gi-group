// tests/compras-recepcion-sin-repetidos.test.jsx — D1 (auditoría 12/12,
// migración 237): recibir una orden de compra se graba una sola vez aunque
// llegue dos veces (se cortó la señal y se tocó de nuevo).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { comprasBody } from "../app/lib/schemas.ts";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/compras/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const OP = "8a3f0c52-6a7e-4c7b-9f0e-2b1d3c4e5f60";
const OC = { id: 101, numero: 8, proveedor_id: 1, proveedor_nombre: "Aluar", estado: "enviada", moneda: "ARS" };
const PERFIL = { id: 1, orden_id: 101, sku: "3.3.1.6", descripcion: "Perfil 0277", unidad: "MT", cantidad: 12, precio_unitario: 1500, cantidad_recibida: 0, ot: null };

const SQL = readFileSync(new URL("../supabase/migrations/237_op_id_recepciones.sql", import.meta.url), "utf8");

test("migración 237 — columna, índice único por empresa y el chequeo dentro del candado de la OC", () => {
  assert.match(SQL, /alter table public\.recepciones_compra add column if not exists op_id text/);
  assert.match(SQL, /create unique index if not exists recepciones_compra_op_id\s+on public\.recepciones_compra \(empresa_id, op_id\) where op_id is not null/);
  const candado = SQL.indexOf("pg_advisory_xact_lock(hashtextextended('compras_oc:'");
  const chequeo = SQL.indexOf("op_id = v_op");
  const alta = SQL.indexOf("insert into recepciones_compra");
  assert.ok(candado > 0 && candado < chequeo && chequeo < alta, "primero el candado, después el chequeo y recién ahí la recepción");
  assert.match(SQL, /'ya', true/);
  assert.match(SQL, /empleado_nombre, op_id\)/, "la recepción guarda su número");
  // Lo mismo que la 152: multiplica por el factor y solo el servidor la usa
  assert.match(SQL, /round\(v_cantidad \* v_factor, 3\)/);
  assert.match(SQL, /security definer\s+set search_path = public/);
  assert.match(SQL, /grant execute on function public\.compras_recibir\(uuid, bigint, jsonb, jsonb\) to service_role/);
  assert.doesNotMatch(SQL, /to (anon|authenticated)\b/);
  assert.ok(MIGRACIONES.some((m) => m.n === 237 && m.tablas.recepciones_compra?.includes("op_id")), "el chequeo de Inicio la mira");
});

test("validación — recepcion_crear acepta un número de operación y solo con forma de uuid", () => {
  const rec = { accion: "recepcion_crear", orden_id: 101, remito: "R-1", items: [{ item_id: 1, cantidad: 1 }] };
  assert.equal(comprasBody.safeParse({ ...rec, op_id: OP }).success, true);
  assert.equal(comprasBody.safeParse({ ...rec, op_id: "cualquiera" }).success, false);
  assert.equal(comprasBody.safeParse(rec).success, true, "sin número sigue andando");
});

function mock({ ya = false } = {}) {
  const rpc = [];
  const otros = [];
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/rest/v1/rpc/compras_recibir"),
      respond: (u, o) => {
        const body = JSON.parse(o.body);
        rpc.push(body);
        return { status: 200, body: ya
          ? { ok: true, ya: true, recepcion: { id: 77, orden_id: 101, remito: "R-1" }, estado: "recibida", ingresos: 0 }
          : { ok: true, recepcion: { id: 78, ...body.p_recepcion }, estado: "recibida", ingresos: 1 } };
      },
    },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ id: EMP, legajo: 7, nombre: "Pedro Jefe" }] }) },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/ordenes_compra_items"), respond: () => ({ status: 200, body: [PERFIL] }) },
    { match: (u) => u.includes("/rest/v1/ordenes_compra"), respond: () => ({ status: 200, body: [OC] }) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/notificaciones") || u.includes("/rest/v1/pedidos_compra"), respond: (u, o) => { if (o.method && o.method !== "GET") otros.push(u); return { status: 200, body: [] }; } },
  ]);
  return { rpc, otros };
}

const req = async (body) => new Request("http://localhost/api/compras", {
  method: "POST",
  headers: { Authorization: `Bearer ${(await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "administrativo" })).token}`, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

test("/api/compras recepcion_crear — el número de operación llega a la base junto con la recepción", async () => {
  const { rpc } = mock();
  const res = await api.POST(await req({ accion: "recepcion_crear", orden_id: 101, remito: "R-1", items: [{ item_id: 1, cantidad: 12 }], op_id: OP }));
  assert.equal(res.status, 200);
  assert.equal(rpc[0].p_recepcion.op_id, OP);
  assert.equal((await res.json()).ya, undefined);
  mock();
  const sin = await api.POST(await req({ accion: "recepcion_crear", orden_id: 101, remito: "R-1", items: [{ item_id: 1, cantidad: 12 }] }));
  assert.equal(sin.status, 200, "sin número graba como siempre");
});

test("/api/compras recepcion_crear — si ya estaba, responde ya: true, sin ingresos ni avisos nuevos", async () => {
  const { otros } = mock({ ya: true });
  const res = await api.POST(await req({ accion: "recepcion_crear", orden_id: 101, remito: "R-1", items: [{ item_id: 1, cantidad: 12 }], op_id: OP }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual([data.ok, data.ya, data.ingresos, data.avisados, data.recepcion.id], [true, true, 0, 0, 77]);
  assert.deepEqual(otros, [], "no se avisa de nuevo a los que pidieron");
});

test("RecibirCompra — reintento con lo mismo manda el mismo número; ya guardada lo dice", () => {
  const src = readFileSync(new URL("../app/components/RecibirCompra.jsx", import.meta.url), "utf8");
  assert.match(src, /conOpId\("recepcion-oc", pedido\)/);
  assert.match(src, /olvidarOp\("recepcion-oc"\)/);
  assert.match(src, /ya estaba guardada: no se cargó de nuevo/);
});

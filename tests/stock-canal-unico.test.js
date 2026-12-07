// tests/stock-canal-unico.test.js — plan de canales únicos, etapa Stock (S1,
// 07/12): todo lo que se graba o se anula en movimientos_stock pasa por el
// motor único (app/lib/stockMotor.js). La recepción de una orden de compra
// sigue por la función de la base compras_recibir (130), que es una sola
// transacción. Este test revisa toda la app para que no vuelva a aparecer
// una escritura directa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const MOTOR = "app/lib/stockMotor.js";

function archivos(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...archivos(p));
    else if (/\.(js|jsx|ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

const ESCRIBE = /sb(Post|Patch|PatchOk|Delete)\(\s*[`"']movimientos_stock/g;
const leer = (r) => readFileSync(join(RAIZ, r), "utf8");
const todos = () => archivos(join(RAIZ, "app")).map((p) => relative(RAIZ, p).split("\\").join("/"));

test("canal único de stock — nadie fuera del motor escribe movimientos directo", () => {
  const directas = todos().filter((r) => r !== MOTOR).filter((r) => (leer(r).match(ESCRIBE) || []).length);
  assert.deepEqual(directas, []);
});

test("canal único de stock — las rutas que mueven stock usan el motor", () => {
  for (const r of [
    "app/api/stock/movimientos/route.js",
    "app/api/stock/placas/route.js",
    "app/api/stock/canto/route.js",
    "app/api/stock/remitos/route.js",
    "app/api/facturas-sueltas/route.js",
  ]) {
    assert.match(leer(r), /from "(\.\.\/)+lib\/stockMotor"/, `${r} no usa el motor`);
  }
});

test("canal único de stock — /api/data sigue sin escribir movimientos", () => {
  const data = leer("app/api/data/route.js");
  assert.match(data, /TABLAS_SOLO_LECTURA = \[[^\]]*"movimientos_stock"/);
});

const { registrarMovimientos, anularMovimientos, opIdsTanda } = await import("../app/lib/stockMotor.js");

function mockFetch(responder) {
  const llamadas = [];
  global.fetch = async (url, o = {}) => {
    llamadas.push({ url: String(url), method: o.method || "GET", body: o.body ? JSON.parse(o.body) : null });
    const { status = 200, body = [] } = responder(String(url), o) || {};
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return llamadas;
}

const SESION = { empresa_id: "11111111-1111-1111-1111-111111111111", empleado_id: "22222222-2222-2222-2222-222222222222", legajo: 7, rol: "gerencial" };

test("motor de stock — un pedido repetido (mismo op_id) no se graba dos veces", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
  const llamadas = mockFetch((u, o) => (o.method === "POST" ? { body: [] } : { body: [{ id: 9, op_id: "op-1" }] }));
  const r = await registrarMovimientos(SESION, { tipo: "consumo", sku: "1", cantidad: 2 }, { opIds: ["op-1"] });
  assert.equal(r.ya, true);
  assert.equal(r.filas[0].id, 9);
  assert.equal(llamadas.filter((l) => l.method === "POST").length, 0);
});

test("motor de stock — sin la columna fecha (197) graba sin ella", async () => {
  let posts = 0;
  const llamadas = mockFetch((u, o) => {
    if (o.method !== "POST") return { body: [] };
    posts++;
    const fila = JSON.parse(o.body);
    if ("fecha" in fila) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'fecha' column of 'movimientos_stock' in the schema cache" } };
    return { status: 201, body: [{ id: 5, ...fila }] };
  });
  const r = await registrarMovimientos(SESION, { tipo: "ingreso", sku: "1", cantidad: 3, fecha: "2026-12-07" });
  assert.equal(posts, 2);
  assert.equal(r.filas[0].id, 5);
  assert.equal(r.filas[0].empresa_id, SESION.empresa_id);
  assert.ok(!("fecha" in llamadas.at(-1).body));
});

test("motor de stock — anular agrega la empresa y solo toca lo vivo", async () => {
  const llamadas = mockFetch(() => ({ body: [{ id: 3, anulado: true }] }));
  const r = await anularMovimientos(SESION, "id=eq.3");
  assert.equal(r.length, 1);
  const patch = llamadas.find((l) => l.method === "PATCH");
  assert.match(patch.url, /movimientos_stock\?empresa_id=eq\.11111111-1111-1111-1111-111111111111&id=eq\.3&anulado=eq\.false/);
  assert.equal(patch.body.anulado, true);
  assert.equal(patch.body.anulado_por, SESION.empleado_id);
});

test("motor de stock — los números de una tanda", () => {
  assert.deepEqual(opIdsTanda("x", 3), ["x-1", "x-2", "x-3"]);
  assert.deepEqual(opIdsTanda(null, 3), []);
});

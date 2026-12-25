// tests/realtime-privado.test.js — S4 de la auditoría del 28/11: el canal de
// avisos en vivo empresa_<id> pasa a privado (solo lo escucha quien tiene
// sesión de esa empresa). Se prende con REALTIME_PRIVADO=on después de correr
// la migración 215; apagado, todo sigue como antes.
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const SECRETO_SB = "secreto-de-supabase-de-al-menos-32-caracteres";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
  process.env.SUPABASE_JWT_SECRET = SECRETO_SB;
});
afterEach(() => { delete process.env.REALTIME_PRIVADO; });

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { GET } = await import("../app/api/realtime/pase/route.js");
const { broadcastRefresh } = await import("../app/lib/broadcast.ts");

async function pedir() {
  global.fetch = createFetchMock([...authPassHandlers()]);
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "operativo" });
  return GET(new Request("http://localhost/api/realtime/pase", { headers: { Authorization: `Bearer ${token}` } }));
}

test("pase — sin sesión, 401", async () => {
  global.fetch = createFetchMock([...authPassHandlers()]);
  const res = await GET(new Request("http://localhost/api/realtime/pase"));
  assert.equal(res.status, 401);
});

test("pase — apagado (sin REALTIME_PRIVADO) sigue el canal de antes", async () => {
  const res = await pedir();
  assert.deepEqual(await res.json(), { privado: false });
});

test("pase — prendido: pase de Supabase de SU empresa, corto y con rol authenticated", async () => {
  process.env.REALTIME_PRIVADO = "on";
  const d = await (await pedir()).json();
  assert.equal(d.privado, true);
  const { payload } = await jwtVerify(d.pase, new TextEncoder().encode(SECRETO_SB), { audience: "authenticated" });
  assert.equal(payload.eid, E);
  assert.equal(payload.role, "authenticated");
  assert.ok(payload.exp - payload.iat <= 3600, "vence en una hora como mucho");
});

function capturarBroadcast() {
  const enviados = [];
  global.fetch = async (url, o) => { enviados.push({ url: String(url), body: JSON.parse(o.body) }); return new Response(null, { status: 202 }); };
  return enviados;
}

test("broadcast — apagado: mismo aviso de siempre (canal público)", async () => {
  const enviados = capturarBroadcast();
  broadcastRefresh(E, "proyectos");
  await new Promise((r) => setTimeout(r, 0));
  assert.match(enviados[0].url, /\/realtime\/v1\/api\/broadcast$/);
  assert.deepEqual(enviados[0].body.messages[0], { topic: `empresa_${E}`, event: "refresh", payload: { tabla: "proyectos" } });
});

test("broadcast — el aviso va al mismo canal que escucha la pantalla", async () => {
  // La pantalla escucha supabase.channel("empresa_<id>") y la librería avisa por
  // REST con ese nombre pelado (subTopic): el servidor tiene que usar el mismo
  const { createClient } = await import("@supabase/supabase-js");
  const canal = createClient("https://test.supabase.co", "clave", { auth: { persistSession: false } }).channel(`empresa_${E}`);
  const enviados = capturarBroadcast();
  broadcastRefresh(E, "pasos_pieza");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(enviados[0].body.messages[0].topic, canal.subTopic);
});

test("broadcast — prendido: el aviso va al canal privado", async () => {
  process.env.REALTIME_PRIVADO = "on";
  const enviados = capturarBroadcast();
  broadcastRefresh(E, "proyectos");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(enviados[0].body.messages[0].private, true);
});

test("migración 215 — solo escucha quien tiene el pase de esa empresa", () => {
  const sql = readFileSync(new URL("../supabase/migrations/215_realtime_privado.sql", import.meta.url), "utf8");
  assert.match(sql, /on realtime\.messages/);
  assert.match(sql, /to authenticated/);
  assert.match(sql, /realtime\.topic\(\)\) = 'empresa_' \|\| \(auth\.jwt\(\) ->> 'eid'\)/);
  assert.doesNotMatch(sql, /for insert|for all/i, "nadie más que el servidor manda avisos");
});

test("celular/PC — pide el pase y, si está prendido, escucha el canal privado y lo renueva", () => {
  const src = readFileSync(new URL("../app/hooks/useRealtimeSync.js", import.meta.url), "utf8");
  assert.match(src, /\/api\/realtime\/pase/);
  assert.match(src, /config: \{ private: true \}/);
  assert.match(src, /realtime\.setAuth\(p\.pase\)/);
});

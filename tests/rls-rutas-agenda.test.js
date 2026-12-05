// tests/rls-rutas-agenda.test.js — B4 (auditoría 04/12): /api/agenda (alta de
// cliente o proveedor sin cambiar de pantalla) lee y escribe con el pase del
// usuario cuando RLS_RUTAS=on, no con la llave maestra.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const agenda = await import("../app/api/agenda/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const TABLAS = ["fin_personas", "proveedores", "fin_clientes", "config_sistema", "fin_tesoreria"];

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

async function pedir(rol, body) {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol });
  return agenda.POST(new Request("http://localhost/api/agenda", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }));
}

function capturar(capturas) {
  return {
    match: (url) => TABLAS.some((t) => url.includes(`/rest/v1/${t}`)),
    respond: (url, opts) => {
      capturas.push({ url, method: opts.method || "GET", headers: opts.headers });
      if (opts.method === "POST") return { status: 201, body: [{ id: 41, ...JSON.parse(opts.body) }] };
      return { status: 200, body: [] };
    },
  };
}

test("/api/agenda con RLS_RUTAS=on — alta de proveedor con el pase del usuario (empresa en el pase)", async () => {
  const capturas = [];
  global.fetch = createFetchMock([...authPassHandlers(), capturar(capturas)]);
  const res = await pedir("administrativo", { nombre: "Maderas del Sur", rol: "proveedor", es_otro: true });
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.nueva, true);
  assert.equal(d.persona.proveedor_id, 41);
  assert.ok(capturas.some((c) => c.method === "POST" && c.url.includes("/rest/v1/proveedores")), "dio de alta el proveedor");
  for (const t of ["fin_personas", "proveedores", "fin_clientes", "config_sistema"]) assert.ok(capturas.some((c) => c.url.includes(`/rest/v1/${t}`)), `leyó ${t}`);
  for (const c of capturas) {
    assert.notEqual(c.headers.Authorization, "Bearer test-service-key", `${c.method} ${c.url} no usa la llave maestra`);
    const pase = c.headers.Authorization.replace(/^Bearer /, "");
    const { payload } = await jwtVerify(pase, new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
    assert.equal(payload.eid, E);
  }
});

test("/api/agenda con RLS_RUTAS=on — el permiso de alta (caja a cargo) también se mira con el pase del usuario", async () => {
  const capturas = [];
  global.fetch = createFetchMock([...authPassHandlers(), capturar(capturas)]);
  const res = await pedir("operativo", { nombre: "Ferretería", rol: "proveedor", es_otro: true });
  assert.equal(res.status, 403, "sin caja a cargo no puede");
  const caja = capturas.find((c) => c.url.includes("/rest/v1/fin_tesoreria"));
  assert.ok(caja);
  assert.notEqual(caja.headers.Authorization, "Bearer test-service-key");
});

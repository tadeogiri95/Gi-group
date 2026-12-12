// tests/rls-rutas-push.test.js — S3 (auditoría 12/12): /api/send-push lee
// destinatarios y borra tokens vencidos con el pase del usuario cuando
// RLS_RUTAS=on, no con la llave maestra. El borrado de tokens vencidos además
// queda atado a la empresa de la sesión (antes borraba por token, sin empresa).
import { test, before, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

// Firebase simulado: el token "vencido" falla como no registrado.
const enviados = [];
mock.module("firebase-admin/app", {
  namedExports: { getApps: () => [{}], getApp: () => ({}), initializeApp: () => ({}), cert: () => ({}) },
});
mock.module("firebase-admin/messaging", {
  namedExports: {
    getMessaging: () => ({
      send: async (m) => {
        if (m.token === "tok-vencido") {
          const e = new Error("no registrado");
          e.code = "messaging/registration-token-not-registered";
          throw e;
        }
        enviados.push(m.token);
        return "ok";
      },
    }),
  },
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { POST } = await import("../app/api/send-push/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

before(() => { process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET; });
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
  enviados.length = 0;
});
afterEach(() => { delete process.env.RLS_RUTAS; });

async function pedir(rol, body) {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol });
  return POST(new Request("http://localhost/api/send-push", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }));
}

function capturar(capturas) {
  return {
    match: (url) => ["empresa", "empleados", "push_tokens"].some((t) => url.includes(`/rest/v1/${t}`)),
    respond: (url, opts) => {
      capturas.push({ url, method: opts.method || "GET", headers: opts.headers });
      if (opts.method === "DELETE") return { status: 204, body: "" };
      if (url.includes("/rest/v1/empresa")) return { status: 200, body: [{ nombre_corto: "ACME" }] };
      if (url.includes("/rest/v1/empleados")) return { status: 200, body: [{ legajo: 3 }, { legajo: 4 }] };
      return { status: 200, body: [{ token: "tok-bueno" }, { token: "tok-vencido" }] };
    },
  };
}

async function todasConPase(capturas) {
  for (const c of capturas) {
    assert.notEqual(c.headers.Authorization, "Bearer test-service-key", `${c.method} ${c.url} no usa la llave maestra`);
    const pase = c.headers.Authorization.replace(/^Bearer /, "");
    const { payload } = await jwtVerify(pase, new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
    assert.equal(payload.eid, E);
  }
}

test("send-push con RLS_RUTAS=on — aviso por rol: lee empresa, empleados y tokens con el pase del usuario", async () => {
  const capturas = [];
  global.fetch = createFetchMock([...authPassHandlers(), capturar(capturas)]);
  const res = await pedir("gerencial", { rol: "operativo", title: "Hola", body: "Prueba" });
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.sent, 1);
  assert.equal(d.removed, 1);
  assert.deepEqual(enviados, ["tok-bueno"]);
  for (const t of ["empresa", "empleados", "push_tokens"]) assert.ok(capturas.some((c) => c.url.includes(`/rest/v1/${t}`)), `leyó ${t}`);
  await todasConPase(capturas);
});

test("send-push con RLS_RUTAS=on — el token vencido se borra solo dentro de la empresa de la sesión", async () => {
  const capturas = [];
  global.fetch = createFetchMock([...authPassHandlers(), capturar(capturas)]);
  const res = await pedir("gerencial", { legajo: 3, title: "Hola", body: "Prueba" });
  assert.equal(res.status, 200);
  const borrado = capturas.find((c) => c.method === "DELETE");
  assert.ok(borrado, "borró el token vencido");
  assert.match(borrado.url, /push_tokens\?token=in\.\(tok-vencido\)/);
  assert.ok(borrado.url.includes(`empresa_id=eq.${E}`), "el borrado lleva la empresa");
  await todasConPase(capturas);
});

test("send-push — no queda ningún acceso a la base sin el pase del usuario", () => {
  const src = readFileSync(new URL("../app/api/send-push/route.js", import.meta.url), "utf8");
  const llamadas = src.match(/sb(Get|Delete|Post|Patch)\([^;]*;/g) || [];
  assert.ok(llamadas.length >= 5);
  for (const l of llamadas) assert.match(l, /conPase/, `usa el pase: ${l.slice(0, 80)}`);
});

test("pushGerencia — borrar un token vencido también queda atado a la empresa", () => {
  const src = readFileSync(new URL("../app/lib/pushGerencia.js", import.meta.url), "utf8");
  for (const l of src.match(/sbDelete\([^;]*;/g) || []) assert.match(l, /empresa_id=eq\./);
});

// tests/rls-rutas-import-ot.test.js — B4 (auditoría 04/12): importar OT desde
// un CSV lee y da de alta con el pase del usuario cuando RLS_RUTAS=on, y mira
// todas las OT ya cargadas (no solo las primeras 1000) para no repetir.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { POST } = await import("../app/api/proyectos/import-csv/route.js");

const E = "55555555-5555-5555-5555-555555555555";
const EMP = "22222222-2222-2222-2222-222222222222";

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

test("/api/proyectos/import-csv con RLS_RUTAS=on — pase del usuario y OT viejas más allá de la fila 1000", async () => {
  const llamadas = [];
  let alta = null;
  const pagina1 = Array.from({ length: 1000 }, (_, i) => ({ ot: `M-${i}` }));
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa") && u.includes("plan_vence"), respond: () => ({ status: 200, body: [{ plan_activo: "enterprise", plan_vence: null }] }) },
    {
      match: (u) => u.includes("/rest/v1/proyectos") || (u.includes("/rest/v1/empresa?") && u.includes("select=plan_activo") && !u.includes("plan_vence")),
      respond: (u, o) => {
        llamadas.push({ url: u, headers: o.headers });
        if (o.method === "POST") { alta = JSON.parse(o.body); return { status: 201, body: alta }; }
        if (u.includes("/empresa?")) return { status: 200, body: [{ plan_activo: "enterprise" }] };
        return { status: 200, body: u.includes("offset=1000") ? [{ ot: "M-7408" }] : pagina1 };
      },
    },
  ]);
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol: "gerencial" });
  const res = await POST(new Request("http://localhost/api/proyectos/import-csv", {
    method: "POST", headers: { "Content-Type": "text/plain", Authorization: `Bearer ${token}` },
    body: "ot,cliente\nM-7408,Viejo\nM-9001,Nuevo\n",
  }));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.skipped, 1, "M-7408 estaba en la fila 1001 y no se repite");
  assert.deepEqual(alta.map((p) => p.ot), ["M-9001"]);
  assert.ok(llamadas.length >= 3);
  for (const l of llamadas) {
    assert.notEqual(l.headers.Authorization, "Bearer test-service-key", `${l.url} no usa la llave maestra`);
    const { payload } = await jwtVerify(l.headers.Authorization.replace(/^Bearer /, ""), new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
    assert.equal(payload.eid, E);
  }
});

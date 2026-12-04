// tests/rls-rutas-liquidacion.test.js — B4 (auditoría 04/12): el resumen para
// liquidación de sueldos lee empleados, fichadas y pedidos con el pase del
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
const { GET } = await import("../app/api/reportes/liquidacion/route.js");

const E = "44444444-4444-4444-4444-444444444444";
const EMP = "22222222-2222-2222-2222-222222222222";

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

test("/api/reportes/liquidacion con RLS_RUTAS=on — lee todo con el pase del usuario", async () => {
  const lecturas = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa") && u.includes("plan_activo"), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: null }] }) },
    {
      match: (u) => ["empleados", "fichadas", "solicitudes"].some((t) => u.includes(`/rest/v1/${t}?`)),
      respond: (u, o) => {
        lecturas.push({ url: u, headers: o.headers });
        if (u.includes("/empleados?")) return { status: 200, body: [{ legajo: 7, nombre: "Ana" }] };
        if (u.includes("/fichadas?")) return { status: 200, body: [{ legajo: 7, horas_trabajadas: 8, horas_extra: 1 }] };
        return { status: 200, body: [] };
      },
    },
  ]);
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol: "gerencial" });
  const res = await GET(new Request("http://localhost/api/reportes/liquidacion?desde=2026-11-01&hasta=2026-11-30", { headers: { Authorization: `Bearer ${token}` } }));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.empleados[0].horas_trabajadas, 8);
  for (const t of ["empleados", "fichadas", "solicitudes"]) assert.ok(lecturas.some((l) => l.url.includes(`/rest/v1/${t}?`)), `leyó ${t}`);
  for (const l of lecturas) {
    assert.notEqual(l.headers.Authorization, "Bearer test-service-key", `${l.url} no usa la llave maestra`);
    const { payload } = await jwtVerify(l.headers.Authorization.replace(/^Bearer /, ""), new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
    assert.equal(payload.eid, E);
  }
});

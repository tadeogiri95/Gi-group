// tests/rls-rutas-solicitudes.test.js — B4 (auditoría 04/12): al responder un
// pedido, /api/solicitudes/resolver lee con el pase del usuario cuando
// RLS_RUTAS=on. Solo la función resolver_solicitud (que es del servidor) usa
// la llave maestra.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { POST } = await import("../app/api/solicitudes/resolver/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const YO = "22222222-2222-2222-2222-222222222222";
const EMP = "33333333-3333-3333-3333-333333333333";
const HORA_EXTRA = { id: 9, empleado_id: EMP, legajo: 7, tipo: "hora_extra", motivo: "Terminar pedido", estado: "pendiente", fecha: "2026-12-03", created_at: "2026-12-03T20:00:00Z" };

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

test("/api/solicitudes/resolver con RLS_RUTAS=on — lee el pedido, quién aprueba y la fichada con el pase del usuario", async () => {
  const lecturas = [];
  let rpc = null;
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/rpc/resolver_solicitud"), respond: (u, o) => { rpc = o.headers; return { status: 200, body: JSON.stringify("ok") }; } },
    { match: (u) => u.includes("/rest/v1/empresa?") && u.includes("plan_activo"), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    {
      match: (u) => ["solicitudes", "empleados", "fichadas", "empresa"].some((t) => u.includes(`/rest/v1/${t}?`)),
      respond: (u, o) => {
        lecturas.push({ url: u, headers: o.headers });
        if (u.includes("/solicitudes?")) return { status: 200, body: [HORA_EXTRA] };
        if (u.includes("/fichadas?")) return { status: 200, body: [{ id: 5, fecha: "2026-12-03", ingreso: "07:00", egreso: "19:00" }] };
        if (u.includes(`empleados?id=eq.${YO}`)) return { status: 200, body: [{ apodo: "Laura" }] };
        if (u.includes("/empleados?")) return { status: 200, body: [{ diagrama: null }] };
        return { status: 200, body: [{ timezone: "America/Argentina/Buenos_Aires" }] };
      },
    },
  ]);
  const { token } = await signAccessToken({ empleadoId: YO, empresaId: E, legajo: 1, rol: "administrativo" });
  const res = await POST(new Request("http://localhost/api/solicitudes/resolver", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id: 9, estado: "aprobado" }),
  }));
  assert.equal(res.status, 200);
  for (const t of ["solicitudes", "empleados", "fichadas", "empresa"]) assert.ok(lecturas.some((l) => l.url.includes(`/rest/v1/${t}?`)), `leyó ${t}`);
  for (const l of lecturas) {
    assert.notEqual(l.headers.Authorization, "Bearer test-service-key", `${l.url} no usa la llave maestra`);
    const { payload } = await jwtVerify(l.headers.Authorization.replace(/^Bearer /, ""), new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
    assert.equal(payload.eid, E);
  }
  assert.equal(rpc.Authorization, "Bearer test-service-key", "la función que guarda todo junto sigue siendo del servidor");
});

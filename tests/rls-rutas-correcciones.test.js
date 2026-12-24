// tests/rls-rutas-correcciones.test.js — K3 del plan de canales únicos
// (07/12): cerrar OT, corregir fichadas y tareas leen y escriben con el pase
// del usuario cuando RLS_RUTAS=on; solo el registro de cambios (audit_log) y
// los datos de la empresa siguen con la llave del servidor.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const cerrar = await import("../app/api/proyectos/cerrar/route.js");
const fichadas = await import("../app/api/fichadas/corregir/route.js");
const tareas = await import("../app/api/actividad/corregir/route.js");

const E = "44444444-4444-4444-4444-444444444444";
const EMP = "22222222-2222-2222-2222-222222222222";

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol: "gerencial" })).token;
const pedir = async (mod, url, body) => mod.POST(new Request(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body) }));

/** Anota cada pedido a esas tablas con sus encabezados. */
function anotar(tablas, responder) {
  const pedidos = [];
  return {
    pedidos,
    handler: {
      match: (u) => tablas.some((t) => u.includes(`/rest/v1/${t}?`) || u.endsWith(`/rest/v1/${t}`)),
      respond: (u, o) => { pedidos.push({ url: u, metodo: o?.method || "GET", headers: o?.headers || {} }); return responder(u, o); },
    },
  };
}

async function conPaseDelUsuario(pedidos) {
  assert.ok(pedidos.length > 0);
  for (const p of pedidos) {
    assert.notEqual(p.headers.Authorization, "Bearer test-service-key", `${p.metodo} ${p.url} no usa la llave maestra`);
    const { payload } = await jwtVerify(p.headers.Authorization.replace(/^Bearer /, ""), new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
    assert.equal(payload.eid, E);
  }
}

test("cerrar OT con RLS_RUTAS=on — OT, acta y cierre con el pase del usuario", async () => {
  const { pedidos, handler } = anotar(["proyectos", "actas_ot"], (u, o) => {
    if (u.includes("/actas_ot?")) return { status: 200, body: [{ ot: "M-1" }] };
    if (o?.method === "PATCH") return { status: 200, body: [] };
    return { status: 200, body: [{ id: 5, ot: "M-1", estado: "activo" }] };
  });
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    handler,
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 201, body: null }) },
  ]);
  const r = await pedir(cerrar, "http://localhost/api/proyectos/cerrar", { ids: ["5"] });
  assert.deepEqual(await r.json(), { cerradas: 1, rechazadas: [] });
  assert.ok(pedidos.some((p) => p.metodo === "PATCH" && p.url.includes("/proyectos?")));
  await conPaseDelUsuario(pedidos);
});

test("corregir fichada con RLS_RUTAS=on — la persona y su fichada con el pase del usuario", async () => {
  const { pedidos, handler } = anotar(["empleados", "fichadas"], (u, o) => {
    if (u.includes("/empleados?")) return { status: 200, body: [{ id: EMP, legajo: 7, diagrama: null }] };
    if (o?.method === "POST") return { status: 201, body: [JSON.parse(o.body)] };
    return { status: 200, body: [] };
  });
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    handler,
    { match: (u) => u.includes("/rest/v1/empresa?") && u.includes("reglas_asistencia"), respond: () => ({ status: 200, body: [{ reglas_asistencia: null }] }) },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 201, body: null }) },
  ]);
  const r = await pedir(fichadas, "http://localhost/api/fichadas/corregir", { empleado_id: EMP, fecha: "2026-12-05", ingreso: "08:00", egreso: "17:00", motivo: "se olvidó de fichar" });
  assert.equal(r.status, 200);
  assert.ok(pedidos.some((p) => p.metodo === "POST" && p.url.includes("/fichadas")));
  await conPaseDelUsuario(pedidos);
});

test("corregir tarea con RLS_RUTAS=on — la tarea con el pase del usuario", async () => {
  const { pedidos, handler } = anotar(["registro_actividades"], (u, o) => {
    const previa = { id: 9, empleado_id: EMP, fecha: "2026-12-05", hora_inicio: "2026-12-05T11:00:00Z", hora_fin: null, codigo_proyecto: "M-1", etapa: 1 };
    if (o?.method === "PATCH") return { status: 200, body: [{ ...previa, ...JSON.parse(o.body) }] };
    return { status: 200, body: [previa] };
  });
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    handler,
    { match: (u) => u.includes("/rest/v1/empresa?") && u.includes("timezone"), respond: () => ({ status: 200, body: [{ timezone: "America/Argentina/Buenos_Aires" }] }) },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 201, body: null }) },
  ]);
  const r = await pedir(tareas, "http://localhost/api/actividad/corregir", { id: 9, codigo_proyecto: "M-2", etapa: 1, inicio: "08:00", fin: "10:00", motivo: "cargó la OT equivocada" });
  assert.equal(r.status, 200);
  assert.ok(pedidos.some((p) => p.metodo === "PATCH"));
  await conPaseDelUsuario(pedidos);
});

// E1 (auditoría 24/12): la Lista pide GET sin ?ot= para saber quién cerró cada
// OT. Fallaba siempre con "(e || []) is not iterable".
test("cerrar OT — GET sin ot devuelve quién cerró cada OT", async () => {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes("/rest/v1/audit_log?"),
      respond: () => ({ status: 200, body: [
        { created_at: "2026-12-20T12:00:00Z", actor_id: EMP, actor_rol: "gerencial", entidad_id: "M-1", datos_despues: { campos: { estado: "cerrado", sin_acta: true, motivo: "Entregada sin acta" } } },
        { created_at: "2026-12-10T12:00:00Z", actor_id: null, actor_rol: "gerencial", entidad_id: "M-2", datos_despues: { campos: { estado: "cerrado" } } },
      ] }),
    },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Ana" }] }) },
  ]);
  const r = await cerrar.GET(new Request("http://localhost/api/proyectos/cerrar", { headers: { Authorization: `Bearer ${await token()}` } }));
  assert.equal(r.status, 200);
  const { cierres } = await r.json();
  const porOt = Object.fromEntries(cierres.map((c) => [c.ot, c]));
  assert.equal(porOt["M-1"].quien, "Ana");
  assert.equal(porOt["M-1"].sinActa, true);
  assert.equal(porOt["M-1"].motivo, "Entregada sin acta");
  assert.equal(porOt["M-2"].quien, "el Dueño");
});

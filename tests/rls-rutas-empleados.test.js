// tests/rls-rutas-empleados.test.js — S5 de la auditoría del 28/11 (última
// tanda, migración 219): el alta, la edición y la baja de empleados, la carga
// por CSV y las tarjetas por email dejan la llave maestra. La contraseña, el
// PIN y los códigos de activación los siguen tocando solo las rutas del
// servidor (PIN, activación, login), que no cambian.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const empleados = await import("../app/api/empleados/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const INTERNAS = /\/rest\/v1\/(sesiones|accesos_personas|audit_log|analytics_eventos|eventos)\?|\/rest\/v1\/(audit_log|analytics_eventos|eventos)$|select=email_verificado|select=id,solo_su_division|select=plan_activo,plan_vence|select=plan_activo%2Cplan_vence/;

beforeEach(() => {
  process.env.SUPABASE_JWT_SECRET = SUPABASE_JWT_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.RLS_RUTAS = "on";
});
afterEach(() => { delete process.env.RLS_RUTAS; });

async function claimsDe(headers) {
  const pase = String(headers.Authorization).replace(/^Bearer /, "");
  const { payload } = await jwtVerify(pase, new TextEncoder().encode(SUPABASE_JWT_SECRET), { audience: "authenticated" });
  return payload;
}

function mock(capturas) {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => INTERNAS.test(u), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    {
      match: (u) => u.includes("/rest/v1/"),
      respond: (u, o) => {
        const metodo = o?.method || "GET";
        capturas.push({ url: decodeURIComponent(u), metodo, headers: o.headers, body: o.body });
        if (metodo === "POST") return { status: 201, body: [{ id: "33333333-3333-3333-3333-333333333333", legajo: 8, nombre: "Beto" }] };
        if (metodo === "PATCH") return { status: 200, body: [{ id: "33333333-3333-3333-3333-333333333333", nombre: "Beto" }] };
        if (u.includes("/empleados?id=eq.")) return { status: 200, body: [{ id: "33333333-3333-3333-3333-333333333333", legajo: 8, nombre: "Beto" }] };
        if (u.includes("/empresa?")) return { status: 200, body: [{ plan_activo: "pro", slug: "gi", nombre: "GI" }] };
        return { status: 200, body: [] };
      },
    },
    { match: () => true, respond: () => ({ status: 200, body: {} }) },
  ]);
}

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}

async function conPase(capturas, rol) {
  assert.ok(capturas.length > 0);
  for (const c of capturas) {
    assert.notEqual(c.headers.Authorization, "Bearer test-service-key", `${c.metodo} ${c.url} fue con la llave maestra`);
    const claims = await claimsDe(c.headers);
    assert.equal(claims.eid, E, c.url);
    assert.equal(claims.rol, rol);
  }
}

test("Empleados con RLS_RUTAS=on — listar, dar de alta y editar con el pase de quien lo hace", async () => {
  const capturas = [];
  mock(capturas);
  const auth = { Authorization: `Bearer ${await token("administrativo")}` };
  const get = await empleados.GET(new Request("http://localhost/api/empleados", { headers: auth }));
  assert.equal(get.status, 200, JSON.stringify(await get.clone().json()));
  const post = await empleados.POST(new Request("http://localhost/api/empleados", {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ legajo: 8, nombre: "Beto" }),
  }));
  assert.ok([200, 201].includes(post.status), JSON.stringify(await post.clone().json()));
  const alta = capturas.find((c) => c.metodo === "POST" && c.url.includes("/rest/v1/empleados"));
  assert.ok(alta, "da de alta en empleados");
  const patch = await empleados.PATCH(new Request("http://localhost/api/empleados?id=33333333-3333-3333-3333-333333333333", {
    method: "PATCH", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ nombre: "Beto B" }),
  }));
  assert.equal(patch.status, 200, JSON.stringify(await patch.clone().json()));
  await conPase(capturas, "administrativo");
});

test("con RLS_RUTAS apagado — Empleados sigue con service_role como antes", async () => {
  delete process.env.RLS_RUTAS;
  const capturas = [];
  mock(capturas);
  const res = await empleados.GET(new Request("http://localhost/api/empleados", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(res.status, 200);
  for (const c of capturas) assert.equal(c.headers.Authorization, "Bearer test-service-key");
});

/** Cada llamada a la base (sbGet, sbPost, sbHeaders…) con sus argumentos. */
function llamadas(src) {
  const out = [];
  const re = /\bsb(Get|GetAll|Post|Patch|Delete|Headers)\(/g;
  let m;
  while ((m = re.exec(src))) {
    if (/function\s+$/.test(src.slice(Math.max(0, m.index - 10), m.index))) continue;
    let nivel = 1;
    let i = re.lastIndex;
    for (; i < src.length && nivel > 0; i++) {
      if (src[i] === "(") nivel++;
      else if (src[i] === ")") nivel--;
    }
    out.push(src.slice(m.index, i));
  }
  return out;
}

test("Empleados: toda consulta del alta, la edición, el CSV y las tarjetas lleva { sesion }", () => {
  for (const f of ["app/api/empleados/route.js", "app/api/empleados/import-csv/route.js", "app/api/empleados/tarjetas-email/route.js"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    // "sesion.empresa_id" adentro del path no cuenta: tiene que ir el pase
    assert.deepEqual(llamadas(src).filter((c) => !/\bsesion\b(?!\.)/.test(c)), [], `${f}: consultas con la llave maestra`);
  }
});

test("Empleados: el PIN y la activación siguen solo con la llave del servidor (escriben claves)", () => {
  for (const f of ["app/api/empleados/pin/route.js", "app/api/empleados/activacion/route.js", "app/api/pin/route.js"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    const escrituras = llamadas(src).filter((c) => /^sb(Patch|Post)\(/.test(c));
    assert.ok(escrituras.length > 0, f);
    for (const c of escrituras) assert.doesNotMatch(c, /\bsesion\b(?!\.)/, `${f}: ${c.slice(0, 60)}`);
  }
});

test("Migración 219 — alta solo para la oficina; con el pase no se tocan claves, PIN ni códigos", () => {
  const sql = readFileSync(new URL("../supabase/migrations/219_rls_empleados.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.equal((sql.match(/do \$mig\$/g) || []).length, 1);
  assert.match(sql, /grant insert on public\.empleados to authenticated/);
  assert.match(sql, /empleados_alta_gestion on public\.empleados as restrictive for insert to authenticated[\s\S]*?'gerencial', 'administrativo'/);
  assert.match(sql, /revoke update on public\.empleados from authenticated/);
  for (const col of ["password", "password_reset_jti", "activacion_codigo_hash", "activacion_expira", "pin_hash", "pin_intentos", "pin_bloqueado_hasta", "google_id", "empresa_id"]) {
    assert.match(sql, new RegExp(`not in \\([\\s\\S]*'${col}'`), col);
  }
  assert.doesNotMatch(sql, /delete/);
});

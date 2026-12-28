// tests/rls-rutas-config.test.js — S5 de la auditoría del 28/11 (tercera tanda,
// migración 218): Configuración (/api/config-empresa) deja la llave maestra.
// Con RLS_RUTAS=on cada consulta va con el pase del usuario (rol
// authenticated + claims eid y rol).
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
const config = await import("../app/api/config-empresa/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const INTERNAS = /\/rest\/v1\/(sesiones|accesos_personas)\?|select=email_verificado|select=id,solo_su_division|clave=eq\.perfil_aplicado/; // + el perfil aplicado (cambio 14): lectura interna, como los accesos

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
    {
      match: (u) => u.includes("/rest/v1/") && !INTERNAS.test(u),
      respond: (u, o) => {
        const metodo = o?.method || "GET";
        capturas.push({ url: decodeURIComponent(u), metodo, headers: o.headers });
        if (u.includes("/plantas") && metodo === "POST") return { status: 201, body: [{ id: "p1", nombre: "Planta 2" }] };
        if (metodo !== "GET") return { status: 201, body: [] };
        if (u.includes("/plantas?")) return { status: 200, body: [{ id: "p1", nombre: "Central", principal: true }] };
        return { status: 200, body: [] };
      },
    },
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

test("Configuración con RLS_RUTAS=on — leer y crear una planta con el pase del usuario", async () => {
  const capturas = [];
  mock(capturas);
  const get = await config.GET(new Request("http://localhost/api/config-empresa", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(get.status, 200, JSON.stringify(await get.clone().json()));
  const datos = await get.json();
  assert.equal(datos.plantas.length, 1);
  for (const t of ["divisiones", "etapas", "plantas", "config_sistema"]) {
    assert.ok(capturas.some((c) => c.url.includes(`/rest/v1/${t}?`)), t);
  }
  const post = await config.POST(new Request("http://localhost/api/config-empresa", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token("gerencial")}` },
    body: JSON.stringify({ action: "add_planta", nombre: "Planta 2" }),
  }));
  assert.equal(post.status, 200, JSON.stringify(await post.clone().json()));
  assert.ok(capturas.some((c) => c.metodo === "POST" && c.url.includes("/rest/v1/plantas")));
  await conPase(capturas, "gerencial");
});

test("con RLS_RUTAS apagado — Configuración sigue con service_role como antes", async () => {
  delete process.env.RLS_RUTAS;
  const capturas = [];
  mock(capturas);
  const res = await config.GET(new Request("http://localhost/api/config-empresa", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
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

test("Configuración: toda consulta lleva { sesion }", () => {
  const src = readFileSync(new URL("../app/api/config-empresa/route.js", import.meta.url), "utf8");
  const todas = llamadas(src);
  assert.ok(todas.length >= 20);
  // "sesion.empresa_id" adentro del path no cuenta: tiene que ir el pase
  assert.deepEqual(todas.filter((c) => !/\bsesion\b(?!\.)/.test(c)), [], "consultas con la llave maestra");
});

test("Migración 218 — divisiones y etapas se crean y cambian; plantas con policy por empresa; nadie borra", () => {
  const sql = readFileSync(new URL("../supabase/migrations/218_rls_configuracion.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.equal((sql.match(/do \$mig\$/g) || []).length, 1);
  assert.match(sql, /grant select, insert, update on public\.divisiones, public\.etapas to authenticated/);
  assert.match(sql, /tenant_isolation_auth_plantas on public\.plantas for all to authenticated[\s\S]*?using[\s\S]*?with check/);
  assert.match(sql, /grant select, insert, update on public\.plantas to authenticated/);
  assert.doesNotMatch(sql, /delete/);
});

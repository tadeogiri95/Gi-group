// tests/rls-rutas-produccion.test.js — S5 de la auditoría del 28/11 (segunda
// tanda, migración 217): el historial de una OT, las horas presupuestadas
// contra reales y el inicio de una tarea dejan la llave maestra. Con
// RLS_RUTAS=on cada consulta va con el pase del usuario (rol authenticated +
// claims eid y rol). audit_log sigue con la llave del servidor: la 008 la
// cierra a los usuarios.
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
const horas = await import("../app/api/horas-ot/route.js");
const historial = await import("../app/api/historial-ot/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const INTERNAS = /\/rest\/v1\/(sesiones|accesos_personas)\?|select=email_verificado|select=id,solo_su_division/;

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
        capturas.push({ url: decodeURIComponent(u), metodo: o?.method || "GET", headers: o.headers });
        if (u.includes("/proyectos?")) return { status: 200, body: [{ ot: "M-7", empresa_id: E }] };
        if (u.includes("/empleados?")) return { status: 200, body: [{ id: EMP, nombre: "Ana" }] };
        if ((o?.method || "GET") !== "GET") return { status: 201, body: "" };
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

test("horas de la OT con RLS_RUTAS=on — leer la tabla y escribir una hora a mano con el pase del usuario", async () => {
  const capturas = [];
  mock(capturas);
  const get = await horas.GET(new Request("http://localhost/api/horas-ot?ot=M-7", { headers: { Authorization: `Bearer ${await token("administrativo")}` } }));
  assert.equal(get.status, 200, JSON.stringify(await get.clone().json()));
  for (const t of ["proyectos", "etapas", "divisiones", "config_sistema", "empleados", "v_avance_piezas", "avance_etapas", "avance_manual_historial", "pausas_ot", "pasos_pieza", "registro_actividades", "horas_ot"]) {
    assert.ok(capturas.some((c) => c.url.includes(`/rest/v1/${t}?`)), t);
  }
  const post = await horas.POST(new Request("http://localhost/api/horas-ot", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token("administrativo")}` },
    body: JSON.stringify({ ot: "M-7", etapa: "corte", campo: "presupuestadas", valor: 12.5 }),
  }));
  assert.equal(post.status, 200, JSON.stringify(await post.clone().json()));
  const upsert = capturas.find((c) => c.metodo === "POST" && c.url.includes("/rest/v1/horas_ot"));
  assert.equal(upsert.headers.Prefer, "resolution=merge-duplicates,return=minimal");
  await conPase(capturas, "administrativo");
});

test("historial de la OT con RLS_RUTAS=on — todo con el pase menos audit_log", async () => {
  const capturas = [];
  mock(capturas);
  const res = await historial.GET(new Request("http://localhost/api/historial-ot?ot=M-7", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(res.status, 200);
  const audit = capturas.filter((c) => c.url.includes("/rest/v1/audit_log?"));
  assert.equal(audit.length, 2);
  for (const c of audit) assert.equal(c.headers.Authorization, "Bearer test-service-key", "audit_log la lee solo el servidor");
  const resto = capturas.filter((c) => !c.url.includes("/rest/v1/audit_log?"));
  assert.equal(resto.length, 7);
  await conPase(resto, "gerencial");
});

test("con RLS_RUTAS apagado — las horas siguen con service_role como antes", async () => {
  delete process.env.RLS_RUTAS;
  const capturas = [];
  mock(capturas);
  const res = await horas.GET(new Request("http://localhost/api/horas-ot?ot=M-7", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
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

test("Historial, horas e inicio de tarea: toda consulta lleva { sesion } (salvo audit_log)", () => {
  for (const f of ["app/api/horas-ot/route.js", "app/lib/horasOtServidor.js", "app/api/historial-ot/route.js", "app/api/actividad/route.js"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    // "sesion.empresa_id" adentro del path no cuenta: tiene que ir el pase
    const sin = llamadas(src).filter((c) => !/\bsesion\b(?!\.)/.test(c) && !c.includes("audit_log?"));
    assert.deepEqual(sin, [], `${f}: consultas con la llave maestra`);
  }
});

test("Migración 217 — Dueño y Administración escriben las horas a mano; nadie las borra", () => {
  const sql = readFileSync(new URL("../supabase/migrations/217_rls_produccion.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.equal((sql.match(/do \$mig\$/g) || []).length, 1);
  assert.match(sql, /horas_ot_gestion_guardar on public\.horas_ot for insert to authenticated[\s\S]*?'gerencial', 'administrativo'/);
  assert.match(sql, /horas_ot_gestion_cambiar on public\.horas_ot for update to authenticated[\s\S]*?using[\s\S]*?with check/);
  assert.match(sql, /grant select, insert, update on public\.horas_ot to authenticated/);
  assert.doesNotMatch(sql, /delete/);
});

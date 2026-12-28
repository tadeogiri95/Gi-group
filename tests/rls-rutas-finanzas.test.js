// tests/rls-rutas-finanzas.test.js — S5 de la auditoría del 28/11 (cuarta
// tanda, sin migración): en Finanzas lo que todavía iba con la llave maestra
// (la configuración guardada en config_sistema, los datos de la empresa y las
// OT del estado de resultados) pasa al pase del Dueño. Las tablas fin_* ya
// iban con el pase. Siguen con la llave del servidor, a propósito: el script
// del libro (clave gyp_, sin usuario) y la cotización del dólar (tabla común
// a todas las empresas).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { jwtVerify } from "jose";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const SUPABASE_JWT_SECRET = "secreto_jwt_de_supabase_para_tests_123456";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const tipos = await import("../app/api/finanzas/tipos/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const INTERNAS = /\/rest\/v1\/(sesiones|accesos_personas|empresa_modulos)\?|\/rest\/v1\/empresa\?|select=id,solo_su_division|clave=eq\.perfil_aplicado/; // + el perfil aplicado (cambio 14): lectura interna, como los accesos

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
    { match: (u) => u.includes("/rest/v1/empresa?id=eq.") && !u.includes("email_verificado"), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/") && !INTERNAS.test(u),
      respond: (u, o) => {
        capturas.push({ url: decodeURIComponent(u), metodo: o?.method || "GET", headers: o.headers });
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

test("Finanzas con RLS_RUTAS=on — los tipos de operación y su configuración van con el pase del Dueño", async () => {
  const capturas = [];
  mock(capturas);
  const res = await tipos.GET(new Request("http://localhost/api/finanzas/tipos", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.ok(capturas.some((c) => c.url.includes("/rest/v1/config_sistema?")), "lee la configuración");
  await conPase(capturas, "gerencial");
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

const EXCEPCIONES = [/cotizaciones\?/];

test("Finanzas: toda consulta de las pantallas del Dueño lleva { sesion }", () => {
  const dir = new URL("../app/api/finanzas/", import.meta.url);
  const rutas = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith("route.js"));
  assert.ok(rutas.length >= 25);
  for (const f of rutas) {
    let src = readFileSync(new URL(f, dir), "utf8");
    // El libro: GET y "estado" los llama el script con su clave (sin usuario);
    // desde borrarRepetidos son acciones del Dueño
    if (f === "libro/route.js") src = src.slice(src.indexOf("async function borrarRepetidos"));
    // "sesion.empresa_id" adentro del path no cuenta: tiene que ir el pase
    const sin = llamadas(src).filter((c) => !/\bsesion\b(?!\.)/.test(c) && !EXCEPCIONES.some((re) => re.test(c)));
    assert.deepEqual(sin, [], `${f}: consultas con la llave maestra`);
  }
});

test("Finanzas: plazos fijos, entregas estimadas y el histórico del libro leen la configuración con el pase", () => {
  for (const f of ["app/lib/finanzasPlazosFijosServidor.js", "app/lib/finanzasEntregasEstimadas.js", "app/lib/finanzasHistoricoBase.js"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.deepEqual(llamadas(src).filter((c) => !/\bsesion\b(?!\.)/.test(c)), [], f);
  }
});

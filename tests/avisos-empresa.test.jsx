// tests/avisos-empresa.test.jsx — Parte 4 de la mejora del operario en el
// celular (03/12, migración 226): la oficina publica avisos y el equipo los
// ve en su Inicio, con el logo y el color de la empresa en el saludo.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { avisosVigentes, avisosNuevos, falta226, CLAVE_AVISOS_VISTOS } from "../app/lib/avisosEmpresa.js";
import { avisosEmpresaBody } from "../app/lib/schemas.ts";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => { cleanup(); try { localStorage.clear(); } catch { /* sin almacenamiento */ } });

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/avisos/route.js");
const { CarteleraAvisos } = await import("../app/components/AvisosEmpresa.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("vigentes: sin fin o con fin desde hoy; fijados primero y después los más nuevos", () => {
  const avisos = [
    { id: 1, titulo: "Viejo", created_at: "2026-11-01T10:00:00Z" },
    { id: 2, titulo: "Vencido", hasta: "2026-12-02", created_at: "2026-12-01T10:00:00Z" },
    { id: 3, titulo: "Fijado", fijado: true, created_at: "2026-10-01T10:00:00Z" },
    { id: 4, titulo: "Hoy", hasta: "2026-12-03", created_at: "2026-12-02T10:00:00Z" },
  ];
  assert.deepEqual(avisosVigentes(avisos, "2026-12-03").map((a) => a.titulo), ["Fijado", "Hoy", "Viejo"]);
  assert.equal(avisosNuevos(avisos, 2), 2);
  assert.equal(avisosNuevos(avisos, 0), 4);
  assert.ok(falta226(new Error('relation "public.avisos_empresa" does not exist')));
  assert.equal(falta226(new Error("otra cosa")), false);
});

test("datos: título obligatorio y corto; fecha como AAAA-MM-DD", () => {
  assert.equal(avisosEmpresaBody.safeParse({ accion: "crear", titulo: "" }).success, false);
  assert.equal(avisosEmpresaBody.safeParse({ accion: "crear", titulo: "x".repeat(81) }).success, false);
  assert.equal(avisosEmpresaBody.safeParse({ accion: "crear", titulo: "Cierre", hasta: "24/12" }).success, false);
  assert.equal(avisosEmpresaBody.safeParse({ accion: "crear", titulo: "Cierre", texto: "A las 13", fijado: true, hasta: "2026-12-24" }).success, true);
  assert.equal(avisosEmpresaBody.safeParse({ accion: "borrar", id: 3 }).success, true);
});

test("migración 226: tabla con RLS por empresa, en un solo bloque, y en el chequeo de la base", () => {
  const sql = leer("supabase/migrations/226_avisos_empresa.sql");
  assert.match(sql, /do \$mig\$/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.avisos_empresa from anon/);
  assert.match(leer("app/lib/esquemaMigraciones.js"), /n: 226, archivo: "226_avisos_empresa\.sql"/);
});

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}
const pedir = (t, body) => new Request("http://localhost/api/avisos", body
  ? { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify(body) }
  : { headers: { Authorization: `Bearer ${t}` } });

function mockRuta({ sin226 = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo Giri", apodo: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/avisos_empresa") && sin226, respond: () => ({ status: 404, body: { code: "42P01", message: 'relation "public.avisos_empresa" does not exist' } }) },
    { match: (u) => u.includes("/rest/v1/avisos_empresa"), respond: (u, o) => {
      if (o?.method === "POST" || o?.method === "DELETE") { escrito.push({ url: u, method: o.method, body: o.body ? JSON.parse(o.body) : null }); return { status: o.method === "POST" ? 201 : 204, body: o.method === "POST" ? [{ id: 9 }] : null }; }
      assert.match(u, new RegExp(`empresa_id=eq\\.${E}`));
      return { status: 200, body: [{ id: 1, titulo: "Asado el viernes", created_at: "2026-12-03T10:00:00Z" }] };
    } },
  ]);
  return escrito;
}

test("/api/avisos: cualquiera de la empresa lee; solo la oficina publica, con su nombre", async () => {
  const escrito = mockRuta();
  const d = await (await api.GET(pedir(await token("operativo")))).json();
  assert.deepEqual(d.avisos.map((a) => a.titulo), ["Asado el viernes"]);
  assert.equal((await api.POST(pedir(await token("operativo"), { accion: "crear", titulo: "Hola" }))).status, 403);
  assert.equal((await api.POST(pedir(await token("gerencial"), { accion: "crear", titulo: "Cierre 24", fijado: true }))).status, 200);
  assert.deepEqual(escrito[0].body, { empresa_id: E, titulo: "Cierre 24", texto: null, autor: "Tadeo", creado_por: EMP, fijado: true, hasta: null });
  assert.equal((await api.POST(pedir(await token("gerencial"), { accion: "borrar", id: 9 }))).status, 200);
  assert.match(escrito[1].url, new RegExp(`id=eq\\.9&empresa_id=eq\\.${E}`));
});

test("/api/avisos sin la 226: la lectura queda vacía y publicar explica qué falta", async () => {
  mockRuta({ sin226: true });
  const d = await (await api.GET(pedir(await token("operativo")))).json();
  assert.deepEqual(d, { ok: true, avisos: [], falta: 226 });
  const r = await api.POST(pedir(await token("gerencial"), { accion: "crear", titulo: "Hola" }));
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /migración 226/);
});

test("Inicio del operario: la cartelera con Nuevo en lo que no vio; después quedan vistos", async () => {
  localStorage.setItem(CLAVE_AVISOS_VISTOS, "1");
  global.fetch = async () => Response.json({ ok: true, avisos: [
    { id: 2, titulo: "Capacitación de seguridad", texto: "Jueves 8 hs", fijado: true, autor: "Tadeo", created_at: "2026-12-03T10:00:00Z" },
    { id: 1, titulo: "Asado el viernes", created_at: "2026-12-01T10:00:00Z" },
  ] });
  render(<CarteleraAvisos />);
  assert.ok(await screen.findByText("Capacitación de seguridad"));
  assert.ok(screen.getByText(/1 nuevo/));
  assert.equal(screen.getAllByText("Nuevo").length, 1);
  // Se marca visto en un efecto después de mostrarlos: esperar a que corra
  await waitFor(() => assert.equal(localStorage.getItem(CLAVE_AVISOS_VISTOS), "2"));
});

test("Inicio: logo, nombre y color de la empresa en el saludo; avisos y plan antes del trabajo", () => {
  const s = leer("app/components/screens/HomeEmp.jsx");
  assert.match(s, /border-l-\[6px\] border-l-gypi-amber/);
  assert.match(s, /empresa\.nombre_corto \|\| empresa\.nombre/);
  const cartelera = s.indexOf("<CarteleraAvisos />");
  const plan = s.indexOf("<PlanSemana divisionUsuario");
  const produccion = s.indexOf('<Seccion titulo="Producción">');
  assert.ok(cartelera > 0 && cartelera < plan && plan < produccion);
  assert.match(leer("app/dashboard_gerencia.jsx"), /\{!isDemo && <AvisosOficina \/>\}/);
});

// Cambio 16 (28/12): cada persona elige su tema (migración 267; /api/mi-tema;
// conTemaPersonal en app/lib/theme.js; MisColores en Mi cuenta y en Más).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { conTemaPersonal, esTemaValido, THEME_PRESETS } = await import("../app/lib/theme.js");
const { MIGRACIONES } = await import("../app/lib/esquemaMigraciones.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/mi-tema/route.js");
const { AuthContext } = await import("../app/context/AuthContext.jsx");
const { default: MisColores } = await import("../app/components/MisColores.jsx");

const E = "55555555-5555-4555-8555-555555555555";
const YO = "22222222-2222-4222-8222-222222222222";

test("reglas — cambia fondo y texto, la marca queda", () => {
  const empresa = { id: E, theme_preset: "hielo", color_primario: null };
  const t = conTemaPersonal(empresa, "oscuro");
  assert.equal(t.color_fondo, THEME_PRESETS.oscuro.bg);
  assert.equal(t.color_texto, THEME_PRESETS.oscuro.text);
  assert.equal(t.color_primario, THEME_PRESETS.hielo.primary);
  assert.equal(conTemaPersonal({ id: E, color_primario: "#123456" }, "carbon").color_primario, "#123456");
  assert.equal(conTemaPersonal(empresa, "raro"), empresa);
  assert.equal(esTemaValido("toString"), false);
  assert.equal(MIGRACIONES.find((m) => m.n === 267).tablas.empleados[0], "tema");
});

async function pedido(metodo, body) {
  const { token } = await signAccessToken({ empleadoId: YO, empresaId: E, legajo: 3, rol: "operativo" });
  return new Request("http://localhost/api/mi-tema", {
    method: metodo, headers: { cookie: `gypi_token=${token}`, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test("/api/mi-tema — guarda solo su fila y rechaza temas que no existen", async () => {
  const patches = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/empleados?") && o?.method === "PATCH", respond: (u, o) => { patches.push({ u, b: JSON.parse(o.body) }); return { status: 204 }; } },
    { match: (u) => u.includes("/rest/v1/empleados?") && u.includes("select=tema"), respond: () => ({ body: [{ tema: "menta" }] }) },
  ]);
  assert.deepEqual(await (await api.GET(await pedido("GET"))).json(), { tema: "menta" });
  assert.equal((await api.POST(await pedido("POST", { tema: "rosa" }))).status, 400);
  const r = await api.POST(await pedido("POST", { tema: "oscuro" }));
  assert.equal(r.status, 200);
  assert.equal(patches.length, 1);
  assert.ok(patches[0].u.includes(`id=eq.${YO}`) && patches[0].u.includes(`empresa_id=eq.${E}`));
  assert.deepEqual(patches[0].b, { tema: "oscuro" });
});

test("/api/mi-tema — sin la 267 avisa", async () => {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 400, body: { code: "42703", message: "column empleados.tema does not exist" } }) },
  ]);
  const r = await api.POST(await pedido("POST", { tema: null }));
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /267/);
});

test("pantalla — elegir un tema llama a elegirTema", async () => {
  const elegidos = [];
  render(
    <AuthContext.Provider value={{ temaPersonal: null, elegirTema: async (t) => { elegidos.push(t); return null; } }}>
      <MisColores />
    </AuthContext.Provider>
  );
  assert.equal(screen.getByRole("button", { name: /El de la empresa/ }).getAttribute("aria-pressed"), "true");
  fireEvent.click(screen.getByRole("button", { name: /Oscuro/ }));
  await waitFor(() => assert.deepEqual(elegidos, ["oscuro"]));
});

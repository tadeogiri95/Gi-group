// tests/induccion.test.jsx — H1 del manual de gerencia (20/12): inducción por
// puesto (migración 247, /api/induccion, Equipo → Inducción).
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { pasosDe, plantillaPropuesta, avance, esNuevo, ID_PLANTILLAS } from "../app/lib/induccion.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/induccion/route.js");
const { default: InduccionScreen } = await import("../app/components/InduccionScreen.jsx");
const { setToken } = await import("../app/lib/supabase.js");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "33333333-3333-3333-3333-333333333333";

test("plantillas — comunes + las del puesto + el manual; se propone según la ficha", () => {
  assert.deepEqual(ID_PLANTILLAS, ["operario", "chofer", "instalador", "diseno", "mantenimiento", "caja", "oficina"]);
  const op = pasosDe("operario").map((p) => p.id);
  assert.deepEqual([op[0], op.at(-1)], ["entrar", "manual"]);
  assert.ok(op.includes("retirar"));
  assert.equal(plantillaPropuesta({ rol: "operativo", es_instalador: true }), "instalador");
  assert.equal(plantillaPropuesta({ rol: "operativo", es_mantenimiento: true }), "mantenimiento");
  assert.equal(plantillaPropuesta({ rol: "operativo" }), "operario");
  assert.equal(plantillaPropuesta({ rol: "administrativo" }), "oficina");
  const todos = Object.fromEntries(pasosDe("caja").map((p) => [p.id, { at: "x" }]));
  assert.deepEqual(avance({ pasos: todos }, "caja"), { hechos: 9, total: 9, completa: true, firmada: false });
  assert.equal(esNuevo({ created_at: "2026-11-01T10:00:00Z" }, "2026-12-20"), true);
  assert.equal(esNuevo({ created_at: "2026-09-01T10:00:00Z" }, "2026-12-20"), false);
});

async function req(rol, body = null) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request("http://localhost/api/induccion", body ? { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers: { Authorization: `Bearer ${token}` } });
}

function mockBase({ actual = null, falta = false } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empleados?id=eq.22222222"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ id: EMP, rol: "operativo" }] }) },
    { match: (u, o) => u.includes("/rest/v1/induccion_empleado") && (o.method || "GET") === "GET", respond: () => (falta ? { status: 404, body: { code: "42P01", message: 'relation "public.induccion_empleado" does not exist' } } : { status: 200, body: actual ? [actual] : [] }) },
    { match: (u, o) => u.includes("/rest/v1/induccion_empleado") && o.method === "POST", respond: (u, o) => { escritos.push({ u, body: JSON.parse(o.body) }); return { status: 201, body: "" }; } },
  ]);
  return escritos;
}

test("/api/induccion — tilda un paso con quién y cuándo; no firma con pasos sin hacer; operario no", async () => {
  let escritos = mockBase();
  let res = await api.POST(await req("administrativo", { empleado_id: EMP, paso: "fichar", hecho: true }));
  assert.equal(res.status, 200);
  assert.match(escritos[0].u, /on_conflict=empresa_id,empleado_id/);
  assert.equal(escritos[0].body.plantilla, "operario", "la propuesta según la ficha");
  assert.equal(escritos[0].body.pasos.fichar.por, "Tadeo");
  assert.equal(escritos[0].body.empresa_id, E);
  res = await api.POST(await req("gerencial", { empleado_id: EMP, firmar: true }));
  assert.equal(res.status, 409);
  const todos = Object.fromEntries(pasosDe("operario").map((p) => [p.id, { at: "2026-12-20" }]));
  escritos = mockBase({ actual: { plantilla: "operario", pasos: todos } });
  res = await api.POST(await req("gerencial", { empleado_id: EMP, firmar: true }));
  assert.equal(res.status, 200);
  assert.equal(escritos[0].body.firmada_por_nombre, "Tadeo");
  assert.ok(escritos[0].body.firmada_at);
  res = await api.POST(await req("gerencial", { empleado_id: EMP, paso: "no-existe", hecho: true }));
  assert.equal(res.status, 400);
  res = await api.POST(await req("operativo", { empleado_id: EMP, paso: "fichar", hecho: true }));
  assert.equal(res.status, 403);
  mockBase({ falta: true });
  res = await api.GET(await req("gerencial"));
  assert.match((await res.json()).error, /migración 247/);
});

test("pantalla — los nuevos con su checklist; tildar manda el paso; está en Equipo y en el chequeo de la base", async () => {
  const enviados = [];
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/api/data") && o.method === "POST", respond: () => ({ status: 200, body: { data: [
      { id: "e1", nombre: "Ana Nueva", rol: "operativo", created_at: new Date().toISOString() },
      { id: "e2", nombre: "Viejo", rol: "operativo", created_at: "2020-01-01T00:00:00Z" },
    ] } }) },
    { match: (u, o) => u.includes("/api/induccion") && (o.method || "GET") === "GET", respond: () => ({ status: 200, body: { ok: true, filas: [] } }) },
    { match: (u, o) => u.includes("/api/induccion") && o.method === "POST", respond: (u, o) => { const b = JSON.parse(o.body); enviados.push(b); return { status: 200, body: { ok: true, fila: { empleado_id: b.empleado_id, plantilla: "operario", pasos: { [b.paso]: { at: "2026-12-20", por: "Tadeo" } } } } }; } },
  ]);
  render(<ToastProvider><InduccionScreen /></ToastProvider>);
  fireEvent.click(await screen.findByText("Ana Nueva"));
  assert.equal(screen.queryByText("Viejo"), null, "solo los nuevos");
  fireEvent.click(screen.getByLabelText(/Fichar entrada y salida/));
  await waitFor(() => assert.deepEqual(enviados, [{ empleado_id: "e1", plantilla: "operario", paso: "fichar", hecho: true }]));
  await screen.findByText(/✓ 20\/12\/2026 · Tadeo/);
  fireEvent.click(screen.getByText("Todos"));
  assert.ok(screen.getByText("Viejo"));
  const equipo = readFileSync(new URL("../app/components/screens/EquipoScreen.jsx", import.meta.url), "utf8");
  assert.match(equipo, /\{ id: "induccion", label: "Inducción" \}/);
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /n: 247, archivo: "247_induccion\.sql"/);
});

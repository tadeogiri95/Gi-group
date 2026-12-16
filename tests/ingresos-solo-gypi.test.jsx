// tests/ingresos-solo-gypi.test.jsx — Plan de control de inventario (15/12),
// parte 7: los ingresos se cargan solo en Gypi (decisión del 16/12); Gypi
// muestra los que igual se cargaron a mano en la planilla.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { desdeSoloGypi, cargadosEnPlanilla, textoCargadosEnPlanilla } from "../app/lib/ingresosSoloGypi.js";
import { itemsParaDecidir } from "../app/lib/paraDecidirHoy.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/ingresos-planilla/route.js");
const { default: IngresosSoloGypi } = await import("../app/components/IngresosSoloGypi.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

// ─── Reglas ───

test("desde — solo una fecha válida activa el control", () => {
  assert.equal(desdeSoloGypi({ desde: "2026-12-16" }), "2026-12-16");
  assert.equal(desdeSoloGypi({ desde: null }), null);
  assert.equal(desdeSoloGypi(null), null);
});

test("cargados en la planilla — desde el día que rige, con cantidad; sin precios de referencia", () => {
  const l = cargadosEnPlanilla([
    { origen: "mrp", sku: "A", nombre: "Bisagra", cantidad: 20, fecha: "2026-12-15", created_at: "2026-12-17T12:00:00Z" },
    { origen: "mrp", sku: "B", cantidad: 0, created_at: "2026-12-17T12:00:00Z" }, // precio de referencia
    { origen: "mrp", sku: "C", cantidad: 5, created_at: "2026-12-16T02:00:00Z" }, // 15/12 a las 23 en Argentina
    { origen: "oc", sku: "D", cantidad: 5, created_at: "2026-12-17T12:00:00Z" },
  ], "2026-12-16");
  assert.deepEqual(l.map((c) => c.sku), ["A"]);
  assert.equal(l[0].visto, "2026-12-17");
  assert.equal(cargadosEnPlanilla([{ origen: "mrp", sku: "A", cantidad: 1, created_at: "2026-12-17T12:00:00Z" }], null).length, 0);
  assert.match(textoCargadosEnPlanilla(2, "2026-12-16"), /^2 ingresos se cargaron a mano en la planilla desde el 16\/12.*no los cargues de nuevo/);
  assert.match(textoCargadosEnPlanilla(0, "2026-12-16"), /todos los ingresos se cargaron en Gypi/);
});

test("para decidir hoy — avisa los ingresos cargados en la planilla", () => {
  const [i] = itemsParaDecidir({ ingresosPlanilla: 3 });
  assert.equal(i.id, "ingresos-planilla");
  assert.match(i.texto, /3 ingresos cargados a mano en la planilla/);
});

// ─── Ruta ───

function mockRuta({ cfg = null } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o.method === "POST" || o.method === "PATCH") { escritos.push({ method: o.method, body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        return { status: 200, body: cfg ? [{ clave: "ingresos_solo_gypi", valor: cfg }] : [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/precios_articulos"), respond: () => ({ status: 200, body: [{ origen: "mrp", sku: "A", nombre: "Bisagra", cantidad: 20, fecha: "2026-12-15", created_at: new Date().toISOString() }] }) },
  ]);
  return escritos;
}
const token = async (rol = "gerencial") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
const req = (t, body) => new Request("http://localhost/api/stock/ingresos-planilla", {
  method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
});

test("/api/stock/ingresos-planilla GET — sin activar, nada; activo, los cargados en la planilla", async () => {
  mockRuta();
  let d = await (await api.GET(req(await token()))).json();
  assert.deepEqual([d.activo, d.cargados.length], [false, 0]);
  mockRuta({ cfg: { desde: "2026-12-01" } });
  d = await (await api.GET(req(await token("administrativo")))).json();
  assert.equal(d.activo, true);
  assert.equal(d.cargados[0].nombre, "Bisagra");
  assert.equal((await api.GET(req(await token("operativo")))).status, 403);
});

test("/api/stock/ingresos-planilla POST — el Dueño lo activa desde hoy", async () => {
  const escritos = mockRuta();
  const res = await api.POST(req(await token(), { accion: "activar" }));
  assert.equal(res.status, 200);
  assert.equal(escritos[0].method, "POST");
  assert.match(escritos[0].body.valor.desde, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await api.POST(req(await token(), { accion: "otra" }))).status, 400);
});

// ─── Pantalla ───

test("pantalla — sin activar, el Dueño ve 'Empezar desde hoy'; activo, la lista y cargar en Gypi", async () => {
  global.fetch = async () => new Response(JSON.stringify({ ok: true, activo: false, desde: null, cargados: [] }), { status: 200 });
  render(<IngresosSoloGypi usuario={{ rol: "gerencial" }} onCargarIngreso={() => {}} />);
  assert.ok(await screen.findByText("Empezar desde hoy"));
  cleanup();
  global.fetch = async () => new Response(JSON.stringify({ ok: true, activo: true, desde: "2026-12-16", cargados: [{ sku: "A", nombre: "Bisagra", proveedor: "GRUPO EURO SA", cantidad: 20, fecha: "2026-12-17" }] }), { status: 200 });
  render(<IngresosSoloGypi usuario={{ rol: "administrativo" }} onCargarIngreso={() => {}} />);
  assert.match((await screen.findByRole("status")).textContent, /1 ingreso se cargó a mano en la planilla/);
  assert.ok(screen.getByText("Bisagra"));
  assert.ok(screen.getByText("📥 Cargar un ingreso"));
  assert.equal(screen.queryByText("Dejar de controlar"), null, "solo el Dueño lo apaga");
});

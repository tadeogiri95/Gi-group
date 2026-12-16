// tests/ot-sugerida.test.jsx — Plan de control de inventario (15/12), parte
// 5: al retirar material, Gypi sugiere las OT que más probablemente llevan el
// artículo (las que se están trabajando y a las que les falta retirarlo).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { sugerirOts, ultimaActividad, porQueSugerida, otraSugerida } from "../app/lib/otSugerida.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/ot-sugerida/route.js");
const { default: RetirarMaterial } = await import("../app/components/RetirarMaterial.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const SKU = "1.3.2.16.155";

// ─── Reglas ───

const NEC = [
  { ot: "100", sku: SKU, cantidad: 10 },
  { ot: "200", sku: SKU, cantidad: 4 },
  { ot: "300", sku: SKU, cantidad: 6 },
  { ot: "400", sku: SKU, cantidad: 8 },
  { ot: "500", sku: SKU, cantidad: 2, obra_terminada: true },
  { ot: "600", sku: SKU, cantidad: 9 },
];
const ACTIVAS = [
  { ot: "100", cliente: "Pérez", fecha_entrega: "2026-12-30" },
  { ot: "200", cliente: "Gómez", fecha_entrega: "2026-12-20" },
  { ot: "300", cliente: "Díaz", fecha_entrega: "2027-01-10" },
  { ot: "400", cliente: "Ruiz", fecha_entrega: "2026-12-18" },
  { ot: "500", cliente: "Terminada" },
];

test("sugerir — primero lo que se trabaja en planta, después la entrega más cercana; sin lo completo, terminado o inactivo", () => {
  const l = sugerirOts({
    sku: SKU, necesidades: NEC, activas: ACTIVAS, hoy: "2026-12-16",
    movimientos: [
      { ot: "200", sku: SKU, tipo: "consumo", cantidad: 4 }, // completa
      { ot: "100", sku: SKU, tipo: "consumo", cantidad: 5 },
      { ot: "100", sku: SKU, tipo: "devolucion", cantidad: 1 },
    ],
    actividad: new Map([["300", "2026-12-15T10:00:00Z"], ["100", "2026-12-10T10:00:00Z"], ["400", "2026-11-01T10:00:00Z"]]),
  });
  assert.deepEqual(l.map((s) => s.ot), ["300", "100", "400"]);
  assert.equal(l[1].falta, 6, "10 - (5 - 1)");
  assert.equal(l[0].en_planta, true);
  assert.equal(l[2].en_planta, false, "su último escaneo es viejo");
  assert.match(porQueSugerida(l[0], "PZ"), /le faltan 6 PZ · se está trabajando \(último escaneo 15\/12\)/);
  assert.match(porQueSugerida(l[2], "PZ"), /le faltan 8 PZ · entrega 18\/12/);
});

test("sugerir — el cambio a mano de la necesidad manda sobre la planilla", () => {
  const l = sugerirOts({ sku: SKU, necesidades: [{ ot: "100", sku: SKU, cantidad: 10 }], cambios: [{ id: 1, ot: "100", sku: SKU, cantidad: 0, created_at: "2026-12-01" }], activas: ACTIVAS, hoy: "2026-12-16" });
  assert.equal(l.length, 0);
});

test("última actividad — lo más nuevo entre escaneos y avances de etapa", () => {
  const m = ultimaActividad([{ ot: "1", created_at: "2026-12-10T00:00:00Z" }, { ot: "1", created_at: "2026-12-12T00:00:00Z" }], [{ ot: "1", updated_at: "2026-12-11T00:00:00Z" }, { ot: "2", updated_at: "2026-12-01T00:00:00Z" }]);
  assert.equal(m.get("1"), "2026-12-12T00:00:00Z");
  assert.equal(m.get("2"), "2026-12-01T00:00:00Z");
});

test("otra sugerida — avisa solo si la OT elegida no lo lleva", () => {
  const r = { sugeridas: [{ ot: "300" }, { ot: "100" }], ots_con_falta: ["300", "100", "400"] };
  assert.equal(otraSugerida("300", r), null);
  assert.equal(otraSugerida("400", r), null, "la lleva aunque no esté entre las 3");
  assert.equal(otraSugerida("999", r).ot, "300");
  assert.equal(otraSugerida("", r), null);
  assert.equal(otraSugerida("999", null), null);
});

// ─── Ruta ───

function mockRuta() {
  const pedidos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/necesidades_stock"), respond: (u) => { pedidos.push(u); return { status: 200, body: NEC }; } },
    { match: (u) => u.includes("/rest/v1/necesidades_cambios"), respond: () => ({ status: 404, body: { message: "relation necesidades_cambios does not exist" } }) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: (u) => { pedidos.push(u); return { status: 200, body: [{ ot: "200", sku: SKU, tipo: "consumo", cantidad: 4 }] }; } },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: (u) => { pedidos.push(u); return { status: 200, body: ACTIVAS.filter((a) => a.ot !== "500") }; } },
    { match: (u) => u.includes("/rest/v1/pasos_pieza"), respond: () => ({ status: 200, body: [{ ot: "300", created_at: new Date().toISOString() }] }) },
    { match: (u) => u.includes("/rest/v1/avance_etapas"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return pedidos;
}
const token = async (rol = "operativo") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const req = (t, qs) => new Request(`http://localhost/api/stock/ot-sugerida?${qs}`, { headers: { Authorization: `Bearer ${t}` } });

test("/api/stock/ot-sugerida — el operario recibe hasta 3 sugeridas y todas las que lo llevan; sin la 213 igual", async () => {
  const pedidos = mockRuta();
  const res = await api.GET(req(await token(), `sku=${SKU}`));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.sugeridas.map((s) => s.ot), ["300", "400", "100"]);
  assert.deepEqual(d.ots_con_falta.sort(), ["100", "300", "400", "600"].filter((o) => o !== "600").sort(), "la 600 no está activa");
  for (const u of pedidos) assert.ok(u.includes(`empresa_id=eq.${E}`), u);
  assert.equal((await api.GET(req(await token(), ""))).status, 400);
});

// ─── Pantalla del operario ───

const BISAGRA = { sku: SKU, nombre: "BISAGRA POMELA 80X62", unidad: "PZ", division: "MUEBLES", activo: true, stock: 40, disponible: 40 };
function mockPantalla() {
  const enviados = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (u.includes("/api/stock/ot-sugerida")) {
      return new Response(JSON.stringify({ ok: true, sugeridas: [{ ot: "300", cliente: "Díaz", falta: 6, en_planta: true, ultima_actividad: "2026-12-15T10:00:00Z" }], ots_con_falta: ["300", "100"] }), { status: 200 });
    }
    if (u.includes("/api/stock/revisar")) return new Response(JSON.stringify({ ok: true, revision: [{ sku: SKU, hay: 40, unidad: "PZ" }] }), { status: 200 });
    if (u.includes("/api/stock/movimientos")) {
      const { op_id: _op, ...sinOp } = body;
      enviados.push(sinOp);
      return new Response(JSON.stringify({ ok: true, movimiento: { id: 9, ...body, nombre: BISAGRA.nombre, unidad: "PZ" } }), { status: 200 });
    }
    if (body?.path?.startsWith("articulos_stock")) return new Response(JSON.stringify({ data: [BISAGRA] }), { status: 200 });
    if (body?.path?.startsWith("proyectos")) return new Response(JSON.stringify({ data: [{ id: 1, ot: "300", cliente: "Díaz" }, { id: 2, ot: "999", cliente: "Otro" }] }), { status: 200 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  return enviados;
}
const OPERARIO = { id: EMP, rol: "operativo", empresa_id: E };

test("retirar — la OT sugerida está arriba y se elige de un toque", async () => {
  const enviados = mockPantalla();
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={SKU} onClose={() => {}} />);
  const boton = await screen.findByLabelText("Elegir la OT 300");
  assert.match(boton.textContent, /le faltan 6 PZ · se está trabajando/);
  fireEvent.click(boton);
  fireEvent.change(await screen.findByLabelText("Cantidad (PZ)"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].ot, "300");
});

test("retirar — si la OT elegida no lo lleva, propone cambiarla", async () => {
  const enviados = mockPantalla();
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={SKU} otInicial="999" onClose={() => {}} />);
  const aviso = await screen.findByText(/La OT 999 no lleva este artículo/);
  assert.match(aviso.textContent, /OT 300/);
  fireEvent.click(screen.getByText("Cambiar a la OT 300"));
  fireEvent.change(await screen.findByLabelText("Cantidad (PZ)"), { target: { value: "1" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].ot, "300");
});

test("retirar — en 'Sin OT' pregunta si no es para la sugerida", async () => {
  mockPantalla();
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={SKU} onClose={() => {}} />);
  await screen.findByLabelText("Elegir la OT 300");
  fireEvent.click(screen.getByText("Sin OT (mantenimiento, uso general…)"));
  assert.ok(await screen.findByText("¿No será para una de estas OT?"));
  assert.ok(screen.getByLabelText("Elegir la OT 300"));
});

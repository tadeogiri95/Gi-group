// tests/salud-inventario.test.jsx — Plan de control de inventario (15/12),
// parte 6: 🩺 salud del inventario semana a semana (negativos, % con OT,
// exactitud, conteos y quiénes cargan) y los recordatorios del hábito.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { semaforo, lunesDe, semanasHasta, fechaAr, saludPorSemana, saludHoy, consejos } from "../app/lib/saludInventario.js";
import { itemsParaDecidir } from "../app/lib/paraDecidirHoy.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/salud/route.js");
const { default: SaludInventario, semanaDeReferencia } = await import("../app/components/SaludInventario.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

// ─── Reglas ───

test("semáforo — más es mejor o menos es mejor; sin dato, nada", () => {
  assert.equal(semaforo("con_ot", 95), "verde");
  assert.equal(semaforo("con_ot", 70), "ambar");
  assert.equal(semaforo("con_ot", 27), "rojo");
  assert.equal(semaforo("negativos", 0), "verde");
  assert.equal(semaforo("negativos", 12), "ambar");
  assert.equal(semaforo("negativos", 60), "rojo");
  assert.equal(semaforo("exactitud", null), null);
});

test("semanas — de lunes a domingo, la última corta en hoy", () => {
  assert.equal(lunesDe("2026-12-16"), "2026-12-14"); // miércoles → lunes
  assert.equal(lunesDe("2026-12-20"), "2026-12-14"); // domingo → lunes anterior
  const s = semanasHasta("2026-12-16", 3);
  assert.deepEqual(s, [
    { desde: "2026-11-30", hasta: "2026-12-06" },
    { desde: "2026-12-07", hasta: "2026-12-13" },
    { desde: "2026-12-14", hasta: "2026-12-16" },
  ]);
  assert.equal(fechaAr("2026-12-15T01:00:00Z"), "2026-12-14", "la 1 UTC todavía es el día anterior en Argentina");
});

test("por semana — negativos de la última foto, % con OT, exactitud y personas", () => {
  const [w] = saludPorSemana({
    semanas: [{ desde: "2026-12-07", hasta: "2026-12-13" }],
    negativosFotos: [{ fecha: "2026-12-10", sku: "A" }, { fecha: "2026-12-12", sku: "A" }, { fecha: "2026-12-12", sku: "B" }, { fecha: "2026-12-14", sku: "Z" }],
    movimientos: [
      { tipo: "consumo", ot: "1", empleado_nombre: "Fabian", created_at: "2026-12-08T12:00:00Z" },
      { tipo: "consumo", ot: null, empleado_nombre: "Fabian", created_at: "2026-12-09T12:00:00Z" },
      { tipo: "consumo", ot: "", empleado_nombre: "Tadeo", created_at: "2026-12-09T12:00:00Z" },
      { tipo: "consumo", ot: "2", empleado_nombre: "Tadeo", created_at: "2026-12-10T12:00:00Z" },
      { tipo: "ingreso", empleado_nombre: "Ana", created_at: "2026-12-11T12:00:00Z" },
      { tipo: "consumo", ot: "9", empleado_nombre: "X", created_at: "2026-12-14T12:00:00Z" },
    ],
    conteos: [{ fecha: "2026-12-11", diferencia: 0 }, { fecha: "2026-12-11", diferencia: -2 }, { fecha: "2026-12-12", diferencia: 0 }, { fecha: "2026-12-12", diferencia: 0 }],
  });
  assert.equal(w.negativos, 2, "la foto del 12, no la del 10 ni la del 14");
  assert.equal(w.consumos, 4);
  assert.equal(w.con_ot, 50);
  assert.equal(w.conteos, 4);
  assert.equal(w.exactitud, 75);
  assert.equal(w.personas, 3);
});

test("hoy — días sin cargar y sin contar, quiénes cargan, consumos sin OT y consejos", () => {
  const h = saludHoy({
    hoy: "2026-12-16",
    movimientos: [
      { tipo: "consumo", ot: null, empleado_nombre: "Fabian", created_at: "2026-12-12T12:00:00Z" },
      { tipo: "consumo", ot: "1", empleado_nombre: "Fabian", created_at: "2026-12-11T12:00:00Z" },
      { tipo: "consumo", ot: null, empleado_nombre: "Tadeo", created_at: "2026-12-01T12:00:00Z" },
    ],
    conteos: [],
  });
  assert.equal(h.dias_sin_cargar, 4);
  assert.equal(h.dias_sin_contar, null);
  assert.equal(h.sin_ot_7d, 1);
  assert.deepEqual(h.quienes, [{ nombre: "Fabian", movimientos: 2 }, { nombre: "Tadeo", movimientos: 1 }]);
  const c = consejos({ con_ot: 27, negativos: 60, personas: 1 }, h);
  assert.equal(c.length, 3);
  assert.match(c[0], /no se contó stock/);
  assert.match(c[1], /27% de los consumos tienen OT/);
  assert.match(c[2], /60 artículos en negativo/);
});

test("para decidir hoy — recordar contar y los consumos sin OT", () => {
  const items = itemsParaDecidir({ sinContar: 1, sinOt: 5 });
  assert.deepEqual(items.map((i) => i.id), ["sin-contar", "sin-ot"]);
  assert.match(items[1].texto, /5 consumos sin OT/);
  assert.ok(items.every((i) => i.ir === "inventario:stock-a-revisar"));
  assert.deepEqual(itemsParaDecidir({ sinContar: null, sinOt: 0 }), []);
});

// ─── Ruta ───

function mockRuta() {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/stock_fotos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: () => ({ status: 200, body: [{ tipo: "consumo", ot: null, empleado_nombre: "Fabian", created_at: new Date().toISOString() }] }) },
    { match: (u) => u.includes("/rest/v1/conteos_stock"), respond: () => ({ status: 404, body: { message: "relation conteos_stock does not exist" } }) },
  ]);
}
const token = async (rol = "gerencial") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
const req = (t) => new Request("http://localhost/api/stock/salud", { headers: { Authorization: `Bearer ${t}` } });

test("/api/stock/salud — 8 semanas y lo de hoy; sin la 243 igual; el operario no lo ve", async () => {
  mockRuta();
  const res = await api.GET(req(await token()));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.semanas.length, 8);
  assert.equal(d.semanas[7].consumos, 1);
  assert.equal(d.semanas[7].con_ot, 0);
  assert.equal(d.actual.sin_ot_7d, 1);
  assert.ok(d.consejos.some((c) => /no se contó stock/.test(c)));
  assert.equal((await api.GET(req(await token("operativo")))).status, 403);
});

// ─── Pantalla ───

const SEMANAS = [
  { desde: "2026-12-07", hasta: "2026-12-13", negativos: 60, movimientos: 40, consumos: 30, con_ot: 27, conteos: 0, exactitud: null, personas: 2 },
  { desde: "2026-12-14", hasta: "2026-12-16", negativos: null, movimientos: 0, consumos: 0, con_ot: null, conteos: 0, exactitud: null, personas: 0 },
];

test("pantalla — muestra la última semana con datos, semáforos, consejos y quiénes cargan", async () => {
  assert.equal(semanaDeReferencia(SEMANAS).desde, "2026-12-07");
  global.fetch = async () => new Response(JSON.stringify({ ok: true, hoy: "2026-12-16", semanas: SEMANAS, actual: { dias_sin_contar: null, quienes: [{ nombre: "Torres Fabian", movimientos: 30 }] }, consejos: ["🔢 Esta semana no se contó stock."] }), { status: 200 });
  render(<SaludInventario />);
  await screen.findByText("🩺 Salud del inventario");
  const tiles = screen.getByRole("list", { name: "Indicadores" });
  assert.match(tiles.textContent, /27%📋 Consumos con OT/);
  assert.match(tiles.textContent, /60🧯 En negativo/);
  assert.ok(screen.getByText(/Todavía no se contó stock/));
  assert.ok(screen.getByText("🔢 Esta semana no se contó stock."));
  fireEvent.click(screen.getByText("Semana a semana y quiénes cargan"));
  assert.ok(screen.getByText("Torres Fabian"));
});

// ─── P3 del manual (20/12): consumos sin OT por motivo y por persona ───
const { detalleSinOt, motivoDeNotas, META_SIN_OT } = await import("../app/lib/saludInventario.js");

test("P3 — el motivo sale de las notas; sin OT por motivo y por persona, de más a menos", () => {
  assert.equal(motivoDeNotas("Sin OT: Mantenimiento de máquinas · cuchillas"), "Mantenimiento de máquinas");
  assert.equal(motivoDeNotas("Sin OT: Placas por asignar"), "Placas por asignar");
  assert.equal(motivoDeNotas("algo"), "Sin motivo");
  assert.equal(motivoDeNotas(null), "Sin motivo");
  const d = detalleSinOt([
    { ot: "1", empleado_nombre: "Ana" },
    { ot: null, empleado_nombre: "Fabian", notas: "Sin OT: Uso general del taller" },
    { ot: "", empleado_nombre: "Fabian", notas: "Sin OT: Uso general del taller · lija" },
    { ot: null, empleado_nombre: "Tadeo", notas: "Sin OT: Muestra o prueba" },
  ]);
  assert.deepEqual([d.total, d.pct], [3, 75]);
  assert.deepEqual(d.por_motivo, [{ nombre: "Uso general del taller", n: 2 }, { nombre: "Muestra o prueba", n: 1 }]);
  assert.deepEqual(d.por_persona, [{ nombre: "Fabian", n: 2 }, { nombre: "Tadeo", n: 1 }]);
  assert.deepEqual(detalleSinOt([]), { total: 0, pct: null, por_motivo: [], por_persona: [] });
  assert.equal(META_SIN_OT, 20);
  const [w] = saludPorSemana({ semanas: [{ desde: "2026-12-07", hasta: "2026-12-13" }], movimientos: [{ tipo: "consumo", ot: null, empleado_nombre: "Fabian", notas: "Sin OT: Otro", created_at: "2026-12-08T12:00:00Z" }] });
  assert.deepEqual(w.sin_ot.por_motivo, [{ nombre: "Otro", n: 1 }]);
});

test("P3 — pantalla: los sin OT de la semana con la meta del 20 %", async () => {
  const conSinOt = [{ ...SEMANAS[0], sin_ot: { total: 22, pct: 73, por_motivo: [{ nombre: "Uso general del taller", n: 15 }, { nombre: "Sin motivo", n: 7 }], por_persona: [{ nombre: "Torres Fabian", n: 20 }, { nombre: "Ana", n: 2 }] } }, SEMANAS[1]];
  global.fetch = async () => new Response(JSON.stringify({ ok: true, hoy: "2026-12-16", semanas: conSinOt, actual: {}, consejos: [] }), { status: 200 });
  render(<SaludInventario />);
  const resumen = await screen.findByText(/Consumos sin OT de la semana: 22 \(73%\)/);
  assert.match(resumen.textContent, /meta: 20% o menos/);
  fireEvent.click(resumen);
  assert.match(screen.getByRole("list", { name: "Por motivo" }).textContent, /Uso general del taller15/);
  assert.match(screen.getByRole("list", { name: "Por persona" }).textContent, /Torres Fabian20/);
});

// tests/uso-equipo.test.jsx — U1 (auditoría 22/12): 📱 Uso de Gypi, quién
// carga y quién no. Solo gerencia, sin migración.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { armarUso, avisosCelular, desdeDe, PASOS_CELULAR, pidioLaPersona, porArea, textoUltimo } from "../app/lib/usoEquipo.js";
import { hoyArg } from "../app/lib/dates.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/reportes/uso-equipo/route.js");
const { default: UsoEquipo } = await import("../app/components/UsoEquipo.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const HOY = "2026-12-22";
const GENTE = [
  { id: "a", legajo: 1, nombre: "Ana Pérez", area: "Producción" },
  { id: "b", legajo: 2, nombre: "Beto Ruiz", area: "Producción" },
  { id: "c", legajo: 3, nombre: "Caro Díaz", area: "Logística" },
  { id: "d", legajo: 4, nombre: "Dani Sosa", area: null, estado_activacion: "pendiente_activacion" },
];
const de = (periodo, id) => periodo.personas.find((p) => p.id === id);

// ─── Reglas ───

test("estados — carga, mira o nada, en 7 y en 30 días", () => {
  const p = armarUso({
    hoy: HOY,
    empleados: GENTE,
    entradas: [{ empleado_id: "b", at: "2026-12-20T12:00:00Z" }, { empleado_id: "c", at: "2026-10-01T12:00:00Z" }],
    eventos: [
      { tipo: "piezas", empleado_id: "a", at: "2026-12-22T12:00:00Z" },
      { tipo: "piezas", empleado_id: "a", at: "2026-12-21T12:00:00Z" },
      { tipo: "stock", empleado_id: "a", at: "2026-12-21T13:00:00Z" },
      { tipo: "stock", empleado_id: "b", at: "2026-12-01T12:00:00Z" },
      { tipo: "stock", empleado_id: "de-baja", at: "2026-12-21T12:00:00Z" },
    ],
  });
  assert.deepEqual(p[7].personas.map((x) => x.estado), ["carga", "mira", "nada", "nada"]);
  assert.deepEqual(p[30].personas.map((x) => x.estado), ["carga", "carga", "nada", "nada"]);
  assert.deepEqual(de(p[7], "a").hizo, [{ tipo: "piezas", n: 2 }, { tipo: "stock", n: 1 }]);
  assert.equal(de(p[7], "a").dias, 2);
  assert.equal(de(p[7], "c").ultimo, "2026-10-01T12:00:00Z", "el último uso se muestra aunque sea viejo");
  assert.equal(de(p[7], "d").sin_activar, true);
  assert.equal(de(p[7], "d").area, "Sin área");
  assert.deepEqual(p[30].usos.slice(0, 2), [{ tipo: "stock", n: 2, personas: 2 }, { tipo: "piezas", n: 2, personas: 1 }], "quien está de baja no suma");
});

test("borde del período — hoy y los 6 anteriores, en hora argentina", () => {
  assert.equal(desdeDe(HOY, 7), "2026-12-16");
  const p = armarUso({ hoy: HOY, empleados: GENTE, eventos: [
    { tipo: "stock", empleado_id: "a", at: "2026-12-16T03:00:00Z" }, // 00:00 del 16 en Argentina
    { tipo: "stock", empleado_id: "b", at: "2026-12-16T02:59:00Z" }, // 23:59 del 15
  ] });
  assert.equal(de(p[7], "a").estado, "carga");
  assert.equal(de(p[7], "b").estado, "nada");
});

test("de quién es — por nombre o legajo; si dos se llaman igual, de nadie", () => {
  const gente = [...GENTE, { id: "x", legajo: 8, nombre: "Juan Gil" }, { id: "y", legajo: 9, nombre: "juan  gil" }];
  const at = "2026-12-22T12:00:00Z";
  const p = armarUso({ hoy: HOY, empleados: gente, eventos: [
    { tipo: "caja", nombre: "ANA PÉREZ ", at },
    { tipo: "finanzas", nombre: "Gypi (Plan de trabajo)", at },
    { tipo: "caja", nombre: "Juan Gil", at },
    { tipo: "asistente", legajo: "2", at },
  ] })[7];
  assert.deepEqual(p.personas.filter((x) => x.estado === "carga").map((x) => x.id), ["a", "b"]);
});

test("vacaciones — se avisa quién está hoy; las que carga gerencia no cuentan como uso", () => {
  const p = armarUso({ hoy: HOY, empleados: GENTE, vacaciones: [
    { empleado_id: "a", fecha: "2026-12-20", fecha_hasta: "2027-01-05" },
    { legajo: 2, fecha: "2026-12-22", fecha_hasta: null },
    { empleado_id: "c", fecha: "2026-12-23", fecha_hasta: "2026-12-30" },
  ] })[7];
  assert.deepEqual(p.personas.filter((x) => x.vacaciones).map((x) => x.id), ["a", "b"]);
  assert.equal(pidioLaPersona({ estado: "aprobado", resuelto_at: null }), false);
  assert.equal(pidioLaPersona({ estado: "aprobado", resuelto_at: "2026-12-01" }), true);
  assert.equal(pidioLaPersona({ estado: "pendiente", resuelto_at: null }), true);
});

test("textos y áreas", () => {
  assert.equal(textoUltimo("2026-12-22T12:00:00Z", HOY), "hoy");
  assert.equal(textoUltimo("2026-12-22T02:00:00Z", HOY), "ayer");
  assert.equal(textoUltimo("2026-12-10T12:00:00Z", HOY), "hace 12 días");
  const { personas } = armarUso({ hoy: HOY, empleados: GENTE })[7];
  assert.deepEqual(porArea(personas, "nada").map((a) => [a.area, a.personas.length, a.total]), [["Producción", 2, 2], ["Logística", 1, 1], ["Sin área", 1, 1]]);
  assert.deepEqual(porArea(personas, "carga"), []);
});

// ─── Ruta ───

function mockApi(tablas = {}) {
  const pedidos = [];
  global.fetch = createFetchMock([
    { match: (u) => /\/rest\/v1\//.test(u) && /select=.*(at|area|fecha_hasta|rotado_en)/.test(decodeURIComponent(u)), respond: (u) => {
      const tabla = /\/rest\/v1\/([a-z_]+)/.exec(u)[1];
      const url = decodeURIComponent(u);
      pedidos.push(url);
      const r = tablas[tabla];
      if (r === "falla") return { status: 400, body: { message: "no existe" } };
      return { status: 200, body: (typeof r === "function" ? r(url) : r) || [] };
    } },
    ...authPassHandlers(),
  ]);
  return pedidos;
}
async function pedir(rol = "gerencial") {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol });
  return api.GET(new Request("http://localhost/api/reportes/uso-equipo", { headers: { Authorization: `Bearer ${token}` } }));
}

test("ruta — solo gerencia", async () => {
  mockApi();
  assert.equal((await pedir("administrativo")).status, 403);
  assert.equal((await pedir("operativo")).status, 403);
});

test("ruta — junta los módulos, saltea el kiosco y avisa lo que no pudo leer", async () => {
  const at = `${hoyArg()}T15:00:00Z`;
  const pedidos = mockApi({
    empleados: GENTE,
    sesiones: [
      { empleado_id: "b", created_at: at, rotado_en: null, device_info: "10.0.0.1 | Chrome" },
      { empleado_id: "c", created_at: at, rotado_en: at, device_info: "kiosco: Planta | 10.0.0.1" },
    ],
    pasos_pieza: [{ quien: "a", at }],
    fin_operaciones: [{ nombre: "Ana Pérez", origen: "mi_caja", at }, { nombre: "Ana Pérez", origen: "banco", at }],
    solicitudes: (u) => (u.includes("tipo=eq.vacaciones") ? [] : [{ empleado_id: "d", legajo: 4, estado: "aprobado", resuelto_at: null, at }]),
    conteos_stock: "falla",
  });
  const r = await pedir();
  assert.equal(r.status, 200);
  const d = await r.json();
  const p = d.periodos[7];
  assert.deepEqual(p.personas.map((x) => x.estado), ["carga", "mira", "nada", "nada"]);
  assert.deepEqual(de(p, "a").hizo.map((h) => h.tipo).sort(), ["caja", "finanzas", "piezas"]);
  assert.deepEqual(d.sin_dato, ["conteo"]);
  assert.ok(pedidos.length > 15);
  assert.ok(pedidos.every((u) => u.includes(`empresa_id=eq.${E}`)), "todo filtrado por la empresa");
  assert.ok(!pedidos.some((u) => /token|jti|password|pin_hash/.test(u)), "no trae claves ni pases");
});

test("ruta — si no puede leer el personal, da error (no un tablero vacío)", async () => {
  mockApi({ empleados: "falla" });
  assert.equal((await pedir()).status, 500);
});

// ─── Pantalla ───

test("pantalla — abre en quienes no la usaron; tocar un número cambia la lista", async () => {
  const periodos = armarUso({
    hoy: HOY, empleados: GENTE,
    entradas: [{ empleado_id: "b", at: "2026-12-21T12:00:00Z" }],
    eventos: [{ tipo: "piezas", empleado_id: "a", at: "2026-12-22T12:00:00Z" }, { tipo: "stock", empleado_id: "c", at: "2026-12-05T12:00:00Z" }],
  });
  global.fetch = async () => new Response(JSON.stringify({ ok: true, hoy: HOY, periodos, sin_dato: ["conteo"] }), { status: 200 });
  render(<UsoEquipo />);
  const nada = await screen.findByRole("region", { name: "No la usaron" });
  assert.ok(within(nada).getByText("Caro Díaz"));
  assert.ok(within(nada).getByText(/Todavía no activó su cuenta/));
  assert.match(screen.getByRole("status").textContent, /No pude leer: Contar stock/);
  assert.doesNotMatch(screen.getByText(/Nadie lo usó/).textContent, /Contar stock/, "lo que no se pudo leer no figura como sin uso");

  fireEvent.click(screen.getByRole("button", { name: /Cargaron/ }));
  assert.ok(within(screen.getByRole("region", { name: "Cargaron" })).getByText(/Escanear piezas: 1 · 1 día con cargas/));
  fireEvent.click(screen.getByRole("button", { name: "Últimos 30 días" }));
  assert.ok(within(screen.getByRole("region", { name: "Cargaron" })).getByText("Caro Díaz"));
});

test("pantalla — si falla, lo dice y deja probar de nuevo", async () => {
  global.fetch = async () => new Response(JSON.stringify({ error: "Se cortó" }), { status: 500 });
  render(<UsoEquipo />);
  assert.match((await screen.findByRole("alert")).textContent, /Se cortó/);
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Probar de nuevo" })));
});

test("Equipo — la pestaña la ve solo gerencia", async () => {
  const { default: EquipoScreen } = await import("../app/components/screens/EquipoScreen.jsx");
  render(<EquipoScreen empresa={{}} usuario={{ rol: "administrativo", solo_su_division: true }} seccion="documentacion" />);
  assert.equal(screen.queryByRole("tab", { name: "Uso de Gypi" }), null);
});

// ─── 📲 Avisos en el celular (auditoría 24/12, U5) ───

test("avisos en el celular — quién no los tiene, por área, sin activar marcado", () => {
  const c = avisosCelular(GENTE, new Set(["2"]));
  assert.equal(c.total, 4);
  assert.equal(c.con, 1);
  assert.deepEqual(c.sin.map((p) => p.nombre), ["Caro Díaz", "Ana Pérez", "Dani Sosa"]);
  assert.equal(c.sin.find((p) => p.id === "d").sin_activar, true);
  assert.equal(c.sin.find((p) => p.id === "d").area, "Sin área");
  assert.equal(avisosCelular(GENTE, new Set(["1", "2", "3", "4"])).sin.length, 0);
  assert.match(PASOS_CELULAR, /Instalar Gypi/);
  assert.match(PASOS_CELULAR, /Activar/);
});

test("ruta — dice quién no tiene avisos; si no puede leer los celulares, el tablero sale igual", async () => {
  const tokens = (u) => /push_tokens/.test(u);
  const base = createFetchMock([
    { match: (u) => tokens(u), respond: () => ({ status: 200, body: [{ legajo: 1 }, { legajo: 1 }] }) },
  ]);
  mockApi({ empleados: GENTE });
  const resto = global.fetch;
  global.fetch = async (u, o) => (tokens(String(u)) ? base(u, o) : resto(u, o));
  let d = await (await pedir()).json();
  assert.equal(d.celulares.con, 1);
  assert.deepEqual(d.celulares.sin.map((p) => p.legajo).sort(), [2, 3, 4]);

  mockApi({ empleados: GENTE });
  const resto2 = global.fetch;
  global.fetch = async (u, o) => (tokens(String(u)) ? new Response(JSON.stringify({ message: "no" }), { status: 400 }) : resto2(u, o));
  const r = await pedir();
  assert.equal(r.status, 200);
  d = await r.json();
  assert.equal(d.celulares, null);
  assert.ok(d.periodos[7]);
});

test("pantalla — avisos en el celular: lista a quién le falta y la hoja lleva su código y los pasos", async () => {
  const periodos = armarUso({ hoy: HOY, empleados: GENTE });
  const celulares = avisosCelular(GENTE, new Set(["2"]));
  global.fetch = async () => new Response(JSON.stringify({ ok: true, hoy: HOY, periodos, sin_dato: [], celulares }), { status: 200 });
  const escrito = [];
  const abrir = window.open;
  window.open = () => ({ document: { write: (h) => escrito.push(h), close() {} }, focus() {}, print() {} });
  try {
    const { AuthContext } = await import("../app/context/AuthContext.jsx");
    render(<AuthContext.Provider value={{ empresa: { slug: "gi", nombre: "GI" } }}><UsoEquipo /></AuthContext.Provider>);
    const sec = await screen.findByRole("region", { name: "Avisos en el celular" });
    assert.match(sec.textContent, /1 de 4/);
    assert.match(sec.textContent, /Ana Pérez/);
    assert.match(sec.textContent, /Dani Sosa \(sin activar\)/);
    assert.doesNotMatch(sec.textContent, /Beto Ruiz/);
    fireEvent.click(within(sec).getByRole("button", { name: /Imprimir hojas para los 3/ }));
    await waitFor(() => assert.ok(escrito.length));
    assert.match(escrito.join(""), /Legajo 1</);
    assert.equal((escrito.join("").match(/class="tarjeta"/g) || []).length, 3, "una hoja por cada uno sin avisos");
    assert.match(escrito.join(""), /Instalar Gypi/);
  } finally { window.open = abrir; }
});

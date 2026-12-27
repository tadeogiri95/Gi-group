// tests/reparto-dia.test.jsx — Reparto del día (pedido de Tadeo, 27/12;
// migración 263): en la reunión de Buenos Días se decide quién va a cada
// obra y en qué vehículo. Cada vehículo es una cuadrilla; se le pasan
// personas y obras. Arranca con el plan de instalación o con lo de ayer.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  armarTablero, moverPersona, moverOts, elegirChofer, desdePlan, copiarDia, paraGuardar, mismoReparto, resumenReparto, obrasDe,
  nombreVehiculo, problemaReparto, textoReparto, SIN_VEHICULO,
} from "../app/lib/repartoDia.js";
import { repartoBody } from "../app/lib/schemas.ts";
import { autorizar } from "../app/lib/dataPolicy.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";
import { opcionesBoton } from "../app/lib/menuGestion.js";
import { modulosEfectivos } from "../app/lib/modulos.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/reparto/route.js");
const { default: RepartoDia } = await import("../app/components/RepartoDia.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const JUAN = "22222222-2222-4222-8222-222222222222";
const PEDRO = "33333333-3333-4333-8333-333333333333";
const LUIS = "44444444-4444-4444-8444-444444444444";
const KANGOO = { id: 7, patente: "ab123cd", marca: "Renault", modelo: "Kangoo", responsable_id: PEDRO, activo: true };
const MASTER = { id: 8, patente: "AC999ZZ", marca: "Renault", modelo: "Master", responsable_id: null, activo: true };
const VIEJA = { id: 9, patente: "AA000AA", activo: false };
const VEHICULOS = [KANGOO, MASTER, VIEJA];
const PROYECTOS = new Map([
  ["7801", { ot: "7801", obra: "Casa Maipú", cliente: "Pérez" }],
  ["7802", { ot: "7802", obra: "Casa Maipú", cliente: "Pérez" }],
  ["7900", { ot: "7900", obra: "Torre Norte", cliente: "Gómez" }],
]);

test("armarTablero — una tarjeta por vehículo activo y una sin vehículo; el dado de baja solo si ya estaba guardado", () => {
  const t = armarTablero({ vehiculos: VEHICULOS });
  assert.deepEqual(t.map((c) => c.clave), ["v7", "v8", SIN_VEHICULO]);
  const g = armarTablero({ vehiculos: VEHICULOS, guardadas: [{ vehiculo_id: 9, personas: [JUAN], ots: ["7900"], chofer_id: JUAN }] });
  assert.deepEqual(g.map((c) => c.clave), ["v9", "v7", "v8", SIN_VEHICULO]);
  assert.deepEqual(g[0].personas, [JUAN]);
  assert.equal(nombreVehiculo(KANGOO), "Renault Kangoo · AB123CD");
  assert.equal(nombreVehiculo({ patente: "aa000aa" }), "AA000AA");
});

test("mover — una persona y una obra van a un solo vehículo; al sacar al que maneja, queda sin chofer", () => {
  let t = armarTablero({ vehiculos: VEHICULOS });
  t = moverPersona(t, PEDRO, "v7", VEHICULOS);
  assert.equal(t[0].chofer_id, PEDRO, "el responsable de la Kangoo la maneja");
  t = moverPersona(t, JUAN, "v7", VEHICULOS);
  assert.equal(t[0].chofer_id, PEDRO);
  t = moverOts(t, ["7801", "7802"], "v7");
  t = moverPersona(t, PEDRO, "v8", VEHICULOS);
  assert.deepEqual(t[0].personas, [JUAN]);
  assert.equal(t[0].chofer_id, null);
  assert.deepEqual(t[1].personas, [PEDRO]);
  assert.equal(t[1].chofer_id, null, "la Master no tiene responsable: se elige quién maneja");
  t = elegirChofer(t, "v8", PEDRO);
  assert.equal(t[1].chofer_id, PEDRO);
  assert.equal(elegirChofer(t, "v8", JUAN)[1].chofer_id, null, "no maneja quien no va");
  t = moverOts(t, ["7801", "7802"], "v8");
  assert.deepEqual(t[0].ots, []);
  assert.deepEqual(t[1].ots, ["7801", "7802"]);
  t = moverPersona(t, JUAN, null);
  assert.ok(!t.some((c) => c.personas.includes(JUAN)), "sin asignar");
  t = moverPersona(t, LUIS, SIN_VEHICULO, VEHICULOS);
  assert.equal(t[2].chofer_id, null, "sin vehículo no hay chofer");
});

test("desdePlan — cada obra del plan con su gente, en el vehículo de su responsable o en el primero libre", () => {
  const items = [
    { obra: "obra:pérez|casa maipú", ots: ["7801", "7802"], fecha: "2026-12-28", medio: 0, empleado_id: JUAN },
    { obra: "obra:pérez|casa maipú", ots: ["7801", "7802"], fecha: "2026-12-28", medio: 0, empleado_id: PEDRO },
    { obra: "obra:gómez|torre norte", ots: ["7900"], fecha: "2026-12-28", medio: 0, empleado_id: LUIS },
    // La misma gente hace otra obra corta a la tarde: va en el mismo vehículo
    { obra: "ot:7950", ots: ["7950"], fecha: "2026-12-28", medio: 1, empleado_id: LUIS },
    { obra: "ot:8000", ots: ["8000"], fecha: "2026-12-29", medio: 0, empleado_id: JUAN },
  ];
  const t = desdePlan({ items, fecha: "2026-12-28", vehiculos: VEHICULOS });
  const kangoo = t.find((c) => c.clave === "v7");
  const master = t.find((c) => c.clave === "v8");
  assert.deepEqual(kangoo.ots, ["7801", "7802"], "Pedro es el responsable de la Kangoo");
  assert.deepEqual(kangoo.personas.sort(), [JUAN, PEDRO].sort());
  assert.equal(kangoo.chofer_id, PEDRO);
  assert.deepEqual(master.ots, ["7900", "7950"]);
  assert.deepEqual(master.personas, [LUIS]);
  assert.ok(!t.some((c) => c.ots.includes("8000")), "otro día no entra");
  // Más obras que vehículos: el resto va sin vehículo
  const muchas = desdePlan({ items: [1, 2, 3].map((n) => ({ obra: `ot:${n}`, ots: [String(n)], fecha: "2026-12-28", medio: 0, empleado_id: null })), fecha: "2026-12-28", vehiculos: VEHICULOS });
  assert.deepEqual(muchas.find((c) => c.clave === SIN_VEHICULO).ots, ["3"]);
});

test("copiarDia — lo de ayer sin las OT cerradas, sin la gente que ya no está y sin el vehículo dado de baja", () => {
  const ayer = [
    { vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801", "7700"], notas: "Pasa por el corralón" },
    { vehiculo_id: 9, chofer_id: LUIS, personas: [LUIS], ots: ["7900"] },
    { vehiculo_id: null, personas: ["55555555-5555-4555-8555-555555555555"], ots: [] },
  ];
  const t = copiarDia(ayer, { vehiculos: VEHICULOS, abiertas: new Set(["7801", "7900"]), activos: new Set([JUAN, PEDRO, LUIS]) });
  assert.deepEqual(t.map((c) => c.clave), ["v7", "v8", SIN_VEHICULO]);
  assert.deepEqual(t[0].ots, ["7801"], "la 7700 se cerró");
  assert.equal(t[0].notas, "Pasa por el corralón");
  assert.deepEqual(t[2].personas, [LUIS], "la vieja se dio de baja: Luis queda sin vehículo");
  assert.equal(t[2].chofer_id, null);
  assert.deepEqual(t[2].ots, ["7900"]);
});

test("paraGuardar, mismoReparto y resumen — solo las que llevan algo; qué quedó suelto", () => {
  let t = armarTablero({ vehiculos: VEHICULOS });
  t = moverPersona(t, PEDRO, "v7", VEHICULOS);
  t = moverOts(t, ["7801"], "v7");
  t = moverOts(t, ["7900"], "v8");
  t = moverPersona(t, LUIS, SIN_VEHICULO);
  const g = paraGuardar(t);
  assert.deepEqual(g.map((c) => [c.vehiculo_id, c.chofer_id, c.personas, c.ots, c.orden]), [[7, PEDRO, [PEDRO], ["7801"], 0], [8, null, [], ["7900"], 1], [null, null, [LUIS], [], 2]]);
  assert.equal(repartoBody.safeParse({ fecha: "2026-12-28", cuadrillas: g }).success, true);
  assert.equal(problemaReparto(g), null);
  assert.equal(mismoReparto(t, armarTablero({ vehiculos: VEHICULOS, guardadas: g })), true);
  assert.equal(mismoReparto(moverPersona(t, JUAN, "v8"), t), false);
  const r = resumenReparto(t, { instaladores: [{ id: JUAN }, { id: PEDRO }, { id: LUIS }], obrasDelDia: obrasDe(["7801", "7802", "7900"], PROYECTOS) });
  assert.deepEqual([r.personas, r.vehiculos, r.ots], [2, 2, 2]);
  assert.deepEqual(r.sinAsignar.map((g) => g.id), [JUAN]);
  assert.deepEqual(r.obrasSueltas.map((o) => o.nombre), ["Casa Maipú"], "a la Casa Maipú le falta la 7802");
  assert.deepEqual(r.sinGente.map((c) => c.clave), ["v8"]);
  const gente = new Map([[PEDRO, { nombre: "Pedro Gómez" }], [LUIS, { nombre: "Luis Ruiz" }]]);
  assert.equal(textoReparto(t, { vehiculos: VEHICULOS, gente, proyectos: PROYECTOS }),
    "🚐 Renault Kangoo · AB123CD (maneja Pedro Gómez): Pedro Gómez → Casa Maipú (OT 7801)\n🚐 Renault Master · AC999ZZ: sin gente → Torre Norte (OT 7900)\n🚶 Sin vehículo: Luis Ruiz → sin obra");
});

test("problemaReparto y validación — una persona en dos lugares, un vehículo dos veces, el chofer que no va", () => {
  const c = (x) => ({ vehiculo_id: 7, chofer_id: null, personas: [], ots: [], orden: 0, ...x });
  assert.match(problemaReparto([c({ personas: [JUAN] }), c({ vehiculo_id: 8, personas: [JUAN] })]), /dos cuadrillas/);
  assert.match(problemaReparto([c({}), c({})]), /vehículo está dos veces/);
  assert.match(problemaReparto([c({ vehiculo_id: null }), c({ vehiculo_id: null })]), /más de una cuadrilla sin vehículo/);
  assert.match(problemaReparto([c({ chofer_id: JUAN, personas: [PEDRO] })]), /maneja/);
  assert.match(problemaReparto([c({ ots: ["1"] }), c({ vehiculo_id: 8, ots: ["1"] })]), /OT 1/);
  assert.equal(repartoBody.safeParse({ fecha: "28/12/2026", cuadrillas: [] }).success, false);
  assert.equal(repartoBody.safeParse({ fecha: "2026-12-28", cuadrillas: [c({ personas: ["x"] })] }).success, false);
  assert.equal(repartoBody.safeParse({ fecha: "2026-12-28", cuadrillas: [c({ extra: 1 })] }).success, false);
});

test("menú — en Logística, segunda pestaña, solo para la oficina (Tadeo, 27/12)", () => {
  const todos = modulosEfectivos({ plan: "planta_15" });
  assert.deepEqual(opcionesBoton("logistica", { modulos: todos }, { rol: "gerencial" }).map((o) => o.id).slice(0, 2), ["log-tablero", "log-reparto"]);
  assert.ok(!opcionesBoton("proyectos", { modulos: todos }, { rol: "gerencial" }).some((o) => o.id === "log-reparto"));
  assert.ok(!opcionesBoton("logistica", { modulos: todos }, { rol: "empleado" }).some((o) => o.id === "log-reparto"));
});

test("migración 263, lectura por /api/data y chequeo de la base", () => {
  const sql = readFileSync(new URL("../supabase/migrations/263_reparto_dia.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.reparto_cuadrillas/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /reparto_cuadrillas_vehiculo_dia on public\.reparto_cuadrillas \(empresa_id, fecha, vehiculo_id\) where vehiculo_id is not null/);
  assert.match(sql, /do \$mig\$/);
  assert.ok(MIGRACIONES.some((m) => m.n === 263 && m.tablas.reparto_cuadrillas));
  assert.equal(autorizar("reparto_cuadrillas", "GET", { rol: "operativo" }).ok, true, "cada instalador va a ver el suyo");
  assert.equal(autorizar("reparto_cuadrillas", "POST", { rol: "gerencial" }).ok, false, "se escribe por /api/reparto");
  const data = readFileSync(new URL("../app/api/data/route.js", import.meta.url), "utf8");
  assert.match(data, /TABLAS_SOLO_LECTURA = \[[^\]]*"reparto_cuadrillas"/);
});

// ─── /api/reparto ───

function mockRuta({ sin263 = false, vehiculos = [{ id: 7 }], empleados = [{ id: JUAN }, { id: PEDRO }] } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/vehiculos"), respond: () => ({ status: 200, body: vehiculos }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Tadeo Giri", apodo: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: empleados }) },
    {
      match: (u) => u.includes("/rest/v1/reparto_cuadrillas"),
      respond: (u, o) => {
        if (sin263) return { status: 404, body: { code: "PGRST205", message: "Could not find the table 'public.reparto_cuadrillas' in the schema cache" } };
        const body = o.body ? JSON.parse(o.body) : null;
        escrito.push({ metodo: o.method, url: u, body });
        return o.method === "DELETE" ? { status: 204 } : { status: 201, body: (body || []).map((b, i) => ({ id: i + 1, ...b })) };
      },
    },
  ]);
  return escrito;
}
const token = async (rol = "gerencial") => (await signAccessToken({ empleadoId: JUAN, empresaId: E, legajo: 7, rol })).token;
const req = (t, body) => new Request("http://localhost/api/reparto", {
  method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const cuadrilla = { vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801"], notas: " ", orden: 0 };

test("/api/reparto — reemplaza el día entero; gente y vehículos de la empresa; permisos y migración", async () => {
  let escrito = mockRuta();
  let res = await api.POST(req(await token(), { fecha: "2026-12-28", cuadrillas: [cuadrilla] }));
  assert.equal(res.status, 200);
  assert.equal(escrito[0].metodo, "DELETE");
  assert.match(escrito[0].url, /empresa_id=eq\.11111111-1111-1111-1111-111111111111&fecha=eq\.2026-12-28/);
  const fila = escrito[1].body[0];
  assert.deepEqual([fila.empresa_id, fila.fecha, fila.vehiculo_id, fila.chofer_id, fila.notas, fila.guardado_nombre], [E, "2026-12-28", 7, PEDRO, null, "Tadeo"]);

  // Vaciar el día: borra y no inserta nada
  escrito = mockRuta();
  res = await api.POST(req(await token(), { fecha: "2026-12-28", cuadrillas: [] }));
  assert.equal(res.status, 200);
  assert.deepEqual(escrito.map((x) => x.metodo), ["DELETE"]);

  mockRuta({ vehiculos: [] });
  res = await api.POST(req(await token(), { fecha: "2026-12-28", cuadrillas: [cuadrilla] }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Flota/);

  mockRuta({ empleados: [{ id: PEDRO }] });
  res = await api.POST(req(await token(), { fecha: "2026-12-28", cuadrillas: [cuadrilla] }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /equipo/);

  mockRuta();
  res = await api.POST(req(await token(), { fecha: "2026-12-28", cuadrillas: [cuadrilla, { ...cuadrilla, vehiculo_id: null, chofer_id: null, orden: 1 }] }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /dos cuadrillas/);

  mockRuta();
  res = await api.POST(req(await token("operativo"), { fecha: "2026-12-28", cuadrillas: [cuadrilla] }));
  assert.equal(res.status, 403);

  mockRuta({ sin263: true });
  res = await api.POST(req(await token(), { fecha: "2026-12-28", cuadrillas: [cuadrilla] }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 263/);
});

// ─── Pantalla ───

function mockPantalla({ guardadas = [], anteriores = [], plan = [], extra = {} } = {}) {
  const enviados = [];
  const D = {
    vehiculos: VEHICULOS,
    empleados: [
      { id: JUAN, nombre: "Juan Pérez", es_instalador: true },
      { id: PEDRO, nombre: "Pedro Gómez", es_instalador: true },
      { id: LUIS, nombre: "Luis Ruiz", es_instalador: false },
    ],
    proyectos: [...PROYECTOS.values()].map((p, i) => ({ id: i + 1, estado: "activo", ...p })),
    ...extra,
  };
  global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    const u = String(url);
    if (u.includes("/api/reparto")) {
      enviados.push(body);
      return new Response(JSON.stringify({ ok: true, cuadrillas: [] }), { status: 200 });
    }
    if (u.includes("/api/plan-instalacion")) return new Response(JSON.stringify({ ok: true, planes: [{ id: 1, items: plan }] }), { status: 200 });
    const path = String(body?.path || u);
    const tabla = path.split("?")[0];
    if (tabla === "reparto_cuadrillas") {
      if (/fecha=lt\./.test(path)) return new Response(JSON.stringify({ data: anteriores.length ? [{ fecha: anteriores[0].fecha }] : [] }), { status: 200 });
      const f = path.match(/fecha=eq\.([\d-]+)/)?.[1];
      return new Response(JSON.stringify({ data: [...guardadas, ...anteriores].filter((g) => g.fecha === f) }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: D[tabla] || [] }), { status: 200 });
  };
  return enviados;
}

const hoy = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

test("pantalla — arranca con el plan del día; tocar y 'Pasar acá' mueve gente y obras; guarda el día", async () => {
  const enviados = mockPantalla({ plan: [
    { obra: "obra:pérez|casa maipú", ots: ["7801", "7802"], fecha: hoy(), medio: 0, empleado_id: PEDRO },
    { obra: "obra:gómez|torre norte", ots: ["7900"], fecha: hoy(), medio: 0, empleado_id: null },
  ] });
  render(<RepartoDia empresaId={E} usuario={{ rol: "gerencial" }} />);
  await screen.findByText(/Cargado del plan de instalación confirmado/);
  const kangoo = screen.getByRole("region", { name: "Renault Kangoo · AB123CD" });
  assert.match(kangoo.textContent, /Pedro Gómez/);
  assert.match(kangoo.textContent, /Casa Maipú/);
  assert.equal(within(kangoo).getByLabelText(/Quién maneja/).value, PEDRO);
  const libres = screen.getByRole("region", { name: "Sin asignar" });
  assert.match(libres.textContent, /Juan Pérez/);
  assert.equal(within(libres).queryByRole("button", { name: /Luis Ruiz/ }), null, "Luis no es instalador");

  // Juan va a la Master, con la Torre Norte (que el plan ya puso ahí)
  fireEvent.click(within(libres).getByRole("button", { name: /Juan Pérez: tocá/ }));
  const master = screen.getByRole("region", { name: "Renault Master · AC999ZZ" });
  fireEvent.click(within(master).getByRole("button", { name: /Pasar acá Juan Pérez/ }));
  assert.match(master.textContent, /Juan Pérez/);
  assert.match(master.textContent, /Torre Norte/);
  fireEvent.change(within(master).getByLabelText(/Quién maneja/), { target: { value: JUAN } });

  // Luis se suma desde el equipo y va sin vehículo
  fireEvent.change(screen.getByLabelText("Sumar a otra persona del equipo"), { target: { value: LUIS } });
  fireEvent.click(within(screen.getByRole("region", { name: "Sin asignar" })).getByRole("button", { name: /Luis Ruiz: tocá/ }));
  fireEvent.click(within(screen.getByRole("region", { name: "Sin vehículo" })).getByRole("button", { name: /Pasar acá Luis Ruiz/ }));

  fireEvent.click(screen.getByRole("button", { name: /Guardar el reparto/ }));
  await waitFor(() => assert.equal(enviados.length, 1));
  const b = enviados[0];
  assert.equal(b.fecha, hoy());
  assert.deepEqual(b.cuadrillas.map((c) => [c.vehiculo_id, c.chofer_id, c.personas, c.ots]), [
    [7, PEDRO, [PEDRO], ["7801", "7802"]],
    [8, JUAN, [JUAN], ["7900"]],
    [null, null, [LUIS], []],
  ]);
});

test("pantalla — copia lo del último día guardado; arrastrar a 'Sin asignar' saca; el operario solo mira", async () => {
  mockPantalla({ anteriores: [{ id: 1, fecha: "2026-12-20", vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801"] }] });
  render(<RepartoDia empresaId={E} usuario={{ rol: "gerencial" }} />);
  await screen.findByRole("region", { name: "Renault Kangoo · AB123CD" }); // que el tablero ya esté armado antes de copiar
  fireEvent.click(screen.getByRole("button", { name: "↩ Copiar del 20/12" }));
  const kangoo = screen.getByRole("region", { name: "Renault Kangoo · AB123CD" });
  assert.match(kangoo.textContent, /Juan Pérez/);
  assert.ok(screen.getByText("Hay cambios sin guardar."));
  // Arrastrar a Juan de vuelta arriba
  const datos = {};
  const dt = { setData: (k, v) => { datos[k] = v; }, getData: (k) => datos[k] || "", effectAllowed: "", dropEffect: "" };
  fireEvent.dragStart(within(kangoo).getByRole("button", { name: /Juan Pérez/ }), { dataTransfer: dt });
  fireEvent.drop(screen.getByRole("region", { name: "Sin asignar" }), { dataTransfer: dt });
  assert.doesNotMatch(kangoo.textContent, /Juan Pérez/);
  assert.match(screen.getByRole("region", { name: "Sin asignar" }).textContent, /Juan Pérez/);
  cleanup();

  mockPantalla({ guardadas: [{ id: 2, fecha: hoy(), vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO], ots: ["7900"], guardado_nombre: "Tadeo", created_at: new Date().toISOString() }] });
  render(<RepartoDia empresaId={E} usuario={{ rol: "operativo" }} />);
  const k = await screen.findByRole("region", { name: "Renault Kangoo · AB123CD" });
  assert.match(k.textContent, /Maneja Pedro Gómez/);
  assert.match(screen.getByText(/guardado por Tadeo/).textContent, /guardado por Tadeo/);
  assert.equal(screen.queryByRole("button", { name: /Guardar el reparto/ }), null);
  assert.equal(within(k).queryByRole("button"), null, "no se mueve nada");
});

// ─── Parte 2: el Inicio de cada uno, la Minuta y la ficha del vehículo ───

const { armarPrecarga } = await import("../app/lib/minutasPrecarga.js");
const { repartoPorOt, miReparto, usosDelVehiculo } = await import("../app/lib/repartoDia.js");
const { default: MiRepartoHoy, textoVehiculo } = await import("../app/components/MiRepartoHoy.jsx");
const { default: UsosVehiculo } = await import("../app/components/UsosVehiculo.jsx");
const GENTE = new Map([[JUAN, { nombre: "Juan Pérez" }], [PEDRO, { nombre: "Pedro Gómez" }], [LUIS, { nombre: "Luis Ruiz" }]]);
const DIA = [
  { fecha: "2026-12-28", vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801", "7802"], notas: "Pasa por el corralón" },
  { fecha: "2026-12-28", vehiculo_id: null, chofer_id: null, personas: [LUIS], ots: ["7900"] },
];

test("miReparto — en qué va, quién maneja, con quién y a qué obra; si no está en ninguna, nada", () => {
  const juan = miReparto(DIA, JUAN, { gente: GENTE, vehiculos: VEHICULOS, proyectos: PROYECTOS });
  assert.deepEqual([juan.vehiculo, juan.maneja, juan.yoManejo, juan.con, juan.notas], ["Renault Kangoo · AB123CD", "Pedro Gómez", false, ["Pedro Gómez"], "Pasa por el corralón"]);
  assert.deepEqual(juan.obras.map((o) => [o.nombre, o.ots]), [["Casa Maipú", ["7801", "7802"]]]);
  assert.equal(textoVehiculo(juan), "Hoy vas en Renault Kangoo · AB123CD, maneja Pedro Gómez");
  const pedro = miReparto(DIA, PEDRO, { gente: GENTE, vehiculos: VEHICULOS, proyectos: PROYECTOS });
  assert.equal(textoVehiculo(pedro), "Hoy vas en Renault Kangoo · AB123CD, manejás vos");
  const luis = miReparto(DIA, LUIS, { gente: GENTE, vehiculos: VEHICULOS, proyectos: PROYECTOS });
  assert.equal(textoVehiculo(luis), "Hoy vas sin vehículo de la empresa");
  assert.equal(miReparto(DIA, "otro", {}), null);
});

test("Minuta — 'En curso' trae las OT del reparto con sus instaladores y el vehículo; las firmadas o cerradas no", () => {
  const reparto = repartoPorOt(DIA, { gente: GENTE, vehiculos: VEHICULOS });
  assert.deepEqual(reparto.get("7801"), { instaladores: ["Pedro Gómez", "Juan Pérez"], vehiculo: "Renault Kangoo · AB123CD" });
  const s = armarPrecarga({
    fecha: "2026-12-28",
    proyectos: [{ ot: "7801", estado: "activo" }, { ot: "7802", estado: "activo" }, { ot: "7900", estado: "cerrado" }, { ot: "7000", estado: "activo" }],
    actas: [{ ot: "7802", firmada_at: "2026-12-20T10:00:00Z" }],
    cargas: [{ ot: "7000", firma_carga_at: "2026-12-20T10:00:00Z" }],
    reparto,
  });
  assert.deepEqual(s.inst_en_curso.map((x) => x.ot), ["7000", "7801"]);
  const r = s.inst_en_curso.find((x) => x.ot === "7801");
  assert.deepEqual(r.datos, { instaladores: "Pedro Gómez, Juan Pérez", vehiculo: "Renault Kangoo · AB123CD" });
  assert.equal(s.inst_en_curso[0].datos, undefined, "la que viene de la carga, sin reparto, igual que antes");
});

test("usosDelVehiculo — quién lo manejó cada día, el más nuevo primero", () => {
  const u = usosDelVehiculo([...DIA, { fecha: "2026-12-29", vehiculo_id: 7, chofer_id: JUAN, personas: [JUAN], ots: ["7900"] }], 7, { gente: GENTE, proyectos: PROYECTOS });
  assert.deepEqual(u.map((x) => [x.fecha, x.maneja, x.obras]), [["2026-12-29", "Juan Pérez", ["Torre Norte"]], ["2026-12-28", "Pedro Gómez", ["Casa Maipú"]]]);
});

test("/api/reparto?mio=1 — lo de hoy de quien pregunta, con los nombres y la dirección de la obra", async () => {
  let pedido = null;
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/reparto_cuadrillas"), respond: (u) => { pedido = u; return { status: 200, body: [DIA[0]] }; } },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ id: PEDRO, nombre: "Pedro Gómez" }, { id: JUAN, nombre: "Juan Pérez" }] }) },
    { match: (u) => u.includes("/rest/v1/vehiculos"), respond: () => ({ status: 200, body: [KANGOO] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: [{ ot: "7801", obra: "Casa Maipú", cliente: "Pérez", direccion: "Maipú 100" }, { ot: "7802", obra: "Casa Maipú", cliente: "Pérez" }] }) },
  ]);
  const t = await token("operativo");
  const res = await api.GET(new Request("http://localhost/api/reparto?mio=1", { headers: { Authorization: `Bearer ${t}` } }));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.match(pedido, new RegExp(`personas=cs\\.\\{${JUAN}\\}`));
  assert.equal(d.hoy.maneja, "Pedro Gómez");
  assert.equal(d.hoy.obras[0].direccion, "Maipú 100");

  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/reparto_cuadrillas"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const vacio = await (await api.GET(new Request("http://localhost/api/reparto?mio=1", { headers: { Authorization: `Bearer ${t}` } }))).json();
  assert.equal(vacio.hoy, null);
});

test("Inicio — la tarjeta del reparto con el vehículo, los compañeros y el mapa de la obra", () => {
  const hoy = { ...miReparto(DIA, JUAN, { gente: GENTE, vehiculos: VEHICULOS, proyectos: PROYECTOS }) };
  hoy.obras = hoy.obras.map((o) => ({ ...o, direccion: "Maipú 100" }));
  render(<MiRepartoHoy hoy={hoy} />);
  const t = screen.getByRole("region", { name: "Tu reparto de hoy" });
  assert.match(t.textContent, /Hoy vas en Renault Kangoo · AB123CD, maneja Pedro Gómez/);
  assert.match(t.textContent, /Con Pedro Gómez/);
  assert.match(t.textContent, /Casa Maipú/);
  assert.match(screen.getByRole("link", { name: "Cómo llegar a Casa Maipú" }).getAttribute("href"), /Maip%C3%BA%20100/);
  cleanup();
  const { container } = render(<MiRepartoHoy hoy={null} />);
  assert.equal(container.textContent, "");
});

test("ficha del vehículo — quién lo usó cada día", async () => {
  global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    const tabla = String(body?.path || url).split("?")[0];
    const D = { reparto_cuadrillas: [DIA[0]], proyectos: [...PROYECTOS.values()] };
    return new Response(JSON.stringify({ data: D[tabla] || [] }), { status: 200 });
  };
  render(<UsosVehiculo vehiculoId={7} empleados={[{ id: PEDRO, nombre: "Pedro Gómez" }, { id: JUAN, nombre: "Juan Pérez" }]} />);
  const s = await screen.findByRole("region", { name: "Quién lo usó" });
  await waitFor(() => assert.match(s.textContent, /28\/12 · manejó Pedro Gómez · iban Pedro Gómez, Juan Pérez · Casa Maipú/));
});

// ─── Parte 3: avisos y WhatsApp ───

const { avisosReparto, mensajeWhatsapp, problemasVehiculos } = await import("../app/lib/repartoAvisos.js");
const GENTE3 = new Map([[JUAN, { id: JUAN, nombre: "Juan Pérez" }], [PEDRO, { id: PEDRO, nombre: "Pedro Gómez" }], [LUIS, { id: LUIS, nombre: "Luis Ruiz" }]]);
const DIA3 = "2027-01-05";
const VAC = { id: 1, empleado_id: JUAN, tipo: "vacaciones", estado: "aprobado", fecha: "2027-01-04", fecha_hasta: "2027-01-08" };
const ARR = { id: 3, vehiculo_id: 8, descripcion: "Freno trasero", prioridad: "no_circula", estado: "pendiente" };
const SEGURO_VENCIDO = { id: 4, vehiculo_id: 7, tipo: "seguro", vencimiento: "2027-01-01", created_at: "2026-01-01" };

test("avisosReparto — vacaciones, vehículo que no circula, viaje de Logística y obra del plan sin nadie", () => {
  const cs = armarTablero({ vehiculos: VEHICULOS, guardadas: [
    { vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801"] },
    { vehiculo_id: null, personas: [LUIS], ots: [] },
  ] });
  const avisos = avisosReparto(cs, {
    fecha: DIA3, vacaciones: [VAC, { ...VAC, id: 2, empleado_id: LUIS, fecha: "2027-01-06", fecha_hasta: "2027-01-07" }],
    arreglos: [ARR, { ...ARR, id: 5, vehiculo_id: 7, prioridad: "normal" }], papeles: [],
    viajes: [{ id: 10, numero: 12, fecha: DIA3, estado: "planificado", vehiculo_id: 7, chofer_id: null },
      { id: 11, numero: 13, fecha: DIA3, estado: "planificado", vehiculo_id: 9, chofer_id: PEDRO },
      { id: 12, numero: 14, fecha: DIA3, estado: "cancelado", vehiculo_id: 7, chofer_id: JUAN }],
    planItems: [{ fecha: DIA3, ots: ["7801", "7802"] }, { fecha: DIA3, ots: ["7900"] }, { fecha: "2027-01-06", ots: ["7999"] }],
    gente: GENTE3, vehiculos: VEHICULOS, proyectos: PROYECTOS,
  });
  const t = avisos.map((a) => [a.nivel, a.cuadrilla, !!a.libre, a.texto]);
  assert.deepEqual(t, [
    ["rojo", "v7", false, "Juan Pérez está de vacaciones (4/1 al 8/1)"],
    ["amarillo", "v7", false, "Renault Kangoo · AB123CD también tiene el viaje N° 12 de Logística ese día"],
    ["rojo", "v8", true, "Renault Master · AC999ZZ: arreglo que no lo deja circular: Freno trasero"],
    ["amarillo", "v7", false, "Pedro Gómez también maneja el viaje N° 13 de Logística ese día"],
    ["amarillo", null, false, "La obra Torre Norte (OT 7900) está en el plan y no va nadie"],
  ], "Luis vuelve a salir de vacaciones el 6; la 7802 va con la 7801 en la misma obra; el viaje cancelado no cuenta");
});

test("problemasVehiculos — papeles vencidos a la fecha del reparto", () => {
  const m = problemasVehiculos([KANGOO], { papeles: [SEGURO_VENCIDO], fecha: DIA3 });
  assert.equal(m.size, 1);
  assert.match(m.get(7)[0], /vencido$/);
  assert.equal(problemasVehiculos([KANGOO], { papeles: [{ ...SEGURO_VENCIDO, vencimiento: "2027-12-31" }], fecha: DIA3 }).size, 0);
});

test("mensajeWhatsapp — título, una línea por vehículo y la nota", () => {
  const cs = armarTablero({ vehiculos: VEHICULOS, guardadas: [
    { vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801", "7802"], notas: "Pasa por el corralón" },
  ] });
  assert.equal(mensajeWhatsapp(cs, { titulo: "Reparto del martes 5 de enero", vehiculos: VEHICULOS, gente: GENTE3, proyectos: PROYECTOS }),
    "👷 *Reparto del martes 5 de enero*\n\n🚐 Renault Kangoo · AB123CD (maneja Pedro Gómez): Pedro Gómez, Juan Pérez → Casa Maipú (OT 7801, 7802)\n   📝 Pasa por el corralón");
  assert.match(mensajeWhatsapp([], {}), /Todavía no hay nadie asignado/);
});

test("pantalla — muestra los avisos arriba y en la tarjeta, y el botón de WhatsApp con el reparto", async () => {
  mockPantalla({
    guardadas: [{ id: 1, fecha: hoy(), vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801"], orden: 0 }],
    extra: { solicitudes: [{ ...VAC, fecha: hoy(), fecha_hasta: hoy() }], vehiculo_arreglos: [ARR] },
  });
  render(<RepartoDia empresaId={E} usuario={{ rol: "gerencial" }} />);
  const arriba = await screen.findByRole("region", { name: "Avisos del reparto" });
  assert.match(arriba.textContent, /Juan Pérez está de vacaciones/);
  assert.doesNotMatch(arriba.textContent, /Freno trasero/, "la Master no se usa: el aviso va solo en su tarjeta");
  assert.match(screen.getByRole("region", { name: "Renault Master · AC999ZZ" }).textContent, /no lo deja circular: Freno trasero/);
  assert.match(screen.getByRole("region", { name: "Renault Kangoo · AB123CD" }).textContent, /Juan Pérez está de vacaciones/);
  const wa = screen.getByRole("link", { name: /Mandar por WhatsApp/ });
  const texto = decodeURIComponent(wa.getAttribute("href").replace("https://wa.me/?text=", ""));
  assert.match(texto, /^👷 \*Reparto del /);
  assert.match(texto, /Renault Kangoo · AB123CD \(maneja Pedro Gómez\): Pedro Gómez, Juan Pérez → Casa Maipú \(OT 7801\)/);
});

test("pantalla — el que solo mira no ve avisos ni WhatsApp", async () => {
  mockPantalla({
    guardadas: [{ id: 1, fecha: hoy(), vehiculo_id: 7, chofer_id: PEDRO, personas: [PEDRO, JUAN], ots: ["7801"], orden: 0 }],
    extra: { solicitudes: [{ ...VAC, fecha: hoy(), fecha_hasta: hoy() }] },
  });
  render(<RepartoDia empresaId={E} usuario={{ rol: "operario" }} />);
  await screen.findByRole("region", { name: "Renault Kangoo · AB123CD" });
  assert.equal(screen.queryByRole("region", { name: "Avisos del reparto" }), null);
  assert.equal(screen.queryByRole("link", { name: /WhatsApp/ }), null);
});

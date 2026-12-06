// tests/fichada-corregir.test.jsx — Gerencia corrige la entrada y la salida
// de una fichada o carga un día sin fichar (Tadeo, 06/12; E4, sin migración)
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

const { validarCorreccionFichada, camposFichada, correccionesPorFecha } = await import("../app/lib/fichadaCorregir.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "44444444-4444-4444-4444-444444444444";
const DIAGRAMA = { lun: { in: "08:00", out: "17:00" } }; // 2026-12-07 es lunes

test("validarCorreccionFichada — pide entrada y motivo", () => {
  assert.deepEqual(validarCorreccionFichada({ fecha: "2026-12-07", ingreso: "08:10:00", egreso: "17:00", motivo: "  olvidó fichar " }).datos,
    { fecha: "2026-12-07", ingreso: "08:10", egreso: "17:00", motivo: "olvidó fichar" });
  assert.ok(validarCorreccionFichada({ fecha: "2026-12-07", motivo: "x olvido" }).error, "sin entrada");
  assert.ok(validarCorreccionFichada({ fecha: "2026-12-07", ingreso: "08:00" }).error, "sin motivo");
  assert.ok(validarCorreccionFichada({ fecha: "7/12", ingreso: "08:00", motivo: "olvido" }).error);
  assert.ok(validarCorreccionFichada({ fecha: "2026-12-07", ingreso: "25:00", motivo: "olvido" }).error);
});

test("camposFichada — recalcula horas, tardanza y horas extra; salida antes que la entrada es del día siguiente", () => {
  const a = camposFichada({ fecha: "2026-12-07", ingreso: "08:30", egreso: "17:00", diagrama: DIAGRAMA, reglas: null });
  assert.equal(a.llegada_tarde, true);
  assert.equal(a.minutos_tarde, 30);
  assert.equal(a.horas_trabajadas, "8.50");
  const b = camposFichada({ fecha: "2026-12-07", ingreso: "08:00", egreso: null, diagrama: DIAGRAMA });
  assert.equal(b.llegada_tarde, false);
  assert.equal(b.egreso, null);
  assert.equal(b.horas_trabajadas, null);
  const noche = camposFichada({ fecha: "2026-12-07", ingreso: "22:00", egreso: "06:00", diagrama: null });
  assert.equal(noche.horas_trabajadas, "8.00");
});

test("correccionesPorFecha — historial con quién, motivo y cómo estaba antes", () => {
  const m = correccionesPorFecha([
    { created_at: "2026-12-06T10:00:00Z", actor_id: "g1", datos_antes: { ingreso: "08:00:00", egreso: null }, datos_despues: { fecha: "2026-12-05", ingreso: "08:00", egreso: "17:00", motivo: "olvidó la salida" } },
  ], new Map([["g1", "Tadeo"]]));
  assert.deepEqual(m.get("2026-12-05")[0], { at: "2026-12-06T10:00:00Z", quien: "Tadeo", motivo: "olvidó la salida", antes: "08:00 → sin salida", despues: "08:00 → 17:00" });
});

async function pedir(metodo, body, { previa = null, rol = "gerencial", url = "" } = {}) {
  const escrito = { patch: [], post: [], audit: [] };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empleados?") , respond: () => ({ status: 200, body: [{ id: EMP, legajo: 7, diagrama: DIAGRAMA, nombre: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa?") && u.includes("reglas_asistencia"), respond: () => ({ status: 200, body: [{ reglas_asistencia: null }] }) },
    { match: (u, o) => u.includes("/rest/v1/fichadas") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: previa ? [previa] : [] }) },
    { match: (u, o) => u.includes("/rest/v1/fichadas") && o?.method === "PATCH", respond: (u, o) => { escrito.patch.push({ u, b: JSON.parse(o.body) }); return { status: 200, body: [{ ...previa, ...JSON.parse(o.body) }] }; } },
    { match: (u, o) => u.includes("/rest/v1/fichadas") && o?.method === "POST", respond: (u, o) => { escrito.post.push(JSON.parse(o.body)); return { status: 201, body: [JSON.parse(o.body)] }; } },
    { match: (u, o) => u.includes("/rest/v1/audit_log") && o?.method === "POST", respond: (u, o) => { escrito.audit.push(JSON.parse(o.body)); return { status: 201, body: null }; } },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 200, body: [{ created_at: "2026-12-06T10:00:00Z", actor_id: EMP, datos_antes: null, datos_despues: { fecha: "2026-12-05", ingreso: "08:00", egreso: "17:00", motivo: "cargado" } }] }) },
  ]);
  const { signAccessToken } = await import("../app/lib/jwt.ts");
  const ruta = await import("../app/api/fichadas/corregir/route.js");
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol });
  const req = new Request(`http://localhost/api/fichadas/corregir${url}`, { method: metodo, headers: { Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const res = await ruta[metodo](req);
  return { res, json: await res.json(), escrito };
}

test("POST /api/fichadas/corregir — corrige la fichada que había y deja el motivo en el historial", async () => {
  const previa = { id: "f1", fecha: "2026-12-07", ingreso: "08:00:00", egreso: null };
  const { res, escrito } = await pedir("POST", { empleado_id: EMP, fecha: "2026-12-07", ingreso: "08:00", egreso: "17:30", motivo: "olvidó la salida" }, { previa });
  assert.equal(res.status, 200);
  assert.equal(escrito.patch.length, 1);
  assert.match(escrito.patch[0].u, /id=eq\.f1/);
  assert.equal(escrito.patch[0].b.egreso, "17:30");
  assert.equal(escrito.patch[0].b.horas_trabajadas, "9.50");
  assert.equal(escrito.audit[0].accion, "fichada.corregir");
  assert.equal(escrito.audit[0].datos_despues.motivo, "olvidó la salida");
  assert.equal(escrito.audit[0].datos_antes.egreso, null);
});

test("POST /api/fichadas/corregir — carga un día sin fichar; operario no puede", async () => {
  const { res, escrito } = await pedir("POST", { empleado_id: EMP, fecha: "2026-12-07", ingreso: "08:00", egreso: "17:00", motivo: "no tenía señal" });
  assert.equal(res.status, 200);
  assert.equal(escrito.post[0].legajo, 7);
  assert.equal(escrito.post[0].empresa_id, E);
  const op = await pedir("POST", { empleado_id: EMP, fecha: "2026-12-07", ingreso: "08:00", motivo: "xxx" }, { rol: "operativo" });
  assert.equal(op.res.status, 403);
});

test("GET /api/fichadas/corregir — historial de correcciones", async () => {
  const { json } = await pedir("GET", null, { url: `?empleado_id=${EMP}` });
  assert.equal(json.correcciones[0].fecha, "2026-12-05");
  assert.equal(json.correcciones[0].quien, "Tadeo");
});

// ─── Pantalla ───
const { default: HistorialFichajesScreen } = await import("../app/components/screens/HistorialFichajesScreen.jsx");

test("Fichajes (gerencia) — ✏ Corregir abre la ventana y guarda con motivo", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes("/api/fichadas/corregir")) {
      if ((opts.method || "GET") === "POST") { pedidos.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ fichada: {} }), { status: 200 }); }
      return new Response(JSON.stringify({ correcciones: [{ fecha: "2026-12-04", at: "2026-12-05T10:00:00Z", quien: "Tadeo", motivo: "olvidó la salida", antes: "08:00 → sin salida" }] }), { status: 200 });
    }
    const { path = "" } = JSON.parse(opts.body || "{}");
    const data = path.startsWith("fichadas") ? [{ id: "f1", fecha: "2026-12-04", ingreso: "08:00:00", egreso: "17:00:00", legajo: 7 }] : [];
    return new Response(JSON.stringify({ ok: true, data }), { status: 200 });
  };
  render(<HistorialFichajesScreen usuario={{ rol: "gerencial", legajo: 1, id: "g1" }} ctx={{ empleados: [{ id: EMP, legajo: 7, apodo: "Ana" }] }} legajoVer={7} onBack={() => {}} />);
  const boton = await screen.findByRole("button", { name: "Corregir la fichada del 2026-12-04" });
  assert.ok(await screen.findByText(/Corregida por Tadeo .*olvidó la salida \(antes 08:00 → sin salida\)/));
  fireEvent.click(boton);
  fireEvent.change(screen.getByLabelText("Salida"), { target: { value: "18:00" } });
  const guardar = screen.getByRole("button", { name: "Guardar corrección" });
  assert.equal(guardar.disabled, true, "sin motivo no se guarda");
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "se quedó una hora más" } });
  fireEvent.click(guardar);
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual(pedidos[0], { empleado_id: EMP, fecha: "2026-12-04", ingreso: "08:00", egreso: "18:00", motivo: "se quedó una hora más" });
});

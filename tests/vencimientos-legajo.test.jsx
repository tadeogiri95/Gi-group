// tests/vencimientos-legajo.test.jsx — H2 del manual de gerencia (20/12):
// vencimientos en el legajo (migración 246).
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { estadoVencimiento, resumenVencimientos, fechaVencimientoValida } from "../app/lib/vencimientosLegajo.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { default: DocumentosEmpleadoScreen } = await import("../app/documentos_empleado_screen.jsx");
const { setToken } = await import("../app/lib/supabase.js");
const { AuthContext } = await import("../app/context/AuthContext.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/documentos/vencimiento/route.js");

before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

test("estado — vencido, por vencer (30 días), al día y sin fecha", () => {
  assert.deepEqual(estadoVencimiento("2026-12-10", "2026-12-20"), { estado: "vencido", dias: -10, texto: "Venció el 10/12/2026 (hace 10 días)" });
  assert.equal(estadoVencimiento("2026-12-20", "2026-12-20").texto, "Vence hoy (20/12/2026)");
  assert.deepEqual(estadoVencimiento("2027-01-19", "2026-12-20"), { estado: "pronto", dias: 30, texto: "Vence el 19/01/2027 (en 30 días)" });
  assert.equal(estadoVencimiento("2027-01-20", "2026-12-20").estado, "ok");
  assert.equal(estadoVencimiento(null, "2026-12-20").estado, "sin_fecha");
  assert.equal(fechaVencimientoValida("2027-02-30"), true, "el formato alcanza; la base valida el día");
  assert.equal(fechaVencimientoValida("20/12/2026"), false);
  assert.equal(fechaVencimientoValida(null), true, "vacía para borrarla");
});

test("resumen — solo tipos con vencimiento y con documento cargado, el último", () => {
  const LIC = { id: "l", nombre: "Licencia", vence: true };
  const DNI = { id: "d", nombre: "DNI", vence: false };
  const r = resumenVencimientos([
    { emp: { nombre: "Ana" }, detalle: [{ tipo: LIC, docs: [{ vence_el: "2026-12-01" }, { vence_el: "2030-01-01" }] }, { tipo: DNI, docs: [{}] }] },
    { emp: { nombre: "Luis" }, detalle: [{ tipo: LIC, docs: [{ vence_el: "2027-01-05" }] }] },
    { emp: { nombre: "Carla" }, detalle: [{ tipo: LIC, docs: [{ vence_el: null }] }, { tipo: { ...LIC, id: "x", nombre: "ART" }, docs: [] }] },
  ], "2026-12-20");
  assert.deepEqual(r.vencidos.map((v) => v.empleado), ["Ana"]);
  assert.deepEqual(r.pronto.map((v) => v.empleado), ["Luis"]);
  assert.deepEqual(r.sin_fecha.map((v) => `${v.empleado} ${v.tipo}`), ["Carla Licencia"]);
});

const E = "11111111-1111-1111-1111-111111111111";
const DOC = "33333333-3333-3333-3333-333333333333";
async function req(rol, body) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request("http://localhost/api/documentos/vencimiento", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

test("/api/documentos/vencimiento — la oficina guarda la fecha; operario no; fecha mala no; sin la 246 lo dice", async () => {
  const patches = [];
  let falta = false;
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/documentos_empleado") && (o.method || "GET") === "GET", respond: () => ({ status: 200, body: [{ id: DOC }] }) },
    { match: (u, o) => u.includes("/rest/v1/documentos_empleado") && o.method === "PATCH", respond: (u, o) => { patches.push({ u, body: JSON.parse(o.body) }); return falta ? { status: 400, body: { code: "PGRST204", message: "Could not find the 'vence_el' column of 'documentos_empleado' in the schema cache" } } : { status: 200, body: [{}] }; } },
  ]);
  let res = await api.POST(await req("administrativo", { documento_id: DOC, vence_el: "2027-03-01" }));
  assert.equal(res.status, 200);
  assert.deepEqual(patches[0].body, { vence_el: "2027-03-01" });
  assert.match(patches[0].u, new RegExp(`empresa_id=eq.${E}`));
  res = await api.POST(await req("operativo", { documento_id: DOC, vence_el: "2027-03-01" }));
  assert.equal(res.status, 403);
  res = await api.POST(await req("gerencial", { documento_id: DOC, vence_el: "1/3/27" }));
  assert.equal(res.status, 400);
  falta = true;
  res = await api.POST(await req("gerencial", { documento_id: DOC, vence_el: null }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 246/);
});

test("pantalla — Cumplimiento muestra vencidos y deja cargar la fecha; la migración está en el chequeo", async () => {
  const LIC = { id: "tipo-lic", nombre: "Licencia de conducir", activo: true, formatos_aceptados: ["pdf"], tipo_carga: "puntual", admite_multiples: false, orden: 0, vence: true };
  const ANA = { id: "emp-1", nombre: "Ana Gómez", legajo: 1, division: "produccion" };
  const tablas = {
    tipos_documento_requerido: [LIC], empleados: [ANA],
    documentos_exigidos_empleado: [{ empleado_id: ANA.id, tipo_documento_id: LIC.id }],
    documentos_empleado: [{ id: "doc-1", empleado_id: ANA.id, tipo_documento_id: LIC.id, estado: "cargado", fecha_carga: "2026-01-01", vence_el: "2020-01-01" }],
  };
  const enviados = [];
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/api/data") && o.method === "POST", respond: (u, o) => ({ status: 200, body: { data: tablas[(JSON.parse(o.body).path || "").split("?")[0]] ?? [] } }) },
    { match: (u) => u.includes("/api/documentos/vencimiento"), respond: (u, o) => { enviados.push(JSON.parse(o.body)); return { status: 200, body: { ok: true, vence_el: JSON.parse(o.body).vence_el } }; } },
  ]);
  render(<AuthContext.Provider value={{}}><ToastProvider><DocumentosEmpleadoScreen empresaId="e" /></ToastProvider></AuthContext.Provider>);
  await waitFor(() => assert.ok(screen.queryByText("Cumplimiento")));
  fireEvent.click(screen.getByText("Cumplimiento"));
  assert.match(screen.getByRole("region", { name: "Vencimientos" }).textContent, /Vencidos \(1\).*Ana Gómez · Licencia de conducir · Venció el 01\/01\/2020/);
  fireEvent.click(screen.getByText("Ana Gómez"));
  const fecha = screen.getByLabelText("Vence el (Licencia de conducir de Ana Gómez)");
  fireEvent.change(fecha, { target: { value: "2027-06-30" } });
  fireEvent.blur(fecha);
  await waitFor(() => assert.deepEqual(enviados, [{ documento_id: "doc-1", vence_el: "2027-06-30" }]));
  const esquema = readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8");
  assert.match(esquema, /n: 246, archivo: "246_vencimientos_legajo\.sql"/);
});

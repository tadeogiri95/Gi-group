// tests/tarea-corregir.test.jsx — Gerencia corrige una tarea cargada: OT,
// etapa, horario y cantidad (Tadeo, 06/12; E5, sin migración)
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

const { validarCorreccionTarea, camposTarea, instanteLocal, horaDe, textoTarea } = await import("../app/lib/tareaCorregir.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "44444444-4444-4444-4444-444444444444";

test("instanteLocal / horaDe — hora del reloj de la empresa (Argentina, UTC-3)", () => {
  assert.equal(instanteLocal("2026-12-07", "08:00"), "2026-12-07T11:00:00.000Z");
  assert.equal(horaDe("2026-12-07T11:00:00.000Z"), "08:00");
});

test("camposTarea — duración; fin antes que el inicio es del día siguiente; sin fin sigue en curso", () => {
  assert.deepEqual(camposTarea({ fecha: "2026-12-07", inicio: "08:00", fin: "10:30" }),
    { hora_inicio: "2026-12-07T11:00:00.000Z", hora_fin: "2026-12-07T13:30:00.000Z", duracion_min: 150 });
  assert.equal(camposTarea({ fecha: "2026-12-07", inicio: "22:00", fin: "02:00" }).duracion_min, 240);
  assert.deepEqual(camposTarea({ fecha: "2026-12-07", inicio: "08:00", fin: null }), { hora_inicio: "2026-12-07T11:00:00.000Z", hora_fin: null, duracion_min: null });
});

test("validarCorreccionTarea — OT, etapa, horas, cantidad y motivo", () => {
  const ok = validarCorreccionTarea({ codigo_proyecto: " M-7471 ", etapa: "3", inicio: "08:00", fin: "10:00", cantidad: "4,5", motivo: "OT equivocada" });
  assert.deepEqual(ok.datos, { codigo_proyecto: "M-7471", etapa: 3, inicio: "08:00", fin: "10:00", cantidad: 4.5, motivo: "OT equivocada" });
  assert.equal(validarCorreccionTarea({ codigo_proyecto: "", etapa: 0, inicio: "08:00", motivo: "estaba parado" }).datos.codigo_proyecto, null);
  assert.ok(validarCorreccionTarea({ etapa: 1, inicio: "08:00" }).error, "sin motivo");
  assert.ok(validarCorreccionTarea({ etapa: -1, inicio: "08:00", motivo: "xxx" }).error);
  assert.ok(validarCorreccionTarea({ etapa: 1, inicio: "8", motivo: "xxx" }).error);
  assert.ok(validarCorreccionTarea({ codigo_proyecto: "M-1),x", etapa: 1, inicio: "08:00", motivo: "xxx" }).error);
  assert.equal(textoTarea({ codigo_proyecto: "M-1", etapa: 2, hora_inicio: "2026-12-07T11:00:00Z", hora_fin: null }), "M-1 · etapa 2 · 08:00 → en curso");
});

async function pedir(metodo, body, { rol = "gerencial", url = "" } = {}) {
  const escrito = { patch: [], audit: [] };
  const previa = { id: 55, empleado_id: EMP, fecha: "2026-12-07", codigo_proyecto: "M-1", etapa: 2, hora_inicio: "2026-12-07T11:00:00Z", hora_fin: "2026-12-07T12:00:00Z", cantidad: null };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?") && u.includes("timezone"), respond: () => ({ status: 200, body: [{ timezone: "America/Argentina/Buenos_Aires" }] }) },
    { match: (u, o) => u.includes("/rest/v1/registro_actividades") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: [previa] }) },
    { match: (u, o) => u.includes("/rest/v1/registro_actividades") && o?.method === "PATCH", respond: (u, o) => { escrito.patch.push({ u, b: JSON.parse(o.body) }); return { status: 200, body: [{ ...previa, ...JSON.parse(o.body) }] }; } },
    { match: (u, o) => u.includes("/rest/v1/audit_log") && o?.method === "POST", respond: (u, o) => { escrito.audit.push(JSON.parse(o.body)); return { status: 201, body: null }; } },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 200, body: [{ created_at: "2026-12-07T15:00:00Z", actor_id: EMP, datos_antes: { codigo_proyecto: "M-1", etapa: 2, hora_inicio: "2026-12-07T11:00:00Z", hora_fin: "2026-12-07T12:00:00Z" }, datos_despues: { tarea_id: 55, motivo: "OT equivocada" } }] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Tadeo" }] }) },
  ]);
  const { signAccessToken } = await import("../app/lib/jwt.ts");
  const ruta = await import("../app/api/actividad/corregir/route.js");
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol });
  const req = new Request(`http://localhost/api/actividad/corregir${url}`, { method: metodo, headers: { Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const res = await ruta[metodo](req);
  return { res, json: await res.json(), escrito };
}

test("POST /api/actividad/corregir — cambia OT, etapa y horario y deja el motivo", async () => {
  const { res, escrito } = await pedir("POST", { id: 55, codigo_proyecto: "M-2", etapa: 3, inicio: "08:00", fin: "10:00", motivo: "OT equivocada" });
  assert.equal(res.status, 200);
  assert.match(escrito.patch[0].u, /empresa_id=eq\.11111111.*id=eq\.55/);
  assert.deepEqual(escrito.patch[0].b, { codigo_proyecto: "M-2", etapa: 3, hora_inicio: "2026-12-07T11:00:00.000Z", hora_fin: "2026-12-07T13:00:00.000Z", duracion_min: 120 });
  assert.equal(escrito.audit[0].accion, "tarea.corregir");
  assert.equal(escrito.audit[0].entidad_id, EMP);
  assert.equal(escrito.audit[0].datos_antes.codigo_proyecto, "M-1");
  assert.equal(escrito.audit[0].datos_despues.motivo, "OT equivocada");
});

test("/api/actividad/corregir — operario no puede; GET trae el historial", async () => {
  const op = await pedir("POST", { id: 55, etapa: 3, inicio: "08:00", motivo: "xxx" }, { rol: "operativo" });
  assert.equal(op.res.status, 403);
  const { json } = await pedir("GET", null, { url: `?empleado_id=${EMP}` });
  assert.deepEqual(json.correcciones[0], { tarea_id: "55", at: "2026-12-07T15:00:00Z", quien: "Tadeo", motivo: "OT equivocada", antes: "M-1 · etapa 2 · 08:00 → 09:00" });
});

// ─── Pantalla ───
const { default: CorregirTarea } = await import("../app/components/CorregirTarea.jsx");
const { AuthContext } = await import("../app/context/AuthContext.jsx");

test("CorregirTarea — corrige la OT y el horario con motivo", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes("/api/actividad/corregir")) { pedidos.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ tarea: {} }), { status: 200 }); }
    return new Response(JSON.stringify({ ok: true, data: [] }), { status: 200 });
  };
  let hecho = false;
  render(<AuthContext.Provider value={{ empresa: { id: E, timezone: "America/Argentina/Buenos_Aires" } }}><CorregirTarea tarea={{ id: 55, codigo_proyecto: "M-1", etapa: 2, division: "muebles", hora_inicio: "2026-12-07T11:00:00Z", hora_fin: "2026-12-07T12:00:00Z" }}
    etapas={[{ codigo: 2, nombre: "Corte", division: "muebles" }, { codigo: 3, nombre: "Armado", division: "muebles", unidad: "módulos" }]}
    onCerrar={() => {}} onHecho={() => { hecho = true; }} /></AuthContext.Provider>);
  assert.equal(screen.getByLabelText("Empezó").value, "08:00");
  fireEvent.change(screen.getByLabelText("OT"), { target: { value: "M-2" } });
  fireEvent.change(screen.getByLabelText("Etapa"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Terminó"), { target: { value: "10:00" } });
  fireEvent.change(screen.getByLabelText(/Cantidad hecha/), { target: { value: "4" } });
  const guardar = screen.getByRole("button", { name: "Guardar corrección" });
  assert.equal(guardar.disabled, true, "sin motivo no se guarda");
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "OT equivocada" } });
  fireEvent.click(guardar);
  await waitFor(() => assert.ok(hecho));
  assert.deepEqual(pedidos[0], { id: 55, codigo_proyecto: "M-2", etapa: 3, inicio: "08:00", fin: "10:00", motivo: "OT equivocada", cantidad: "4" });
});

// tests/puesto-fijo.test.jsx — Celular fijo por puesto (U9, 25/12): el celular
// queda en una etapa, el operario toca su nombre y escanea sin usuario ni
// clave. La cookie del celular no sirve para nada más.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken, signPuestoToken, signKioscoToken } = await import("../app/lib/jwt.ts");
const { validarToken } = await import("../app/lib/auth.js");
const { validarKiosco } = await import("../app/lib/kiosco.js");
const { validarPuesto, sesionDePuesto, personasDelPuesto } = await import("../app/lib/puestoFijo.js");
const ruta = await import("../app/api/puesto/route.js");
const paso = await import("../app/api/piezas/paso/route.js");
const { default: PuestoScreen } = await import("../app/components/screens/PuestoScreen.jsx");
const { default: CelularesPuesto } = await import("../app/components/personal/CelularesPuesto.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
const { default: IrAlPuesto } = await import("../app/components/IrAlPuesto.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const GERENTE = "33333333-3333-3333-3333-333333333333";
const ANA = "22222222-2222-2222-2222-222222222222";
const CEL = "44444444-4444-4444-4444-444444444444";

afterEach(() => { cleanup(); localStorage.clear(); });

const cookiePuesto = async (etapa = 1) => `gypi_puesto=${(await signPuestoToken({ empresaId: E, activadoPor: GERENTE, etapa })).token}`;
const gestion = async (rol = "gerencial") => ({ Authorization: `Bearer ${(await signAccessToken({ empleadoId: GERENTE, empresaId: E, legajo: 1, rol })).token}` });
const pedir = (url, method = "GET", headers = {}, body) => new Request(`http://localhost${url}`, { method, headers: { "Content-Type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
const tabla = (t, body, metodo = "GET") => ({ match: (u, o) => u.includes(`/rest/v1/${t}?`) && (o?.method || "GET") === metodo, respond: () => ({ status: 200, body }) });

// ── El celular no es una sesión ──

test("la cookie del puesto no sirve como sesión ni como kiosco, y la del kiosco no sirve como puesto", async () => {
  global.fetch = createFetchMock([...authPassHandlers()]);
  const { token } = await signPuestoToken({ empresaId: E, activadoPor: GERENTE, etapa: 1 });
  assert.equal(await validarToken(pedir("/api/data", "POST", { Authorization: `Bearer ${token}` })), null);
  assert.equal(await validarKiosco(pedir("/", "GET", { cookie: `gypi_kiosco=${token}` })), null);
  const k = await signKioscoToken({ empresaId: E, activadoPor: GERENTE });
  assert.equal(await validarPuesto(pedir("/", "GET", { cookie: `gypi_puesto=${k.token}` })), null);
  assert.equal((await validarPuesto(pedir("/", "GET", { cookie: `gypi_puesto=${token}` }))).etapa, 1);
});

test("quien escanea tiene que ser un operario activo de la empresa; quitado el celular, 401", async () => {
  const pedidos = [];
  const base = (emp, sesion = [{ id: CEL }]) => createFetchMock([
    tabla("sesiones", sesion),
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: (u) => { pedidos.push(u); return { status: 200, body: emp }; } },
  ]);
  const cookie = await cookiePuesto();
  global.fetch = base([{ id: ANA, legajo: 7 }]);
  const { sesion } = await sesionDePuesto(pedir("/", "GET", { cookie }), ANA);
  assert.deepEqual([sesion.empleado_id, sesion.empresa_id, sesion.rol], [ANA, E, "operativo"]);
  assert.match(pedidos[0], new RegExp(`empresa_id=eq\\.${E}&activo=eq\\.true&rol=eq\\.operativo`));
  assert.equal((await sesionDePuesto(pedir("/", "GET", { cookie }), "x&rol=eq.gerencial")).response.status, 403);
  assert.equal(pedidos.length, 1, "un id raro no llega a la base");
  global.fetch = base([]);
  assert.equal((await sesionDePuesto(pedir("/", "GET", { cookie }), ANA)).response.status, 403);
  global.fetch = base([{ id: ANA }], []);
  assert.equal((await sesionDePuesto(pedir("/", "GET", { cookie }), ANA)).response.status, 401);
});

// ── /api/puesto ──

test("activar — solo gestión y solo una etapa que se escanea; queda como sesión que se puede quitar", async () => {
  let fila = null;
  const base = (etapas) => createFetchMock([
    ...authPassHandlers(), tabla("etapas", etapas), tabla("empresa_modulos", []), tabla("empresa", [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }]),
    { match: (u, o) => u.includes("/rest/v1/sesiones") && o?.method === "POST", respond: (u, o) => { fila = JSON.parse(o.body); return { status: 201, body: [{}] }; } },
  ]);
  global.fetch = base([{ codigo: 1, nombre: "Corte" }]);
  assert.equal((await ruta.POST(pedir("/api/puesto", "POST", {}, { etapa: 1 }))).status, 401);
  assert.equal((await ruta.POST(pedir("/api/puesto", "POST", await gestion("operativo"), { etapa: 1 }))).status, 403);
  const res = await ruta.POST(pedir("/api/puesto", "POST", await gestion(), { etapa: 1 }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie"), /gypi_puesto=.*HttpOnly/i);
  assert.match(fila.device_info, /^puesto: Corte/);
  global.fetch = base([]);
  assert.equal((await ruta.POST(pedir("/api/puesto", "POST", await gestion(), { etapa: 5 }))).status, 400);
});

test("GET — sin cookie no es un puesto; con cookie da la etapa y los nombres, sin otros datos de la gente", async () => {
  global.fetch = createFetchMock([]);
  assert.deepEqual(await (await ruta.GET(pedir("/api/puesto"))).json(), { activo: false });
  global.fetch = createFetchMock([
    tabla("sesiones", [{ id: CEL }]), tabla("empresa", [{ nombre: "Acme", slug: "acme" }]), tabla("etapas", [{ codigo: 1, nombre: "Corte", por_pieza: true }]),
    tabla("puestos_trabajo", [{ id: "p1" }]), tabla("empleados", [{ id: "a", nombre: "Beto", puesto_id: "p9" }, { id: ANA, nombre: "Zoe", puesto_2_id: "p1" }]),
  ]);
  const d = await (await ruta.GET(pedir("/api/puesto", "GET", { cookie: await cookiePuesto() }))).json();
  assert.deepEqual(d.personas, [{ id: ANA, nombre: "Zoe", propio: true }, { id: "a", nombre: "Beto", propio: false }]);
});

test("lista y quitar — solo gestión, solo celulares de puesto de su empresa", async () => {
  const urls = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/sesiones?"), respond: (u) => { urls.push(u); return { status: 200, body: [{ id: CEL, device_info: "puesto: Corte | 1.2.3.4 | Android", created_at: "2027-01-04T10:00:00Z" }] }; } },
  ]);
  assert.equal((await ruta.GET(pedir("/api/puesto?lista=1"))).status, 401);
  assert.equal((await ruta.DELETE(pedir(`/api/puesto?id=${CEL}`, "DELETE", await gestion("operativo")))).status, 403);
  const { celulares } = await (await ruta.GET(pedir("/api/puesto?lista=1", "GET", await gestion()))).json();
  assert.deepEqual(celulares, [{ id: CEL, etapa: "Corte", desde: "2027-01-04T10:00:00Z" }]);
  assert.equal((await ruta.DELETE(pedir(`/api/puesto?id=${CEL}`, "DELETE", await gestion()))).status, 200);
  for (const u of urls) assert.match(u, new RegExp(`empresa_id=eq\\.${E}.*device_info=like\\.puesto:\\*`));
});

// ── Escanear ──

test("/api/piezas/paso — anota a nombre de quien se eligió, solo en la etapa del celular, y trae los datos de la OT", async () => {
  let anotado = null;
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/rest/v1/pasos_pieza") && o?.method === "POST", respond: (u, o) => { anotado = JSON.parse(o.body); return { status: 201 }; } },
    tabla("sesiones", [{ id: CEL }]), tabla("empleados", [{ id: ANA, legajo: 7 }]), tabla("empresa_modulos", []),
    ...authPassHandlers(),
    tabla("empresa", [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }]),
    tabla("piezas_ot", [{ id: 9, ot: "M-1", nombre: "Lateral", unidad: 1, de: 1, etapas: [2], lados: 0, cantos: [] }]),
    tabla("etapas", [{ codigo: 1, nombre: "Corte", activa: true, por_pieza: true }]),
    tabla("proyectos", [{ ot: "M-1", cliente: "Cli", obra: "Casa", descripcion: "Cocina" }]),
    tabla("pasos_pieza", []), tabla("pausas_ot", []),
    { match: () => true, respond: () => ({ status: 200, body: [] }) },
  ]);
  const cookie = await cookiePuesto(1);
  const escanear = (extra, h = { cookie }) => paso.POST(pedir("/api/piezas/paso", "POST", h, { accion: "escanear", codigo: "9", etapa: 1, ...extra }));
  assert.equal((await escanear({})).status, 401, "sin decir quién, el celular del puesto no es una sesión");
  assert.equal((await escanear({ puesto_empleado_id: ANA }, {})).status, 401, "sin la cookie no alcanza con decir un nombre");
  assert.equal((await escanear({ puesto_empleado_id: ANA, etapa: 2 })).status, 403);
  assert.equal(anotado, null);
  const res = await escanear({ puesto_empleado_id: ANA });
  const d = await res.json();
  assert.equal(res.status, 200, JSON.stringify(d));
  assert.deepEqual([anotado.empleado_id, anotado.empresa_id, anotado.etapa], [ANA, E, 1]);
  assert.equal(d.proyecto.obra, "Casa");
});

// ── Pantalla ──

const ESTADO = {
  activo: true, empresa: { nombre: "Acme", slug: "acme" },
  etapa: { codigo: 1, nombre: "Corte", por_pieza: true, activa: true },
  personas: [{ id: ANA, nombre: "Ana", propio: true }, { id: GERENTE, nombre: "Beto", propio: false }],
};
function servidor(estado = ESTADO) {
  const pedidos = [];
  global.fetch = async (url, o = {}) => {
    const body = o.body ? JSON.parse(o.body) : null;
    pedidos.push({ url: String(url), method: o.method || "GET", body });
    if (String(url) === "/api/puesto") return Response.json(estado);
    if (String(url) === "/api/piezas/paso") {
      return Response.json({ ok: true, ya: false, pieza: { id: 9, ot: "M-1", nombre: "Lateral", unidad: 1, de: 1 }, etapa: 1, etapaNombre: "Corte", requerida: true, faltan: [], progreso: { pasaron: 1, total: 4 }, proyecto: { ot: "M-1", cliente: "Cli", obra: "Casa", descripcion: "Cocina" } });
    }
    throw new Error(`pedido de más: ${url}`);
  };
  return pedidos;
}

test("pantalla — toca su nombre, escanea y deshace a su nombre; no pide nada que necesite usuario", async () => {
  const pedidos = servidor();
  render(<PuestoScreen slug="acme" />);
  const ana = await screen.findByRole("button", { name: "Ana" });
  assert.ok(screen.getByRole("heading", { name: "Corte" }));
  assert.equal(screen.queryByRole("button", { name: "Beto" }), null, "primero los del puesto");
  fireEvent.click(screen.getByRole("button", { name: "Mi nombre no está" }));
  assert.ok(screen.getByRole("button", { name: "Beto" }));
  fireEvent.click(ana);
  const v = within(await screen.findByRole("dialog"));
  assert.equal(v.queryByText("¿En qué etapa estás?"), null);
  fireEvent.change(v.getByLabelText("Número de la pieza"), { target: { value: "9" } });
  fireEvent.click(v.getByRole("button", { name: "Anotar" }));
  await v.findByText(/Lateral/);
  assert.ok(v.getAllByText(/Cli/).length, "se ve de quién es la OT");
  assert.equal(v.queryByLabelText(/Ver las piezas de la OT/), null);
  fireEvent.click(v.getByRole("button", { name: "Deshacer" }));
  await v.findByText(/^Deshecho/);
  const pasos = pedidos.filter((p) => p.url === "/api/piezas/paso").map((p) => [p.body.accion, p.body.puesto_empleado_id, p.body.etapa]);
  assert.deepEqual(pasos, [["escanear", ANA, 1], ["deshacer", ANA, 1]]);
  assert.ok(pedidos.every((p) => ["/api/puesto", "/api/piezas/paso"].includes(p.url)));
  fireEvent.click(v.getByRole("button", { name: /No soy Ana/ }));
  await waitFor(() => assert.equal(screen.queryByRole("dialog"), null));
});

test("pantalla — lo escaneado sin señal por cualquiera se manda solo, a nombre de quien lo hizo", async () => {
  localStorage.setItem("gypi_cola_offline", JSON.stringify([
    { op_id: "a", empleado_id: ANA, url: "/api/piezas/paso", body: { accion: "escanear", codigo: "9", etapa: 1, puesto_empleado_id: ANA } },
    { op_id: "b", empleado_id: GERENTE, url: "/api/piezas/paso", body: { accion: "escanear", codigo: "8", etapa: 1, puesto_empleado_id: GERENTE } },
  ]));
  const pedidos = servidor();
  render(<PuestoScreen slug="acme" />);
  await waitFor(() => assert.deepEqual(pedidos.filter((p) => p.url === "/api/piezas/paso").map((p) => p.body.puesto_empleado_id), [ANA, GERENTE]));
  await waitFor(() => assert.equal(localStorage.getItem("gypi_cola_offline"), "[]"));
});

test("pantalla — celular quitado: lo dice y deja de abrirse solo", async () => {
  localStorage.setItem("gypi_puesto", "acme");
  servidor({ activo: false });
  render(<PuestoScreen slug="acme" />);
  await screen.findByText("Este celular no está fijo en un puesto");
  assert.equal(localStorage.getItem("gypi_puesto"), null);
  render(<IrAlPuesto />); // sin la marca no redirige (jsdom daría error de navegación)
});

test("Equipo — elige el puesto, avisa qué va a pasar y quita un celular", async () => {
  const pedidos = [];
  global.fetch = async (url, o = {}) => {
    pedidos.push([o.method || "GET", String(url), o.body ? JSON.parse(o.body) : null]);
    if (String(url).includes("lista=1")) return Response.json({ ok: true, celulares: [{ id: CEL, etapa: "Canto", desde: "2027-01-04T10:00:00Z" }] });
    if (o.method === "POST") return Response.json({ error: "Sin señal" }, { status: 500 });
    return Response.json({ ok: true });
  };
  render(<ToastProvider><CelularesPuesto slug="acme" etapas={[{ codigo: 1, nombre: "Corte", por_pieza: true }, { codigo: 7, nombre: "Diseño" }]} /></ToastProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Celular fijo por puesto/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Quitar el celular de Canto" }));
  fireEvent.click(await screen.findByRole("button", { name: "Sí, quitar" }));
  await screen.findByText("Todavía no hay ninguno.");
  assert.equal(screen.queryByRole("button", { name: "Diseño" }), null);
  fireEvent.click(screen.getByRole("button", { name: "Corte" }));
  await screen.findByText(/se cierra tu sesión en él/);
  fireEvent.click(screen.getByRole("button", { name: "Dejarlo fijo acá" }));
  await screen.findByText("Sin señal");
  assert.deepEqual(pedidos.slice(1), [["DELETE", `/api/puesto?id=${CEL}`, null], ["POST", "/api/puesto", { etapa: 1 }]], "si no se pudo activar, no cierra la sesión");
  assert.equal(localStorage.getItem("gypi_puesto"), null);
});

test("personasDelPuesto — cuenta también el 2° y 3° puesto de la ficha", () => {
  const r = personasDelPuesto([{ id: 1, nombre: "B" }, { id: 2, nombre: "C", puesto_3_id: "x" }, { id: 3, nombre: "A" }], [{ id: "x" }]);
  assert.deepEqual(r.map((p) => p.id), [2, 3, 1]);
});

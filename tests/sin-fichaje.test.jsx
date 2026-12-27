// tests/sin-fichaje.test.jsx — N14 (auditoría 25/12): con el Fichaje apagado en
// Más → Módulos no queda ninguna pantalla que hable de fichar; prendido, todo
// sigue como estaba.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";

const { seccionesMas } = await import("../app/lib/menuGestion.js");
const { resultadosBusqueda } = await import("../app/lib/buscadorGeneral.js");
const { numerosTablero } = await import("../app/lib/tableroMes.js");
const { pasosActivacion } = await import("../app/lib/onboarding.js");
const { pasosDe } = await import("../app/lib/induccion.js");
const { invalidarCachePlan } = await import("../app/lib/planEnforcement.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const induccion = await import("../app/api/induccion/route.js");
const { AuthContext } = await import("../app/context/AuthContext.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
const { default: AsistenciaReglasScreen } = await import("../app/components/screens/AsistenciaReglasScreen.jsx");
const { default: GeolocalizacionScreen } = await import("../app/geolocalizacion_screen.jsx");
const { default: ResumenSemanalSwitch } = await import("../app/components/ResumenSemanalSwitch.jsx");
const { default: ModuloBloqueado } = await import("../app/components/ModuloBloqueado.jsx");
const { ModalPin } = await import("../app/components/personal/ModalesPersonal.jsx");

afterEach(() => cleanup());

const DUENO = { id: "u1", rol: "gerencial", empresa_id: "e1" };
const CON = { id: "e1", nombre: "Acme", plan_activo: "planta_40", modulos: ["fichaje", "proyectos", "actividad"], modulos_apagados: [] };
const SIN = { ...CON, modulos: ["proyectos", "actividad"], modulos_apagados: ["fichaje"] };
const HABLA = /fich(ar|aje|ada)|tardanza|toleranc|tarde/i;

function pantalla(empresa, hijo) {
  global.fetch = async () => Response.json({ data: [] });
  const valor = { empresa, usuario: DUENO, plantas: [{ id: "p1", nombre: "Planta Central", principal: true }], divisiones: [], updateEmpresa() {} };
  return render(<AuthContext.Provider value={valor}><ToastProvider>{hijo}</ToastProvider></AuthContext.Provider>);
}

test("Más → Configuración — sin fichaje las secciones cambian de nombre y ninguna habla de fichar", () => {
  const de = (empresa) => Object.fromEntries(seccionesMas({ empresa, usuario: DUENO }).map((s) => [s.id, s]));
  const sin = de(SIN);
  assert.equal(sin.asistencia.label, "Tipos de permiso");
  assert.equal(sin.ubicaciones.label, "Plantas");
  for (const s of Object.values(sin)) assert.doesNotMatch(`${s.label} ${s.detalle}`, HABLA);
  const con = de(CON);
  assert.equal(con.asistencia.label, "Reglas de asistencia y permisos");
  assert.equal(con.ubicaciones.detalle, "Dónde se puede fichar");
  assert.deepEqual(Object.keys(sin), Object.keys(con), "no se pierde ninguna sección");
});

test("permisos — sin fichaje quedan los tipos de permiso y no las reglas de llegada tarde", () => {
  pantalla(SIN, <AsistenciaReglasScreen />);
  assert.ok(screen.getByText("Tipos de permiso"));
  assert.equal(screen.queryByText("REGLAS DE ASISTENCIA"), null);
  cleanup();
  pantalla(CON, <AsistenciaReglasScreen />);
  assert.ok(screen.getByText("REGLAS DE ASISTENCIA"));
});

test("plantas — sin fichaje queda la planta, sin puntos ni control de ubicación", async () => {
  const { container } = pantalla(SIN, <GeolocalizacionScreen empresaId="e1" />);
  assert.ok(screen.getByText("Planta Central"));
  assert.equal(screen.queryByText(/De a uno/), null);
  assert.doesNotMatch(container.textContent, HABLA);
  cleanup();
  pantalla(CON, <GeolocalizacionScreen empresaId="e1" />);
  assert.ok(screen.getByText(/De a uno/));
  await screen.findByText(/Creá puntos de fichaje/);
});

test("resumen semanal, PIN y enlaces viejos", () => {
  const { container } = pantalla(SIN, <ResumenSemanalSwitch empresa={SIN} />);
  assert.equal(container.textContent, "");
  cleanup();
  pantalla(CON, <ResumenSemanalSwitch empresa={CON} />);
  assert.ok(screen.getByRole("switch"));
  cleanup();
  const datos = { nombre: "Ana", legajo: 5, pin: "4821" };
  pantalla(SIN, <ModalPin datos={datos} empresa={SIN} onClose={() => {}} />);
  assert.doesNotMatch(screen.getByRole("dialog").textContent, /kiosco/);
  cleanup();
  pantalla(CON, <ModalPin datos={datos} empresa={CON} onClose={() => {}} />);
  assert.match(screen.getByRole("dialog").textContent, /kiosco/);
  cleanup();
  render(<ModuloBloqueado modulo="fichaje" empresa={SIN} rol="gerencial" onVerPlanes={() => {}} />);
  assert.ok(screen.getByText(/lo tiene apagado/));
  assert.equal(screen.queryByText(/Facturación/), null, "lo apagado no se vende");
});

test("buscador, tablero del mes, primeros pasos e inducción", () => {
  const empleados = [{ legajo: 12, nombre: "Juan Gómez" }];
  const ir = (sinFichaje) => resultadosBusqueda("gomez", { empleados, sinFichaje })[0].items[0].accion;
  assert.deepEqual(ir(true), { ir: "equipo", legajo: 12 });
  assert.deepEqual(ir(false), { ir: "historial-fichajes", legajo: 12 });
  assert.equal(numerosTablero({}).length, 8);
  assert.equal(numerosTablero({ sinFichaje: true }).some((n) => n.id === "horas"), false);
  for (const p of pasosActivacion({}, { sinFichaje: true })) assert.doesNotMatch(`${p.titulo} ${p.detalle}`, HABLA);
  assert.equal(pasosActivacion().length, 7);
  assert.equal(pasosDe("operario", [], { sinFichaje: true }).some((p) => p.id === "fichar"), false);
});

test("/api/induccion — se firma sin el paso de fichar solo si la empresa lo apagó", async () => {
  const firmar = async (empresaId, apagado) => {
    invalidarCachePlan(empresaId);
    const pasos = Object.fromEntries(pasosDe("operario", [], { sinFichaje: true }).map((p) => [p.id, { at: "2026-12-26" }]));
    global.fetch = createFetchMock([
      { match: (u) => u.includes("empresa_modulos"), respond: () => ({ status: 200, body: apagado ? [{ modulo: "fichaje", activo: true, apagado: true }] : [] }) },
      { match: (u) => u.includes("select=plan_activo,plan_vence"), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
      ...authPassHandlers(),
      { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ id: "33333333-3333-3333-3333-333333333333", nombre: "Tadeo", rol: "operativo" }] }) },
      { match: (u, o) => u.includes("/rest/v1/induccion_empleado") && (o.method || "GET") === "GET", respond: () => ({ status: 200, body: [{ plantilla: "operario", pasos }] }) },
      { match: (u) => u.includes("/rest/v1/induccion_empleado"), respond: () => ({ status: 201, body: "" }) },
    ]);
    const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId, legajo: 1, rol: "gerencial" });
    const res = await induccion.POST(new Request("http://localhost/api/induccion", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ empleado_id: "33333333-3333-3333-3333-333333333333", firmar: true }) }));
    return res.status;
  };
  assert.equal(await firmar("11111111-1111-1111-1111-111111111111", true), 200);
  assert.equal(await firmar("44444444-4444-4444-4444-444444444444", false), 409);
});

test("buscar una persona sin fichaje abre Equipo con su nombre puesto", async () => {
  const { default: GestionPersonalScreen } = await import("../app/gestion_personal_screen.jsx");
  global.fetch = async () => Response.json({ data: [
    { id: "a", nombre: "Juan Gómez", legajo: 12, activo: true, rol: "operativo" },
    { id: "b", nombre: "Ana Ruiz", legajo: 13, activo: true, rol: "operativo" },
  ] });
  render(<AuthContext.Provider value={{ empresa: SIN, usuario: DUENO, plantas: [], divisiones: [], etapas: [] }}><ToastProvider><GestionPersonalScreen empresaId="e1" buscar="Juan Gómez" /></ToastProvider></AuthContext.Provider>);
  assert.ok(await screen.findByText("Juan Gómez"));
  assert.equal(screen.queryByText("Ana Ruiz"), null);
});

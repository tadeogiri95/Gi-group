// tests/puesta-en-marcha.test.jsx — Cambio 3 de la auditoría del 01/01/2027:
// tarjeta 🚀 Puesta en marcha en el Inicio del titular.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { armarPuestaEnMarcha, mesesACerrar, resumenPuestaEnMarcha } from "../app/lib/puestaEnMarcha.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
afterEach(() => { cleanup(); try { localStorage.clear(); } catch { /* sin localStorage */ } });

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { invalidarCachePlan } = await import("../app/lib/planEnforcement.js");
const { invalidarCacheAccesos } = await import("../app/lib/accesosServidor.js");
const { _limpiarCacheAlcance } = await import("../app/lib/alcance.js");
const api = await import("../app/api/gerencia/puesta-en-marcha/route.js");
const { default: PuestaEnMarcha } = await import("../app/components/PuestaEnMarcha.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const YO = "22222222-2222-2222-2222-222222222222";
const HOY = "2027-01-04";
const ids = (r) => r.map((x) => x.id);

const TODO_MAL = {
  celulares: 0, avisos: { con: 4, total: 31 }, aviso12: false, perfil: false, esencial: { con: 0, total: 11 },
  negativos: 59, cierre: { cerrados: [] }, cuit: { con: 1, total: 103 },
};

test("meses a cerrar: los 2 anteriores, cruzando el año", () => {
  assert.deepEqual(mesesACerrar("2027-01-04"), ["2026-11", "2026-12"]);
  assert.deepEqual(mesesACerrar("2027-03-31"), ["2027-01", "2027-02"]);
  assert.deepEqual(mesesACerrar("2027-02-01"), ["2026-12", "2027-01"]);
});

test("armar: cada renglón con su estado, su texto y a dónde va", () => {
  const r = armarPuestaEnMarcha(TODO_MAL, HOY);
  assert.deepEqual(ids(r), ["celulares", "avisos", "aviso12", "perfil", "esencial", "negativos", "cierre", "cuit"]);
  assert.ok(r.every((x) => !x.listo && x.ir && x.titulo && x.texto));
  const por = Object.fromEntries(r.map((x) => [x.id, x]));
  assert.match(por.avisos.texto, /4 de 31 personas/);
  assert.match(por.negativos.texto, /59 artículos en negativo/);
  assert.equal(por.negativos.filtro, "revisar:negativos");
  assert.match(por.cierre.texto, /Falta cerrar noviembre y diciembre/);
  assert.equal(por.cierre.ir, "finanzas:fin-cierre");
  assert.equal(por.perfil.ir, "config:accesos");
  assert.deepEqual(resumenPuestaEnMarcha(r), { listos: 0, total: 8 });
});

test("armar: se tilda solo cuando queda listo; lo que no se leyó no sale", () => {
  const r = armarPuestaEnMarcha({
    celulares: 4, avisos: { con: 25, total: 31 }, aviso12: true, perfil: true, esencial: { con: 1, total: 11 },
    negativos: 0, cierre: { cerrados: ["2026-11", "2026-12"] }, cuit: { con: 90, total: 103 },
  }, HOY);
  assert.ok(r.every((x) => x.listo), JSON.stringify(r.filter((x) => !x.listo)));
  assert.match(r.find((x) => x.id === "cierre").texto, /Los últimos 2 meses/);
  const parcial = armarPuestaEnMarcha({ ...TODO_MAL, avisos: { con: 24, total: 31 }, cierre: { cerrados: ["2026-11"] }, negativos: null, cuit: null }, HOY);
  assert.equal(parcial.find((x) => x.id === "avisos").listo, false, "24 de 31 no llega al 80 %");
  assert.match(parcial.find((x) => x.id === "cierre").texto, /Falta cerrar diciembre\./);
  assert.ok(!ids(parcial).includes("negativos") && !ids(parcial).includes("cuit"));
});

// ─── Servidor ───

function mock({ accesos = null, modulos = [] } = {}) {
  invalidarCachePlan(E);
  invalidarCacheAccesos(E);
  _limpiarCacheAlcance();
  const leidos = [];
  const tablas = {
    empleados: [
      { id: YO, legajo: 1, rol: "gerencial" }, { id: "o1", legajo: 2, rol: "administrativo" },
      { id: "o2", legajo: 3, rol: "gerencial" }, { id: "p1", legajo: 4, rol: "operativo" },
    ],
    sesiones: [{ id: 9 }],
    push_tokens: [{ legajo: 1 }, { legajo: 4 }],
    articulos_stock: [{ sku: "A" }, { sku: "B" }],
    fin_meses_cerrados: [{ mes: "2026-11" }],
    fin_clientes: [{ cuit: "20-12345678-9" }, { cuit: "" }, { cuit: null }],
  };
  global.fetch = createFetchMock([
    ...(accesos ? [{ match: (u) => u.includes("/rest/v1/accesos_personas"), respond: () => ({ status: 200, body: accesos }) }] : []),
    ...authPassHandlers(),
    { match: (u) => /\/rest\/v1\/empresa\?/.test(u) && !/email_verificado/.test(u), respond: () => ({ status: 200, body: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: modulos }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: (u) => {
      const url = decodeURIComponent(u);
      if (url.includes("clave=eq.aviso_escaneo")) return { status: 200, body: [{ valor: { activo: true } }] };
      if (url.includes("clave=like.modo_esencial_")) return { status: 200, body: [{ clave: "modo_esencial_o1", valor: { activo: true } }, { clave: `modo_esencial_${YO}`, valor: { activo: true } }] };
      return { status: 200, body: [] };
    } },
    { match: (u) => /\/rest\/v1\//.test(u), respond: (u) => {
      const url = decodeURIComponent(u);
      leidos.push(url);
      const tabla = /\/rest\/v1\/([a-z_]+)/.exec(url)[1];
      return { status: 200, body: tablas[tabla] || [] };
    } },
  ]);
  return { leidos };
}

const pedir = async (rol) => {
  const { token } = await signAccessToken({ empleadoId: YO, empresaId: E, legajo: 1, rol });
  return api.GET(new Request("http://localhost/api/gerencia/puesta-en-marcha", { headers: { Authorization: `Bearer ${token}` } }));
};

test("/api/gerencia/puesta-en-marcha — el titular ve los renglones con sus cuentas", async () => {
  const { leidos } = mock();
  const r = await pedir("gerencial");
  assert.equal(r.status, 200);
  const por = Object.fromEntries((await r.json()).renglones.map((x) => [x.id, x]));
  assert.equal(por.celulares.listo, true, "hay 1 celular de puesto");
  assert.match(por.avisos.texto, /2 de 4 personas/);
  assert.equal(por.aviso12.listo, true);
  assert.equal(por.perfil.listo, false);
  assert.match(por.esencial.texto, /1 de 2 personas de la oficina/, "sin contar al titular");
  assert.match(por.negativos.texto, /2 artículos/);
  assert.equal(por.cierre.listo, false);
  assert.match(por.cuit.texto, /1 de 3 clientes/);
  assert.ok(leidos.every((u) => u.includes(`empresa_id=eq.${E}`)), "todo filtrado por empresa");
});

test("/api/gerencia/puesta-en-marcha — otro Dueño que no es titular, administración y operarios no", async () => {
  mock({ accesos: [{ empleado_id: "otro", es_titular: true, puede_configurar: true, modulos_ocultos: [] }] });
  assert.equal((await pedir("gerencial")).status, 403);
  mock();
  assert.equal((await pedir("administrativo")).status, 403);
  mock();
  assert.equal((await pedir("operativo")).status, 403);
});

// ─── Pantalla ───

const EMPRESA = { id: E, acceso: { titular: true } };
function mockPantalla(renglones) {
  global.fetch = async (url) => {
    if (String(url).includes("/api/gerencia/puesta-en-marcha")) return new Response(JSON.stringify({ ok: true, renglones }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
}

test("pantalla: lo que falta con su botón, lo listo en una línea; Ir lleva al lugar", async () => {
  const renglones = armarPuestaEnMarcha({ ...TODO_MAL, celulares: 2 }, HOY);
  mockPantalla(renglones);
  const fui = [];
  render(<PuestaEnMarcha empresa={EMPRESA} usuario={{ rol: "gerencial" }} goto={(x) => fui.push(x)} />);
  assert.ok(await screen.findByText("🚀 Puesta en marcha · 1 de 8 listos"));
  assert.ok(screen.getByText(/✓ Listo: Celular fijo en cada puesto/));
  fireEvent.click(screen.getByRole("button", { name: "Ir a: Meses cerrados en Finanzas" }));
  assert.deepEqual(fui, ["finanzas:fin-cierre"]);
});

test("pantalla: con todo listo no se ve; Ocultar la saca por 7 días; solo el titular", async () => {
  const listos = armarPuestaEnMarcha({ celulares: 1, avisos: null, aviso12: true, perfil: true, esencial: null, negativos: 0, cierre: null, cuit: null }, HOY);
  mockPantalla(listos);
  render(<PuestaEnMarcha empresa={EMPRESA} usuario={{ rol: "gerencial" }} />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(screen.queryByLabelText("Puesta en marcha"), null);
  cleanup();
  mockPantalla(armarPuestaEnMarcha(TODO_MAL, HOY));
  render(<PuestaEnMarcha empresa={EMPRESA} usuario={{ rol: "gerencial" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Ocultar por 7 días" }));
  await waitFor(() => assert.equal(screen.queryByLabelText("Puesta en marcha"), null));
  cleanup();
  render(<PuestaEnMarcha empresa={EMPRESA} usuario={{ rol: "gerencial" }} />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(screen.queryByLabelText("Puesta en marcha"), null, "sigue oculta");
  localStorage.clear();
  cleanup();
  let pidio = false;
  global.fetch = async () => { pidio = true; return new Response("{}", { status: 200 }); };
  render(<PuestaEnMarcha empresa={{ id: E, acceso: { titular: false } }} usuario={{ rol: "gerencial" }} />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(pidio, false, "si no es el titular ni pregunta");
});

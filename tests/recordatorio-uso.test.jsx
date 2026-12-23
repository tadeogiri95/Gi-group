// tests/recordatorio-uso.test.jsx — U2 (auditoría 22/12): recordatorio de los
// miércoles al celular de quien lleva una semana sin cargar nada. Sin migración.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { armarUso } from "../app/lib/usoEquipo.js";
import { aQuienRecordar, textoRecordatorio, tocaRecordar } from "../app/lib/recordatorioUso.js";
import { recordarUso } from "../app/lib/recordatorioUsoServidor.js";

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
const MIERCOLES = "2026-12-23";
const vieja = "2026-01-01T12:00:00Z";
const GENTE = [
  { id: "a", legajo: 1, nombre: "Ana", rol: "operativo", created_at: vieja }, // cargó
  { id: "b", legajo: 2, nombre: "Beto", rol: "operativo", created_at: vieja }, // cargó hace 15 días
  { id: "c", legajo: 3, nombre: "Caro", rol: "administrativo", created_at: vieja }, // nunca, sin celular
  { id: "d", legajo: 4, nombre: "Dani", rol: "gerencial", created_at: vieja },
  { id: "v", legajo: 5, nombre: "Vera", rol: "operativo", created_at: vieja }, // de vacaciones
  { id: "n", legajo: 6, nombre: "Nico", rol: "operativo", created_at: "2026-12-21T12:00:00Z" }, // recién entró
];
const VACACIONES = [{ empleado_id: "v", fecha: "2026-12-20", fecha_hasta: "2027-01-05" }];
const PASOS = [{ quien: "a", at: "2026-12-22T12:00:00Z" }];
const STOCK = [{ quien: "b", at: "2026-12-08T12:00:00Z" }];

test("a quién — sin cargas en 7 días; ni gerencia, ni vacaciones, ni quien recién entró", () => {
  const periodos = armarUso({ hoy: MIERCOLES, empleados: GENTE, vacaciones: VACACIONES, eventos: [
    { tipo: "piezas", empleado_id: "a", at: PASOS[0].at }, { tipo: "stock", empleado_id: "b", at: STOCK[0].at },
  ] });
  const para = aQuienRecordar({ hoy: MIERCOLES, empleados: GENTE, periodos, conCelular: new Set(["2"]) });
  assert.deepEqual(para.map((p) => [p.id, p.celular, p.suele]), [["b", true, "stock"], ["c", false, null]]);
  assert.match(textoRecordatorio(para[0]).body, /Mover stock/);
  assert.match(textoRecordatorio(para[1]).body, /qué te toca hoy/);
  assert.deepEqual([tocaRecordar(MIERCOLES), tocaRecordar("2026-12-24")], [true, false]);
});

function mock({ activo = true, tokens = [{ legajo: 2, token: "t2" }, { legajo: 1, token: "t1" }], falla = null, cfg = true } = {}) {
  const escritos = [];
  const tablas = { empleados: GENTE, pasos_pieza: PASOS, movimientos_stock: STOCK, config_sistema: cfg ? [{ clave: "recordatorio_uso", valor: { activo } }] : [] };
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/rest/v1/config_sistema") && ["POST", "PATCH"].includes(o?.method), respond: (u, o) => {
      escritos.push({ url: decodeURIComponent(u), metodo: o.method, body: JSON.parse(o.body) });
      return { status: 200, body: [{}] };
    } },
    { match: (u) => u.includes("/rest/v1/empresa?") || u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/push_tokens"), respond: (u) => {
      const m = /legajo=in\.\(([^)]*)\)/.exec(decodeURIComponent(u));
      return { status: 200, body: m ? tokens.filter((t) => m[1].split(",").includes(String(t.legajo))) : tokens };
    } },
    { match: (u) => /select=.*(at|area|fecha_hasta|rotado_en|valor|clave)/.test(decodeURIComponent(u)) && !/select=id,activo/.test(decodeURIComponent(u)), respond: (u) => {
      const tabla = /\/rest\/v1\/([a-z_]+)/.exec(u)[1];
      if (tabla === falla) return { status: 400, body: { message: "no existe" } };
      if (tabla === "solicitudes") return { status: 200, body: u.includes("tipo=eq.vacaciones") ? VACACIONES : [] };
      return { status: 200, body: tablas[tabla] || [] };
    } },
    ...authPassHandlers(),
  ]);
  const enviados = [];
  return { escritos, enviados, messaging: { send: async (m) => { enviados.push(m); } } };
}
const EMPRESA = { id: E, slug: "gi" };

test("cron — el miércoles le llega solo a quien no cargó y tiene celular", async () => {
  const m = mock();
  assert.deepEqual(await recordarUso(EMPRESA, MIERCOLES, m), { avisado: true, push: 1 });
  assert.deepEqual(m.enviados.map((x) => [x.token, x.data.url]), [["t2", "/gi"]]);
});

test("cron — otro día, apagado o sin configurar no manda nada", async () => {
  let m = mock();
  assert.equal(await recordarUso(EMPRESA, "2026-12-22", m), null);
  m = mock({ activo: false });
  assert.equal(await recordarUso(EMPRESA, MIERCOLES, m), null);
  m = mock({ cfg: false });
  assert.equal(await recordarUso(EMPRESA, MIERCOLES, m), null);
  assert.equal(m.enviados.length, 0);
});

test("cron — si no pudo leer un módulo, no reta a nadie por error", async () => {
  const m = mock({ falla: "movimientos_stock" });
  assert.deepEqual(await recordarUso(EMPRESA, MIERCOLES, m), { avisado: false, push: 0 });
  assert.equal(m.enviados.length, 0);
});

async function pedir(metodo, body, rol = "gerencial") {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 4, rol });
  return api[metodo](new Request("http://localhost/api/reportes/uso-equipo", { method: metodo, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
}

test("ruta — solo gerencia lo prende; se guarda para su empresa", async () => {
  let m = mock({ cfg: false });
  assert.equal((await pedir("POST", { accion: "activar" }, "administrativo")).status, 403);
  assert.equal((await pedir("POST", { accion: "otra" })).status, 400);
  assert.equal(m.escritos.length, 0);
  assert.equal((await (await pedir("POST", { accion: "activar" })).json()).activo, true);
  assert.deepEqual(m.escritos[0].body, { empresa_id: E, clave: "recordatorio_uso", valor: { activo: true } });
  m = mock();
  assert.equal((await (await pedir("POST", { accion: "desactivar" })).json()).activo, false);
  assert.equal(m.escritos[0].metodo, "PATCH");
  assert.ok(m.escritos[0].url.includes(`empresa_id=eq.${E}`));
});

test("ruta — el tablero trae el recordatorio sin la dirección de ningún celular", async () => {
  mock();
  const texto = await (await pedir("GET")).text();
  const { recordatorio } = JSON.parse(texto);
  assert.equal(recordatorio.activo, true);
  assert.ok(recordatorio.para.every((p) => Object.keys(p).join() === "id,nombre,celular"));
  assert.doesNotMatch(texto, /"t2"/);
});

test("pantalla — prender y probar en el celular", async () => {
  const periodos = armarUso({ hoy: MIERCOLES, empleados: GENTE });
  const recordatorio = { activo: false, para: [{ id: "b", nombre: "Beto", celular: true }, { id: "c", nombre: "Caro", celular: false }] };
  const pedidos = [];
  global.fetch = async (_u, o) => {
    if (o?.method !== "POST") return new Response(JSON.stringify({ ok: true, hoy: MIERCOLES, periodos, sin_dato: [], recordatorio }));
    const { accion } = JSON.parse(o.body);
    pedidos.push(accion);
    return new Response(JSON.stringify(accion === "probar" ? { ok: true, enviados: pedidos.length > 2 ? 1 : 0 } : { ok: true, activo: true }));
  };
  render(<UsoEquipo />);
  assert.ok(await screen.findByText(/Hoy les tocaría a 2: 1 con los avisos activados en el celular y 1 sin activar/));
  fireEvent.click(screen.getByRole("button", { name: "Prender el recordatorio" }));
  assert.ok(await screen.findByText(/Recordatorio de los miércoles: prendido/));
  fireEvent.click(screen.getByRole("button", { name: "Probar en mi celular" }));
  assert.match((await screen.findByRole("alert")).textContent, /tocá Activar/);
  fireEvent.click(screen.getByRole("button", { name: "Probar en mi celular" }));
  assert.match((await screen.findByRole("status")).textContent, /Aviso enviado/);
  assert.deepEqual(pedidos, ["activar", "probar", "probar"]);
});

// tests/termometro-uso.test.jsx — U10 (auditoría 25/12): termómetro de uso en
// el Inicio y aviso del mediodía al supervisor de la etapa que no escaneó.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { armarTermometro, avisosDeEscaneo, enLista, estadoTermometro, etapasDeEscaneo, etapasSinEscanear, gentePorEtapa, supervisoresDe, tramosSemana } from "../app/lib/termometroUso.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const { avisarSinEscaneo, avisarSinEscaneoATodas } = await import("../app/lib/termometroUsoServidor.js");
const { invalidarCachePlan } = await import("../app/lib/planEnforcement.js");
const { _limpiarCacheAlcance } = await import("../app/lib/alcance.js");
const termometro = await import("../app/api/gerencia/termometro/route.js");
const uso = await import("../app/api/reportes/uso-equipo/route.js");
const { default: TermometroUso } = await import("../app/components/TermometroUso.jsx");
const { default: UsoEquipo } = await import("../app/components/UsoEquipo.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const EMPRESA = { id: E, slug: "gi" };
const HOY = "2027-01-06"; // miércoles
const etapa = (codigo, nombre, mas = {}) => ({ codigo, nombre, orden: codigo, activa: true, por_pieza: true, ...mas });
const ETAPAS = [etapa(1, "Corte"), etapa(10, "Canto"), etapa(2, "Armado"), etapa(6, "Instalación")];
// Corte → Supervisión; Armado → Coordinación (sin nadie) → Supervisión; Canto sin puesto cargado
const PUESTOS = [
  { id: "ger", etapa_codigo: null, reporta_a: null },
  { id: "sup", etapa_codigo: null, reporta_a: "ger" },
  { id: "coo", etapa_codigo: null, reporta_a: "sup" },
  { id: "cor", etapa_codigo: 1, reporta_a: "sup" },
  { id: "arm", etapa_codigo: 2, reporta_a: "coo" },
];
const GENTE = [
  { id: "g", legajo: 1, nombre: "Gabi", rol: "gerencial", puesto_id: "ger" },
  { id: "s", legajo: 2, nombre: "Sol", rol: "administrativo", puesto_id: "sup" },
  { id: "c", legajo: 3, nombre: "Caro", rol: "operativo", puesto_planta: "e1", puesto_id: "cor", puesto_2_id: "arm" },
  { id: "a", legajo: 4, nombre: "Ale", rol: "operativo", puesto_planta: "e2", puesto_id: "arm" },
];
const ids = (xs) => xs.map((x) => x.id);

// ─── Reglas ───

test("la semana se compara con la pasada a la misma altura, en hora argentina", () => {
  const ahora = new Date("2027-01-06T15:00:00Z"); // miércoles 12:00
  const t = tramosSemana(ahora);
  assert.equal(new Date(t.lunes).toISOString(), "2027-01-04T03:00:00.000Z");
  const domingo = tramosSemana(new Date("2027-01-11T02:00:00Z")); // domingo 23:00 en Argentina
  assert.equal(new Date(domingo.lunes).toISOString(), "2027-01-04T03:00:00.000Z");

  const at = (created_at, e = 1) => ({ etapa: e, created_at });
  const filas = armarTermometro({
    etapas: ETAPAS, ahora,
    pasos: [at("2027-01-04T12:00:00Z"), at("2026-12-30T14:00:00Z"), at("2026-12-28T12:00:00Z"), at("2026-12-30T16:00:00Z"), at("2027-01-05T12:00:00Z", 6)],
    retiros: [], conteos: null, caja: null,
  });
  assert.deepEqual(filas.map((f) => [f.label, f.ahora, f.antes]), [
    ["Escaneos de Corte", 1, 2], ["Escaneos de Armado", 0, 0], ["Escaneos de Canto", 0, 0], ["Retiros de stock", 0, 0],
  ], "sin instalación; lo que no se pudo leer no aparece");
  assert.deepEqual([[1, 2], [0, 0], [0, 5], [3, 3]].map(([a, b]) => estadoTermometro({ ahora: a, antes: b })), ["baja", "sin", "sin", "bien"]);
});

test("supervisor de la etapa — el del organigrama; si no hay nadie o no vino, se sube; sin organigrama, gerencia", () => {
  assert.deepEqual(ids(supervisoresDe(1, GENTE, PUESTOS)), ["s"]);
  assert.deepEqual(ids(supervisoresDe(2, GENTE, PUESTOS)), ["s"], "Coordinación no tiene a nadie");
  assert.deepEqual(ids(supervisoresDe(1, GENTE, PUESTOS, new Set(["s"]))), ["g"]);
  assert.deepEqual(ids(supervisoresDe(10, GENTE, PUESTOS)), ["g"]);
  const enRonda = [{ id: "x", etapa_codigo: 1, reporta_a: "y" }, { id: "y", etapa_codigo: null, reporta_a: "x" }];
  assert.deepEqual(ids(supervisoresDe(1, GENTE, enRonda)), ["g"], "un organigrama en ronda no lo cuelga");
});

test("etapas sin escanear — no cuenta la que cargó ni la que tiene a toda su gente afuera", () => {
  assert.deepEqual(ids(gentePorEtapa(1, GENTE, PUESTOS)), ["c"]);
  assert.deepEqual(etapasDeEscaneo([...ETAPAS, etapa(3, "Vieja", { activa: false }), etapa(4, "Lijado", { por_pieza: false })]).map((x) => x.nombre), ["Corte", "Armado", "Canto"]);
  const sin = (mas) => etapasSinEscanear({ etapas: ETAPAS, empleados: GENTE, puestos: PUESTOS, ...mas }).map((x) => x.nombre);
  assert.deepEqual(sin({}), ["Corte", "Armado", "Canto"]);
  assert.deepEqual(sin({ conCarga: new Set([1]) }), ["Armado", "Canto"]);
  assert.deepEqual(sin({ ausentes: new Set(["a"]) }), ["Corte", "Canto"]);
});

test("avisos — uno por persona con todas sus etapas; sin celular en el supervisor, le llega a gerencia", () => {
  const base = { sinEscanear: ETAPAS.slice(0, 3), empleados: GENTE, puestos: PUESTOS };
  const con = avisosDeEscaneo({ ...base, conCelular: new Set(["1", "2"]) });
  assert.deepEqual(con.map((a) => [a.legajos[0], a.title]), [["2", "Hoy nadie escaneó en Corte y Armado"], ["1", "Hoy nadie escaneó en Canto"]]);
  assert.doesNotMatch(con[0].body, /avisale vos/);
  const [solo, ...otros] = avisosDeEscaneo({ ...base, sinEscanear: [ETAPAS[0]], conCelular: new Set(["1"]) });
  assert.deepEqual([solo.legajos, otros.length], [["1"], 0]);
  assert.match(solo.body, /Sol no tiene los avisos en el celular: avisale vos/);
  assert.deepEqual(avisosDeEscaneo({ ...base, conCelular: new Set() }), []);
  assert.equal(enLista(["a", "b", "c"]), "a, b y c");
});

// ─── Servidor ───

function mock({ pasos = [], solicitudes = [], tokens = [{ legajo: 2, token: "t2" }, { legajo: 1, token: "t1" }], cfg = [{ clave: "aviso_escaneo", empresa_id: E, valor: { activo: true } }], falla = null, supervisor = true } = {}) {
  invalidarCachePlan(E);
  _limpiarCacheAlcance();
  const escritos = [], leidos = [], enviados = [];
  const tablas = { pasos_pieza: pasos, solicitudes, empleados: GENTE, puestos_trabajo: PUESTOS, etapas: ETAPAS };
  global.fetch = createFetchMock([
    { match: (u) => u.includes("solo_su_division"), respond: () => ({ status: 200, body: [{ solo_su_division: supervisor }] }) },
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/config_sistema") && ["POST", "PATCH"].includes(o?.method), respond: (u, o) => { escritos.push([o.method, JSON.parse(o.body)]); return { status: 200, body: [{}] }; } },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: (u) => ({ status: 200, body: u.includes("clave=eq.aviso_escaneo") ? cfg : [] }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=in."), respond: () => ({ status: 200, body: [EMPRESA] }) },
    { match: (u) => /\/rest\/v1\/empresa\?/.test(u) && !/email_verificado/.test(u), respond: () => ({ status: 200, body: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/push_tokens"), respond: (u) => {
      const m = /legajo=in\.\(([^)]*)\)/.exec(decodeURIComponent(u));
      return { status: 200, body: m ? tokens.filter((t) => m[1].split(",").includes(String(t.legajo))) : tokens };
    } },
    { match: (u) => /\/rest\/v1\//.test(u) && !/select=id,activo/.test(decodeURIComponent(u)), respond: (u) => {
      const url = decodeURIComponent(u);
      const tabla = /\/rest\/v1\/([a-z_]+)/.exec(url)[1];
      leidos.push(url);
      if (tabla === falla) return { status: 400, body: { message: "no existe" } };
      const cod = /etapa=eq\.(\d+)/.exec(url)?.[1];
      return { status: 200, body: (tablas[tabla] || []).filter((f) => !cod || String(f.etapa) === cod) };
    } },
  ]);
  return { escritos, leidos, enviados, messaging: { send: async (m) => { enviados.push(m); } } };
}
const paso = (e) => ({ id: e, etapa: e, created_at: "2027-01-06T12:00:00Z" });

test("aviso del mediodía — le llega a cada supervisor por las etapas que no escanearon", async () => {
  const m = mock({ pasos: [paso(1)] });
  assert.deepEqual(await avisarSinEscaneo(EMPRESA, HOY, m), { etapas: 2, push: 2 });
  assert.deepEqual(m.enviados.map((x) => [x.token, x.notification.title]), [["t2", "Hoy nadie escaneó en Armado"], ["t1", "Hoy nadie escaneó en Canto"]]);
  assert.equal(m.enviados[0].data.url, "/gi");
});

test("aviso del mediodía — no sale en feriado, con todo escaneado, ni si no se pudo leer algo", async () => {
  let m = mock();
  await avisarSinEscaneo(EMPRESA, "2027-01-01", m);
  assert.equal(m.enviados.length, 0);
  m = mock({ pasos: [paso(1), paso(2), paso(10)] });
  await avisarSinEscaneo(EMPRESA, HOY, m);
  assert.equal(m.enviados.length, 0);
  m = mock({ falla: "lados_pieza" });
  await assert.rejects(avisarSinEscaneo(EMPRESA, HOY, m));
  assert.equal(await avisarSinEscaneoATodas(HOY, m), 0, "una empresa que falla no corta el cron");
  assert.equal(m.enviados.length, 0);
});

test("aviso del mediodía — de vacaciones no avisa por esa etapa; apagado no lee nada más", async () => {
  const fuera = ["c", "a"].map((empleado_id) => ({ empleado_id, tipo: "vacaciones", estado: "aprobado", fecha: "2027-01-04", fecha_hasta: "2027-01-08" }));
  let m = mock({ solicitudes: fuera });
  assert.equal(await avisarSinEscaneoATodas(HOY, m), 1);
  assert.deepEqual(m.enviados.map((x) => x.notification.title), ["Hoy nadie escaneó en Canto"]);
  m = mock({ cfg: [] });
  assert.equal(await avisarSinEscaneoATodas(HOY, m), 0);
  assert.equal(m.leidos.length, 0);
});

const pedir = async (api, metodo, url, rol, body) => {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol });
  return api[metodo](new Request(`http://localhost${url}`, { method: metodo, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
};

test("/api/gerencia/termometro — Dueño y supervisor sí, los demás no; Mi caja solo el Dueño", async () => {
  mock();
  const r = await pedir(termometro, "GET", "/api/gerencia/termometro", "gerencial");
  assert.equal(r.status, 200);
  assert.deepEqual(ids((await r.json()).renglones), ["etapa-1", "etapa-2", "etapa-10", "retiros", "conteos", "caja"]);
  mock();
  const s = await pedir(termometro, "GET", "/api/gerencia/termometro", "administrativo");
  assert.ok(!ids((await s.json()).renglones).includes("caja"));
  mock({ supervisor: false });
  assert.equal((await pedir(termometro, "GET", "/api/gerencia/termometro", "administrativo")).status, 403);
  mock();
  assert.equal((await pedir(termometro, "GET", "/api/gerencia/termometro", "operativo")).status, 403);
  mock({ falla: "conteos_stock" });
  const f = await pedir(termometro, "GET", "/api/gerencia/termometro", "gerencial");
  assert.ok(!ids((await f.json()).renglones).includes("conteos"));
});

test("/api/reportes/uso-equipo — prende y apaga el aviso sin tocar el recordatorio", async () => {
  let m = mock({ cfg: [] });
  const r = await pedir(uso, "POST", "/api/reportes/uso-equipo", "gerencial", { accion: "escaneo_activar" });
  assert.deepEqual(await r.json(), { ok: true, activo: true });
  assert.deepEqual(m.escritos, [["POST", { empresa_id: E, clave: "aviso_escaneo", valor: { activo: true } }]]);
  m = mock();
  assert.equal((await (await pedir(uso, "POST", "/api/reportes/uso-equipo", "gerencial", { accion: "escaneo_desactivar" })).json()).activo, false);
  assert.deepEqual(m.escritos, [["PATCH", { valor: { activo: false } }]]);
  m = mock();
  assert.equal((await pedir(uso, "POST", "/api/reportes/uso-equipo", "administrativo", { accion: "escaneo_activar" })).status, 403);
});

// ─── Pantallas ───

test("Inicio — muestra cada cosa contra la semana pasada; el botón va a Uso de Gypi; el operario no lo ve", async () => {
  const idas = [];
  let pedidos = 0;
  global.fetch = async () => { pedidos++; return Response.json({ renglones: [{ id: "etapa-1", icono: "🔍", label: "Escaneos de Corte", ahora: 0, antes: 1200 }, { id: "caja", icono: "💵", label: "Mi caja", ahora: 4, antes: 2 }] }); };
  render(<TermometroUso usuario={{ rol: "gerencial" }} goto={(d) => idas.push(d)} />);
  await screen.findByText("Semana pasada: 1.200");
  assert.ok(screen.getByText("Nadie cargó"));
  assert.ok(screen.getByText("✓ Al día"));
  fireEvent.click(screen.getByRole("button", { name: "Ver quién carga y quién no" }));
  assert.deepEqual(idas, ["equipo:uso"]);
  cleanup();
  pedidos = 0;
  render(<TermometroUso usuario={{ rol: "operativo" }} />);
  assert.equal(pedidos, 0);
});

test("Uso de Gypi — dice a quién le llega cada etapa y prende el aviso", async () => {
  let mandado = null;
  const periodo = { desde: HOY, personas: [], usos: [] };
  const aviso_escaneo = { activo: false, etapas: [{ codigo: 1, nombre: "Corte", para: [{ id: "s", nombre: "Sol", celular: false }] }] };
  global.fetch = async (u, o = {}) => {
    if (o.method === "POST") { mandado = JSON.parse(o.body); return Response.json({ ok: true, activo: true }); }
    return Response.json({ hoy: HOY, periodos: { 7: periodo, 30: periodo }, sin_dato: [], recordatorio: null, celulares: null, aviso_escaneo });
  };
  render(<UsoEquipo />);
  await screen.findByText("⏰ Aviso del mediodía al supervisor: apagado");
  assert.ok(screen.getByText(/Sol \(sin avisos en el celular\)/));
  assert.ok(screen.getByText(/le llega a gerencia/));
  fireEvent.click(screen.getByRole("button", { name: "Prender el aviso" }));
  await waitFor(() => assert.ok(screen.getByText("⏰ Aviso del mediodía al supervisor: prendido")));
  assert.deepEqual(mandado, { accion: "escaneo_activar" });
});

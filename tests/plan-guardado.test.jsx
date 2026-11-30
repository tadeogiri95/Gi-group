// tests/plan-guardado.test.jsx — Planificación de la producción, parte 41
// (migración 138): gerencia guarda el plan como borrador o lo confirma, y la
// planta lo ve en solo lectura (📅 Plan de la semana).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { cuerpoPlan, planPorDia, planEsDeMiDivision } from "../app/lib/planGuardado.js";
import { planProduccionBody } from "../app/lib/schemas.ts";
import { stripUnallowedFields } from "../app/lib/validate.ts";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { hoyArg } from "../app/lib/dates.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => { cleanup(); localStorage.clear(); });

const { AuthContext } = await import("../app/context/AuthContext.jsx");
const { default: PlanificacionScreen } = await import("../app/components/PlanificacionScreen.jsx");
const { default: PlanSemana } = await import("../app/components/PlanSemana.jsx");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/planificacion/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const DIVISIONES = [{ id: "d-m", clave: "MUE", label: "Muebles" }, { id: "d-h", clave: "HER", label: "Herrería" }];

const CUERPO = {
  tipo: "semana", desde: "2026-10-25", hasta: "2026-10-31", estado: "confirmado", division_id: "d-m",
  horas_necesarias: 12, horas_disponibles: 40, horas_extra: 0, dias_extra: [], pendientes: [],
  items: [{ ot: "7473", etapa: "corte", fecha: "2026-10-26", horas: 6, orden: 0 }],
};

test("prioridad — el arreglo de la parte 38: ahora pasa por /api/data", () => {
  assert.deepEqual(stripUnallowedFields({ prioridad: 3, otra: 1 }, "proyectos", "PATCH"), { prioridad: 3 });
});

test("cuerpoPlan — junta tramos del mismo día, redondea y pasa la validación", () => {
  const plan = {
    segmentos: [
      { id: 1, ot: "7473", etapa: "corte", fecha: "2026-10-26", gente: 2.04 },
      { id: 1, ot: "7473", etapa: "corte", fecha: "2026-10-26", gente: 1 },
      { id: 2, ot: "7500", etapa: "armado", fecha: "2026-10-27", gente: 4 },
    ],
    pendientes: [{ id: 2, ot: "7500", etapa: "armado", gente: 1.26 }],
    diasExtra: [{ fecha: "2026-10-31", horas: 3.33 }],
  };
  const ots = [{ id: 2 }, { id: 1 }];
  const c = cuerpoPlan({ per: { tipo: "semana", desde: "2026-10-25", hasta: "2026-10-31" }, plan, carga: { necesarias: 8.04, disponibles: 40 }, division: DIVISIONES[0], ots, estado: "borrador" });
  assert.deepEqual(c.items, [
    { ot: "7473", etapa: "corte", fecha: "2026-10-26", horas: 3.04, orden: 1 }, // 2 decimales: el Gantt rearma el plan con estas horas
    { ot: "7500", etapa: "armado", fecha: "2026-10-27", horas: 4, orden: 0 },
  ]);
  assert.equal(c.horas_extra, 3.3);
  assert.deepEqual(c.pendientes, [{ ot: "7500", horas: 1.3 }]);
  assert.equal(planProduccionBody.safeParse(c).success, true);
});

test("planPorDia y planEsDeMiDivision", () => {
  const dias = planPorDia([
    { ot: "B", etapa: "armado", fecha: "2026-10-27", horas: 2, orden: 1 },
    { ot: "A", etapa: "canteado", fecha: "2026-10-26", horas: 3, orden: 0 },
    { ot: "A", etapa: "corte", fecha: "2026-10-26", horas: 5, orden: 0 },
  ]);
  assert.deepEqual(dias.map((d) => d.fecha), ["2026-10-26", "2026-10-27"]);
  assert.deepEqual(dias[0].ots[0].etapas.map((e) => e.id), ["corte", "canteado"]);
  assert.equal(planEsDeMiDivision({ division_id: "d-m" }, DIVISIONES, "MUEBLES"), true);
  assert.equal(planEsDeMiDivision({ division_id: "d-m" }, DIVISIONES, "Herrería"), false);
  assert.equal(planEsDeMiDivision({ division_id: null }, DIVISIONES, "Herrería"), true);
  assert.equal(planEsDeMiDivision(null, DIVISIONES, "Muebles"), false);
});

// ─── Servidor ───

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}

function req(t, { body, query = "" } = {}) {
  return new Request(`http://localhost/api/planificacion${query}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function mockRuta({ previo = null, planes = [], items = [], sin138 = false, sin143 = false } = {}) {
  const escrito = [];
  const leido = [];
  const falta = { status: 404, body: { message: 'relation "public.planes_produccion" does not exist' } };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/planes_produccion") || u.includes("/rest/v1/plan_produccion_items"),
      respond: (u, o) => {
        if (sin138) return falta;
        const metodo = o?.method || "GET";
        if (metodo === "GET") {
          leido.push(u);
          if (u.includes("plan_produccion_items")) return { status: 200, body: items };
          if (u.includes("estado=eq.confirmado")) return { status: 200, body: planes };
          return { status: 200, body: previo ? [previo] : [] };
        }
        const body = o.body ? JSON.parse(o.body) : null;
        escrito.push({ metodo, url: u, body });
        if (sin143 && metodo === "POST" && u.includes("planes_produccion")) {
          return { status: 400, body: { message: 'new row for relation "planes_produccion" violates check constraint "planes_produccion_tipo_check"' } };
        }
        if (metodo === "DELETE") return { status: 204, body: null };
        return { status: 201, body: Array.isArray(body) ? body : [{ id: previo?.id || 9, ...body }] };
      },
    },
  ]);
  return { escrito, leido };
}

test("/api/planificacion — solo gerencia guarda o lee un período", async () => {
  mockRuta();
  assert.equal((await api.POST(req(await token("administrativo"), { body: CUERPO }))).status, 403);
  assert.equal((await api.POST(req(await token("operativo"), { body: CUERPO }))).status, 403);
  assert.equal((await api.GET(req(await token("operativo"), { query: "?desde=2026-10-25&hasta=2026-10-31" }))).status, 403);
});

test("/api/planificacion — plan nuevo: lo crea y guarda lo que toca cada día", async () => {
  const { escrito } = mockRuta();
  const res = await api.POST(req(await token("gerencial"), { body: CUERPO }));
  assert.equal(res.status, 200);
  const plan = escrito.find((x) => x.url.includes("planes_produccion"));
  assert.equal(plan.metodo, "POST");
  assert.equal(plan.body.estado, "confirmado");
  assert.equal(plan.body.confirmado_por, EMP);
  assert.equal(plan.body.creado_por, EMP);
  assert.ok(escrito.some((x) => x.metodo === "DELETE" && x.url.includes("plan_id=eq.9")));
  const items = escrito.find((x) => x.metodo === "POST" && x.url.includes("plan_produccion_items"));
  assert.deepEqual(items.body, [{ ...CUERPO.items[0], plan_id: 9, empresa_id: E }]);
});

test("/api/planificacion — el mismo período se reemplaza; volver a borrador saca la confirmación", async () => {
  const { escrito } = mockRuta({ previo: { id: 4, estado: "confirmado" } });
  const res = await api.POST(req(await token("gerencial"), { body: { ...CUERPO, estado: "borrador" } }));
  assert.equal(res.status, 200);
  const plan = escrito.find((x) => x.url.includes("planes_produccion"));
  assert.equal(plan.metodo, "PATCH");
  assert.match(plan.url, /id=eq\.4/);
  assert.equal(plan.body.confirmado_por, null);
  assert.equal("creado_por" in plan.body, false);
});

test("/api/planificacion — rechaza días fuera del período y avisa si falta la migración", async () => {
  mockRuta();
  const fuera = await api.POST(req(await token("gerencial"), { body: { ...CUERPO, items: [{ ...CUERPO.items[0], fecha: "2026-11-02" }] } }));
  assert.equal(fuera.status, 400);
  mockRuta({ sin138: true });
  assert.equal((await api.POST(req(await token("gerencial"), { body: CUERPO }))).status, 409);
  const get = await (await api.GET(req(await token("operativo"), { query: "?fecha=2026-10-26" }))).json();
  assert.equal(get.falta_migracion, true);
  assert.equal(get.plan, null);
});

test("/api/planificacion — la planta ve el confirmado del día (la semana le gana al mes)", async () => {
  const { leido } = mockRuta({
    planes: [
      { id: 1, tipo: "mes", desde: "2026-10-01", hasta: "2026-10-31", estado: "confirmado" },
      { id: 2, tipo: "semana", desde: "2026-10-25", hasta: "2026-10-31", estado: "confirmado" },
    ],
    items: CUERPO.items,
  });
  const d = await (await api.GET(req(await token("operativo"), { query: "?fecha=2026-10-26" }))).json();
  assert.equal(d.plan.id, 2);
  assert.deepEqual(d.plan.items, CUERPO.items);
  assert.ok(leido.some((u) => u.includes("plan_id=eq.2")));
});

// ─── Pantallas ───

const P = normalizarParametros({
  min_placa: 10, min_metro_canto: 1, min_mecanizado: 15, min_armado_gabinete: 60, eficiencia: 80,
  modo_mecanizado: "porcentaje", pct_mecanizado: 50, por_tipo: { global: { mec: 1, gab: 0.5 } }, etapas: { corte: 1, canteado: 2, mecanizado: 3, armado: 4 },
});

function mockCarga({ guardado = null } = {}) {
  const enviados = [];
  global.fetch = async (url, opts) => {
    if (String(url).startsWith("/api/planificacion")) {
      if (opts?.method === "POST") {
        const b = JSON.parse(opts.body);
        enviados.push(b);
        return new Response(JSON.stringify({ ok: true, plan: { id: 3, ...b, confirmado_at: b.estado === "confirmado" ? "2026-10-26T15:00:00Z" : null, confirmado_por: b.estado === "confirmado" ? "e9" : null } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, plan: guardado }), { status: 200 });
    }
    const body = opts?.body ? JSON.parse(opts.body) : {};
    const path = body.path || "";
    const lista = (data) => new Response(JSON.stringify({ data: path.includes("offset=0") || !path.includes("offset=") ? data : [] }), { status: 200 });
    if (path.startsWith("proyectos")) return lista([{ id: 1, ot: "M-7473", cliente: "Cliente", division: "Muebles", estado: "activo", fecha_objetivo: "2020-01-04", placas: 10, fondos: 2, metros_canto: 120, total_modulos: 4 }]);
    if (path.startsWith("empleados")) return lista([
      { id: "e1", rol: "operativo", division: "Muebles", diagrama: { lun: { in: "08:00", out: "16:00" } } },
      { id: "e9", nombre: "Tadeo", rol: "gerencial" },
    ]);
    if (path.startsWith("config_sistema") && path.includes("clave=eq.planificacion")) return lista([{ valor: { ...P } }]);
    return lista([]);
  };
  return enviados;
}

const pantalla = () => render(
  <AuthContext.Provider value={{ divisiones: DIVISIONES, etapas: [], usuario: { rol: "gerencial" } }}>
    <PlanificacionScreen empresaId="emp-1" />
  </AuthContext.Provider>
);

test("📊 Carga — guardar borrador y confirmar el plan del período", async () => {
  const enviados = mockCarga();
  pantalla();
  await waitFor(() => assert.equal(screen.getByLabelText("Planificar OT M-7473").checked, true));
  fireEvent.click(await screen.findByText("Guardar borrador"));
  assert.ok(await screen.findByText(/Hay un borrador guardado/));
  assert.equal(enviados[0].estado, "borrador");
  assert.equal(enviados[0].division_id, "d-m");
  assert.ok(enviados[0].items.length > 0);
  assert.ok(enviados[0].items.every((i) => i.ot === "M-7473"));
  fireEvent.click(screen.getByText("Confirmar plan"));
  assert.ok(await screen.findByText(/Plan confirmado .* por Tadeo/));
  assert.equal(enviados[1].estado, "confirmado");
  assert.ok(screen.getByText("Confirmar de nuevo"));
});

test("📊 Carga — sin la migración 138 avisa y no ofrece guardar", async () => {
  mockCarga();
  global.fetch = ((orig) => async (url, opts) => (String(url).startsWith("/api/planificacion")
    ? new Response(JSON.stringify({ ok: true, plan: null, falta_migracion: true }), { status: 200 })
    : orig(url, opts)))(global.fetch);
  pantalla();
  assert.ok(await screen.findByText(/falta correr la migración 138/));
  assert.equal(screen.queryByText("Guardar borrador"), null);
});

test("📅 Plan de la semana — la planta ve qué OT y etapa toca hoy; otra división no lo ve", async () => {
  const hoy = hoyArg();
  const plan = { id: 2, tipo: "semana", desde: hoy, hasta: hoy, division_id: "d-m", dias_extra: [], items: [
    { ot: "7473", etapa: "corte", fecha: hoy, horas: 6, orden: 0 },
    { ot: "7473", etapa: "canteado", fecha: hoy, horas: 2, orden: 0 },
  ] };
  global.fetch = async () => new Response(JSON.stringify({ ok: true, plan }), { status: 200 });
  render(<PlanSemana divisiones={DIVISIONES} divisionUsuario="Muebles" />);
  const caja = await screen.findByRole("region", { name: "Plan de la semana" });
  assert.match(caja.textContent, /Hoy · /);
  assert.match(caja.textContent, /7473/);
  assert.match(caja.textContent, /Corte 6 h/);
  // En el Inicio lee las OT del plan para mostrarlas completas (02/11)
  cleanup();
  // En el Tablero: con cliente y descripción de cada OT (Tadeo, 30/10)
  render(<PlanSemana divisiones={DIVISIONES} divisionUsuario="Muebles" proyectos={[{ ot: "7473", cliente: "BCG", descripcion: "Cocina integral" }]} />);
  const tablero = await screen.findByRole("region", { name: "Plan de la semana" });
  assert.match(tablero.textContent, /OT 7473 · BCG · Cocina integral/);
  assert.match(tablero.textContent, /Corte 6 h/);
  cleanup();
  render(<PlanSemana divisiones={DIVISIONES} divisionUsuario="Herrería" />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(screen.queryByRole("region", { name: "Plan de la semana" }), null);
});

test("/api/planificacion — ?confirmados=1 trae los planes confirmados con sus días, para cualquiera", async () => {
  const { leido } = mockRuta({ planes: [{ id: 2, tipo: "semana", desde: "2026-10-25", hasta: "2026-10-31", estado: "confirmado" }], items: [{ ...CUERPO.items[0], plan_id: 2 }] });
  const d = await (await api.GET(req(await token("administrativo"), { query: "?confirmados=1" }))).json();
  assert.equal(d.planes.length, 1);
  assert.equal(d.planes[0].items.length, 1);
  assert.ok(leido.some((u) => u.includes("plan_id=in.(2)")));
  mockRuta({ sin138: true });
  const sin = await (await api.GET(req(await token("operativo"), { query: "?confirmados=1" }))).json();
  assert.equal(sin.falta_migracion, true);
});

test("/api/planificacion — ?confirmados=1 trae TODOS los días aunque pasen las 1000 filas de Supabase (Tadeo, 17/11: M-7877 no salía en el Gantt)", async () => {
  // 1500 días de planes viejos primero y, al final, la OT M-7877 del plan nuevo
  const viejos = Array.from({ length: 1500 }, (_, i) => ({ plan_id: 1, ot: `V${i}`, etapa: "corte", fecha: "2026-10-01", horas: 1, orden: i }));
  const todos = [...viejos, { plan_id: 2, ot: "M-7877", etapa: "armado", fecha: "2026-12-01", horas: 4, orden: 0 }];
  const planes = [{ id: 1, tipo: "horizonte", desde: "2026-09-01", hasta: "2026-10-31", estado: "confirmado" }, { id: 2, tipo: "horizonte", desde: "2026-11-01", hasta: "2026-12-31", estado: "confirmado" }];
  const pagina = (lista, u) => {
    // Como Supabase: nunca más de 1000 filas por respuesta
    const q = new URL(u).searchParams;
    const desde = Number(q.get("offset") || 0);
    const cuantas = Math.min(1000, Number(q.get("limit") || 1000));
    return lista.slice(desde, desde + cuantas);
  };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/plan_produccion_items"), respond: (u) => ({ status: 200, body: pagina(todos, u) }) },
    { match: (u) => u.includes("/rest/v1/planes_produccion"), respond: (u) => ({ status: 200, body: pagina(planes, u) }) },
  ]);
  const d = await (await api.GET(req(await token("administrativo"), { query: "?confirmados=1" }))).json();
  assert.equal(d.planes.length, 2);
  assert.equal(d.planes[0].items.length, 1500);
  assert.deepEqual(d.planes[1].items.map((i) => i.ot), ["M-7877"]);
});

// ─── Plan sin límite de semanas (Tadeo, 27/10; migración 143) ───
const HORIZONTE = {
  ...CUERPO, tipo: "horizonte", desde: "2026-10-27", hasta: "2027-01-20",
  items: [{ ot: "7473", etapa: "corte", fecha: "2026-10-27", horas: 6, orden: 0 }, { ot: "7473", etapa: "armado", fecha: "2027-01-20", horas: 2, orden: 0 }],
};

test("/api/planificacion — plan sin límite de semanas: pasa la validación y al confirmarlo reemplaza a los anteriores desde su primer día", async () => {
  assert.equal(planProduccionBody.safeParse(HORIZONTE).success, true);
  const { escrito, leido } = mockRuta({
    planes: [
      { id: 5, desde: "2026-10-25", hasta: "2026-10-31", division_id: "d-m" },
      { id: 6, desde: "2026-11-01", hasta: "2026-11-30", division_id: "d-m" },
      { id: 7, desde: "2026-10-25", hasta: "2026-10-31", division_id: "d-h" },
    ],
  });
  const res = await api.POST(req(await token("gerencial"), { body: HORIZONTE }));
  assert.equal(res.status, 200);
  assert.ok(leido.some((u) => u.includes("tipo=eq.horizonte") && u.includes("desde=eq.2026-10-27")), "el del mismo día se reemplaza");
  // El que arrancó antes se corta el día anterior y pierde los días de adelante
  assert.ok(escrito.some((x) => x.metodo === "DELETE" && x.url.includes("plan_id=eq.5") && x.url.includes("fecha=gte.2026-10-27")));
  assert.ok(escrito.some((x) => x.metodo === "PATCH" && x.url.includes("id=eq.5") && x.body.hasta === "2026-10-26"));
  // El que arranca después se borra; el de otra división no se toca
  assert.ok(escrito.some((x) => x.metodo === "DELETE" && /planes_produccion\?id=eq\.6/.test(x.url)));
  assert.ok(!escrito.some((x) => /id=eq\.7/.test(x.url)));
});

test("/api/planificacion — el borrador sin límite no toca otros planes; sin la migración 143 avisa", async () => {
  const { escrito } = mockRuta({ planes: [{ id: 5, desde: "2026-10-25", hasta: "2026-10-31", division_id: "d-m" }] });
  assert.equal((await api.POST(req(await token("gerencial"), { body: { ...HORIZONTE, estado: "borrador" } }))).status, 200);
  assert.ok(!escrito.some((x) => /id=eq\.5/.test(x.url)));
  mockRuta({ sin143: true });
  const res = await api.POST(req(await token("gerencial"), { body: HORIZONTE }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 143/);
});

test("/api/planificacion — ?horizonte=1 trae el último plan sin límite vigente (solo gerencia)", async () => {
  const { leido } = mockRuta({ previo: { id: 8, tipo: "horizonte", desde: "2026-10-27", hasta: "2027-01-20", estado: "borrador" }, items: HORIZONTE.items });
  const d = await (await api.GET(req(await token("gerencial"), { query: "?horizonte=1" }))).json();
  assert.equal(d.plan.id, 8);
  assert.equal(d.plan.items.length, 2);
  assert.ok(leido.some((u) => u.includes("tipo=eq.horizonte") && u.includes(`hasta=gte.${hoyArg()}`)));
  assert.equal((await api.GET(req(await token("operativo"), { query: "?horizonte=1" }))).status, 403);
});

test("📊 Carga — el plan se guarda entero, desde hoy hasta el último día", async () => {
  const enviados = mockCarga();
  pantalla();
  await waitFor(() => assert.equal(screen.getByLabelText("Planificar OT M-7473").checked, true));
  fireEvent.click(await screen.findByText("Guardar borrador"));
  await screen.findByText(/Hay un borrador guardado/);
  const b = enviados[0];
  assert.equal(b.tipo, "horizonte");
  assert.equal(b.desde, hoyArg());
  assert.equal(b.hasta, b.items.map((i) => i.fecha).sort().at(-1));
  assert.equal(planProduccionBody.safeParse(b).success, true);
});

test("migración 143 — tipo horizonte y planes de hasta 400 días", () => {
  const sql = readFileSync(new URL("../supabase/migrations/143_plan_horizonte.sql", import.meta.url), "utf8");
  assert.match(sql, /check \(tipo in \('semana', 'mes', 'horizonte'\)\)/);
  assert.match(sql, /hasta - desde <= 400/);
  assert.match(sql, /do \$mig\$/);
});

// Material del día (Tadeo, 01/11): solo el material del proceso de ese día,
// menos lo ya retirado para la OT; un proceso al 100 % no necesita nada.
test("procesoMaterial — placas con Corte, cantos con Canteado y herrajes con Armado", async () => {
  const { procesoMaterial } = await import("../app/lib/materialDia.js");
  const placas = "Placas, chapas, mallas y paneles";
  const herrajes = "Herrajes y Accesorios";
  assert.equal(procesoMaterial({ familia: placas, nombre: "Melamina blanca 18 mm" }), "corte");
  assert.equal(procesoMaterial({ familia: placas, nombre: "Fondo fibroplus 3 mm" }), "corte");
  assert.equal(procesoMaterial({ familia: herrajes, nombre: "Canto PVC blanco 22x0,45" }), "canteado");
  assert.equal(procesoMaterial({ familia: herrajes, nombre: "Tapacanto roble" }), "canteado");
  assert.equal(procesoMaterial({ familia: herrajes, nombre: "Bisagra cazoleta 35 mm" }), "armado");
  // 30/11: todo lo que no es placa ni canto va con Armado (antes quedaban
  // afuera perfiles, iluminación, burletes e insumos del libro MRP)
  assert.equal(procesoMaterial({ familia: "Perfilería y Estructurales", nombre: "PERFIL J GOLA MINI NEGRO Grupo Euro 3MT" }), "armado");
  assert.equal(procesoMaterial({ familia: "Iluminación", nombre: "LED CALIDO S/Marca 5 MT" }), "armado");
  assert.equal(procesoMaterial({ familia: "Burletes y Sellos", nombre: "BURLETE PARA PUERTAS" }), "armado");
  assert.equal(procesoMaterial({ familia: "Insumos Químicos", nombre: "Esmalte sintético negro" }), "armado");
  assert.equal(procesoMaterial({ nombre: "Tirador perfil" }), "armado", "sin familia ni nombre de placa");
  assert.equal(procesoMaterial({ sku: "X" }), null, "sin datos no se muestra");
});

test("📅 Plan de producción — material de cada día contra el stock", async () => {
  const hoy = hoyArg();
  const plan = { id: 2, tipo: "semana", desde: hoy, hasta: hoy, division_id: "d-m", dias_extra: [], items: [
    { ot: "7473", etapa: "corte", fecha: hoy, horas: 6, orden: 0 },
    { ot: "7473", etapa: "armado", fecha: hoy, horas: 2, orden: 0 },
    { ot: "7500", etapa: "canteado", fecha: hoy, horas: 2, orden: 1 },
  ] };
  const filas = {
    necesidades_stock: [
      { ot: "7473", sku: "PL1", cantidad: 10 }, { ot: "7473", sku: "BIS", cantidad: 20 }, { ot: "7473", sku: "CAN", cantidad: 30 },
      { ot: "7500", sku: "CAN", cantidad: 40 }, { ot: "7500", sku: "PL1", cantidad: 5 },
    ],
    // Ya se retiraron 4 placas para la 7473
    movimientos_stock: [{ ot: "7473", sku: "PL1", cantidad: 4, tipo: "consumo", anulado: false }],
    config_sistema: [{ valor: { etapas: { corte: 1, canteado: 2, mecanizado: 3, armado: 4 } } }],
    articulos_stock: [
      { sku: "PL1", nombre: "Melamina blanca", familia: "Placas, chapas, mallas y paneles", unidad: "u", stock: 3 },
      { sku: "BIS", nombre: "Bisagra cazoleta", familia: "Herrajes y Accesorios", unidad: "u", stock: 100 },
      { sku: "CAN", nombre: "Canto blanco", familia: "Herrajes y Accesorios", unidad: "m", stock: 50 },
    ],
  };
  global.fetch = async (url, opts) => {
    if (String(url).startsWith("/api/planificacion")) return new Response(JSON.stringify({ ok: true, plan }), { status: 200 });
    const path = decodeURIComponent(JSON.parse(opts?.body || "{}").path || "");
    const tabla = Object.keys(filas).find((t) => path.startsWith(t));
    return new Response(JSON.stringify({ data: tabla ? filas[tabla] : [] }), { status: 200 });
  };
  // El Armado de la 7473 ya está terminado: sus bisagras no hacen falta
  const avance = [{ ot: "7473", etapa: 4, estado: "terminada" }];
  render(<PlanSemana divisiones={DIVISIONES} divisionUsuario="Muebles" proyectos={[{ ot: "7473" }, { ot: "7500" }]} empresaId={E} avance={avance} piezas={[]}
    etapas={[{ codigo: 1, nombre: "Corte" }, { codigo: 2, nombre: "Canteado" }, { codigo: 3, nombre: "Mecanizado" }, { codigo: 4, nombre: "Armado" }]} />);
  const boton = await screen.findByRole("button", { name: /Material del día/ });
  assert.match(boton.textContent, /🔴 Faltan 1 de 2 artículos/);
  fireEvent.click(boton);
  const caja = screen.getByRole("region", { name: "Plan de la semana" });
  // Placas: solo la 7473 (la 7500 hoy no corta): 10 − 4 = 6, hay 3 → faltan 3
  assert.match(caja.textContent, /Melamina blancanecesita 6 u · stock 3faltan 3OT 7473/);
  // Canto: solo la 7500 (la 7473 hoy no cantea): 40, hay 50
  assert.match(caja.textContent, /Canto blanconecesita 40 m · stock 50✅OT 7500/);
  assert.doesNotMatch(caja.textContent, /Bisagra/, "Armado terminado");
});

// 30/11: si la última lectura de la hoja de necesidades falló o una parte del
// material no cargó, el plan lo avisa (antes quedaba incompleto sin decir nada).
test("📅 Plan de producción — avisa si las necesidades de la planilla no se pudieron leer", async () => {
  const { CLAVE_STOCK_CSV } = await import("../app/lib/stock.js");
  const hoy = hoyArg();
  const plan = { id: 3, tipo: "semana", desde: hoy, hasta: hoy, division_id: "d-m", dias_extra: [], items: [
    { ot: "7473", etapa: "armado", fecha: hoy, horas: 2, orden: 0 },
  ] };
  const filas = {
    necesidades_stock: [{ ot: "7473", sku: "GOLA", cantidad: 3 }],
    articulos_stock: [{ sku: "GOLA", nombre: "Perfil gola negro", familia: "Perfilería y Estructurales", unidad: "u", stock: 1 }],
  };
  global.fetch = async (url, opts) => {
    if (String(url).startsWith("/api/planificacion")) return new Response(JSON.stringify({ ok: true, plan }), { status: 200 });
    const path = decodeURIComponent(JSON.parse(opts?.body || "{}").path || "");
    if (path.startsWith("config_sistema") && path.includes(CLAVE_STOCK_CSV)) {
      return new Response(JSON.stringify({ data: [{ valor: { necesidades: "https://x", nec_sync: { aviso: "No encontré las columnas SKU, OT y CANTIDAD." } } }] }), { status: 200 });
    }
    if (path.startsWith("config_sistema")) return new Response(JSON.stringify({ data: [{ valor: { etapas: { corte: 1, canteado: 2, mecanizado: 3, armado: 4 } } }] }), { status: 200 });
    if (path.startsWith("movimientos_stock")) return new Response(JSON.stringify({ error: "falló" }), { status: 500 });
    const tabla = Object.keys(filas).find((t) => path.startsWith(t));
    return new Response(JSON.stringify({ data: tabla ? filas[tabla] : [] }), { status: 200 });
  };
  render(<PlanSemana divisiones={DIVISIONES} divisionUsuario="Muebles" proyectos={[{ ot: "7473" }]} empresaId={E} avance={[]} piezas={[]}
    etapas={[{ codigo: 1, nombre: "Corte" }, { codigo: 2, nombre: "Canteado" }, { codigo: 3, nombre: "Mecanizado" }, { codigo: 4, nombre: "Armado" }]} />);
  const caja = await screen.findByRole("region", { name: "Plan de la semana" });
  await waitFor(() => assert.match(caja.textContent, /No se pudieron leer las necesidades de la planilla MRP.*No encontré las columnas/));
  assert.match(caja.textContent, /Una parte del material no se pudo cargar/);
  // El perfil (Perfilería) ahora sale con el Armado
  const boton = await screen.findByRole("button", { name: /Material del día/ });
  fireEvent.click(boton);
  assert.match(caja.textContent, /Perfil gola negronecesita 3 u · stock 1faltan 2/);
});

// Material de varios días (Tadeo, 05/11): se eligen días y sale todo sumado;
// una OT con el mismo proceso dos días cuenta su material una sola vez.
test("otsDeLosDias — junta las OT de los días elegidos sin repetirlas", async () => {
  const { otsDeLosDias } = await import("../app/lib/materialDia.js");
  const dias = [
    { fecha: "2026-11-05", ots: [{ ot: "7473", etapas: [{ id: "corte" }] }] },
    { fecha: "2026-11-06", ots: [{ ot: "7473", etapas: [{ id: "corte" }, { id: "canteado" }] }, { ot: "7500", etapas: [{ id: "armado" }] }] },
    { fecha: "2026-11-07", ots: [{ ot: "7600", etapas: [{ id: "corte" }] }] },
  ];
  assert.deepEqual(otsDeLosDias(dias, ["2026-11-05", "2026-11-06"]), [
    { ot: "7473", etapas: [{ id: "corte" }, { id: "canteado" }] },
    { ot: "7500", etapas: [{ id: "armado" }] },
  ]);
  assert.deepEqual(otsDeLosDias(dias, []), []);
});

// 🧮 Resumen de materiales (Tadeo, 26/11): por semana (por defecto la que
// viene) o días sueltos, separado en Faplac, Egger, Herrajes y Cantos.
test("resumenDe — Faplac (y Masisa), Egger, Herrajes, Cantos y Otros", async () => {
  const { resumenDe } = await import("../app/lib/resumenMateriales.js");
  assert.equal(resumenDe({ proceso: "corte", marca: "FAPLAC", nombre: "Melamina blanca" }), "faplac");
  assert.equal(resumenDe({ proceso: "corte", marca: "Masisa", nombre: "Melamina roble" }), "faplac");
  assert.equal(resumenDe({ proceso: "corte", marca: "Egger", nombre: "Melamina gris" }), "egger");
  assert.equal(resumenDe({ proceso: "corte", nombre: "Placa Egger H1145" }), "egger", "sin marca: por el nombre");
  assert.equal(resumenDe({ proceso: "corte", marca: "Otra", nombre: "Fibroplus 3 mm" }), "otros");
  assert.equal(resumenDe({ proceso: "canteado", marca: "Egger", nombre: "Canto gris" }), "cantos", "los cantos de Egger van en Cantos");
  assert.equal(resumenDe({ proceso: "armado", marca: "Hafele", nombre: "Bisagra" }), "herrajes");
});

test("armarResumenes — herrajes y cantos agrupados por tipo; solo lo que falta", async () => {
  const { armarResumenes } = await import("../app/lib/resumenMateriales.js");
  const filas = [
    { sku: "B2", nombre: "Bisagra recta", proceso: "armado", tipo: "Bisagras", cantidad: 4, stock: 10, faltan: 0, ots: [] },
    { sku: "C1", nombre: "Corredera 45", proceso: "armado", tipo: "Correderas", cantidad: 2, stock: 0, faltan: 2, ots: [] },
    { sku: "B1", nombre: "Bisagra cazoleta", proceso: "armado", tipo: "Bisagras", cantidad: 8, stock: 2, faltan: 6, ots: [] },
    { sku: "X", nombre: "Tornillo", proceso: "armado", cantidad: 1, stock: 0, faltan: 1, ots: [] },
  ];
  const h = armarResumenes(filas).find((r) => r.id === "herrajes");
  assert.deepEqual(h.grupos.map((g) => [g.tipo, g.filas.map((f) => f.sku)]), [["Bisagras", ["B1", "B2"]], ["Correderas", ["C1"]], ["Sin tipo", ["X"]]]);
  assert.equal(h.conFalta, 3);
  const solo = armarResumenes(filas, { soloFalta: true }).find((r) => r.id === "herrajes");
  assert.deepEqual(solo.filas.map((f) => f.sku), ["B1", "C1", "X"]);
  assert.equal(solo.total, 4);
});

test("semanasDelPlan, semanaQueViene y textoPeriodo", async () => {
  const { semanasDelPlan, semanaQueViene, textoPeriodo } = await import("../app/lib/resumenMateriales.js");
  // Jueves 26/11/2026, semana de lunes a domingo: la que viene es la 49 (30/11 al 06/12)
  assert.deepEqual(semanaQueViene("2026-11-26", "semana_lunes"), { numero: 49, desde: "2026-11-30", hasta: "2026-12-06" });
  const semanas = semanasDelPlan(["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-07"], "2026-11-26", "semana_lunes");
  assert.deepEqual(semanas.map((s) => [s.numero, s.fechas]), [[48, ["2026-11-27"]], [49, ["2026-11-30", "2026-12-01"]], [50, ["2026-12-07"]]]);
  assert.equal(textoPeriodo(["2026-11-30", "2026-12-01"], semanas), "Semana 49 (del 30/11 al 06/12)");
  assert.equal(textoPeriodo(["2026-11-30"], semanas), "Día 30/11");
  assert.equal(textoPeriodo(["2026-11-30", "2026-12-01", "2026-12-07"], semanas), "Semana 49 (del 30/11 al 06/12) y Semana 50 (del 07/12 al 13/12)");
});

test("resumenesXlsx y htmlResumenes — una hoja por resumen, sin precios ni OT", async () => {
  const { armarResumenes, resumenesXlsx, htmlResumenes, nombreArchivo } = await import("../app/lib/resumenMateriales.js");
  const { hojasXlsx, leerHojaXlsx } = await import("../app/lib/leerXlsx.js");
  const filas = [
    { sku: "PL1", nombre: "Melamina blanca 18", marca: "Faplac", proceso: "corte", unidad: "u", cantidad: 15, stock: 12, faltan: 3, ots: ["7473"] },
    { sku: "CA1", nombre: "Canto blanco 22", proceso: "canteado", tipo: "PVC 22 mm", unidad: "m", cantidad: 40, stock: 50, faltan: 0, ots: ["7500"] },
  ];
  const rs = armarResumenes(filas);
  const bytes = resumenesXlsx(rs, { periodo: "Semana 49", empresa: "Muebles" });
  assert.deepEqual(hojasXlsx(bytes), ["Faplac", "Cantos"]);
  const hoja = leerHojaXlsx(bytes, "Cantos");
  assert.ok(JSON.stringify(hoja).includes("PVC 22 mm"));
  assert.ok(JSON.stringify(hoja).includes("Falta pedir"));
  assert.equal(resumenesXlsx(rs.filter((r) => r.id === "egger"), { periodo: "x" }), null);
  const html = htmlResumenes(rs, { periodo: "Semana 49 (del 30/11 al 06/12)" });
  assert.match(html, /Resumen de Faplac/);
  assert.match(html, /<tr class="tipo"><td colspan="6">PVC 22 mm<\/td><\/tr>/);
  assert.doesNotMatch(html, /7473/, "sin OT: es para el proveedor");
  assert.equal(nombreArchivo([rs[0]], "Semana 49 (del 30/11 al 06/12)", "pdf"), "Resumen Faplac - Semana 49 del 30-11 al 06-12.pdf");
});

test("📅 Plan de producción — 🧮 resumen de materiales: la semana que viene, sumar otra y pestañas", async () => {
  const { semanaQueViene } = await import("../app/lib/resumenMateriales.js");
  const hoy = hoyArg();
  const sumar = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const prox = semanaQueViene(hoy, "semana_lunes");
  const lun = prox.desde;
  const mar = sumar(lun, 1);
  const otra = sumar(lun, 7);
  const plan = { id: 3, tipo: "horizonte", desde: hoy, hasta: otra, division_id: "d-m", dias_extra: [], items: [
    { ot: "7473", etapa: "corte", fecha: lun, horas: 8, orden: 0 },
    { ot: "7473", etapa: "corte", fecha: mar, horas: 2, orden: 0 },
    { ot: "7500", etapa: "corte", fecha: mar, horas: 6, orden: 1 },
    { ot: "7500", etapa: "canteado", fecha: mar, horas: 2, orden: 1 },
    { ot: "7600", etapa: "corte", fecha: otra, horas: 6, orden: 0 },
  ] };
  const filas = {
    necesidades_stock: [
      { ot: "7473", sku: "PL1", cantidad: 10 }, { ot: "7500", sku: "PL1", cantidad: 5 }, { ot: "7600", sku: "PL1", cantidad: 7 },
      { ot: "7500", sku: "CAN", cantidad: 30 },
    ],
    movimientos_stock: [],
    // modo explícito: sin él la semana del Plan arranca el domingo y, un domingo, "la que viene" no es la de semanaQueViene(hoy, "semana_lunes")
    config_sistema: [{ valor: { modo: "semana_lunes", etapas: { corte: 1, canteado: 2, mecanizado: 3, armado: 4 } } }],
    articulos_stock: [
      { sku: "PL1", nombre: "Melamina blanca", familia: "Placas, chapas, mallas y paneles", marca: "Masisa", unidad: "u", stock: 12 },
      { sku: "CAN", nombre: "Canto blanco 22", familia: "Herrajes y Accesorios", marca: "Egger", tipo: "PVC 22 mm", unidad: "m", stock: 10 },
    ],
  };
  global.fetch = async (url, opts) => {
    if (String(url).startsWith("/api/planificacion")) return new Response(JSON.stringify({ ok: true, plan }), { status: 200 });
    const path = decodeURIComponent(JSON.parse(opts?.body || "{}").path || "");
    const tabla = Object.keys(filas).find((t) => path.startsWith(t));
    return new Response(JSON.stringify({ data: tabla ? filas[tabla] : [] }), { status: 200 });
  };
  render(<PlanSemana divisiones={DIVISIONES} divisionUsuario="Muebles" proyectos={[{ ot: "7473" }, { ot: "7500" }, { ot: "7600" }]} empresaId={E} avance={[]} piezas={[]}
    etapas={[{ codigo: 1, nombre: "Corte" }, { codigo: 2, nombre: "Canteado" }, { codigo: 3, nombre: "Mecanizado" }, { codigo: 4, nombre: "Armado" }]} />);
  const semanas = await screen.findByRole("group", { name: "Semanas" });
  const caja = screen.getByRole("region", { name: "Plan de la semana" });
  assert.match(semanas.textContent, new RegExp(`Semana ${prox.numero} · la que viene`));
  // Por defecto la semana que viene: 7473 (corta dos días, una sola vez) + 7500 = 15 placas (Masisa → Faplac), hay 12
  await waitFor(() => assert.match(caja.textContent, new RegExp(`Semana ${prox.numero} \\(del`)));
  assert.match(caja.textContent, /Faplac \(1\) 🔴/);
  assert.match(caja.textContent, /Melamina blancanecesita 15 u · stock 12faltan 3/);
  assert.doesNotMatch(screen.getByRole("tablist", { name: "Resúmenes" }).textContent, /Otros/);
  // Sumar la semana siguiente: + 7 de la 7600 = 22
  fireEvent.click(semanas.querySelectorAll("button")[1]);
  assert.match(caja.textContent, /necesita 22 u · stock 12faltan 10/);
  // Cantos: el de Egger va en Cantos, agrupado por tipo
  fireEvent.click(screen.getByRole("tab", { name: /Cantos/ }));
  const panel = screen.getByRole("tabpanel", { name: "Resumen de Cantos" });
  assert.match(panel.textContent, /PVC 22 mm/);
  assert.match(panel.textContent, /Canto blanco 22necesita 30 m · stock 10faltan 20/);
  assert.ok(screen.getByRole("button", { name: /PDF de Cantos/ }));
  assert.ok(screen.getByRole("button", { name: /Todos en un Excel/ }));
  // Solo lo que falta: el canto sigue (faltan 20)
  fireEvent.click(screen.getByRole("checkbox", { name: /Solo lo que falta/ }));
  assert.match(panel.textContent, /Canto blanco 22/);
});

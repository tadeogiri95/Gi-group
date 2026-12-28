// K1 (28/12): indicadores con meta, color, tendencia y culpables en el Inicio.
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { METAS_BASE, disponibilidad, fechaSemanaPasada, indicadoresProduccion, metasDe, metasParaGuardar, textoCambio } from "../app/lib/indicadores.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/indicadores/route.js");
const { default: InicioIndicadores } = await import("../app/components/InicioIndicadores.jsx");
const { setToken } = await import("../app/lib/supabase.js");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-11111111aaaa"; // propia: el plan queda en caché por empresa
const semana = (desde, { pct = null, conFecha = 0, aTiempo = 0, tarde = [], cumpl = null, horas = 0, maquinas = 2, porMaquina = [] } = {}) => ({
  desde, hasta: desde, futura: false,
  entregas: { produccion: { pct, conFecha, aTiempo, tarde } },
  plan: { cumplimiento: cumpl, procesosPlanificados: cumpl == null ? 0 : 10, procesosCumplidos: cumpl == null ? 0 : cumpl / 10 },
  maquinas: { horasParada: horas, maquinas, porMaquina },
});
const PANEL = { semanas: [
  semana("2026-11-23", { pct: 80, conFecha: 5, aTiempo: 4, cumpl: 70, horas: 0 }),
  semana("2026-11-30", { pct: null, cumpl: null }),
  semana("2026-12-07", { pct: 85, conFecha: 7, aTiempo: 6, cumpl: 95, horas: 3.4 }),
  semana("2026-12-14", { pct: 60, conFecha: 5, aTiempo: 3, cumpl: 80, horas: 16.8, porMaquina: [{ codigo: "CNC", nombre: "Router", horas: 16.8 }],
    tarde: [{ ot: "7495", cliente: "CEVT", diasTarde: 4 }, { ot: "7500", cliente: null, diasTarde: 1 }] }),
  { ...semana("2026-12-21"), futura: true },
] };

test("indicadores — valor, color según la meta, tendencia, cambio y culpables de la última semana completa", () => {
  const [ent, plan, maq] = indicadoresProduccion(PANEL);
  assert.equal(ent.valor, 60);
  assert.equal(ent.color, "mal");
  assert.equal(ent.cambio, -25, "contra la última semana con dato");
  assert.deepEqual(ent.serie.map((s) => s.valor), [80, null, 85, 60], "sin la semana futura");
  assert.deepEqual(ent.culpables, [{ texto: "OT 7495 · CEVT", detalle: "4 días tarde" }, { texto: "OT 7500", detalle: "1 día tarde" }]);
  assert.equal(ent.base, "3 de 5 OT");
  assert.equal(plan.valor, 80);
  assert.equal(plan.color, "atencion");
  assert.equal(maq.valor, 95, "16,8 h paradas de 2 × 168 h");
  assert.equal(maq.color, "atencion");
  assert.deepEqual(maq.culpables, [{ texto: "CNC · Router", detalle: "16.8 h parada" }]);
  // metas propias
  const [ent2] = indicadoresProduccion(PANEL, { entregas: { bien: 60, atencion: 50 } });
  assert.equal(ent2.color, "bien");
  assert.deepEqual(indicadoresProduccion({ semanas: [] }), []);
});

test("metas — limpias encima de la base; se guarda solo lo cambiado; disponibilidad y fechas", () => {
  assert.deepEqual(metasDe(null), METAS_BASE);
  assert.deepEqual(metasDe({ entregas: { bien: 80, atencion: 85 } }).entregas, METAS_BASE.entregas, "amarillo arriba del verde no vale");
  assert.deepEqual(metasDe({ plan: { bien: 85, atencion: 70 }, raro: { bien: 1, atencion: 0 } }).plan, { bien: 85, atencion: 70 });
  assert.deepEqual(metasParaGuardar({ plan: { bien: 85, atencion: 70 }, entregas: { bien: 90, atencion: 75 } }), { plan: { bien: 85, atencion: 70 } });
  assert.equal(disponibilidad({ maquinas: 0, horasParada: 0 }), null);
  assert.equal(disponibilidad({ maquinas: 1, horasParada: 168 }), 0);
  assert.equal(fechaSemanaPasada("2026-12-28"), "2026-12-21");
  assert.equal(textoCambio(null), null);
  assert.equal(textoCambio(-3, METAS_BASE.plan).mejor, false);
  assert.match(textoCambio(5, METAS_BASE.plan).texto, /▲ 5 puntos/);
});

async function req(rol, body = null) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request("http://localhost/api/indicadores", body ? { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers: { Authorization: `Bearer ${token}` } });
}

test("/api/indicadores — el Dueño guarda solo las metas cambiadas en config_sistema; operario y administración no", async () => {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: (u, o) => {
      if ((o.method || "GET") === "GET") return { status: 200, body: [] };
      escritos.push({ u, metodo: o.method, body: JSON.parse(o.body) });
      return { status: 201, body: [{}] };
    } },
  ]);
  let res = await api.POST(await req("gerencial", { metas: { plan: { bien: 85, atencion: 70 }, entregas: { bien: 90, atencion: 75 } } }));
  assert.equal(res.status, 200);
  assert.equal(escritos.length, 1);
  assert.equal(escritos[0].metodo, "POST");
  assert.equal(escritos[0].body.clave, "indicadores_metas");
  assert.equal(escritos[0].body.empresa_id, E);
  assert.deepEqual(escritos[0].body.valor.metas, { plan: { bien: 85, atencion: 70 } });
  res = await api.POST(await req("administrativo", { metas: {} }));
  assert.equal(res.status, 403);
  res = await api.GET(await req("operativo"));
  assert.equal(res.status, 403);
});

test("/api/indicadores GET — con la base vacía arma las tres tarjetas sin romperse", async () => {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?"), respond: () => ({ status: 200, body: [{ plan_activo: "planta_15", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const res = await api.GET(await req("gerencial"));
  const d = await res.json();
  assert.equal(res.status, 200, d.error);
  assert.deepEqual(d.produccion.map((x) => x.id), ["entregas", "plan", "maquinas"]);
  assert.equal(d.produccion[0].serie.length, 5);
});

const RESPUESTA = { ok: true, metas: METAS_BASE, produccion: indicadoresProduccion(PANEL) };

test("Inicio — tarjetas con color y meta; al tocar, lo que la empuja; el Dueño cambia las metas", async () => {
  const pedidos = [];
  global.fetch = async (url, o = {}) => {
    pedidos.push({ url: String(url), metodo: o.method || "GET", body: o.body ? JSON.parse(o.body) : null });
    return Response.json(o.method === "POST" ? { ok: true } : RESPUESTA);
  };
  const destinos = [];
  render(<ToastProvider><InicioIndicadores goto={(d) => destinos.push(d)} puedeMetas><button type="button">Detalle</button></InicioIndicadores></ToastProvider>);
  const s = await screen.findByRole("region", { name: "Producción" });
  await within(s).findByText("Producción a tiempo");
  assert.ok(within(s).getByText("Lejos de la meta"));
  assert.ok(within(s).getByText("Detalle"), "el detalle del equipo queda adentro");
  assert.ok(within(s).getByRole("img", { name: /Últimas 4 semanas: 80, —, 85, 60/ }));
  const tarjeta = within(s).getByRole("button", { name: /Producción a tiempo/ });
  assert.equal(tarjeta.getAttribute("aria-expanded"), "false");
  fireEvent.click(tarjeta);
  assert.ok(within(s).getByText(/OT 7495 · CEVT/));
  fireEvent.click(within(s).getAllByRole("button", { name: "Ver el detalle" })[0]);
  assert.deepEqual(destinos, ["proyectos:panel"]);

  fireEvent.click(within(s).getByRole("button", { name: "Cambiar metas" }));
  const plan = within(s).getByRole("group", { name: "Plan cumplido" });
  fireEvent.change(within(plan).getByLabelText(/Verde desde/), { target: { value: "85" } });
  fireEvent.click(within(s).getByRole("button", { name: "Guardar metas" }));
  await waitFor(() => assert.ok(pedidos.some((p) => p.metodo === "POST")));
  const post = pedidos.find((p) => p.metodo === "POST");
  assert.match(post.url, /\/api\/indicadores$/);
  assert.deepEqual(post.body.metas.plan, { bien: 85, atencion: 75 });
});

test("Inicio — sin datos queda Producción con el detalle; en el tablero, sin estilos sueltos", async () => {
  global.fetch = async () => Response.json({ ok: true, produccion: [] });
  render(<ToastProvider><InicioIndicadores><button type="button">Detalle</button></InicioIndicadores></ToastProvider>);
  const s = await screen.findByRole("region", { name: "Producción" });
  await waitFor(() => assert.equal(within(s).queryByText(/Calculando/), null));
  assert.ok(within(s).getByText("Detalle"));
  for (const f of ["../app/components/InicioIndicadores.jsx", "../app/components/IndicadorTarjeta.jsx"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /style=\{\{/);
  }
  assert.match(readFileSync(new URL("../app/dashboard_gerencia.jsx", import.meta.url), "utf8"), /<InicioIndicadores /);
});

// tests/conteo-guiado.test.jsx — U3 (auditoría 22/12): conteo guiado de los
// artículos más usados y aviso de los lunes a gerencia. Sin migración.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { avisoSinContar, conteoGuiado, pendientesGuiado } from "../app/lib/conteoStock.js";
import { avisarSinConteo } from "../app/lib/conteoStockAviso.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/conteo/route.js");
const { default: ConteoStock } = await import("../app/components/ConteoStock.jsx");
const { default: RecordatorioConteo } = await import("../app/components/RecordatorioConteo.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const ARTS = [
  { sku: "B", nombre: "BISAGRA", unidad: "PZ", familia: "Herrajes", activo: true, stock: 5, ultimo_precio: 900 },
  { sku: "M", nombre: "MELAMINA", unidad: "UN", familia: "Placas", activo: true, stock: 5 },
  { sku: "C", nombre: "CERRADURA", unidad: "PZ", familia: "Herrajes", activo: true, stock: 5 },
  { sku: "Z", nombre: "NUNCA SE USA", activo: true, stock: 5 },
  { sku: "X", nombre: "DE BAJA", activo: false, stock: 5 },
];
const retiro = (sku, n) => Array.from({ length: n }, () => ({ sku }));

// ─── Reglas ───

test("guía — los más retirados, ordenados por familia; los contados quedan marcados", () => {
  const retiros = [...retiro("M", 9), ...retiro("B", 3), ...retiro("C", 2), ...retiro("X", 20), ...retiro("BORRADO", 5)];
  const g = conteoGuiado({ articulos: ARTS, retiros, conteos: [{ sku: "B" }, { sku: "Z" }] });
  assert.deepEqual(g.articulos.map((a) => [a.sku, a.veces, a.contado]), [["B", 3, true], ["C", 2, false], ["M", 9, false]]);
  assert.deepEqual([g.total, g.contados], [3, 1]);
  assert.deepEqual(pendientesGuiado(g).map((a) => a.sku), ["C", "M"]);
  assert.deepEqual(conteoGuiado({ articulos: ARTS, retiros }, 2).articulos.map((a) => a.sku), ["B", "M"], "el tope deja los más usados");
  assert.deepEqual(conteoGuiado({ articulos: ARTS }), { total: 0, contados: 0, articulos: [] });
  assert.deepEqual(pendientesGuiado(undefined), []);
  assert.equal(JSON.stringify(g).includes("precio"), false, "no salen precios");
});

test("aviso — nunca se contó o pasó una semana", () => {
  assert.match(avisoSinContar(null, "2026-12-21").title, /Todavía no se contó/);
  assert.match(avisoSinContar("2026-12-14", "2026-12-21").title, /Hace 7 días/);
  assert.equal(avisoSinContar("2026-12-15", "2026-12-21"), null);
});

function mockAviso({ usa = [{ id: 1 }], ultimo = [] } = {}) {
  global.fetch = createFetchMock([
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: () => ({ status: 200, body: usa }) },
    { match: (u) => u.includes("/rest/v1/conteos_stock"), respond: () => ({ status: 200, body: ultimo }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ legajo: 1 }] }) },
    { match: (u) => u.includes("/rest/v1/push_tokens"), respond: () => ({ status: 200, body: [{ token: "t1" }] }) },
  ]);
  const enviados = [];
  return { enviados, messaging: { send: async (m) => { enviados.push(m); } } };
}

test("aviso de los lunes — llega a gerencia; otro día, contado hace poco o sin usar stock, no", async () => {
  const empresa = { id: E, slug: "gi" };
  let m = mockAviso();
  assert.equal(await avisarSinConteo(empresa, "2026-12-22", m), null, "martes");
  assert.deepEqual(await avisarSinConteo(empresa, "2026-12-21", m), { avisado: true, push: 1 });
  assert.equal(m.enviados[0].data.url, "/gi");
  m = mockAviso({ ultimo: [{ fecha: "2026-12-18" }] });
  assert.deepEqual(await avisarSinConteo(empresa, "2026-12-21", m), { avisado: false, push: 0 });
  m = mockAviso({ usa: [] });
  assert.deepEqual(await avisarSinConteo(empresa, "2026-12-21", m), { avisado: false, push: 0 });
  assert.equal(m.enviados.length, 0);
  assert.match(readFileSync(new URL("../app/api/cron/flota-alertas/route.js", import.meta.url), "utf8"), /modulos\.includes\("stock"\)[\s\S]*avisarSinConteo\(empresa, hoy\)/);
});

// ─── Ruta ───

test("ruta — manda la guía con los retiros de 90 días; sin la 211 sale sin fotos", async () => {
  const fecha = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const ok = (body) => () => ({ status: 200, body });
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: ok([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: (u) => (u.includes("foto_url") ? { status: 400, body: { message: "column foto_url does not exist" } } : { status: 200, body: ARTS.map((a) => ({ ...a, stock: 0 })) }) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock") && u.includes("tipo=eq.consumo"), respond: ok([{ sku: "B", fecha }]) },
    { match: (u) => /\/rest\/v1\/(empresa_modulos|config_sistema|movimientos_stock|conteos_stock)/.test(u), respond: ok([]) },
  ]);
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "operativo" });
  const r = await api.GET(new Request("http://localhost/api/stock/conteo", { headers: { Authorization: `Bearer ${token}` } }));
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.deepEqual(d.guiado, { total: 1, contados: 0, articulos: [{ sku: "B", nombre: "BISAGRA", unidad: "PZ", foto_url: null, veces: 1, contado: false }] });
  assert.deepEqual(d.para_contar, [], "un retiro de hace 60 días no es reciente");
});

// ─── Pantalla ───

function mockPantalla(skus = ["B", "C", "M"]) {
  const contados = new Set();
  const enviados = [];
  global.fetch = async (url, opts = {}) => {
    if (!String(url).includes("/api/stock/conteo")) return Response.json({ data: [] });
    if (opts.method === "POST") {
      const [r] = JSON.parse(opts.body).renglones;
      enviados.push(r);
      contados.add(r.sku);
      return Response.json({ ok: true, resultados: [{ sku: r.sku, nombre: r.sku, contado: r.contado, sistema: r.contado, diferencia: 0 }] });
    }
    return Response.json({
      ok: true, para_contar: [{ sku: "Q", nombre: "OTRO", prioridad: 1, motivo: "En negativo" }], exactitud: { conteos: 0 }, hoy: { fecha: "2026-12-21", contados: contados.size, meta: 5 },
      guiado: conteoGuiado({ articulos: ARTS, retiros: skus.map((sku) => ({ sku })), conteos: [...contados].map((sku) => ({ sku })) }),
    });
  };
  return enviados;
}
const contar = async (n) => {
  fireEvent.change(screen.getByLabelText(/¿Cuántos hay\?/), { target: { value: n } });
  fireEvent.click(screen.getByText("Guardar conteo"));
  await screen.findByText(/Coincide con Gypi/);
};

test("pantalla — de a uno, se puede saltear, y al final la guía muestra lo que falta", async () => {
  const enviados = mockPantalla();
  render(<ConteoStock usuario={{ id: EMP, rol: "operativo" }} onClose={() => {}} />);
  fireEvent.click(await screen.findByText("Empezar el conteo"));
  assert.ok(screen.getByText("BISAGRA"));
  assert.ok(screen.getByText(/después de este quedan 2/));
  await contar("4");
  fireEvent.click(screen.getByText("Siguiente artículo (quedan 2)"));
  assert.ok(screen.getByText("CERRADURA"));
  fireEvent.click(screen.getByText("Saltear por ahora"));
  assert.ok(screen.getByText("MELAMINA"));
  assert.ok(screen.getByText(/es el último/));
  await contar("0");
  assert.ok(screen.getByText(/Llegaste al final/));
  assert.deepEqual(enviados, [{ sku: "B", contado: 4 }, { sku: "M", contado: 0 }]);
  fireEvent.click(screen.getByText("Contar otro"));
  const guia = await screen.findByRole("region", { name: "Conteo guiado" });
  fireEvent.click(within(guia).getByText("Seguir: van 2 de 3"));
  assert.ok(screen.getByText("CERRADURA"), "lo salteado vuelve a aparecer");
});

test("pantalla — sin artículos usados no hay guía; el recordatorio del día empieza por la guía", async () => {
  mockPantalla([]);
  render(<ConteoStock usuario={{ id: EMP, rol: "operativo" }} onClose={() => {}} />);
  await screen.findByText("OTRO");
  assert.equal(screen.queryByText("🏁 Conteo guiado"), null);
  cleanup();
  mockPantalla();
  localStorage.clear();
  render(<RecordatorioConteo usuario={{ id: EMP, rol: "operativo", empresa_id: E }} empresaId={E} />);
  await screen.findByText("Empezá por: BISAGRA, CERRADURA, MELAMINA");
  assert.ok(screen.getByText("🏁 Conteo guiado: van 0 de 3"));
});

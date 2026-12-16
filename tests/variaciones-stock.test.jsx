// tests/variaciones-stock.test.jsx — Plan de control de inventario (15/12),
// parte 4: informe de variaciones entre dos días e historial (kardex) de un
// artículo, con lo "sin explicar" (lo que cambió sin pasar por Gypi).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { diaAnterior, inicioDeMes, esDeConteo, sumarMovimientos, variaciones, filtrarVariaciones, kardex, textoSinExplicar, variacionesXlsx } from "../app/lib/variacionesStock.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/variaciones/route.js");
const { default: VariacionesStock } = await import("../app/components/VariacionesStock.jsx");
const { default: HistorialArticulo } = await import("../app/components/HistorialArticulo.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

// ─── Reglas ───

test("fechas — día anterior (cambia de mes y de año) e inicio de mes", () => {
  assert.equal(diaAnterior("2026-12-01"), "2026-11-30");
  assert.equal(diaAnterior("2027-01-01"), "2026-12-31");
  assert.equal(inicioDeMes("2026-12-16"), "2026-12-01");
});

test("sumar movimientos — entradas, salidas, ajustes y conteos; anulados no", () => {
  const s = sumarMovimientos([
    { sku: "A", tipo: "ingreso", cantidad: 10 },
    { sku: "A", tipo: "devolucion", cantidad: 2 },
    { sku: "A", tipo: "consumo", cantidad: 4 },
    { sku: "A", tipo: "ajuste", cantidad: -1, notas: "Conteo físico: había 7, Gypi tenía 8" },
    { sku: "A", tipo: "ajuste", cantidad: 3 },
    { sku: "A", tipo: "consumo", cantidad: 100, anulado: true },
  ]).get("A");
  assert.deepEqual(s, { entradas: 12, salidas: 4, ajustes: 2, conteos: 1, movimientos: 5 });
  assert.ok(esDeConteo({ tipo: "ajuste", notas: "Conteo fisico: x" }));
  assert.ok(!esDeConteo({ tipo: "consumo", notas: "Conteo físico" }));
});

test("variaciones — lo sin explicar es lo que cambió sin pasar por Gypi; valores con el último precio", () => {
  const inf = variaciones({
    desde: "2026-12-01", hasta: "2026-12-15",
    articulos: [{ sku: "A", nombre: "Melamina", unidad: "UN" }, { sku: "B", nombre: "Bisagra", unidad: "PZ" }, { sku: "C", nombre: "Quieto" }, { sku: "D", nombre: "Sin precio" }],
    inicial: new Map([["A", 10], ["B", 50], ["C", 5], ["D", 1]]),
    final: new Map([["A", 14], ["B", 40], ["C", 5], ["D", 3]]),
    movimientos: [
      { sku: "A", tipo: "ingreso", cantidad: 6 },
      { sku: "A", tipo: "consumo", cantidad: 2 },
      { sku: "B", tipo: "consumo", cantidad: 4 },
    ],
    precios: [
      { sku: "A", fecha: "2026-11-01", precio_ars: 1000 },
      { sku: "A", fecha: "2026-12-20", precio_ars: 9999 },
      { sku: "B", fecha: "2026-12-02", precio_ars: 100 },
    ],
  });
  const A = inf.filas.find((f) => f.sku === "A");
  const B = inf.filas.find((f) => f.sku === "B");
  assert.equal(A.sin_explicar, 0);
  assert.equal(A.precio, 1000, "el precio de después de 'hasta' no cuenta");
  assert.equal(B.sin_explicar, -6, "50 - 4 = 46, pero hay 40");
  assert.equal(B.valor_sin_explicar, -600);
  assert.ok(!inf.filas.some((f) => f.sku === "C"), "lo que no se movió no aparece");
  assert.equal(inf.con_sin_explicar, 2);
  assert.equal(inf.sin_precio, 1);
  assert.deepEqual(inf.totales, { valor_inicial: 15000, valor_final: 18000, entradas: 6000, salidas: 2400, ajustes: 0, sin_explicar: -600 });
  assert.equal(inf.filas[0].sku, "A", "primero la mayor variación en pesos");
  assert.deepEqual(filtrarVariaciones(inf.filas, { soloSinExplicar: true }).map((f) => f.sku).sort(), ["B", "D"]);
  assert.deepEqual(filtrarVariaciones(inf.filas, { texto: "bisa" }).map((f) => f.sku), ["B"]);
  assert.ok(variacionesXlsx(inf, { empresa: "GI" }).length > 100);
});

test("kardex — saldo que va quedando, conteo marcado y diferencia con la planilla", () => {
  const k = kardex({
    inicial: 10, final: 3,
    movimientos: [
      { id: 1, tipo: "ingreso", cantidad: 5, fecha: "2026-12-02", empleado_nombre: "Fabian", proveedor: "Grupo Euro" },
      { id: 2, tipo: "consumo", cantidad: 8, fecha: "2026-12-03", ot: "1234" },
      { id: 3, tipo: "ajuste", cantidad: -2, fecha: "2026-12-04", notas: "Conteo físico: había 5, Gypi tenía 7" },
    ],
  });
  assert.deepEqual(k.lineas.map((l) => [l.tipo, l.cantidad, l.saldo]), [["ingreso", 5, 15], ["consumo", -8, 7], ["conteo", -2, 5]]);
  assert.equal(k.saldo_gypi, 5);
  assert.equal(k.sin_explicar, -2);
  assert.match(textoSinExplicar(-2, "PZ"), /Faltan 2 PZ que no pasaron por Gypi/);
  assert.match(textoSinExplicar(3), /Hay 3 de más/);
  assert.match(textoSinExplicar(0), /Todo cierra/);
});

// ─── Ruta ───

function mockRuta() {
  const urls = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: (u) => { urls.push(u); return { status: 200, body: [{ sku: "A", nombre: "Melamina", unidad: "UN", stock: 20, activo: true }] }; } },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/stock_fotos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/movimientos_stock"),
      respond: (u) => {
        urls.push(u);
        const ing = { id: 1, sku: "A", tipo: "ingreso", cantidad: 8, fecha: "2026-01-06", empleado_nombre: "Fabian" };
        const con = { id: 2, sku: "A", tipo: "consumo", cantidad: 3, fecha: "2026-01-08", ot: "77" };
        const despues = { id: 3, sku: "A", tipo: "consumo", cantidad: 2 };
        if (u.includes("created_at=lte.")) return { status: 200, body: [ing, con] }; // el período
        if (u.includes("created_at=gt.2026-01-05")) return { status: 200, body: [ing, con, despues] }; // desde el inicio
        return { status: 200, body: [despues] }; // después del final
      },
    },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: () => ({ status: 200, body: [{ sku: "A", fecha: "2026-01-01", precio_ars: 1000 }] }) },
  ]);
  return urls;
}
const token = async (rol = "gerencial") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
const req = (t, qs) => new Request(`http://localhost/api/stock/variaciones?${qs}`, { headers: { Authorization: `Bearer ${t}` } });

test("/api/stock/variaciones — informe: al inicio, entradas, salidas y al final cierran", async () => {
  const urls = mockRuta();
  const res = await api.GET(req(await token(), "desde=2026-01-05&hasta=2026-01-10"));
  assert.equal(res.status, 200);
  const d = await res.json();
  const A = d.filas[0];
  assert.deepEqual([A.inicial, A.entradas, A.salidas, A.final, A.sin_explicar], [17, 8, 3, 22, 0]);
  assert.equal(d.totales.valor_final, 22000);
  assert.ok(urls.some((u) => u.includes("movimientos_stock") && u.includes("created_at=gt.2026-01-05T02%3A59%3A59.999Z") && u.includes("created_at=lte.2026-01-11T02%3A59%3A59.999Z")));
});

test("/api/stock/variaciones — historial de un artículo con su saldo", async () => {
  const urls = mockRuta();
  const d = await (await api.GET(req(await token("administrativo"), "desde=2026-01-05&hasta=2026-01-10&sku=A"))).json();
  assert.equal(d.articulo.nombre, "Melamina");
  assert.deepEqual(d.lineas.map((l) => [l.tipo, l.saldo]), [["ingreso", 25], ["consumo", 22]]);
  assert.equal(d.sin_explicar, 0);
  assert.ok(urls.some((u) => u.includes("articulos_stock") && decodeURIComponent(u).includes('sku=in.("A")')));
});

test("/api/stock/variaciones — el operario no lo ve; fechas inválidas o al revés", async () => {
  mockRuta();
  assert.equal((await api.GET(req(await token("operativo"), ""))).status, 403);
  assert.equal((await api.GET(req(await token(), "desde=2026-02-30"))).status, 400);
  assert.equal((await api.GET(req(await token(), "desde=2026-01-10&hasta=2026-01-05"))).status, 400);
});

// ─── Pantallas ───

const INF = {
  ok: true, desde: "2026-12-01", hasta: "2026-12-16", hoy: "2026-12-16", inicio_desde: "foto", final_desde: "hoy",
  totales: { valor_inicial: 1000000, valor_final: 900000, entradas: 300000, salidas: 350000, ajustes: 0, sin_explicar: -50000 },
  con_sin_explicar: 1, sin_precio: 0, articulos: 2,
  filas: [
    { sku: "A", nombre: "MELAMINA BLANCA", unidad: "UN", inicial: 10, entradas: 6, salidas: 2, ajustes: 0, final: 14, variacion: 4, sin_explicar: 0, valor_variacion: 4000, valor_sin_explicar: 0 },
    { sku: "B", nombre: "BISAGRA CAZOLETA", unidad: "PZ", inicial: 50, entradas: 0, salidas: 4, ajustes: 0, final: 40, variacion: -10, sin_explicar: -6, valor_variacion: -1000, valor_sin_explicar: -600 },
  ],
};

test("pantalla — totales, filtro 'sin explicar' y abre el historial", async () => {
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/stock/variaciones") && u.includes("sku=")) {
      return new Response(JSON.stringify({ ok: true, desde: "2026-12-01", hasta: "2026-12-16", hoy: "2026-12-16", articulo: { sku: "B", nombre: "BISAGRA CAZOLETA", unidad: "PZ" }, inicial: 50, final: 40, saldo_gypi: 46, sin_explicar: -6, fotos: [], lineas: [{ id: 9, tipo: "consumo", icono: "📤", nombre: "Consumo", fecha: "2026-12-05", cantidad: -4, saldo: 46, quien: "Fabian", ot: "1234" }] }), { status: 200 });
    }
    if (u.includes("/api/stock/variaciones")) return new Response(JSON.stringify(INF), { status: 200 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  render(<VariacionesStock />);
  await screen.findByText("MELAMINA BLANCA");
  assert.ok(screen.getByText(/Sin explicar \(1 artículos\)/));
  fireEvent.click(screen.getByText("⚠ Sin explicar (1)"));
  await waitFor(() => assert.equal(screen.queryByText("MELAMINA BLANCA"), null));
  assert.ok(screen.getByText("BISAGRA CAZOLETA"));
});

test("historial — movimientos con quién y OT, saldo y diferencia dicha simple", async () => {
  global.fetch = async () => new Response(JSON.stringify({ ok: true, desde: "2026-12-01", hasta: "2026-12-16", hoy: "2026-12-16", articulo: { sku: "B", nombre: "BISAGRA CAZOLETA", unidad: "PZ" }, inicial: 50, final: 40, saldo_gypi: 46, sin_explicar: -6, fotos: [], lineas: [{ id: 9, tipo: "consumo", icono: "📤", nombre: "Consumo", fecha: "2026-12-05", cantidad: -4, saldo: 46, quien: "Fabian", ot: "1234" }] }), { status: 200 });
  render(<HistorialArticulo sku="B" desde="2026-12-01" hasta="2026-12-16" onClose={() => {}} />);
  await screen.findByText(/queda 46/);
  assert.ok(screen.getByText(/OT 1234/));
  assert.ok(screen.getByText(/Fabian/));
  assert.match(screen.getByText(/Faltan 6 PZ/).textContent, /no pasaron por Gypi/);
});

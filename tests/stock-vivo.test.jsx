// tests/stock-vivo.test.jsx — O3 de la auditoría del 28/11: el stock "en
// vivo". La planilla MRP sigue siendo la base (pedido de Tadeo, 29/11); Gypi
// suma lo cargado que la planilla todavía no tenía al sincronizar.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { createFetchMock } from "./helpers/mockFetch.js";
import { MAX_LECTURAS, cambiosEnVivo, conStockEnVivo, incluidosAlSincronizar, sumarLectura } from "../app/lib/stockVivo.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";

test("lecturas del script — se guardan las últimas, con hasta dónde ya anotó la planilla", () => {
  let l = [];
  for (let i = 1; i <= MAX_LECTURAS + 5; i++) l = sumarLectura(l, i, `2026-11-29T${String(i % 24).padStart(2, "0")}:00:00Z`);
  assert.equal(l.length, MAX_LECTURAS);
  assert.equal(l.at(-1).hasta, MAX_LECTURAS + 5);
  assert.deepEqual(sumarLectura(undefined, "7", "2026-11-29T10:00:00Z"), [{ at: "2026-11-29T10:00:00Z", hasta: 7 }]);
});

test("al sincronizar — vale lo anotado al menos 15 minutos antes de bajar la hoja; sin script, null", () => {
  const lecturas = [{ at: "2026-11-29T08:00:00Z", hasta: 30 }, { at: "2026-11-29T09:00:00Z", hasta: 42 }, { at: "2026-11-29T09:50:00Z", hasta: 50 }];
  assert.deepEqual(incluidosAlSincronizar(lecturas, "2026-11-29T10:00:00Z"), { hasta: 42, at: "2026-11-29T09:00:00Z" });
  assert.deepEqual(incluidosAlSincronizar(lecturas, "2026-11-29T10:05:00Z"), { hasta: 50, at: "2026-11-29T09:50:00Z" });
  assert.equal(incluidosAlSincronizar([], "2026-11-29T10:00:00Z"), null);
  assert.equal(incluidosAlSincronizar(undefined, "2026-11-29T10:00:00Z"), null);
});

test("cambios en vivo — ingresos y devoluciones suman, retiros restan, ajustes con su signo; lo anulado después se deshace", () => {
  const nuevos = [
    { sku: "A", tipo: "ingreso", cantidad: 10 },
    { sku: "A", tipo: "consumo", cantidad: 3 },
    { sku: "B", tipo: "ajuste", cantidad: -2 },
    { sku: "B", tipo: "devolucion", cantidad: 2 },
    { sku: "C", tipo: "consumo", cantidad: 5, anulado: true },
  ];
  // Un retiro de 4 que la planilla ya contaba y se anuló después: vuelve a sumar
  const c = cambiosEnVivo(nuevos, [{ sku: "D", tipo: "consumo", cantidad: 4, anulado: true }]);
  assert.deepEqual([...c], [["A", 7], ["D", 4]], "B queda en 0 y C está anulado");
  const arts = conStockEnVivo([{ sku: "A", stock: 5, disponible: 1 }, { sku: "D", stock: "", disponible: null }, { sku: "E", stock: 9 }], c);
  assert.deepEqual(arts[0], { sku: "A", stock: 12, disponible: 8, en_vivo: 7 });
  assert.deepEqual(arts[1], { sku: "D", stock: "", disponible: null, en_vivo: 4 }, "sin número de la planilla no se inventa");
  assert.deepEqual(arts[2], { sku: "E", stock: 9 }, "sin cambios queda igual");
  const mismos = [{ sku: "A", stock: 1 }];
  assert.equal(conStockEnVivo(mismos, null), mismos);
});

test("/api/stock/planilla — anota hasta qué movimiento ya tiene la planilla (el desde que pide el script)", async () => {
  const { generarClave } = await import("../app/lib/planillaMrp.js");
  const planilla = await import("../app/api/stock/planilla/route.js");
  const { clave, hash } = generarClave(E);
  const guardado = [];
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/rest/v1/config_sistema") && o?.method === "PATCH", respond: (u, o) => { guardado.push(JSON.parse(o.body)); return { status: 200, body: [] }; } },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [{ valor: { hash, lecturas: [{ at: "2026-11-28T10:00:00Z", hasta: 40 }] } }] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const res = await planilla.GET(new Request("http://localhost/api/stock/planilla?desde=45", { headers: { Authorization: `Bearer ${clave}` } }));
  assert.equal(res.status, 200);
  await waitFor(() => assert.equal(guardado.length, 1));
  const { lecturas, hash: h, ultima_lectura } = guardado[0].valor;
  assert.equal(h, hash, "no pierde la clave");
  assert.deepEqual(lecturas.map((l) => l.hasta), [40, 45]);
  assert.equal(lecturas[1].at, ultima_lectura);
});

test("pantalla Stock — muestra el stock en vivo con lo cargado después de sincronizar", async () => {
  const { default: StockScreen } = await import("../app/components/StockScreen.jsx");
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    const path = body?.path || "";
    if (path) pedidos.push(path);
    const json = (data) => new Response(JSON.stringify({ data }), { status: 200 });
    if (path.startsWith("config_sistema")) return json([{ valor: { inventario: "https://x", ultima_sync: "2026-11-29T10:00:00Z", movs_incluidos: { hasta: 42, at: "2026-11-29T09:00:00Z" } } }]);
    if (path.startsWith("articulos_stock")) return json([{ sku: "1.1", nombre: "MELAMINA BLANCA", stock: 10, disponible: 10, unidad: "UN", activo: true }]);
    if (path.startsWith("movimientos_stock") && path.includes("id=gt.42")) return json([{ sku: "1.1", tipo: "consumo", cantidad: 3, anulado: false }]);
    return json([]);
  };
  render(<StockScreen empresa={{ slug: "gi" }} empresaId={E} usuario={{ rol: "operativo" }} />);
  await waitFor(() => screen.getByText(/-3 en vivo/));
  const fila = screen.getAllByRole("listitem").find((li) => /MELAMINA BLANCA/.test(li.textContent));
  assert.match(fila.textContent, /7 UN/);
  assert.ok(screen.getByText(/En vivo: suma 1 movimiento\(s\)/));
  assert.ok(pedidos.some((p) => p.includes("movimientos_stock?id=lte.42&anulado=eq.true&anulado_at=gt.")), "lo anulado después de la lectura");
});

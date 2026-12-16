// tests/unidades-compra.test.jsx — Plan de control de inventario (15/12),
// parte 8: cada artículo puede tener su unidad de compra (1 tira = 6 MT,
// 1 caja = 50 PZ); el ingreso se carga como se compra y entra al stock en la
// unidad en que se consume (migración 244).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  largoDelNombre, equivalenciaDelNombre, equivalenciaDe, mapaUnidades, cantidadAStock, precioAStock,
  textoEquivalencia, notaCompra, textoAlStock, validarEquivalencia, unidadParaOc,
} from "../app/lib/unidadesCompra.js";
import { renglonesParaGuardar } from "../app/lib/tandaMovimientos.js";
import { lineasAComprar } from "../app/lib/ordenesCompra.js";
import { metrosPorUnidad } from "../app/lib/stockARevisar.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";
import { unidadesCompraBody, movimientoStockBody } from "../app/lib/schemas.ts";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/unidades/route.js");
const { default: UnidadCompraArticulo } = await import("../app/components/UnidadCompraArticulo.jsx");
const { olvidarUnidadesCompra } = await import("../app/hooks/useUnidadesCompra.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PERFIL = { sku: "P1", nombre: "211 MARCO PUERTA 6.15 MT NEGRO Aluar 6MT", unidad: "MT" };

// ─── Reglas ───

test("largo del nombre — el último N MT; 1 MT, cantos y M2 no", () => {
  assert.equal(largoDelNombre(PERFIL.nombre), 6);
  assert.equal(metrosPorUnidad(PERFIL.nombre), 6, "Stock a revisar usa la misma regla");
  assert.equal(largoDelNombre("PERFIL 5,8 MT"), 5.8);
  assert.equal(largoDelNombre("CANTO 22/045 ROBLE 1 MT"), null);
  assert.equal(largoDelNombre("FONDO MDF Faplac 4,7M2"), null);
  assert.equal(equivalenciaDelNombre({ nombre: "CANTO ROBLE Rehau 50MT", unidad: "MT" }), null, "los cantos se compran en metros");
  assert.equal(equivalenciaDelNombre({ nombre: "TORNILLO 6MT", unidad: "PZ" }), null, "solo artículos en MT");
  assert.deepEqual(equivalenciaDelNombre(PERFIL), { unidad: "tira", factor: 6, origen: "nombre" });
});

test("equivalencia — la guardada manda; factor 1 apaga la del nombre", () => {
  const g = mapaUnidades([{ sku: "T1", unidad: "caja", factor: "50" }, { sku: "P1", unidad: "MT", factor: 1 }]);
  assert.deepEqual(equivalenciaDe({ sku: "T1", nombre: "TORNILLO", unidad: "PZ" }, g), { unidad: "caja", factor: 50, origen: "guardada" });
  assert.equal(equivalenciaDe(PERFIL, g), null);
  assert.equal(equivalenciaDe(PERFIL, new Map()).factor, 6);
  assert.equal(equivalenciaDe({ sku: "X", nombre: "ESCUADRA", unidad: "PZ" }), null);
});

test("conversión — 3 tiras = 18 MT; $6.000 la tira = $1.000 el metro", () => {
  const eq = { unidad: "tira", factor: 6 };
  assert.equal(cantidadAStock(3, eq), 18);
  assert.equal(cantidadAStock(2.5, { factor: 50 }), 125);
  assert.equal(precioAStock(6000, eq), 1000);
  assert.equal(precioAStock(null, eq), null);
  assert.equal(textoEquivalencia(eq, "MT"), "1 tira = 6 MT");
  assert.equal(notaCompra(3, eq, "MT"), "3 tira × 6 MT");
  assert.equal(textoAlStock("3", eq, "MT"), "= 18 MT al stock");
  assert.equal(textoAlStock("", eq, "MT"), "1 tira = 6 MT");
});

test("validar — unidad y cuántas trae; la misma unidad solo con 1", () => {
  assert.deepEqual(validarEquivalencia({ unidad: " caja ", factor: "50" }, "PZ"), { unidad: "caja", factor: 50 });
  assert.deepEqual(validarEquivalencia({ unidad: "tira", factor: "5,8" }, "MT"), { unidad: "tira", factor: 5.8 });
  assert.match(validarEquivalencia({ unidad: "", factor: "5" }, "PZ").error, /unidad/);
  assert.match(validarEquivalencia({ unidad: "caja", factor: "0" }, "PZ").error, /Cuántas PZ trae cada caja/i);
  assert.match(validarEquivalencia({ unidad: "pz", factor: "3" }, "PZ").error, /trae 1/);
});

test("tanda de ingreso — se carga en tiras y entra en metros, con la nota; o en metros si se elige", () => {
  const eqDe = (a) => equivalenciaDe(a, new Map());
  const form = {
    tipo: "ingreso",
    renglones: [
      { articulo: PERFIL, cantidad: "3", precio: "6000", proveedor: "Aluar", comprobante: "A-1" },
      { articulo: PERFIL, cantidad: "12", precio: "", proveedor: "", comprobante: "", enCompra: false },
      { articulo: { sku: "E1", nombre: "ESCUADRA", unidad: "PZ" }, cantidad: "10", precio: "", proveedor: "", comprobante: "" },
    ],
  };
  const { renglones } = renglonesParaGuardar(form, eqDe);
  assert.deepEqual(renglones[0], { sku: "P1", cantidad: 18, proveedor: "Aluar", comprobante: "A-1", precio_unitario: 1000, compra: "3 tira × 6 MT" });
  assert.equal(renglones[1].cantidad, 12);
  assert.equal(renglones[1].compra, undefined);
  assert.equal(renglones[2].cantidad, 10);
  assert.equal(renglonesParaGuardar(form).renglones[0].cantidad, 3, "sin equivalencias, como antes");
  assert.equal(renglonesParaGuardar({ ...form, tipo: "consumo", renglones: form.renglones.map((r) => ({ ...r, ot: "100" })) }, eqDe).renglones[0].cantidad, 3, "los retiros no se convierten");
  // La ruta acepta la nota de compra
  assert.equal(movimientoStockBody.safeParse({ accion: "registrar_varios", tipo: "ingreso", renglones: [renglones[0]] }).success, true);
});

test("A comprar — sin unidad recordada, propone tiras enteras", () => {
  const u = unidadParaOc("P1", PERFIL, new Map());
  assert.deepEqual(u, { unidad: "tira", factor: 6, unidad_stock: "MT" });
  const [l] = lineasAComprar({ articulos: [{ ...PERFIL, activo: true, semaforo: "rojo", sugerido: 10 }], unidadPorSku: new Map([["P1", { ...u, entera: true }]]) });
  assert.equal(l.unidad, "tira");
  assert.equal(l.cantidad, 2, "10 MT = 1,67 tiras → se piden 2");
  assert.equal(l.factor, 6);
});

test("migración 244 — tabla por empresa con RLS, en la lista del chequeo", () => {
  const sql = readFileSync(new URL("../supabase/migrations/244_unidades_compra.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.unidades_compra/);
  assert.match(sql, /primary key \(empresa_id, sku\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /do \$mig\$/);
  assert.ok(MIGRACIONES.some((m) => m.n === 244 && m.tablas.unidades_compra));
  assert.equal(unidadesCompraBody.safeParse({ accion: "guardar", sku: "P1", unidad: "tira", factor: 6 }).success, true);
  assert.equal(unidadesCompraBody.safeParse({ accion: "guardar", sku: "P1", unidad: "tira", factor: 0 }).success, false);
});

// ─── Ruta ───

function mockRuta({ sinTabla = false, guardadas = [] } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Ana" }] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: (u) => ({ status: 200, body: u.includes("sku=eq.NO") ? [] : [{ sku: "T1", unidad: "PZ" }] }) },
    {
      match: (u) => u.includes("/rest/v1/unidades_compra"),
      respond: (u, o) => {
        if (sinTabla) return { status: 404, body: { code: "PGRST205", message: "Could not find the table 'public.unidades_compra' in the schema cache" } };
        if (o.method && o.method !== "GET") { escritos.push({ method: o.method, url: u, body: o.body ? JSON.parse(o.body) : null }); return { status: 201, body: [] }; }
        return { status: 200, body: guardadas };
      },
    },
  ]);
  return escritos;
}
const token = async (rol = "gerencial") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
const req = (t, body) => new Request("http://localhost/api/stock/unidades", {
  method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
});

test("/api/stock/unidades GET — las guardadas; sin la 244, vacío y avisa", async () => {
  mockRuta({ guardadas: [{ sku: "T1", unidad: "caja", factor: "50.0000" }] });
  let d = await (await api.GET(req(await token("operativo")))).json();
  assert.deepEqual(d.unidades, [{ sku: "T1", unidad: "caja", factor: 50 }]);
  mockRuta({ sinTabla: true });
  d = await (await api.GET(req(await token()))).json();
  assert.deepEqual([d.unidades.length, d.falta_migracion], [0, true]);
});

test("/api/stock/unidades POST — la oficina guarda y saca; los demás no", async () => {
  let escritos = mockRuta();
  let res = await api.POST(req(await token(), { accion: "guardar", sku: "T1", unidad: "caja", factor: 50 }));
  assert.equal(res.status, 200);
  assert.equal(escritos[0].method, "POST");
  assert.deepEqual([escritos[0].body.unidad, escritos[0].body.factor, escritos[0].body.empleado_nombre], ["caja", 50, "Ana"]);
  escritos = mockRuta({ guardadas: [{ sku: "T1" }] });
  await api.POST(req(await token("administrativo"), { accion: "guardar", sku: "T1", unidad: "caja", factor: 25 }));
  assert.equal(escritos[0].method, "PATCH");
  escritos = mockRuta();
  await api.POST(req(await token(), { accion: "sacar", sku: "T1" }));
  assert.equal(escritos[0].method, "DELETE");
  assert.equal((await api.POST(req(await token("operativo"), { accion: "sacar", sku: "T1" }))).status, 403);
  assert.equal((await api.POST(req(await token(), { accion: "guardar", sku: "T1", unidad: "PZ", factor: 3 }))).status, 400);
  assert.equal((await api.POST(req(await token(), { accion: "guardar", sku: "NO", unidad: "caja", factor: 3 }))).status, 404);
  mockRuta({ sinTabla: true });
  const r = await api.POST(req(await token(), { accion: "guardar", sku: "T1", unidad: "caja", factor: 3 }));
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /migración 244/);
});

// ─── Pantalla ───

test("ficha — muestra la tira del nombre y guarda una caja", async () => {
  olvidarUnidadesCompra();
  const pedidos = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") pedidos.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ ok: true, unidades: [] }), { status: 200 });
  };
  render(<UnidadCompraArticulo articulo={PERFIL} />);
  assert.ok(await screen.findByText(/Se compra por tira: 1 tira = 6 MT \(lo dice el nombre\)/));
  cleanup();
  olvidarUnidadesCompra();
  render(<UnidadCompraArticulo articulo={{ sku: "T1", nombre: "TORNILLO", unidad: "PZ" }} />);
  assert.ok(await screen.findByText("📏 Se compra en PZ"));
  fireEvent.click(screen.getByText("Cambiar"));
  fireEvent.change(screen.getByLabelText("Se compra por"), { target: { value: "caja" } });
  fireEvent.change(screen.getByLabelText("¿Cuántas PZ trae cada una?"), { target: { value: "50" } });
  fireEvent.click(screen.getByText("Guardar"));
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(pedidos[0], { sku: "T1", accion: "guardar", unidad: "caja", factor: 50 });
});

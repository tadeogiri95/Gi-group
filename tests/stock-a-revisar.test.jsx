// tests/stock-a-revisar.test.jsx — Plan de control de inventario (15/12),
// parte 3: los artículos en negativo con su causa más probable y el arreglo
// al lado (pasar desde el repetido, cargar el ingreso, contar).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { claveNombre, metrosPorUnidad, causaNegativo, negativosConCausa, contarCausas, pasoDesdeRepetido } from "../app/lib/stockARevisar.js";
import { itemsParaDecidir } from "../app/lib/paraDecidirHoy.js";
import { pasarRepetidoBody } from "../app/lib/schemas.ts";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/a-revisar/route.js");
const { default: StockARevisar } = await import("../app/components/StockARevisar.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

// ─── Reglas ───

test("nombres — iguales sin signos, mayúsculas ni '1 PZ', '-N', 'S/Marca'; un color distinto no es el mismo", () => {
  assert.equal(claveNombre("CORREDERA TELESCOPICA 300MM-Grupo Euro-N"), claveNombre("CORREDERA TELESCOPICA 300MM Grupo Euro 1 PZ"));
  assert.notEqual(claveNombre("CUBIERTERO PLASTICO 730MM GRIS S/Marca 1 PZ"), claveNombre("CUBIERTERO PLASTICO 730MM S/Marca 1 PZ"));
  assert.notEqual(claveNombre("MELAMINA 18MM BLANCO Faplac"), claveNombre("MELAMINA 18MM BLANCO GLOSS Faplac"));
});

test("metros por tira — 6MT sí; 1 MT y 4,7M2 no", () => {
  assert.equal(metrosPorUnidad("6205 PREMARCO NEGRO Aluar 6MT"), 6);
  assert.equal(metrosPorUnidad("PERFIL 5,8 MT"), 5.8);
  assert.equal(metrosPorUnidad("CANTO 22/045 ROBLE Rehau 1 MT"), null);
  assert.equal(metrosPorUnidad("FONDO MDF 5,5 MM Faplac 4,7M2"), null);
});

test("causa — repetido, unidad, canto, sin ingreso, consumo (en ese orden)", () => {
  const ing = { fecha: "2026-12-01" };
  assert.equal(causaNegativo({ nombre: "X" }, { repetido: { sku: "Y" }, ultimoIngreso: ing }), "repetido");
  assert.equal(causaNegativo({ nombre: "6205 PREMARCO Aluar 6MT", unidad: "MT" }), "unidad");
  assert.equal(causaNegativo({ nombre: "CANTO 22/045 ROBLE 1 MT", unidad: "MT" }), "canto");
  assert.equal(causaNegativo({ nombre: "ESCUADRA", unidad: "PZ" }), "sin_ingreso");
  assert.equal(causaNegativo({ nombre: "MELAMINA", unidad: "UN" }, { ultimoIngreso: ing }), "consumo");
});

test("negativos — con su causa, el repetido con más stock y el stock en vivo; ordenados", () => {
  const arts = [
    { sku: "A", nombre: "CORREDERA 300MM Grupo Euro-N", unidad: "PZ", stock: -2 },
    { sku: "B", nombre: "CORREDERA 300MM Grupo Euro 1 PZ", unidad: "PZ", stock: 10 },
    { sku: "C", nombre: "ESCUADRA MINI", unidad: "PZ", stock: -220 },
    { sku: "D", nombre: "MELAMINA BLANCA", unidad: "UN", stock: 5 },
    { sku: "E", nombre: "CANTO ROBLE 1 MT", unidad: "MT", stock: -473 },
    { sku: "F", nombre: "BISAGRA", unidad: "PZ", stock: 3 },
  ];
  const lista = negativosConCausa(arts, new Map([["D", -14], ["F", 3]]), new Map([["D", { fecha: "2026-12-02", cantidad: 32 }]]));
  assert.deepEqual(lista.map((r) => [r.sku, r.causa, r.hay]), [["A", "repetido", -2], ["E", "canto", -473], ["C", "sin_ingreso", -220], ["D", "consumo", -14]]);
  assert.deepEqual(lista[0].repetido, { sku: "B", nombre: "CORREDERA 300MM Grupo Euro 1 PZ", hay: 10 });
  assert.deepEqual(contarCausas(lista), { repetido: 1, unidad: 0, canto: 1, sin_ingreso: 1, consumo: 1 });
});

test("pasar desde el repetido — lo que falta para llegar a cero, sin dejar al otro en negativo", () => {
  assert.deepEqual(pasoDesdeRepetido({ sku: "A", hay: -2 }, { sku: "B", hay: 10 }), {
    cantidad: 2,
    ajustes: [{ sku: "B", cantidad: -2, notas: "Pasado a A (artículo repetido)" }, { sku: "A", cantidad: 2, notas: "Pasado desde B (artículo repetido)" }],
  });
  assert.equal(pasoDesdeRepetido({ sku: "A", hay: -20 }, { sku: "B", hay: 3 }).cantidad, 3);
  assert.equal(pasoDesdeRepetido({ sku: "A", hay: 1 }, { sku: "B", hay: 3 }), null);
  assert.equal(pasoDesdeRepetido({ sku: "A", hay: -1 }, { sku: "B", hay: 0 }), null);
});

test("para decidir hoy — los negativos llevan a Stock a revisar", () => {
  const [item] = itemsParaDecidir({ negativos: 60 });
  assert.equal(item.ir, "inventario:stock-a-revisar");
  assert.match(item.texto, /60 artículos con stock en negativo/);
  assert.equal(itemsParaDecidir({ negativos: 0 }).length, 0);
});

test("esquema — pasar con los dos artículos", () => {
  assert.equal(pasarRepetidoBody.safeParse({ accion: "pasar", sku: "1.2", desde: "1.3" }).success, true);
  assert.equal(pasarRepetidoBody.safeParse({ accion: "pasar", sku: "1.2" }).success, false);
});

// ─── Ruta ───

function mockRuta(articulos) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    {
      match: (u) => u.includes("/rest/v1/articulos_stock"),
      respond: (u) => {
        const m = decodeURIComponent(u).match(/sku=in\.\(([^)]*)\)/);
        const pedidos = m ? m[1].split(",").map((x) => x.replace(/"/g, "")) : null;
        return { status: 200, body: articulos.filter((a) => !pedidos || pedidos.includes(a.sku)) };
      },
    },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/movimientos_stock"),
      respond: (u, o) => {
        if (o.method === "POST") { const body = JSON.parse(o.body); escrito.push(body); return { status: 201, body: (Array.isArray(body) ? body : [body]).map((b, i) => ({ id: 50 + i, ...b })) }; }
        return { status: 200, body: [] };
      },
    },
  ]);
  return escrito;
}
const token = async (rol = "gerencial") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
const req = (t, body, method = "POST") => new Request("http://localhost/api/stock/a-revisar", {
  method, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const ARTS = [
  { sku: "A", nombre: "CORREDERA 300MM Grupo Euro-N", unidad: "PZ", stock: -2 },
  { sku: "B", nombre: "CORREDERA 300MM Grupo Euro 1 PZ", unidad: "PZ", stock: 10 },
  { sku: "C", nombre: "ESCUADRA MINI", unidad: "PZ", stock: -220 },
];

test("/api/stock/a-revisar GET — la oficina ve los negativos con causa; el operario no", async () => {
  mockRuta(ARTS);
  const res = await api.GET(req(await token(), null, "GET"));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.negativos.map((r) => [r.sku, r.causa]), [["A", "repetido"], ["C", "sin_ingreso"]]);
  assert.equal(d.causas.repetido, 1);
  const no = await api.GET(req(await token("operativo"), null, "GET"));
  assert.equal(no.status, 403);
});

test("/api/stock/a-revisar POST pasar — dos ajustes juntos: -2 al repetido y +2 al negativo", async () => {
  const escrito = mockRuta(ARTS);
  const res = await api.POST(req(await token(), { accion: "pasar", sku: "A", desde: "B" }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).cantidad, 2);
  assert.equal(escrito.length, 1, "en una sola grabación");
  assert.deepEqual(escrito[0].map((f) => [f.sku, f.tipo, f.cantidad]), [["B", "ajuste", -2], ["A", "ajuste", 2]]);
  assert.ok(escrito[0].every((f) => f.empresa_id === E && f.empleado_nombre === "Tadeo"));
});

test("/api/stock/a-revisar POST pasar — si no hay nada para pasar, 409 sin grabar", async () => {
  const escrito = mockRuta([{ sku: "A", nombre: "X", stock: 3 }, { sku: "B", nombre: "X", stock: 10 }]);
  const res = await api.POST(req(await token(), { accion: "pasar", sku: "A", desde: "B" }));
  assert.equal(res.status, 409);
  assert.equal(escrito.length, 0);
});

// ─── Pantalla ───

test("pantalla — agrupa por causa, filtra y muestra el arreglo de cada uno", async () => {
  global.fetch = async (url) => {
    if (String(url).includes("/api/stock/a-revisar")) {
      return new Response(JSON.stringify({ ok: true, causas: { repetido: 1, unidad: 1, canto: 0, sin_ingreso: 1, consumo: 0 }, negativos: [
        { sku: "A", nombre: "CORREDERA -N", unidad: "PZ", hay: -2, causa: "repetido", repetido: { sku: "B", nombre: "CORREDERA 1 PZ", hay: 10 }, ultimo_ingreso: null },
        { sku: "P", nombre: "6205 PREMARCO 6MT", unidad: "MT", hay: -27, causa: "unidad", metros: 6, ultimo_ingreso: null },
        { sku: "C", nombre: "ESCUADRA MINI", unidad: "PZ", hay: -220, causa: "sin_ingreso", ultimo_ingreso: null },
      ] }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  render(<StockARevisar usuario={{ id: EMP, rol: "gerencial" }} />);
  await screen.findByText("3 artículos en negativo");
  assert.ok(screen.getByText("👯 Pasar 2 PZ desde el otro"));
  assert.match(screen.getByText(/Viene en tiras de 6 m/).textContent, /cada tira que entra son 6 MT/);
  assert.equal(screen.getAllByText("🔢 Contar").length, 3);
  fireEvent.click(screen.getByText(/Nunca se cargó un ingreso \(1\)/));
  await waitFor(() => assert.equal(screen.queryByText("CORREDERA -N"), null));
  assert.ok(screen.getByText("ESCUADRA MINI"));
  assert.ok(screen.getByText("📥 Cargar ingreso"));
});

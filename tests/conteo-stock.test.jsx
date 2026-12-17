// tests/conteo-stock.test.jsx — Plan de control de inventario (15/12), parte
// 2 (migración 243): se cuenta lo que hay en el estante y Gypi corrige solo la
// diferencia con un ajuste; cada conteo queda anotado aunque coincida.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { diferenciaConteo, coincide, notaAjusteConteo, textoResultado, paraContar, exactitud } from "../app/lib/conteoStock.js";
import { conteoStockBody } from "../app/lib/schemas.ts";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/conteo/route.js");
const { default: ConteoStock } = await import("../app/components/ConteoStock.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const BISAGRA = { sku: "1.3.2.16.155", nombre: "BISAGRA POMELA 80X62", unidad: "PZ", division: "MUEBLES", activo: true, stock: 4, ultimo_precio: 1000 };

// ─── Reglas ───

test("diferencia — contado menos lo que tenía Gypi; coincide sin diferencia", () => {
  assert.equal(diferenciaConteo(10, 4), 6);
  assert.equal(diferenciaConteo(0, -220), 220);
  assert.equal(diferenciaConteo(2.5, 2.5), 0);
  assert.equal(coincide(0), true);
  assert.equal(coincide(0.0001), true);
  assert.equal(coincide(-1), false);
  assert.equal(notaAjusteConteo(10, 4), "Conteo físico: había 10, Gypi tenía 4");
  assert.equal(textoResultado({ contado: 10, sistema: 4, diferencia: 6, unidad: "PZ" }), "Gypi tenía 4 PZ y contaste 10 PZ. Se corrigió +6 PZ.");
  assert.equal(textoResultado({ contado: 3, sistema: 3, diferencia: 0 }), "Coincide con Gypi: 3.");
});

test("para contar — primero lo negativo, después lo retirado sin stock, después lo de más valor; sin precios", () => {
  const hoy = "2026-12-15T12:00:00Z";
  const articulos = [
    { sku: "A", nombre: "Valioso", stock: 10, ultimo_precio: 5000 },
    { sku: "B", nombre: "Negativo chico", stock: -2 },
    { sku: "C", nombre: "Negativo grande", stock: -220 },
    { sku: "D", nombre: "Retirado", stock: 0 },
    { sku: "E", nombre: "Contado ayer", stock: -5 },
    { sku: "F", nombre: "Barato", stock: 3, ultimo_precio: 10 },
    { sku: "G", nombre: "Sin precio", stock: 3 },
    { sku: "H", nombre: "Valioso contado hace 10 días", stock: 50, ultimo_precio: 9000 },
  ];
  const lista = paraContar({
    articulos, hay: new Map([["D", 0]]), hoy,
    retiros: [{ sku: "D", fecha: "2026-12-14" }],
    conteos: [{ sku: "E", created_at: "2026-12-14T10:00:00Z" }, { sku: "H", created_at: "2026-12-05T10:00:00Z" }],
  });
  assert.deepEqual(lista.map((x) => x.sku), ["C", "B", "D", "A", "F"]);
  assert.equal(lista[0].motivo, "En negativo");
  assert.equal(lista[2].motivo, "Se retiró y Gypi dice que no queda");
  assert.equal(lista[3].motivo, "Mucho valor, nunca se contó");
  assert.equal("valor" in lista[0] || "ultimo_precio" in lista[0], false, "no sale el precio");
});

test("exactitud — cuántos conteos coincidieron", () => {
  assert.deepEqual(exactitud([{ diferencia: 0 }, { diferencia: 2 }, { diferencia: 0 }, { diferencia: -1 }]), { conteos: 4, coinciden: 2, pct: 50 });
  assert.deepEqual(exactitud([]), { conteos: 0, coinciden: 0, pct: null });
});

test("esquema — lo contado no puede ser negativo; hasta 50", () => {
  assert.equal(conteoStockBody.safeParse({ renglones: [{ sku: "1.2", contado: 0 }] }).success, true);
  assert.equal(conteoStockBody.safeParse({ renglones: [{ sku: "1.2", contado: -1 }] }).success, false);
  assert.equal(conteoStockBody.safeParse({ renglones: Array.from({ length: 51 }, () => ({ sku: "1.2", contado: 1 })) }).success, false);
});

test("migración 243 — tabla con RLS por empresa, sin borrar ni cambiar, en un solo bloque, y en el chequeo de la base", () => {
  const sql = readFileSync(new URL("../supabase/migrations/243_conteos_stock.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.conteos_stock/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /grant select, insert on public\.conteos_stock to authenticated/);
  assert.doesNotMatch(sql, /grant[^;]*(update|delete)[^;]*conteos_stock/);
  assert.equal((sql.match(/^do \$mig\$/gm) || []).length, 1);
  assert.ok(MIGRACIONES.some((m) => m.n === 243 && m.tablas.conteos_stock));
});

// ─── Ruta ───

function mockRuta({ articulo = BISAGRA, sinTabla = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Fabián" }] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: () => ({ status: 200, body: articulo ? [articulo] : [] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/conteos_stock"),
      respond: (u, o) => {
        if (sinTabla) return { status: 404, body: { code: "PGRST205", message: "Could not find the table 'public.conteos_stock' in the schema cache" } };
        if (o.method === "POST") { const body = JSON.parse(o.body); escrito.push({ tabla: "conteos_stock", body }); return { status: 201, body: [{ id: 1, ...body }] }; }
        return { status: 200, body: [] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/movimientos_stock"),
      respond: (u, o) => {
        if (o.method === "POST") { const body = JSON.parse(o.body); escrito.push({ tabla: "movimientos_stock", body }); return { status: 201, body: [{ id: 77, ...body }] }; }
        return { status: 200, body: [] };
      },
    },
  ]);
  return escrito;
}
const token = async (rol = "operativo") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const req = (t, body, method = "POST") => new Request("http://localhost/api/stock/conteo", {
  method, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
});

test("/api/stock/conteo — el operario cuenta 10 donde Gypi tenía 4: ajuste +6 y conteo anotado", async () => {
  const escrito = mockRuta();
  const res = await api.POST(req(await token(), { renglones: [{ sku: BISAGRA.sku, contado: 10 }] }));
  assert.equal(res.status, 200);
  const { resultados } = await res.json();
  assert.deepEqual(resultados[0], { sku: BISAGRA.sku, nombre: BISAGRA.nombre, unidad: "PZ", contado: 10, sistema: 4, diferencia: 6, ajuste: true });
  const mov = escrito.find((x) => x.tabla === "movimientos_stock").body;
  assert.equal(mov.tipo, "ajuste");
  assert.equal(mov.cantidad, 6);
  assert.equal(mov.empresa_id, E);
  assert.equal(mov.empleado_nombre, "Fabián");
  assert.match(mov.notas, /Conteo físico: había 10, Gypi tenía 4/);
  const conteo = escrito.find((x) => x.tabla === "conteos_stock").body;
  assert.equal(conteo.movimiento_id, 77);
  assert.equal(conteo.diferencia, 6);
  assert.equal(conteo.sistema, 4);
});

test("/api/stock/conteo — si coincide no hay ajuste, pero el conteo queda", async () => {
  const escrito = mockRuta();
  const res = await api.POST(req(await token(), { renglones: [{ sku: BISAGRA.sku, contado: 4 }] }));
  assert.equal(res.status, 200);
  assert.equal(escrito.filter((x) => x.tabla === "movimientos_stock").length, 0);
  const conteo = escrito.find((x) => x.tabla === "conteos_stock").body;
  assert.equal(conteo.diferencia, 0);
  assert.equal(conteo.movimiento_id, null);
});

test("/api/stock/conteo — sin la 243 avisa y no carga ningún ajuste", async () => {
  const escrito = mockRuta({ sinTabla: true });
  const res = await api.POST(req(await token(), { renglones: [{ sku: BISAGRA.sku, contado: 10 }] }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 243/);
  assert.equal(escrito.length, 0);
});

test("/api/stock/conteo — un artículo que no está en el stock, 404", async () => {
  mockRuta({ articulo: null });
  const res = await api.POST(req(await token(), { renglones: [{ sku: "9.9.9", contado: 1 }] }));
  assert.equal(res.status, 404);
});

test("/api/stock/conteo GET — lo negativo para contar primero, sin precios", async () => {
  mockRuta({ articulo: { ...BISAGRA, stock: -3 } });
  const res = await api.GET(req(await token(), null, "GET"));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.para_contar[0].sku, BISAGRA.sku);
  assert.equal(data.para_contar[0].motivo, "En negativo");
  assert.equal(JSON.stringify(data).includes("ultimo_precio"), false);
  assert.deepEqual(data.exactitud, { conteos: 0, coinciden: 0, pct: null });
  // B5 (17/12): cuántos se contaron hoy entre todos y la meta del día
  assert.deepEqual([data.hoy.contados, data.hoy.meta], [0, 5]);
  assert.match(data.hoy.fecha, /^\d{4}-\d{2}-\d{2}$/);
});

// ─── Pantalla ───

test("pantalla — elige de la lista, cuenta sin ver el número de Gypi y muestra lo que se corrigió", async () => {
  const enviados = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/api/stock/conteo")) {
      if ((opts.method || "GET") === "GET") {
        return new Response(JSON.stringify({ ok: true, para_contar: [{ sku: BISAGRA.sku, nombre: BISAGRA.nombre, unidad: "PZ", motivo: "En negativo", prioridad: 1 }], ultimos: [], exactitud: { conteos: 4, coinciden: 3, pct: 75 } }), { status: 200 });
      }
      const body = JSON.parse(opts.body);
      enviados.push(body);
      return new Response(JSON.stringify({ ok: true, resultados: [{ sku: BISAGRA.sku, nombre: BISAGRA.nombre, unidad: "PZ", contado: 10, sistema: -3, diferencia: 13, ajuste: true }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  render(<ConteoStock usuario={{ id: EMP, rol: "operativo" }} onClose={() => {}} />);
  assert.match((await screen.findByText(/conteos coincidieron/)).textContent, /3 de 4/);
  fireEvent.click(await screen.findByText(BISAGRA.nombre));
  assert.equal(screen.queryByText(/-3/), null, "no muestra lo que dice Gypi antes de contar");
  fireEvent.change(screen.getByLabelText("¿Cuántos hay? (PZ)"), { target: { value: "10" } });
  fireEvent.click(screen.getByText("Guardar conteo"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual(enviados[0].renglones, [{ sku: BISAGRA.sku, contado: 10 }]);
  assert.match(enviados[0].op_id, /^[0-9a-f-]{36}$/);
  assert.match((await screen.findByText(/Se corrigió/)).textContent, /Gypi tenía -3 PZ y contaste 10 PZ\. Se corrigió \+13 PZ\./);
});

test("pantalla — cero es un conteo válido (no hay ninguno)", async () => {
  const enviados = [];
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes("/api/stock/conteo") && opts.method === "POST") {
      enviados.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ ok: true, resultados: [{ sku: BISAGRA.sku, nombre: BISAGRA.nombre, contado: 0, sistema: 0, diferencia: 0, ajuste: false }] }), { status: 200 });
    }
    if (String(url).includes("/api/stock/conteo")) return new Response(JSON.stringify({ ok: true, para_contar: [{ sku: BISAGRA.sku, nombre: BISAGRA.nombre, unidad: "PZ", motivo: "En negativo", prioridad: 1 }], exactitud: { conteos: 0 } }), { status: 200 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  render(<ConteoStock usuario={{ id: EMP, rol: "operativo" }} onClose={() => {}} />);
  fireEvent.click(await screen.findByText(BISAGRA.nombre));
  fireEvent.change(screen.getByLabelText("¿Cuántos hay? (PZ)"), { target: { value: "0" } });
  fireEvent.click(screen.getByText("Guardar conteo"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].renglones[0].contado, 0);
  await screen.findByText(/Coincide con Gypi/);
});

// tests/aviso-sin-stock.test.jsx — Plan de control de inventario (15/12),
// parte 1: al retirar o consumir más de lo que Gypi tiene, avisa con la
// última vez que entró el artículo; se puede seguir igual (no frena a la planta).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  pedidoPorSku, ultimosIngresos, revisarStock, faltantes, textoFalta, textoUltimoIngreso, mensajeFaltantes, partesBarra, textoBarra, loQueHay,
} from "../app/lib/avisoSinStock.js";
import { revisarStockBody } from "../app/lib/schemas.ts";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/revisar/route.js");
const { default: RetirarMaterial } = await import("../app/components/RetirarMaterial.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const BISAGRA = { sku: "1.3.2.16.155", nombre: "BISAGRA POMELA 80X62", unidad: "PZ", division: "MUEBLES", activo: true, stock: 4, disponible: 4 };

// ─── Reglas ───

test("pedido — suma los renglones repetidos del mismo artículo", () => {
  const p = pedidoPorSku([{ sku: "A", cantidad: 2 }, { sku: "B", cantidad: 1 }, { sku: "A", cantidad: 1.5 }, { sku: "", cantidad: 9 }]);
  assert.deepEqual([...p], [["A", 3.5], ["B", 1]]);
});

test("último ingreso — el más nuevo entre Gypi, la planilla y las facturas; los precios de referencia (cantidad 0) no cuentan", () => {
  const u = ultimosIngresos(
    [
      { sku: "A", tipo: "ingreso", fecha: "2026-11-12", proveedor: "GRUPO EURO SA", cantidad: 20 },
      { sku: "A", tipo: "ingreso", fecha: "2026-12-10", proveedor: "Anulado", cantidad: 5, anulado: true },
    ],
    [
      { sku: "A", fecha: "2026-12-01", proveedor: "BOSQUES DEL SUR S.A.", cantidad: 10, origen: "mrp" },
      { sku: "B", fecha: "2026-12-04", proveedor: "S/N", cantidad: 0, origen: "mrp" },
    ],
  );
  assert.deepEqual(u.get("A"), { fecha: "2026-12-01", proveedor: "BOSQUES DEL SUR S.A.", cantidad: 10, origen: "mrp" });
  assert.equal(u.has("B"), false, "un precio de referencia no es un ingreso");
});

test("revisar — stock de la planilla más lo cargado en Gypi después; falta si se saca más de lo que hay", () => {
  const pedido = pedidoPorSku([{ sku: "A", cantidad: 5 }, { sku: "B", cantidad: 1 }, { sku: "C", cantidad: 0 }]);
  const rev = revisarStock(
    pedido,
    [{ sku: "A", nombre: "Bisagra", unidad: "PZ", stock: 4 }, { sku: "B", nombre: "Corredera", unidad: "PZ", stock: 0 }, { sku: "C", stock: -2 }],
    new Map([["B", 3]]),
    new Map([["A", { fecha: "2026-11-12", proveedor: "GRUPO EURO SA", cantidad: 20 }]]),
  );
  assert.deepEqual(rev.map((r) => [r.sku, r.hay, r.pide, r.falta]), [["A", 4, 5, true], ["B", 3, 1, false], ["C", -2, 0, false]]);
  assert.deepEqual(faltantes(rev).map((r) => r.sku), ["A"]);
  assert.equal(textoFalta(rev[0]), "Gypi tiene 4 PZ y vas a sacar 5 PZ.");
  assert.equal(textoUltimoIngreso(rev[0]), "Último ingreso: 12/11/26 de GRUPO EURO SA (20 PZ).");
  assert.equal(textoUltimoIngreso(rev[1]), "Nunca se cargó un ingreso de este artículo.");
  assert.match(textoFalta({ hay: 0, pide: 2, unidad: "MT" }), /^Gypi no tiene stock y vas a sacar 2 MT/);
  assert.match(textoFalta({ hay: -3, pide: 1 }), /ya está en negativo \(-3\)/);
});

test("mensaje para la oficina — lista lo que falta y aclara que se puede seguir", () => {
  const f = Array.from({ length: 10 }, (_, i) => ({ sku: `S${i}`, nombre: `Art ${i}`, hay: 0, pide: 1, falta: true, ultimo_ingreso: null }));
  const m = mensajeFaltantes(f);
  assert.match(m, /• Art 0: Gypi no tiene stock/);
  assert.match(m, /…y 2 más\./);
  assert.match(m, /quedan en negativo para contarlos/);
});

test("esquema — renglones con cantidad 0 o más; nada vacío", () => {
  assert.equal(revisarStockBody.safeParse({ renglones: [{ sku: "1.2.3" }] }).success, true);
  assert.equal(revisarStockBody.safeParse({ renglones: [] }).success, false);
  assert.equal(revisarStockBody.safeParse({ renglones: [{ sku: "1.2.3", cantidad: -1 }] }).success, false);
});

// ─── Ruta ───

function mockRuta({ articulos = [BISAGRA], ingresos = [], precios = [], cfg = null, nuevos = [] } = {}) {
  const pedidos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: (u) => { pedidos.push(u); return { status: 200, body: articulos }; } },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: cfg ? [{ valor: cfg }] : [] }) },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: (u) => { pedidos.push(u); return { status: 200, body: precios }; } },
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: (u) => { pedidos.push(u); return { status: 200, body: u.includes("tipo=eq.ingreso") ? ingresos : u.includes("id=gt.") ? nuevos : [] }; } },
  ]);
  return pedidos;
}
const token = async (rol = "operativo") => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const req = (t, body) => new Request("http://localhost/api/stock/revisar", {
  method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

test("/api/stock/revisar — el operario ve si falta y el último ingreso, sin precios; filtra por su empresa", async () => {
  const pedidos = mockRuta({
    precios: [{ sku: BISAGRA.sku, fecha: "2026-11-30", proveedor: "GRUPO EURO SA", cantidad: 10, origen: "mrp" }],
    cfg: { movs_incluidos: { hasta: 100, at: "2026-12-15T09:00:00Z" } },
    nuevos: [{ sku: BISAGRA.sku, tipo: "consumo", cantidad: 3, anulado: false }],
  });
  const res = await api.POST(req(await token(), { renglones: [{ sku: BISAGRA.sku, cantidad: 2 }] }));
  assert.equal(res.status, 200);
  const { revision } = await res.json();
  assert.equal(revision[0].hay, 1, "4 de la planilla menos 3 retirados después");
  assert.equal(revision[0].falta, true);
  assert.deepEqual(revision[0].ultimo_ingreso, { fecha: "2026-11-30", proveedor: "GRUPO EURO SA", cantidad: 10, origen: "mrp" });
  assert.equal("precio" in revision[0].ultimo_ingreso, false);
  for (const u of pedidos) assert.ok(u.includes(`empresa_id=eq.${E}`), u);
  assert.ok(pedidos.some((u) => /v_precios_articulos.*select=sku,fecha,proveedor,cantidad,origen/.test(decodeURIComponent(u))), "no pide el precio");
});

test("/api/stock/revisar — sin renglones, 400", async () => {
  mockRuta();
  const res = await api.POST(req(await token(), { renglones: [] }));
  assert.equal(res.status, 400);
});

// ─── Pantalla del operario ───

function mockPantalla({ revision }) {
  const enviados = [];
  global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (String(url).includes("/api/stock/revisar")) {
      return new Response(JSON.stringify({ ok: true, revision }), { status: 200 });
    }
    if (String(url).includes("/api/stock/movimientos")) {
      const { op_id: _op, ...sinOp } = body;
      enviados.push(sinOp);
      return new Response(JSON.stringify({ ok: true, movimiento: { id: 9, ...body, nombre: BISAGRA.nombre, unidad: "PZ" } }), { status: 200 });
    }
    if (body?.path?.startsWith("articulos_stock")) return new Response(JSON.stringify({ data: [BISAGRA] }), { status: 200 });
    if (body?.path?.startsWith("proyectos")) return new Response(JSON.stringify({ data: [{ id: 1, ot: "M-7495", cliente: "Pérez" }] }), { status: 200 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  return enviados;
}

const OPERARIO = { id: EMP, rol: "operativo", empresa_id: E };
const REV = { sku: BISAGRA.sku, nombre: BISAGRA.nombre, unidad: "PZ", hay: 4, pide: 0, falta: false, ultimo_ingreso: { fecha: "2026-11-12", proveedor: "GRUPO EURO SA", cantidad: 20, origen: "mrp" } };

test("retirar — muestra cuánto hay según Gypi; si saca más, avisa con el último ingreso y deja seguir", async () => {
  const enviados = mockPantalla({ revision: [REV] });
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={BISAGRA.sku} otInicial="M-7495" onClose={() => {}} />);
  await waitFor(() => assert.match(screen.getByText(/Hay según Gypi/).textContent, /4/));
  fireEvent.change(screen.getByLabelText("Cantidad (PZ)"), { target: { value: "6" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  const aviso = await screen.findByRole("alert", { name: "Falta stock en Gypi" });
  assert.match(aviso.textContent, /Gypi tiene 4, te faltan 2 PZ/);
  assert.match(aviso.textContent, /Último ingreso: 12\/11\/26 de GRUPO EURO SA \(20 PZ\)/);
  assert.equal(enviados.length, 0, "todavía no se registró");
  fireEvent.click(screen.getByText("Los tengo en la mano: retirar 6 PZ"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].cantidad, 6);
});

test("retirar — volver a corregir; con lo que alcanza no avisa", async () => {
  const enviados = mockPantalla({ revision: [REV] });
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={BISAGRA.sku} otInicial="M-7495" onClose={() => {}} />);
  await screen.findByText(/Hay según Gypi/);
  fireEvent.change(screen.getByLabelText("Cantidad (PZ)"), { target: { value: "6" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  fireEvent.click(await screen.findByText("Cambiar la cantidad"));
  fireEvent.change(screen.getByLabelText("Cantidad (PZ)"), { target: { value: "3" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].cantidad, 3);
  assert.equal(screen.queryByRole("alert", { name: "Falta stock en Gypi" }), null);
});

test("retirar — sin ingresos cargados lo dice al elegir; una devolución nunca avisa", async () => {
  const enviados = mockPantalla({ revision: [{ ...REV, hay: 0, ultimo_ingreso: null }] });
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={BISAGRA.sku} otInicial="M-7495" onClose={() => {}} />);
  await screen.findByText("Nunca se cargó un ingreso de este artículo.");
  fireEvent.click(screen.getByText("↩️ Devuelvo lo que sobró"));
  fireEvent.change(screen.getByLabelText("Cantidad (PZ)"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Registrar devolución"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].tipo, "devolucion");
});

test("retirar — si no se puede revisar (sin señal), registra como siempre", async () => {
  const enviados = mockPantalla({ revision: null });
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={BISAGRA.sku} otInicial="M-7495" onClose={() => {}} />);
  await screen.findByText(/Disponible según la planilla/);
  fireEvent.change(screen.getByLabelText("Cantidad (PZ)"), { target: { value: "99" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  await waitFor(() => assert.equal(enviados.length, 1));
});

// ─── B1 (auditoría 17/12): aviso visual ───

const { sumarCantidad } = await import("../app/lib/movimientosStock.js");

test("B1 — barra hay/falta, titular y lo que se puede sacar", () => {
  assert.deepEqual(partesBarra({ hay: 4, pide: 6 }), { verde: 67, rojo: 33, hay: 4, falta: 2, alcanza: false });
  assert.deepEqual(partesBarra({ hay: -3, pide: 2 }), { verde: 0, rojo: 100, hay: -3, falta: 2, alcanza: false });
  assert.equal(partesBarra({ hay: 10, pide: 6 }).alcanza, true);
  assert.equal(textoBarra({ hay: 4, pide: 6, unidad: "PZ" }), "Gypi tiene 4, te faltan 2 PZ");
  assert.equal(textoBarra({ hay: 0, pide: 6, unidad: "PZ" }), "Gypi no tiene, te faltan 6 PZ");
  assert.equal(textoBarra({ hay: -1, pide: 2 }), "Gypi ya está en negativo (-1), te faltan 2");
  assert.equal(textoBarra({ hay: 10, pide: 6, unidad: "PZ" }), "Alcanza: quedan 4 PZ");
  assert.equal(loQueHay({ hay: 4.5 }), 4.5);
  assert.equal(loQueHay({ hay: -2 }), 0);
  assert.equal(sumarCantidad("", 1), "1");
  assert.equal(sumarCantidad("2,5", 1), "3,5");
  assert.equal(sumarCantidad("1", -1), "");
  assert.equal(sumarCantidad("0,5", -1), "");
});

test("B1 retirar — − y +, la barra mientras elige y \"Retirar solo lo que hay\"", async () => {
  const enviados = mockPantalla({ revision: [{ ...REV, foto_url: "https://x.test/bisagra.jpg" }] });
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={BISAGRA.sku} otInicial="M-7495" onClose={() => {}} />);
  await screen.findByAltText(`Foto de ${BISAGRA.nombre}`);
  const mas = screen.getByRole("button", { name: "Uno más" });
  for (let i = 0; i < 6; i++) fireEvent.click(mas);
  fireEvent.click(screen.getByRole("button", { name: "Uno menos" }));
  fireEvent.click(mas);
  assert.equal(screen.getByLabelText("Cantidad (PZ)").value, "6");
  assert.ok(screen.getByRole("img", { name: "Gypi tiene 4, te faltan 2 PZ" }), "la barra se ve antes de registrar");
  fireEvent.click(screen.getByText("Registrar retiro"));
  await screen.findByRole("alert", { name: "Falta stock en Gypi" });
  fireEvent.click(screen.getByText("Retirar solo 4 PZ, lo que hay"));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].cantidad, 4);
});

test("B1 retirar — sin nada en Gypi no ofrece \"solo lo que hay\"", async () => {
  mockPantalla({ revision: [{ ...REV, hay: 0 }] });
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} skuInicial={BISAGRA.sku} otInicial="M-7495" onClose={() => {}} />);
  await screen.findByText(/Hay según Gypi/);
  fireEvent.change(screen.getByLabelText("Cantidad (PZ)"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
  await screen.findByRole("alert", { name: "Falta stock en Gypi" });
  assert.equal(screen.queryByText(/lo que hay$/), null);
  assert.ok(screen.getByText("Los tengo en la mano: retirar 2 PZ"));
});

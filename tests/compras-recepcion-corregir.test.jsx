// tests/compras-recepcion-corregir.test.jsx — Corregir una recepción (Tadeo, 06/12; E6).
// Copia de la base de tests/compras-recepcion.test.jsx — Compras, parte 22 (ítem 41): los jefes
// de taller o Administración reciben la OC con el remito; cada renglón con
// SKU entra como ingreso de stock; la factura puede llegar después y, si
// cambia el precio, el ingreso se reemplaza (migración 115).
import "./helpers/domSetup.js";
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { comprasBody } from "../app/lib/schemas.ts";
import { _limpiarCacheAlcance } from "../app/lib/alcance.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
beforeEach(() => _limpiarCacheAlcance());
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/compras/route.js");
const { default: RecibirCompra } = await import("../app/components/RecibirCompra.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const OC = { id: 101, numero: 8, proveedor_id: 1, proveedor_nombre: "Aluar", estado: "enviada", moneda: "ARS", enviada_at: "2026-10-17T12:00:00Z", created_at: "2026-10-17T12:00:00Z" };
const PERFIL = { id: 1, orden_id: 101, sku: "3.3.1.6", descripcion: "Perfil 0277", unidad: "MT", cantidad: 12, precio_unitario: 1500, cantidad_recibida: 0, ot: "M-7495", pedido_id: 5 };
const TORNILLOS = { id: 2, orden_id: 101, sku: null, descripcion: "Tornillos 4x40", unidad: "cajas", cantidad: 2, precio_unitario: null, cantidad_recibida: 0, ot: null, pedido_id: 6 };

// ─── Ruta ───

// Lo que contestan las funciones de la migración 130 si todo sale bien
function respuestaRpc(nombre, body) {
  if (nombre === "compras_recibir") {
    return { ok: true, recepcion: { id: 77, orden_id: body.p_orden, ...body.p_recepcion }, estado: "recibida", ingresos: body.p_lineas.filter((l) => l.ingreso).length };
  }
  if (nombre === "compras_anular_recepcion") return { ok: true, recepcion: { id: body.p_recepcion, anulada: true }, estado: "enviada", movimientos: 1 };
  return { ok: true, orden: { id: body.p_orden, ...body.p_cabecera }, reemplazados: 1 };
}

function mockRuta({ supervisor = null, oc = OC, items = [PERFIL, TORNILLOS], recepcion = null, lineas = [], movs = [], recepciones = [], falla = null, fallaPatch = null, rpc = null } = {}) {
  const escrito = [];
  let siguienteMov = 500;
  const anotar = (tabla, u, o) => {
    const body = o.body ? JSON.parse(o.body) : null;
    escrito.push({ tabla, metodo: o.method, url: u, body });
    return body;
  };
  const tabla = (nombre, leer) => ({
    match: (u) => u.includes(`/rest/v1/${nombre}?`) || u.endsWith(`/rest/v1/${nombre}`),
    respond: (u, o) => {
      if (falla && nombre.startsWith("recepciones")) return { status: 404, body: { message: falla } };
      if (fallaPatch && o.method === "PATCH") return { status: 400, body: { code: "PGRST204", message: fallaPatch } };
      if (!o.method || o.method === "GET") return { status: 200, body: leer(u) };
      const body = anotar(nombre, u, o);
      if (nombre === "movimientos_stock" && o.method === "POST") {
        const lista = Array.isArray(body) ? body : [body];
        return { status: 201, body: lista.map((m) => ({ id: siguienteMov++, ...m })) };
      }
      return { status: o.method === "POST" ? 201 : 200, body: Array.isArray(body) ? body : [{ id: 77, ...body }] };
    },
  });
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/rest/v1/rpc/compras_"),
      respond: (u, o) => {
        const nombre = u.split("/rpc/")[1];
        const body = JSON.parse(o.body);
        escrito.push({ tabla: `rpc:${nombre}`, metodo: "POST", url: u, body });
        return rpc ? rpc(nombre, body) : { status: 200, body: respuestaRpc(nombre, body) };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/empleados"),
      respond: (u) => u.includes("solo_su_division")
        ? { status: 200, body: [{ id: EMP, legajo: 7, division: supervisor, solo_su_division: Boolean(supervisor) }] }
        : u.includes("select=id,legajo") ? { status: 200, body: [{ id: EMP, legajo: 7 }] } : { status: 200, body: [{ nombre: "Pedro Jefe" }] },
    },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: () => ({ status: 200, body: [{ sku: "3.3.1.6", nombre: "Tablilla perfil 0277", unidad: "MT", division: "ALUMINIO" }] }) },
    tabla("recepciones_compra_items", () => lineas),
    tabla("recepciones_compra", () => (recepcion ? [recepcion] : recepciones)),
    tabla("ordenes_compra_items", () => items.map((it) => ({ ...it }))),
    tabla("ordenes_compra", () => (oc ? [oc] : [])),
    tabla("movimientos_stock", () => movs),
    tabla("pedidos_compra", () => []),
  ]);
  return escrito;
}

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}
const req = (t, body) => new Request("http://localhost/api/compras", {
  method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});


test("validación — recepcion_corregir pide remito y al menos un renglón", () => {
  const ok = (b) => comprasBody.safeParse(b).success;
  const base = { accion: "recepcion_corregir", id: 9, remito: "R-1", items: [{ item_id: 1, cantidad: 10 }] };
  assert.equal(ok(base), true);
  assert.equal(ok({ ...base, remito: "" }), false);
  assert.equal(ok({ ...base, items: [] }), false);
});

test("/api/compras recepcion_corregir — anula la vieja y carga la nueva con las cantidades corregidas, sin volver a avisar", async () => {
  const escrito = mockRuta({ recepcion: { id: 9, orden_id: 101, remito: "R-1", anulada: false, foto_url: "https://x.test/r.jpg", notas: null } });
  const res = await api.POST(req(await token("gerencial"), { accion: "recepcion_corregir", id: 9, remito: "R-1", items: [{ item_id: 1, cantidad: 10 }] }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.corregida, true);
  assert.deepEqual(escrito.filter((x) => x.tabla.startsWith("rpc:")).map((x) => x.tabla), ["rpc:compras_anular_recepcion", "rpc:compras_recibir"]);
  const recibir = escrito.find((x) => x.tabla === "rpc:compras_recibir").body;
  assert.deepEqual(recibir.p_lineas.map((l) => [l.item_id, l.cantidad]), [[1, 10]]);
  assert.equal(recibir.p_recepcion.foto_url, "https://x.test/r.jpg", "queda la foto del remito");
  assert.equal(escrito.some((x) => x.tabla === "notificaciones"), false);
});

test("/api/compras recepcion_corregir — anulada, renglón ajeno u operario: no toca nada", async () => {
  let escrito = mockRuta({ recepcion: { id: 9, orden_id: 101, remito: "R-1", anulada: true } });
  let res = await api.POST(req(await token("gerencial"), { accion: "recepcion_corregir", id: 9, remito: "R-1", items: [{ item_id: 1, cantidad: 1 }] }));
  assert.equal(res.status, 409);
  assert.equal(escrito.length, 0);
  escrito = mockRuta({ recepcion: { id: 9, orden_id: 101, remito: "R-1", anulada: false } });
  res = await api.POST(req(await token("gerencial"), { accion: "recepcion_corregir", id: 9, remito: "R-1", items: [{ item_id: 99, cantidad: 1 }] }));
  assert.equal(res.status, 409);
  assert.equal(escrito.length, 0);
  escrito = mockRuta({ recepcion: { id: 9, orden_id: 101, remito: "R-1", anulada: false } });
  res = await api.POST(req(await token("operativo"), { accion: "recepcion_corregir", id: 9, remito: "R-1", items: [{ item_id: 1, cantidad: 1 }] }));
  assert.equal(res.status, 403);
  assert.equal(escrito.length, 0);
});

test("/api/compras recepcion_corregir — si la nueva no entra, avisa que la vieja quedó anulada", async () => {
  mockRuta({
    recepcion: { id: 9, orden_id: 101, remito: "R-1", anulada: false },
    rpc: (nombre, body) => nombre === "compras_recibir" ? { status: 200, body: { ok: false, tipo: "renglon" } } : { status: 200, body: respuestaRpc(nombre, body) },
  });
  const res = await api.POST(req(await token("gerencial"), { accion: "recepcion_corregir", id: 9, remito: "R-1", items: [{ item_id: 1, cantidad: 1 }] }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /Se anuló la recepción del remito R-1.*Registrar lo que llegó/);
});

test("Recibir — ✏ Corregir una recepción precarga lo que se cargó y manda las cantidades nuevas", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes("/api/compras")) { pedidos.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ ok: true, ingresos: 1, corregida: true }), { status: 200 }); }
    const { path = "" } = JSON.parse(opts.body || "{}");
    const tabla = path.split("?")[0];
    const datos = {
      ordenes_compra: [{ ...OC, estado: "recibida_parcial" }],
      ordenes_compra_items: [{ ...PERFIL, cantidad_recibida: 12 }],
      recepciones_compra: [{ id: 9, orden_id: 101, remito: "R-1", empleado_nombre: "Pedro", created_at: "2026-12-05T10:00:00Z", anulada: false }],
      recepciones_compra_items: [{ item_id: 1, cantidad: 12 }],
    }[tabla] || [];
    return new Response(JSON.stringify({ ok: true, data: datos }), { status: 200 });
  };
  render(<RecibirCompra empresaId={E} comprador />);
  fireEvent.click(await screen.findByText(/OC N° 8/));
  fireEvent.click(await screen.findByRole("button", { name: "Corregir recepción del remito R-1" }));
  const campo = await screen.findByLabelText("Perfil 0277");
  await waitFor(() => assert.equal(campo.value, "12"));
  fireEvent.change(campo, { target: { value: "10" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual(pedidos[0], { accion: "recepcion_corregir", id: 9, remito: "R-1", notas: null, items: [{ item_id: 1, cantidad: 10 }] });
  assert.ok(await screen.findByText(/Recepción del remito R-1 corregida/));
});

// tests/pedidos-de-factura.test.jsx — I2 (auditoría 25/12): al sumar al stock
// una factura del S.O.S se cierran los pedidos de compra de esos artículos.
// Datos de mentira.
process.env.JWT_SECRET ||= "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const { destinoDelPedido, pedidosAbiertos, repartirEntrePedidos, textoPedidoAbierto } = await import("../app/lib/pedidosDeFactura.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/stock/movimientos/route.js");
const { default: FacturasAlStock } = await import("../app/components/FacturasAlStock.jsx");
const { olvidarUnidadesCompra } = await import("../app/hooks/useUnidadesCompra.js");
const { olvidarOts } = await import("../app/hooks/useOts.js");

afterEach(() => { cleanup(); olvidarUnidadesCompra(); olvidarOts(); });

const E = "11111111-1111-1111-1111-111111111111";
const E2 = "33333333-3333-3333-3333-333333333333"; // sin el módulo Compras
const EMP = "22222222-2222-2222-2222-222222222222";
const JUAN = "44444444-4444-4444-4444-444444444444";
const OP = "8a3f0c52-6a7e-4c7b-9f0e-2b1d3c4e5f60";
const HOY = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

const COTIZAR = { id: 2, numero: 2, estado: "borrador", proveedor_id: null, proveedor_nombre: "A cotizar" };
const SUYA = { id: 9, numero: 9, estado: "enviada", proveedor_id: 7, proveedor_nombre: "Maderas Uno" };
const AJENA = { id: 10, numero: 10, estado: "enviada", proveedor_id: 8, proveedor_nombre: "Perfiles Dos" };
const ped = (id, x = {}) => ({ id, sku: "P1", descripcion: "Placa", cantidad: 10, unidad: "UN", ot: "M-1", estado: "en_oc", empleado_id: JUAN, empleado_nombre: "Juan", created_at: `2026-10-${20 + id}T12:00:00Z`, ...x });
const item = (id, oc, x = {}) => ({ id, orden_id: oc.id, sku: "P1", descripcion: "Placa", cantidad: 10, cantidad_recibida: 0, unidad: "UN", factor: 1, unidad_stock: null, ot: "M-1", pedido_id: id, created_at: "2026-10-22T12:00:00Z", ordenes_compra: oc, ...x });

test("abiertos — los de sus órdenes primero, después los más viejos; los de otro proveedor o ya recibidos no", () => {
  const l = pedidosAbiertos({
    pedidos: [ped(1, { estado: "pendiente", cantidad: 3 }), ped(2), ped(3), ped(4), ped(5)],
    items: [item(2, COTIZAR), item(3, SUYA, { cantidad: 2, factor: 50, unidad: "caja", unidad_stock: "PZ" }), item(4, AJENA), item(5, SUYA, { cantidad_recibida: 10 })],
    proveedor: { id: 7, nombre: "Maderas Uno" },
  });
  assert.deepEqual(l.map((p) => [p.clave, p.cantidad, p.de_orden]), [["i3", 100, true], ["p1", 3, false], ["i2", 10, false]]);
  assert.equal(textoPedidoAbierto(l[2]), "Pedido de 10 UN del 22/10/26 (Juan), OC N° 2 a cotizar");
  assert.deepEqual(pedidosAbiertos({}), []);
});

test("reparto — tilda lo que alcanza a cubrir; lo parcial sigue abierto salvo que se tilde o sea de su orden", () => {
  const p = (clave, cantidad, de_orden = false) => ({ clave, cantidad, de_orden, unidad: "UN" });
  const ver = (r) => r.map((x) => [x.pedido.clave, x.marcado, x.llego, x.falta]);
  assert.deepEqual(ver(repartirEntrePedidos([p("a", 10), p("b", 5)], 12)), [["a", true, 10, 0], ["b", false, 2, 3]]);
  assert.deepEqual(ver(repartirEntrePedidos([p("a", 10), p("b", 5)], 12, { a: false })), [["a", false, 10, 0], ["b", true, 5, 0]]);
  assert.deepEqual(ver(repartirEntrePedidos([p("a", 10)], 4, { a: true })), [["a", true, 4, 6]]);
  assert.deepEqual(ver(repartirEntrePedidos([p("o", 10, true)], 4)), [["o", true, 4, 6]]);
  assert.deepEqual(ver(repartirEntrePedidos([p("a", 10)], 0)), [["a", false, 0, 10]]);
  const [parcial] = repartirEntrePedidos([p("a", 10)], 4);
  assert.match(destinoDelPedido(parcial), /Sigue abierto: faltan 6 UN/);
  assert.match(destinoDelPedido(repartirEntrePedidos([p("o", 10, true)], 4)[0]), /Llegaron 4 UN; la orden sigue esperando 6 UN/);
});

// ─── Servidor ───

const ok = (body) => () => ({ status: 200, body });
function mockApi({ pedidos = [], items = [], quedan = [], falla = false, previos = [], comprasApagado = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    { match: (u, o) => { if (o?.method && o.method !== "GET" && !u.includes("/auth/")) escrito.push({ m: o.method, u: decodeURIComponent(u.split("/rest/v1/")[1] || u), b: o.body ? JSON.parse(o.body) : null }); return false; } },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: ok([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: ok(comprasApagado ? [{ modulo: "compras", activo: true, apagado: true }] : []) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: ok([{ sku: "P1", nombre: "Placa", unidad: "UN", activo: true }]) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: ok([{ id: 7, nombre: "Maderas Uno", activo: true }]) },
    { match: (u) => u.includes("/rest/v1/empleados") && u.includes("legajo"), respond: ok([{ id: JUAN, legajo: 55 }]) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: ok([{ nombre: "Ana" }]) },
    { match: (u, o) => u.includes("/rest/v1/movimientos_stock") && o?.method === "POST", respond: (u, o) => ({ status: 201, body: JSON.parse(o.body).map((f, i) => ({ id: 700 + i, ...f })) }) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock") && u.includes("op_id"), respond: ok(previos) },
    { match: (u) => u.includes("/rest/v1/rpc/compras_recibir"), respond: ok({ ok: true, recepcion: { id: 30 }, estado: "recibida_parcial", ingresos: 0 }) },
    { match: (u, o) => u.includes("/rest/v1/pedidos_compra?") && o?.method === "PATCH", respond: (u) => (falla ? { status: 500, body: { message: "timeout" } } : { status: 200, body: pedidos.filter((p) => decodeURIComponent(u).match(/id=in\.\(([^)]*)\)/)[1].split(",").includes(String(p.id))) }) },
    { match: (u) => u.includes("/rest/v1/pedidos_compra?"), respond: ok(pedidos) },
    { match: (u, o) => u.includes("/rest/v1/ordenes_compra_items") && (!o?.method || o.method === "GET") && u.includes("limit=1&") === false && u.includes("select=id&limit=1"), respond: ok(quedan) },
    { match: (u) => u.includes("/rest/v1/ordenes_compra_items"), respond: ok(items) },
    { match: () => true, respond: ok([]) },
  ]);
  return escrito;
}
async function cargar(cierra, { cantidad = 10, rol = "gerencial", empresa = E, tipo = "ingreso" } = {}) {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: empresa, legajo: 7, rol });
  const res = await api.POST(new Request("http://localhost/api/stock/movimientos", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ accion: "registrar_varios", tipo, fecha: HOY, op_id: OP, cierra_pedidos: cierra, renglones: [{ sku: "P1", cantidad, proveedor: "Maderas Uno", comprobante: "A-00004-00006311", precio_unitario: 900 }] }),
  }));
  return { status: res.status, d: await res.json() };
}
const de = (escrito, m, tabla) => escrito.filter((x) => x.m === m && x.u.startsWith(tabla));

test("a cotizar y pendientes — quedan recibidos, salen de la orden, con historial y aviso a quien pidió", async () => {
  const escrito = mockApi({ pedidos: [ped(1, { estado: "pendiente", cantidad: 4 }), ped(2, { cantidad: 6 })], items: [item(2, COTIZAR, { cantidad: 6 })] });
  const { status, d } = await cargar(["p1", "i2"]);
  assert.equal(status, 200);
  assert.deepEqual([d.cargados, d.pedidos_cerrados, d.aviso_pedidos], [1, 2, undefined]);
  const [p] = de(escrito, "PATCH", "pedidos_compra?");
  assert.deepEqual(p.b, { estado: "recibido" });
  assert.ok(p.u.includes(`empresa_id=eq.${E}`) && p.u.includes("estado=in.(pendiente,en_oc)"));
  assert.ok(de(escrito, "DELETE", "ordenes_compra_items")[0].u.includes("id=in.(2)"));
  assert.equal(de(escrito, "PATCH", "ordenes_compra?")[0].b.estado, "anulada", "la orden a cotizar quedó sin renglones");
  const h = de(escrito, "POST", "pedidos_compra_cambios")[0].b;
  assert.equal(h.length, 2);
  assert.match(h[0].cambios[0].despues, /Recibido con la factura A-00004-00006311 de Maderas Uno/);
  assert.equal(de(escrito, "POST", "notificaciones")[0].b.destinatario_rol, "55");
  assert.equal(de(escrito, "POST", "movimientos_stock")[0].b[0].cierra_pedidos, undefined);
});

test("a cotizar con más renglones — la orden sigue abierta", async () => {
  const escrito = mockApi({ pedidos: [ped(2)], items: [item(2, COTIZAR), item(3, COTIZAR)], quedan: [{ id: 3 }] });
  assert.equal((await cargar(["i2"])).d.pedidos_cerrados, 1);
  assert.equal(de(escrito, "PATCH", "ordenes_compra?").length, 0);
});

test("orden del proveedor — una recepción sin sumar otra vez al stock, en su unidad, enlazada al ingreso", async () => {
  const escrito = mockApi({ pedidos: [ped(3)], items: [item(3, SUYA, { cantidad: 4, factor: 5, unidad: "caja", unidad_stock: "UN" })] });
  assert.equal((await cargar(["i3"])).d.pedidos_cerrados, 1);
  const [r] = de(escrito, "POST", "rpc/compras_recibir");
  assert.deepEqual(r.b.p_lineas, [{ item_id: 3, cantidad: 2, ingreso: null }]);
  assert.deepEqual([r.b.p_orden, r.b.p_recepcion.remito, r.b.p_recepcion.op_id], [9, "A-00004-00006311", `${OP}-oc9`]);
  const [l] = de(escrito, "PATCH", "recepciones_compra_items");
  assert.deepEqual(l.b, { movimiento_id: 700 });
  assert.ok(l.u.includes("recepcion_id=eq.30") && l.u.includes("item_id=eq.3"));
  assert.equal(de(escrito, "PATCH", "pedidos_compra?").length, 0, "el estado lo pone la base");
});

test("no se cierra lo que no corresponde — de otro proveedor, ya cerrado, un consumo o sin Compras", async () => {
  let escrito = mockApi({ pedidos: [ped(4)], items: [item(4, AJENA)] });
  assert.equal((await cargar(["i4", "p99"])).d.pedidos_cerrados, 0);
  assert.equal(de(escrito, "PATCH", "pedidos_compra?").length + de(escrito, "DELETE", "ordenes").length, 0);
  escrito = mockApi({ pedidos: [ped(1, { estado: "pendiente" })], comprasApagado: true });
  const r = await cargar(["p1"], { empresa: E2 });
  assert.deepEqual([r.status, r.d.pedidos_cerrados], [200, 0]);
  assert.equal(de(escrito, "PATCH", "pedidos_compra?").length, 0);
  mockApi();
  assert.equal((await cargar(["x1"])).status, 400);
});

test("si falla el cierre, el ingreso queda y avisa; si llega dos veces, completa el cierre sin sumar de nuevo", async () => {
  mockApi({ pedidos: [ped(1, { estado: "pendiente" })], falla: true });
  let r = await cargar(["p1"]);
  assert.deepEqual([r.status, r.d.cargados], [200, 1]);
  assert.match(r.d.aviso_pedidos, /ya está en el stock/);
  const escrito = mockApi({ pedidos: [ped(1, { estado: "pendiente" })], previos: [{ id: 700, sku: "P1", cantidad: 10, proveedor: "Maderas Uno", proveedor_id: 7, comprobante: "A-1" }] });
  r = await cargar(["p1"]);
  assert.deepEqual([r.d.ya, r.d.pedidos_cerrados], [true, 1]);
  assert.equal(de(escrito, "POST", "movimientos_stock").length, 0);
});

// ─── Pantalla ───

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const PEDIDOS = pedidosAbiertos({ pedidos: [ped(1, { estado: "pendiente", cantidad: 4 }), ped(2)], items: [item(2, COTIZAR)], proveedor: { id: 7 } });
const factura = (id) => ({ id, clave: `k${id}`, fecha: HOY, comprobante: `A-4-${id}`, proveedor_id: 7, proveedor: "Maderas Uno", neto: 1000, sugeridos: [{ sku: "P1", nombre: "Placa", unidad: "UN", precio: 100 }], pedidos: PEDIDOS });

test("pantalla — ofrece los pedidos del artículo, tilda lo que cubre, manda lo tildado y no lo vuelve a ofrecer", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.includes("/api/stock/movimientos")) { enviados.push(JSON.parse(o.body)); return json({ ok: true, cargados: 1, pedidos_cerrados: 1 }); }
    if (u.includes("/api/stock/unidades")) return json({ unidades: [] });
    if (u.includes("/api/data")) return json({ data: String(o.body).includes("proyectos") ? [{ ot: "M-1", cliente: "Clínica Sur", obra: "Piso 2", descripcion: "Mesada" }] : [] });
    throw new Error(`sin respuesta: ${u}`);
  };
  render(<FacturasAlStock iniciales={[factura(1), factura(2)]} />);
  fireEvent.click(screen.getAllByRole("button", { name: /^Sí, entró/ })[0]);
  assert.equal(screen.queryAllByRole("checkbox").length, 0);
  fireEvent.click(screen.getByRole("button", { name: "Placa" }));
  assert.deepEqual(screen.getAllByRole("checkbox").map((c) => c.checked), [false, false]);
  fireEvent.change(screen.getByLabelText("Cantidad de Placa"), { target: { value: "9" } });
  assert.deepEqual(screen.getAllByRole("checkbox").map((c) => c.checked), [true, false]);
  assert.ok(screen.getByText(/faltan 5 UN/));
  await waitFor(() => assert.ok(screen.getAllByText(/Clínica Sur/).length === 2));
  fireEvent.click(screen.getByRole("button", { name: "Sumar al stock" }));
  await waitFor(() => assert.ok(screen.getByText(/Sumado al stock \(1 artículo\) y 1 pedido recibido/)));
  assert.deepEqual(enviados[0].cierra_pedidos, ["p1"]);
  fireEvent.click(screen.getByRole("button", { name: /^Sí, entró/ }));
  fireEvent.click(screen.getByRole("button", { name: "Placa" }));
  assert.equal(screen.getAllByRole("checkbox").length, 1);
  assert.ok(screen.getByText(/OC N° 2 a cotizar/));
  // Destildar todo: no manda pedidos
  fireEvent.change(screen.getByLabelText("Cantidad de Placa"), { target: { value: "10" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Sumar al stock" }));
  await waitFor(() => assert.equal(enviados.length, 2));
  assert.equal(enviados[1].cierra_pedidos, undefined);
});

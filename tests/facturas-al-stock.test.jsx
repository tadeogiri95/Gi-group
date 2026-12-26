// tests/facturas-al-stock.test.jsx — I1 (auditoría 25/12): las facturas de
// materiales del S.O.S preguntan "¿Entró al depósito?" y suman al stock con
// los artículos que ya se le compraron a ese proveedor. Datos de mentira.
process.env.JWT_SECRET ||= "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

const {
  articulosSugeridos, cambiarDescartada, comprobanteDeFactura, cuentasDeDeposito, desdeFacturasAlStock, facturasPendientes, leerDescartadas, totalCargado,
} = await import("../app/lib/facturasAlStock.js");
const { pendientesFinanzas } = await import("../app/lib/finanzasInicio.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/sos/stock/route.js");
const { default: FacturasAlStock } = await import("../app/components/FacturasAlStock.jsx");
const { default: FinanzasSos } = await import("../app/components/FinanzasSos.jsx");
const { olvidarUnidadesCompra } = await import("../app/hooks/useUnidadesCompra.js");

afterEach(() => { cleanup(); olvidarUnidadesCompra(); });

const E = "11111111-1111-1111-1111-111111111111";
// Lo prendido y apagado se recuerda por empresa: la que no tiene Stock es otra
const E2 = "33333333-3333-3333-3333-333333333333";
const EMP = "22222222-2222-2222-2222-222222222222";
const MP = "01.01.04.001.002";
const HOY = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const PROVEEDORES = [{ id: 7, nombre: "Maderas Uno", activo: true }, { id: 8, nombre: "Perfiles Dos SRL", activo: true }];
const op = (x) => ({ origen_id: `c${x.id}`, fecha: HOY, referencia: `FC A-00004-0000631${x.id}`, proveedor_id: 7, entidad: "Maderas Uno", neto: 1000, total: 1210, moneda: "ARS", ...x });

// ─── Reglas ───

test("cuentas — materias primas, reventa e insumos; no lo que está en proceso ni terminado", () => {
  const cuentas = [
    { codigo: MP, nombre: "Materias Primas" }, { codigo: "01.01.04.001.004", nombre: "Mercaderías de Reventa" }, { codigo: "01.01.04.001.007", nombre: "Insumos" },
    { codigo: "01.01.04.001.005", nombre: "Productos en Proceso" }, { codigo: "01.01.04.001.006", nombre: "Productos Terminados" }, { codigo: "04.02.01.001.045", nombre: "Insumos de oficina" },
  ];
  assert.deepEqual(cuentasDeDeposito(cuentas), [MP, "01.01.04.001.004", "01.01.04.001.007"]);
});

test("fecha — 30 días para atrás, y nunca antes de que los ingresos pasaran a Gypi", () => {
  assert.equal(desdeFacturasAlStock("2026-12-25"), "2026-11-25");
  assert.equal(desdeFacturasAlStock("2026-12-25", "2026-12-16"), "2026-12-16");
  assert.equal(desdeFacturasAlStock("2027-03-25", "2026-12-16"), "2027-02-23");
});

test("pendientes — sale la que ya entró (aunque el número esté pegado), la descartada y la nota de crédito", () => {
  const proveedorDe = (o) => PROVEEDORES.find((p) => p.id === o.proveedor_id) || null;
  const operaciones = [op({ id: 1 }), op({ id: 2 }), op({ id: 3 }), op({ id: 4, referencia: "NC A-00004-00000001" }), op({ id: 5, moneda: "USD", neto: 10, tipo_cambio: 1500 }), op({ id: 6, proveedor_id: 99 })];
  const entrados = [
    { proveedor_id: 7, proveedor: "Maderas Uno", comprobante: "400006311" },
    { proveedor: "PERFILES DOS SRL", comprobante: "A-00004-00006315" }, // mismo número, otro proveedor
  ];
  const f = facturasPendientes({ operaciones, proveedorDe, entrados, descartadas: [2] });
  assert.deepEqual(f.map((x) => x.id), [5, 3]);
  assert.equal(f[0].neto, 15000, "en dólares va en pesos");
  assert.equal(comprobanteDeFactura("FC A-00004-00006313"), "A-00004-00006313");
  // La cargada en la planilla solo tiene el nombre
  assert.equal(facturasPendientes({ operaciones: [op({ id: 3 })], proveedorDe, entrados: [{ proveedor: "MADERAS UNO S.A.", comprobante: "4-6313" }] }).length, 0);
});

test("sugeridos — los más comprados primero, con el último precio; los que no están activos no", () => {
  const articulos = new Map([["P1", { sku: "P1", nombre: "Placa", unidad: "UN" }], ["C1", { sku: "C1", nombre: "Canto", unidad: "MT" }]]);
  const s = articulosSugeridos([
    { sku: "C1", fecha: "2026-12-10", precio: 50 },
    { sku: "P1", fecha: "2026-12-01", precio: 900 }, { sku: "P1", fecha: "2026-12-05", precio: null }, { sku: "P1", fecha: "2026-11-01", precio: 800 },
    { sku: "VIEJO", fecha: "2026-12-20", precio: 1 },
  ], articulos);
  assert.deepEqual(s.map((x) => [x.sku, x.precio, x.fecha]), [["P1", 900, "2026-12-05"], ["C1", 50, "2026-12-10"]]);
  assert.deepEqual(cambiarDescartada([1, 2], 2, false), [1]);
  assert.deepEqual(cambiarDescartada([1, 2], 2, true), [1, 2]);
  assert.deepEqual(leerDescartadas({ ids: [3, "4", null] }), [3, 4]);
  assert.equal(totalCargado([{ cantidad: 2, precio_unitario: 10.5 }, { cantidad: 1, precio_unitario: null }]), 21);
});

test("Inicio — avisa cuántas facturas faltan y lleva a Importar S.O.S", () => {
  const p = pendientesFinanzas({ hoy: HOY, facturasAlStock: 3 }).find((x) => x.id === "facturas_stock");
  assert.deepEqual([p.ir, p.cantidad], ["fin-sos", 3]);
  assert.equal(pendientesFinanzas({ hoy: HOY }).some((x) => x.id === "facturas_stock"), false);
});

// ─── Servidor ───

const token = async (rol, empresaId = E) => (await signAccessToken({ empleadoId: EMP, empresaId, legajo: 7, rol })).token;
const pedido = async (metodo, body, rol = "gerencial", empresaId = E) => new Request("http://localhost/api/finanzas/sos/stock", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol, empresaId)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const ok = (body) => () => ({ status: 200, body });

function mockApi({ config = [], ingresos = [], stockApagado = false, fallaRecepciones = false } = {}) {
  const pedidas = [];
  const escrito = [];
  global.fetch = createFetchMock([
    { match: (u) => { pedidas.push(decodeURIComponent(u)); return false; } },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: ok([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: ok(stockApagado ? [{ modulo: "stock", activo: true, apagado: true }] : []) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method && o.method !== "GET") { escrito.push({ metodo: o.method, body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        return { status: 200, body: config };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: ok([{ codigo: MP, nombre: "Materias Primas" }]) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones") && u.includes("id=eq.99"), respond: ok([]) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: ok([op({ id: 1 }), op({ id: 2, proveedor_id: 8, entidad: "Perfiles Dos" })]) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: ok(PROVEEDORES) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: ok(ingresos) },
    { match: (u) => u.includes("/rest/v1/recepciones_compra"), respond: () => (fallaRecepciones ? { status: 500, body: { message: "timeout" } } : { status: 200, body: [{ remito: "R-1", ordenes_compra: { proveedor_nombre: "PERFILES DOS", factura_numero: null } }] }) },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: ok([{ sku: "P1", proveedor: "MADERAS UNO S.A.", comprobante: "77", fecha: "2026-12-01", precio_ars: 900, origen: "mrp" }]) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: ok([{ sku: "P1", nombre: "Placa", unidad: "UN" }]) },
    // I2: los pedidos de compra sin cerrar
    { match: (u) => u.includes("/rest/v1/pedidos_compra?"), respond: ok([{ id: 4, sku: "P1", cantidad: 2, unidad: "UN", estado: "pendiente", created_at: `${HOY}T12:00:00Z` }]) },
    { match: (u) => u.includes("/rest/v1/ordenes_compra_items"), respond: ok([]) },
  ]);
  return { pedidas, escrito };
}

test("GET /api/finanzas/sos/stock — las pendientes con lo que ya se le compró a cada proveedor", async () => {
  const { pedidas } = mockApi({ config: [{ clave: "ingresos_solo_gypi", valor: { desde: HOY } }] });
  const res = await api.GET(await pedido("GET"));
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.desde, HOY);
  assert.deepEqual(d.facturas.map((f) => [f.id, f.proveedor, f.sugeridos.map((s) => s.sku)]), [[2, "Perfiles Dos SRL", []], [1, "Maderas Uno", ["P1"]]]);
  assert.deepEqual(d.facturas.map((f) => f.pedidos.map((p) => p.clave)), [["p4"], ["p4"]]);
  const q = pedidas.find((u) => u.includes("fin_operaciones"));
  assert.ok(q.includes(`cuenta_debe=in.(${MP})`) && q.includes(`fecha=gte.${HOY}`) && q.includes("anulada_at=is.null") && q.includes(`empresa_id=eq.${E}`));
});

test("GET — lo que ya entró o se descartó no se pregunta; sin stock o sin ser el Dueño, tampoco", async () => {
  mockApi({ config: [{ clave: "facturas_sin_stock", valor: { ids: [2] } }], ingresos: [{ sku: "P1", proveedor: "Maderas Uno", proveedor_id: 7, comprobante: "400006311", precio_unitario: 1, fecha: HOY }] });
  assert.deepEqual((await (await api.GET(await pedido("GET"))).json()).facturas, []);
  mockApi({ fallaRecepciones: true });
  assert.notEqual((await api.GET(await pedido("GET"))).status, 200, "si no se sabe qué entró, no pregunta");
  const { pedidas } = mockApi({ stockApagado: true });
  assert.deepEqual(await (await api.GET(await pedido("GET", null, "gerencial", E2))).json(), { desde: null, facturas: [] });
  assert.equal(pedidas.some((u) => u.includes("fin_operaciones")), false, "sin Stock ni lee las facturas");
  mockApi();
  assert.equal((await api.GET(await pedido("GET", null, "administrativo"))).status, 403);
  assert.equal((await api.POST(await pedido("POST", { accion: "descartar", id: 1 }, "operario"))).status, 403);
});

test("POST — guarda y deshace \"No es para el depósito\"", async () => {
  let m = mockApi();
  assert.equal((await api.POST(await pedido("POST", { accion: "descartar", id: 1 }))).status, 200);
  assert.deepEqual([m.escrito[0].metodo, m.escrito[0].body.valor, m.escrito[0].body.clave], ["POST", { ids: [1] }, "facturas_sin_stock"]);
  m = mockApi({ config: [{ valor: { ids: [1, 2] } }] });
  assert.equal((await api.POST(await pedido("POST", { accion: "volver", id: 1 }))).status, 200);
  assert.deepEqual([m.escrito[0].metodo, m.escrito[0].body.valor], ["PATCH", { ids: [2] }]);
  m = mockApi();
  assert.equal((await api.POST(await pedido("POST", { accion: "descartar", id: 99 }))).status, 404);
  assert.equal((await api.POST(await pedido("POST", { accion: "borrar", id: 1 }))).status, 400);
  assert.equal(m.escrito.length, 0);
});

// ─── Pantalla ───

const FACTURA = {
  id: 1, clave: "k1", fecha: HOY, comprobante: "A-00004-00006311", proveedor_id: 7, proveedor: "Maderas Uno", neto: 10000,
  sugeridos: [{ sku: "P1", nombre: "Placa", unidad: "UN", precio: 900.5 }, { sku: "T1", nombre: "Perfil marco 6MT", unidad: "MT", precio: 100 }],
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

function mockPantalla({ facturas = [FACTURA], movimientos = () => json({ ok: true, cargados: 1 }), sos = null } = {}) {
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    const u = String(url);
    const body = o.body ? JSON.parse(o.body) : null;
    if (u.includes("/api/finanzas/sos/stock")) { if (body) { enviados.push({ a: "descartar", body }); return json({ ok: true }); } return json({ desde: HOY, facturas }); }
    if (u.includes("/api/finanzas/sos")) return json(sos(body));
    if (u.includes("/api/stock/movimientos")) { enviados.push({ a: "stock", body }); return movimientos(body); }
    if (u.includes("/api/stock/unidades")) return json({ unidades: [] });
    if (u.includes("/api/data")) return json({ data: [{ sku: "Z9", nombre: "Bisagra", unidad: "PZ" }] });
    throw new Error(`sin respuesta: ${u}`);
  };
  return enviados;
}

test("pantalla — toca lo sugerido, pone la cantidad y suma al stock con precio, proveedor y comprobante", async () => {
  const enviados = mockPantalla();
  render(<FacturasAlStock iniciales={[FACTURA]} />);
  fireEvent.click(screen.getByRole("button", { name: /^Sí, entró/ }));
  fireEvent.click(screen.getByRole("button", { name: "Sumar al stock" }));
  assert.match(screen.getByRole("alert").textContent, /al menos un artículo/);
  fireEvent.click(screen.getByRole("button", { name: "Placa" }));
  assert.equal(screen.getByLabelText("Precio de Placa").value, "900,5");
  fireEvent.click(screen.getByRole("button", { name: "Perfil marco 6MT" }));
  assert.equal(screen.getByLabelText("Precio de Perfil marco 6MT").value, "600", "por tira de 6 metros");
  fireEvent.click(screen.getByRole("button", { name: "Sumar al stock" }));
  assert.match(screen.getByRole("alert").textContent, /cantidad de Placa/);
  assert.equal(enviados.length, 0);
  fireEvent.change(screen.getByLabelText("Cantidad de Placa"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Cantidad de Perfil marco 6MT"), { target: { value: "3" } });
  assert.match(screen.getByRole("status").textContent, /3\.601/);
  fireEvent.click(screen.getByRole("button", { name: "Sumar al stock" }));
  await waitFor(() => assert.ok(screen.getByText(/Sumado al stock \(2 artículos\)/)));
  const b = enviados[0].body;
  assert.deepEqual([b.accion, b.tipo, b.fecha, typeof b.op_id], ["registrar_varios", "ingreso", HOY, "string"]);
  assert.deepEqual(b.renglones[0], { sku: "P1", cantidad: 2, proveedor: "Maderas Uno", comprobante: "A-00004-00006311", precio_unitario: 900.5 });
  assert.deepEqual([b.renglones[1].cantidad, b.renglones[1].precio_unitario, b.renglones[1].compra], [18, 100, "3 tira × 6 MT"]);
});

test("pantalla — sin sugeridos se busca el artículo; si falla, avisa y no la da por sumada", async () => {
  mockPantalla({ movimientos: () => json({ error: "No anda" }, 500) });
  render(<FacturasAlStock iniciales={[{ ...FACTURA, sugeridos: [] }]} />);
  fireEvent.click(screen.getByRole("button", { name: /^Sí, entró/ }));
  await waitFor(() => {
    fireEvent.change(screen.getByLabelText("Buscar otro artículo"), { target: { value: "bisag" } });
    assert.ok(screen.getByRole("button", { name: /Bisagra/ }));
  });
  fireEvent.click(screen.getByRole("button", { name: /Bisagra/ }));
  fireEvent.change(screen.getByLabelText("Cantidad de Bisagra"), { target: { value: "50" } });
  fireEvent.click(screen.getByRole("button", { name: "Sumar al stock" }));
  await waitFor(() => assert.match(screen.getByRole("alert").textContent, /No anda/));
  assert.equal(screen.queryByText(/Sumado al stock/), null);
});

test("pantalla — No es para el depósito y deshacer; las pendientes se ven plegadas", async () => {
  const enviados = mockPantalla();
  render(<FacturasAlStock />);
  await waitFor(() => assert.ok(screen.getByText(/1 factura de materiales sin sumar/)));
  fireEvent.click(screen.getByRole("button", { name: /^No es para el depósito/ }));
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Deshacer" })));
  assert.ok(screen.getByText(/no quedan facturas/));
  fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
  await waitFor(() => assert.ok(screen.getByRole("button", { name: /^Sí, entró/ })));
  assert.deepEqual(enviados.map((x) => x.body), [{ accion: "descartar", id: 1 }, { accion: "volver", id: 1 }]);
});

test("Importar S.O.S — al terminar pregunta solo por las recién cargadas; si no hay de materiales, cierra", async () => {
  const fila = { clave: "k1", estado: "nueva", nombre: "Maderas Uno", proveedor_id: 7, fecha: HOY, clase: "FC", comprobante: "A-00004-00006311", total: 12100, iva: 2100, a_cuenta: 10000, separa_iva: true, signo: 1, moneda: "ARS", cuenta: MP, cuenta_nombre: "Materias Primas", de_proveedor: true };
  const sos = (b) => (b.accion === "ver" ? { filas: [fila], errores: [], opciones: [{ codigo: MP, nombre: "Materias Primas" }] } : { ok: true, cargadas: 1, proveedores_nuevos: 0, para_revisar: 0 });
  const importar = async () => {
    let listo = 0;
    render(<FinanzasSos onCerrar={() => {}} onImportado={() => { listo += 1; }} />);
    fireEvent.change(screen.getByLabelText("CSV del S.O.S"), { target: { files: [new File(["x"], "c.csv", { type: "text/csv" })] } });
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Cargar 1" })));
    fireEvent.click(screen.getByRole("button", { name: "Cargar 1" }));
    return () => listo;
  };
  const vieja = { ...FACTURA, id: 5, clave: "k5", proveedor: "Otra Vieja" };
  mockPantalla({ sos, facturas: [FACTURA, vieja] });
  let listo = await importar();
  await waitFor(() => assert.ok(screen.getByRole("list", { name: "Facturas de materiales" })));
  assert.equal(within(screen.getByRole("list", { name: "Facturas de materiales" })).queryByText("Otra Vieja"), null);
  assert.equal(listo(), 0);
  fireEvent.click(screen.getByRole("button", { name: "Terminar" }));
  assert.equal(listo(), 1);
  cleanup();
  mockPantalla({ sos, facturas: [vieja] });
  listo = await importar();
  await waitFor(() => assert.equal(listo(), 1));
});

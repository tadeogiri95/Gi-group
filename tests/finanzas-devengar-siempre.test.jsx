// tests/finanzas-devengar-siempre.test.jsx — A2 de la auditoría del 17/12:
// los conceptos que se devengan siempre (luz, gas, agua, internet, teléfono,
// alquiler, honorarios, seguros; trabajos de terceros no). Sus pagos directos
// contra la caja aparecen en Asientos para ordenar con 🔁 Pasar por el
// proveedor o Dejar así, y "otra operación" avisa al cargar uno directo.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  avisoCargaDirecta, conRevisada, cuentasDeGastoParaElegir, cuentasParaGuardar, cuentasPorDefecto, desdeDirectos,
  gastosDirectos, leerDevengarSiempre, pasoPorProveedor, textoDirectos,
} from "../app/lib/finanzasDevengarSiempre.js";
import { pendientesFinanzas } from "../app/lib/finanzasInicio.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiOrdenar = await import("../app/api/finanzas/para-ordenar/route.js");
const apiOps = await import("../app/api/finanzas/operaciones/route.js");
const { default: FinanzasParaOrdenar } = await import("../app/components/FinanzasParaOrdenar.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");

const PROV = "02.01.02.001.001";
const BANCO = "01.01.01.003.002";
const LUZ = "04.02.01.001.011";
const HON = "04.02.01.001.021";
const TERC = "04.02.01.001.046";
// Nombres como los del plan de cuentas real
const CUENTAS = [
  { codigo: BANCO, nombre: "Banco Credicoop", rubro: "ACTIVO", naturaleza: "D", activa: true },
  { codigo: PROV, nombre: "Proveedores", rubro: "PASIVO", naturaleza: "H", activa: true },
  { codigo: "04.01.01.001.001", nombre: "Ventas de agua y gas", rubro: "RESULTADO", naturaleza: "H", activa: true },
  { codigo: "04.02.01.001.001", nombre: "Agua Potable", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.001.002", nombre: "Alquileres", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: LUZ, nombre: "Electricidad", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.001.014", nombre: "Gas", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.001.019", nombre: "Gastos General", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: HON, nombre: "Honorarios Profesionales", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.001.044", nombre: "Telefonía Fija", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: TERC, nombre: "Trabajos De Terceros", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.001.058", nombre: "Internet", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.007.016", nombre: "Seguro automotor", rubro: "RESULTADO", naturaleza: "D", activa: true },
  { codigo: "04.02.01.001.099", nombre: "Luz vieja", rubro: "RESULTADO", naturaleza: "D", activa: false },
];
const CAJAS = new Set([BANCO]);

test("lista armada sola: luz, gas, agua, internet, teléfono, alquiler, honorarios y seguros (no terceros, no ventas)", () => {
  const nombres = cuentasPorDefecto(CUENTAS, CAJAS).map((c) => CUENTAS.find((x) => x.codigo === c).nombre);
  assert.deepEqual(nombres, ["Agua Potable", "Alquileres", "Electricidad", "Gas", "Honorarios Profesionales", "Telefonía Fija", "Internet", "Seguro automotor"]);
  const elegir = cuentasDeGastoParaElegir(CUENTAS, CAJAS).map((c) => c.codigo);
  assert.ok(elegir.includes(TERC) && !elegir.includes(BANCO) && !elegir.includes(PROV) && !elegir.includes("04.01.01.001.001"));
});

test("lo guardado manda; sin guardar, la lista armada sola", () => {
  assert.equal(leerDevengarSiempre(null, CUENTAS, CAJAS).guardada, false);
  assert.equal(leerDevengarSiempre(null, CUENTAS, CAJAS).cuentas.length, 8);
  const g = leerDevengarSiempre({ cuentas: [LUZ, TERC, "99"], revisadas: [5, "x", 5] }, CUENTAS, CAJAS);
  assert.deepEqual([g.guardada, g.cuentas, g.revisadas], [true, [LUZ, TERC], ["5"]]);
  assert.deepEqual(leerDevengarSiempre({ revisadas: [1] }, CUENTAS, CAJAS).cuentas.length, 8, "solo revisadas: sigue la armada sola");
  assert.deepEqual(cuentasParaGuardar([LUZ, LUZ, HON], CUENTAS, CAJAS), { cuentas: [LUZ, HON] });
  assert.match(cuentasParaGuardar([BANCO], CUENTAS, CAJAS).error, /no son de gasto/);
  assert.match(cuentasParaGuardar("x", CUENTAS, CAJAS).error, /Falta/);
  assert.deepEqual(conRevisada(["1", "2"], 1), ["2", "1"]);
  assert.equal(desdeDirectos("2026-12-17"), "2026-06-01");
  assert.equal(desdeDirectos("2026-03-02"), "2025-09-01");
});

const directo = (id, fecha, debe, extra = {}) => ({ id, fecha, total: 1210, total_ars: 1210, neto: 1000, iva: 210, otros_impuestos: 0, moneda: "ARS", cuenta_debe: debe, cuenta_haber: BANCO, origen: "manual", tipo: "SERVICIOS", ...extra });

test("pagos directos: solo los de la lista contra caja, en pesos, sin los marcados Dejar así", () => {
  const ops = [
    directo(1, "2026-11-03", LUZ, { entidad: "EDENOR" }), directo(2, "2026-12-01", HON),
    directo(3, "2026-12-02", TERC), // trabajos de terceros: no está en la lista
    directo(4, "2026-12-03", LUZ, { cuenta_haber: PROV }), // ya va contra el proveedor
    directo(5, "2026-12-04", LUZ, { moneda: "USD" }), directo(6, "2026-12-05", LUZ, { anulada_at: "x" }),
    directo(7, "2026-12-06", LUZ, { origen: "cheque" }), directo(8, "2026-12-07", LUZ),
  ];
  const items = gastosDirectos({
    ops, siempre: new Set(cuentasPorDefecto(CUENTAS, CAJAS)), cajas: CAJAS, revisadas: new Set(["8"]),
    seCorrige: (o) => o.origen !== "cheque", cuentas: CUENTAS, tesoreria: [{ cuenta: BANCO, nombre: "Credicoop" }],
  });
  assert.deepEqual(items.map((x) => [x.id, x.cuenta_nombre, x.caja_nombre, x.se_corrige]), [
    [7, "Electricidad", "Credicoop", false], [2, "Honorarios Profesionales", "Credicoop", true], [1, "Electricidad", "Credicoop", true],
  ]);
  assert.equal(items[2].entidad, "EDENOR");
});

test("pasar por el proveedor: el pago queda contra Proveedores y el gasto se devenga con el IVA", () => {
  const op = directo(1, "2026-11-03", LUZ, { descripcion: "Factura nov", centro_costo: "ADM" });
  const { errores, campos, detalle, nueva } = pasoPorProveedor(op, { cuentaProv: PROV, proveedor: { id: 5, nombre: "EDENOR" }, cajas: CAJAS, cuentas: CUENTAS });
  assert.deepEqual(errores, []);
  assert.deepEqual(campos, { cuenta_debe: PROV, proveedor_id: 5, entidad: null, neto: 1210, iva: 0, otros_impuestos: 0 });
  assert.ok(detalle.some((x) => x.campo === "cuenta_debe" && x.antes === LUZ && x.despues === PROV));
  assert.deepEqual([nueva.cuenta_debe, nueva.cuenta_haber, nueva.fecha, nueva.neto, nueva.iva, nueva.total, nueva.proveedor_id, nueva.centro_costo, nueva.origen],
    [LUZ, PROV, "2026-11-03", 1000, 210, 1210, 5, "ADM", "manual"]);
  assert.match(nueva.descripcion, /pago directo del 03\/11\/26 · Factura nov/);
  const err = (o, extra = {}) => pasoPorProveedor(o, { cuentaProv: PROV, proveedor: { id: 5 }, cajas: CAJAS, cuentas: CUENTAS, ...extra }).errores.join(" ");
  assert.match(err({ ...op, cuenta_debe: PROV }), /Ya está pasado/);
  assert.match(err({ ...op, cuenta_haber: PROV }), /caja o banco/);
  assert.match(err({ ...op, moneda: "USD" }), /pesos/);
  assert.match(err(op, { proveedor: null }), /proveedor/);
  assert.match(err(op, { cuentaProv: null }), /Proveedores/);
});

test("aviso al cargar directo contra la caja, y el pendiente del Inicio", () => {
  const ctx = { siempre: [LUZ], cajas: CAJAS, cuentas: CUENTAS };
  assert.match(avisoCargaDirecta({ cuenta_debe: LUZ, cuenta_haber: BANCO }, ctx), /^Electricidad se devenga siempre/);
  assert.equal(avisoCargaDirecta({ cuenta_debe: LUZ, cuenta_haber: PROV }, ctx), null);
  assert.equal(avisoCargaDirecta({ cuenta_debe: TERC, cuenta_haber: BANCO }, ctx), null);
  const [p] = pendientesFinanzas({ hoy: "2026-12-17", pagosDirectos: 3 });
  assert.deepEqual([p.id, p.ir, p.cantidad, p.texto], ["pagos_directos", "fin-devengamiento", 3, textoDirectos(3)]);
});

// ─── Servidor ───

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (api, ruta, metodo, body, rol = "gerencial") => api[metodo](new Request(`http://localhost/api/finanzas/${ruta}`, {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi({ config = null, op = directo(1, "2026-11-03", LUZ, { updated_at: "2026-11-03T10:00:00Z", historial: [] }), fallaGasto = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ url: u, metodo: o.method, body: JSON.parse(o.body) }); return { status: 200, body: [{}] }; }
        return { status: 200, body: config && u.includes("finanzas_devengar_siempre") ? [{ valor: config }] : [] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "PATCH") { const body = JSON.parse(o.body); escrito.push({ url: u, metodo: "PATCH", body }); return { status: 200, body: [{ ...op, ...body }] }; }
        if (o?.method === "POST") {
          const body = JSON.parse(o.body);
          escrito.push({ url: u, metodo: "POST", body });
          return fallaGasto ? { status: 500, body: { message: "falló" } } : { status: 201, body: (Array.isArray(body) ? body : [body]).map((x, i) => ({ id: 100 + i, ...x })) };
        }
        if (/[?&]id=eq\./.test(u)) return { status: 200, body: op ? [op] : [] };
        if (u.includes("cuenta_debe=in.") && u.includes("cuenta_haber=in.")) return { status: 200, body: [directo(1, "2026-11-03", LUZ), directo(2, "2026-12-01", TERC)] };
        return { status: 200, body: [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: [{ codigo: "SERVICIOS", nombre: "Servicios", cuenta_debe: LUZ, activo: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO, nombre: "Credicoop", tipo: "banco", moneda: "ARS" }] }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: [{ id: 5, nombre: "EDENOR", activo: true }] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return escrito;
}

test("/api/finanzas/para-ordenar — GET trae los pagos directos, la lista y las cuentas para elegir", async () => {
  mockApi();
  const res = await pedir(apiOrdenar, "para-ordenar", "GET");
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.directos.map((x) => [x.id, x.cuenta_nombre, x.se_corrige]), [[1, "Electricidad", true]], "trabajos de terceros no");
  assert.equal(d.siempre.length, 8);
  assert.equal(d.siempre_guardada, false);
  assert.ok(d.cuentas_gasto.some((c) => c.codigo === TERC));
  assert.deepEqual(d.proveedores, [{ id: 5, nombre: "EDENOR" }]);
});

test("/api/finanzas/para-ordenar — Dejar así y cambiar la lista (solo cuentas de gasto)", async () => {
  let escrito = mockApi();
  assert.equal((await pedir(apiOrdenar, "para-ordenar", "POST", { accion: "dejar_directo", operacion_id: 1 })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.clave, escrito[0].body.valor], ["POST", "finanzas_devengar_siempre", { revisadas: ["1"] }]);
  escrito = mockApi({ config: { revisadas: ["1"] } });
  assert.equal((await pedir(apiOrdenar, "para-ordenar", "POST", { accion: "conceptos", cuentas: [LUZ, TERC] })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.valor], ["PATCH", { revisadas: ["1"], cuentas: [LUZ, TERC] }]);
  mockApi();
  assert.equal((await pedir(apiOrdenar, "para-ordenar", "POST", { accion: "conceptos", cuentas: [BANCO] })).status, 400);
  assert.equal((await pedir(apiOrdenar, "para-ordenar", "POST", { accion: "dejar_directo", operacion_id: 0 })).status, 400);
  assert.equal((await pedir(apiOrdenar, "para-ordenar", "POST", { accion: "dejar_directo", operacion_id: 1 }, "administrativo")).status, 403);
  mockApi({ op: null });
  assert.equal((await pedir(apiOrdenar, "para-ordenar", "POST", { accion: "dejar_directo", operacion_id: 1 })).status, 404);
});

test("/api/finanzas/operaciones — pasar_por_proveedor cambia el pago y graba el gasto devengado", async () => {
  const escrito = mockApi();
  const res = await pedir(apiOps, "operaciones", "POST", { accion: "pasar_por_proveedor", id: 1, proveedor_id: 5, op_id: "abc" });
  assert.equal(res.status, 200, await res.clone().text());
  const patch = escrito.find((w) => w.metodo === "PATCH");
  assert.match(patch.url, /id=eq\.1&.*updated_at=eq\./);
  assert.deepEqual([patch.body.cuenta_debe, patch.body.proveedor_id, patch.body.iva, patch.body.neto], [PROV, 5, 0, 1210]);
  assert.equal(patch.body.historial.length, 1);
  const post = escrito.find((w) => w.metodo === "POST");
  const g = Array.isArray(post.body) ? post.body[0] : post.body;
  assert.deepEqual([g.cuenta_debe, g.cuenta_haber, g.total, g.iva, g.proveedor_id, g.op_id], [LUZ, PROV, 1210, 210, 5, "abc"]);
});

test("/api/finanzas/operaciones — pasar_por_proveedor: si el gasto falla, el pago vuelve; errores", async () => {
  const escrito = mockApi({ fallaGasto: true });
  const res = await pedir(apiOps, "operaciones", "POST", { accion: "pasar_por_proveedor", id: 1, proveedor_id: 5 });
  assert.ok(res.status >= 400);
  const patches = escrito.filter((w) => w.metodo === "PATCH");
  assert.equal(patches.length, 2);
  assert.equal(patches[1].body.cuenta_debe, LUZ, "volvió a como estaba");
  mockApi();
  assert.equal((await pedir(apiOps, "operaciones", "POST", { accion: "pasar_por_proveedor", id: 1, proveedor_id: 9 })).status, 404);
  assert.equal((await pedir(apiOps, "operaciones", "POST", { accion: "pasar_por_proveedor", id: 1 })).status, 400);
  mockApi({ op: directo(1, "2026-11-03", LUZ, { origen: "cheque" }) });
  assert.equal((await pedir(apiOps, "operaciones", "POST", { accion: "pasar_por_proveedor", id: 1, proveedor_id: 5 })).status, 400);
  mockApi({ op: directo(1, "2026-11-03", PROV) });
  const ya = await pedir(apiOps, "operaciones", "POST", { accion: "pasar_por_proveedor", id: 1, proveedor_id: 5 });
  assert.equal(ya.status, 400);
  assert.match((await ya.json()).error, /Ya está pasado/);
});

// ─── Pantalla ───

const DATOS = {
  ok: true, items: [], conceptos: [], centros: [],
  directos: [{ id: 1, fecha: "2026-11-03", cuenta: LUZ, cuenta_nombre: "Electricidad", caja: BANCO, caja_nombre: "Credicoop", total: 1210, entidad: "Edenor", proveedor_id: null, descripcion: "", origen: "libro", se_corrige: true }],
  siempre: [LUZ], siempre_guardada: false, palabras: ["luz", "gas"],
  cuentas_gasto: [{ codigo: LUZ, nombre: "Electricidad" }, { codigo: TERC, nombre: "Trabajos De Terceros" }],
  proveedores: [{ id: 5, nombre: "EDENOR S.A." }],
};

function mockPantalla(datos = DATOS) {
  const pedidos = [];
  global.fetch = async (url, o) => {
    const u = String(url);
    if (o?.method === "POST") { pedidos.push({ url: u, ...JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  return pedidos;
}

test("pantalla: el pago directo propone el proveedor por el nombre y lo pasa", async () => {
  const pedidos = mockPantalla();
  render(<ToastProvider><FinanzasParaOrdenar /></ToastProvider>);
  await screen.findByText("🧹 Asientos para ordenar (1)");
  assert.match(screen.getByText(/^Queda:/).textContent, /Electricidad a Proveedores · EDENOR S\.A\., y Proveedores a Credicoop/);
  fireEvent.click(screen.getByRole("button", { name: "🔁 Pasar por el proveedor" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.match(pedidos[0].url, /\/api\/finanzas\/operaciones/);
  assert.deepEqual([pedidos[0].accion, pedidos[0].id, pedidos[0].proveedor_id], ["pasar_por_proveedor", 1, 5]);
  assert.ok(pedidos[0].op_id);
});

test("pantalla: Dejar así; ⚙️ guarda la lista; sin nada queda una línea con ⚙️", async () => {
  let pedidos = mockPantalla();
  render(<ToastProvider><FinanzasParaOrdenar /></ToastProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Dejar así" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual([pedidos[0].accion, pedidos[0].operacion_id], ["dejar_directo", 1]);
  cleanup();
  pedidos = mockPantalla({ ...DATOS, directos: [] });
  render(<ToastProvider><FinanzasParaOrdenar /></ToastProvider>);
  await screen.findByText(/Nada para ordenar/);
  fireEvent.click(screen.getByRole("button", { name: "⚙️ Conceptos que se devengan siempre" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "Trabajos De Terceros" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar (2)" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual([pedidos[0].accion, pedidos[0].cuentas], ["conceptos", [LUZ, TERC]]);
});

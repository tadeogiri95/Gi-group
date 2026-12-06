// tests/finanzas-reimputar.test.jsx — 03/12 (pedido de Tadeo): cambiar la
// cuenta de compras ya cargadas de un proveedor (regla hacia atrás, varias
// desde Movimientos o una sola desde la ficha), con historial y sin tocar la
// deuda con el proveedor.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { imputacion, ladoDeGasto, porQueNoImputar } from "../app/lib/finanzasImputar.js";
import { comprasEnRango, enTandas, resumenReimputar, sePuedeCambiar, tildadasPorDefecto } from "../app/lib/finanzasReimputar.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/operaciones/route.js");
const { default: ReimputarCompras } = await import("../app/components/FinanzasReimputar.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const CAJA = "01.01.01.001.001.01";
const PROV = "02.01.01";
const MAT = "04.01.01";
const FLETE = "05.02.03";
const CTX = {
  tesoreria: [{ cuenta: CAJA, nombre: "Caja Principal", activa: true }],
  cuentas: [{ codigo: CAJA, nombre: "Caja" }, { codigo: PROV, nombre: "Proveedores" }, { codigo: MAT, nombre: "Materiales" }, { codigo: FLETE, nombre: "Fletes" }],
  clientes: [], proveedores: [{ id: 8, nombre: "Maderera Sur" }], proyectos: [], centros: [], vehiculos: [], maquinas: [],
};
const PROVS = new Set([PROV]);
const CAJAS = new Set([CAJA]);
const compra = { id: 7, fecha: "2026-10-10", tipo: "COMPRAS", total: 121000, neto: 100000, iva: 21000, total_ars: 121000, moneda: "ARS", cuenta_debe: MAT, cuenta_haber: PROV, origen: "sos", proveedor_id: 8, historial: [], updated_at: "2026-10-10T10:00:00+00:00", referencia: "A 0001-00000012" };
const nc = { ...compra, id: 9, cuenta_debe: PROV, cuenta_haber: MAT, origen: "compra_manual", total_ars: 5000, referencia: "NC 5" };
const pago = { ...compra, id: 10, cuenta_debe: PROV, cuenta_haber: CAJA, origen: "orden_pago" };

test("ladoDeGasto — compra, nota de crédito y lo que no es compra", () => {
  assert.equal(ladoDeGasto(compra, PROVS, CAJAS), "debe");
  assert.equal(ladoDeGasto(nc, PROVS, CAJAS), "haber");
  assert.equal(ladoDeGasto(pago, PROVS, CAJAS), null, "un pago no es una compra");
  assert.equal(ladoDeGasto({ ...compra, cuenta_haber: CAJA }, PROVS, CAJAS), null);
  assert.equal(ladoDeGasto(compra, new Set(), CAJAS), null);
});

test("porQueNoImputar — la cuenta de una compra se cambia aunque salga de una factura o del S.O.S", () => {
  const opts = { cuentasProv: PROVS, cajas: CAJAS };
  for (const origen of ["sos", "factura_oc", "factura_oc_otra", "factura_suelta", "compra_manual", "gasto", "manual"]) {
    assert.equal(porQueNoImputar({ ...compra, origen }, "cuenta", opts), null, origen);
  }
  assert.equal(porQueNoImputar({ ...compra, origen: "libro" }, "cuenta", opts), null, "06/12: lo del libro también (Gypi recuerda el cambio)");
  assert.equal(porQueNoImputar({ ...compra, origen: "libro" }, "cuenta", { ...opts, espejo: true }), null);
  assert.match(porQueNoImputar({ ...compra, origen: "factura_oc" }, "proveedor", opts), /otra pantalla/, "el proveedor sigue cambiándose desde la factura");
  assert.equal(porQueNoImputar(compra, "proveedor", opts), null, "06/12: el del S.O.S se cambia acá");
  assert.match(porQueNoImputar(pago, "cuenta", opts), /otra pantalla/);
});

test("imputacion — cambia solo el lado del gasto", () => {
  const ctx = { ...CTX, cuentasProv: PROVS };
  assert.deepEqual(imputacion(compra, "cuenta", FLETE, ctx), { campos: { cuenta_debe: FLETE }, detalle: [{ campo: "cuenta_debe", antes: MAT, despues: FLETE }] });
  assert.deepEqual(imputacion(nc, "cuenta", FLETE, ctx).campos, { cuenta_haber: FLETE }, "en la nota de crédito, el haber");
  assert.match(imputacion(compra, "cuenta", PROV, ctx).error, /Proveedores/);
  assert.match(imputacion(compra, "cuenta", CAJA, ctx).error, /es una caja/);
  assert.match(imputacion(compra, "cuenta", MAT, ctx).error, /Ya estaba así/);
  assert.match(imputacion({ ...compra, origen: "factura_oc" }, "cuenta", FLETE, CTX).error, /otra pantalla/, "sin las cuentas de Proveedores, como antes");
});

test("finanzasReimputar — rango, tildadas, tandas y resumen", () => {
  const lista = [
    { id: 1, fecha: "2026-09-01", total_ars: 100 },
    { id: 2, fecha: "2026-10-01", total_ars: 50, nota_credito: true },
    { id: 3, fecha: "2026-11-01", total_ars: 10, ya_esta: true },
    { id: 4, fecha: "2026-11-02", total_ars: 10, motivo: "Octubre está cerrado" },
  ];
  assert.deepEqual(comprasEnRango(lista, { desde: "2026-10-01", hasta: "2026-11-01" }).map((c) => c.id), [2, 3]);
  assert.deepEqual([...tildadasPorDefecto(lista)], [1, 2]);
  assert.equal(sePuedeCambiar(lista[3]), false);
  assert.deepEqual(enTandas([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(resumenReimputar(lista, new Set([1, 2])), { n: 2, total: 50 });
});

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;
const pedir = async (body) => api.POST(new Request("http://localhost/api/finanzas/operaciones", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
}));

function mockApi({ ops = [compra, nc, pago], cerrados = [], cerradoAl = null } = {}) {
  const escrito = [];
  const lista = (body) => ({ status: 200, body });
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => lista([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => lista([{ id: EMP, nombre: "Tadeo" }]) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/fin_meses_cerrados"), respond: () => lista(cerrados) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => lista(CTX.tesoreria) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => lista(CTX.cuentas) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => lista(CTX.proveedores) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/fin_centros_costo"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/vehiculos"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/maquinas"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => lista([]) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "PATCH") {
          if (cerradoAl && decodeURIComponent(u).includes(`id=eq.${cerradoAl}&`)) return { status: 400, body: { message: "MES_CERRADO 2026-10" } };
          const body = JSON.parse(o.body);
          escrito.push({ url: decodeURIComponent(u), body });
          return { status: 200, body: [{ id: 1, ...body }] };
        }
        return lista(ops);
      },
    },
  ]);
  return { escrito };
}

test("/api/finanzas/operaciones reimputar_ver — las compras del proveedor con su cuenta de hoy", async () => {
  mockApi({ cerrados: [{ mes: "2026-09" }], ops: [compra, nc, pago, { ...compra, id: 11, fecha: "2026-09-05" }, { ...compra, id: 12, cuenta_debe: FLETE }] });
  const res = await pedir({ accion: "reimputar_ver", proveedor_id: 8, cuenta: FLETE });
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.compras.map((c) => c.id), [7, 9, 11, 12], "el pago no aparece");
  const por = new Map(d.compras.map((c) => [c.id, c]));
  assert.equal(por.get(7).cuenta_actual, MAT);
  assert.equal(por.get(7).motivo, null);
  assert.equal(por.get(9).nota_credito, true);
  assert.match(por.get(11).motivo, /Septiembre de 2026 está cerrado/);
  assert.equal(por.get(12).ya_esta, true);
  assert.equal((await pedir({ accion: "reimputar_ver" })).status, 400);
});

test("/api/finanzas/operaciones imputar cuenta — compras del S.O.S, con nota; el mes cerrado no frena a las demás", async () => {
  const { escrito } = mockApi({ cerradoAl: 9 });
  const d = await (await pedir({ accion: "imputar", ids: [7, 9, 10], campo: "cuenta", valor: FLETE, nota: "Reimputada con la cuenta del proveedor" })).json();
  assert.equal(d.imputadas, 1);
  assert.deepEqual(d.saltadas.map((s) => s.id).sort((a, b) => a - b), [9, 10]);
  assert.match(d.saltadas.find((s) => s.id === 9).motivo, /Octubre de 2026 está cerrado/);
  assert.equal(escrito[0].body.cuenta_debe, FLETE);
  assert.equal(escrito[0].body.cuenta_haber, undefined, "Proveedores no se toca");
  const h = escrito[0].body.historial.at(-1);
  assert.equal(h.nota, "Reimputada con la cuenta del proveedor");
  assert.equal(h.por, "Tadeo");
});

test("ReimputarCompras — lista, tilda todas las que se pueden y las manda", async () => {
  const pedidos = [];
  global.fetch = async (u, o) => {
    const b = JSON.parse(o.body);
    pedidos.push(b);
    if (b.accion === "reimputar_ver") {
      return new Response(JSON.stringify({ max: 200, compras: [
        { id: 7, fecha: "2026-10-10", referencia: "A 0001-00000012", origen: "sos", total_ars: 121000, cuenta_actual: MAT, ya_esta: false, motivo: null },
        { id: 11, fecha: "2026-09-05", referencia: "A 0001-00000013", origen: "sos", total_ars: 1000, cuenta_actual: MAT, ya_esta: false, motivo: "Septiembre de 2026 está cerrado" },
      ] }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true, imputadas: 1, saltadas: [] }), { status: 200 });
  };
  let hecho = 0;
  render(<ReimputarCompras proveedorId={8} nombre="Maderera Sur" cuentaInicial={FLETE} cuentas={CTX.cuentas} cuentasProv={PROVS} onCerrar={() => {}} onHecho={() => { hecho += 1; }} />);
  await waitFor(() => assert.ok(screen.getByText("1 de 1 tildadas")));
  assert.deepEqual(pedidos[0], { accion: "reimputar_ver", proveedor_id: 8, cuenta: FLETE });
  assert.ok(screen.getByText("Septiembre de 2026 está cerrado"));
  fireEvent.click(screen.getByRole("button", { name: "Cambiar 1 a la cuenta nueva" }));
  await waitFor(() => assert.ok(pedidos.some((p) => p.accion === "imputar")));
  assert.deepEqual(pedidos.find((p) => p.accion === "imputar"), { accion: "imputar", ids: [7], campo: "cuenta", valor: FLETE, nota: "Reimputada: cuenta del gasto" });
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Listo" })));
  fireEvent.click(screen.getByRole("button", { name: "Listo" }));
  assert.equal(hecho, 1);
});

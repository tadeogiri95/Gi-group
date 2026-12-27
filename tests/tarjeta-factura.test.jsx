// tests/tarjeta-factura.test.jsx — 27/12, cambio 6 del plan de integración:
// el consumo de tarjeta que ya tiene su factura de proveedor va como pago de
// esa factura (Debe Proveedores / Haber la tarjeta), no como otro gasto.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { cercaniaFactura, comercioDeDescripcion, mismoComercio, consumosConFactura, facturasDeConsumos, facturasPagadas, pagoConTarjeta } from "../app/lib/tarjetaConFactura.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/tarjeta/route.js");
const { default: TarjetaConFactura } = await import("../app/components/TarjetaConFactura.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const VISA = "02.01.02.005.002";
const PROV = "02.01.02.001.001";
const MAT = "01.01.04.001.002";
const COMB = "04.02.01.001.020";
const BANCO = "01.01.01.003.002";
const CUENTAS = [
  { codigo: BANCO, nombre: "Banco Uno", rubro: "ACTIVO CORRIENTE" },
  { codigo: PROV, nombre: "Proveedores", rubro: "PASIVO CORRIENTE" },
  { codigo: VISA, nombre: "Tarjeta VISA a Pagar", rubro: "PASIVO CORRIENTE" },
  { codigo: MAT, nombre: "Materias Primas", rubro: "ACTIVO" },
  { codigo: COMB, nombre: "Combustibles Y Lubricantes", rubro: "RESULTADO" },
];
const PROVEEDORES = [{ id: 7, nombre: "DISTRIBUIDORA BAUDRACCO SA" }, { id: 8, nombre: "Maderas Sur" }];
const TARJETAS = new Set([VISA]);
const CPROV = new Set([PROV]);
const factura = (extra = {}) => ({ id: 40, fecha: "2026-10-28", origen: "sos", proveedor_id: 7, total_ars: 82946.15, cuenta_debe: MAT, cuenta_haber: PROV, referencia: "FC A-00003-00001234", ...extra });

// ─── Reglas ───

test("la factura del consumo: mismo comercio, importe justo (o la cuota por la cantidad) y fecha cerca", () => {
  const c = { comercio: "DISTRIBUIDORA BAUDRACC", total: 82946.15, fecha_consumo: "2026-10-27", fecha: "2026-10-27" };
  assert.ok(cercaniaFactura(c, factura(), PROVEEDORES) != null, "el resumen corta el nombre: igual es el mismo");
  assert.ok(mismoComercio("MERPAGO*YPF", "YPF SA"), "sin el cobrador delante");
  assert.equal(mismoComercio("MADERAS NORTE", "Maderas Sur"), false);
  assert.equal(mismoComercio("DIST", "DISTRIBUIDORA BAUDRACCO SA"), false, "una palabra corta no alcanza para cortar");
  const bien = { ...c, comercio: "DISTRIBUIDORA BAUDRACCO" };
  assert.ok(cercaniaFactura(bien, factura(), PROVEEDORES) != null);
  assert.equal(cercaniaFactura({ ...bien, total: 82000 }, factura(), PROVEEDORES), null, "otro importe");
  assert.equal(cercaniaFactura({ ...bien, fecha_consumo: "2026-09-01" }, factura(), PROVEEDORES), null, "la factura casi dos meses después");
  assert.equal(cercaniaFactura({ ...bien, signo: -1 }, factura(), PROVEEDORES), null, "una devolución no paga");
  // En 6 cuotas: la cuota por 6 da la factura
  assert.ok(cercaniaFactura({ ...bien, total: 13824.36, cuota: "02/06" }, factura(), PROVEEDORES) != null);
  assert.equal(comercioDeDescripcion("DISTRIBUIDORA BAUDRACCO C.02/06 - 552297 · Beto Prueba"), "DISTRIBUIDORA BAUDRACCO");
});

test("facturasDeConsumos: cada factura una vez (o una por cuota) y las ya pagadas no", () => {
  const fila = (clave, extra = {}) => ({ clave, estado: "nueva", comercio: "Maderas Sur", total: 1000, fecha_consumo: "2026-10-05", fecha: "2026-10-05", ...extra });
  const fac = factura({ id: 41, proveedor_id: 8, total_ars: 1000, fecha: "2026-10-06", referencia: "FC B-1-9" });
  const [a, b, ya] = facturasDeConsumos([fila("k1"), fila("k2"), fila("k3", { estado: "ya_esta" })], { facturas: [fac], proveedores: PROVEEDORES });
  assert.deepEqual([a.paga?.op_id, a.paga?.proveedor, a.paga?.cuenta, b.paga, ya.paga], [41, "Maderas Sur", PROV, undefined, undefined]);
  const pagadas = facturasPagadas([{ cuenta_haber: VISA, proveedor_id: 8, referencia: "FC B-1-9", descripcion: "MADERAS SUR - 1 · Ana" }], TARJETAS);
  assert.equal(facturasDeConsumos([fila("k1")], { facturas: [fac], proveedores: PROVEEDORES, pagadas })[0].paga, undefined, "ya la pagó otro consumo");
  // Las cuotas: cada una paga su parte de la misma factura
  const c6 = factura({ id: 42, proveedor_id: 8, total_ars: 6000, fecha: "2026-10-06", referencia: "FC B-1-10" });
  const cuotas = facturasDeConsumos([fila("c1", { cuota: "01/06" }), fila("c2", { cuota: "02/06" })], { facturas: [c6], proveedores: PROVEEDORES });
  assert.deepEqual(cuotas.map((x) => x.paga?.op_id), [42, 42]);
});

test("pagoConTarjeta: Debe Proveedores con el proveedor y el número de la factura", () => {
  const op = { fecha: "2026-10-05", cuenta_debe: COMB, cuenta_haber: VISA, total: 1000, descripcion: "MADERAS SUR - 1 · Ana", origen: "tarjeta", origen_id: "x" };
  const p = pagoConTarjeta(op, { cuenta: PROV, proveedor_id: 8, referencia: "FC B-1-9" });
  assert.deepEqual([p.cuenta_debe, p.cuenta_haber, p.proveedor_id, p.entidad, p.referencia, p.origen], [PROV, VISA, 8, null, "FC B-1-9", "tarjeta"]);
  assert.equal(p.descripcion, "MADERAS SUR - 1 · Ana · paga FC B-1-9");
});

test("consumosConFactura: el consumo como gasto con su factura aparte; no los que ya son pago", () => {
  const consumo = (id, extra = {}) => ({ id, fecha: "2026-10-27", cuenta_debe: MAT, cuenta_haber: VISA, total_ars: 82946.15, descripcion: "DISTRIBUIDORA BAUDRACCO - 552297 · Beto", origen: "tarjeta", ...extra });
  const parejas = consumosConFactura({
    consumos: [consumo(1), consumo(2, { cuenta_debe: PROV }), consumo(3, { cuenta_haber: BANCO })],
    facturas: [factura(), factura({ id: 43, cuenta_haber: MAT })],
    proveedores: PROVEEDORES, tarjetas: TARJETAS, cuentasProv: CPROV,
  });
  assert.deepEqual(parejas.map((x) => [x.consumo.id, x.factura.id]), [[1, 40]]);
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (body, rol = "gerencial") => api.POST(new Request("http://localhost/api/finanzas/tarjeta", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, body: JSON.stringify(body),
}));

function mockApi({ ops = [] } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO }] }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: PROVEEDORES }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        const url = decodeURIComponent(u);
        if (o?.method === "POST") { const b = [].concat(JSON.parse(o.body)); escrito.push({ metodo: "POST", body: b }); return { status: 201, body: b.map((x, i) => ({ ...x, id: 900 + i })) }; }
        if (o?.method === "PATCH") { escrito.push({ metodo: "PATCH", url, body: JSON.parse(o.body) }); return { status: 200, body: [{ id: 1 }] }; }
        const ids = url.match(/id=in\.\(([\d,]+)\)/);
        if (ids) return { status: 200, body: ops.filter((x) => ids[1].split(",").includes(String(x.id))) };
        if (url.includes(`cuenta_haber=in.(${PROV})`)) return { status: 200, body: ops.filter((x) => x.cuenta_haber === PROV) };
        if (url.includes("origen=eq.tarjeta")) return { status: 200, body: ops.filter((x) => x.origen === "tarjeta") };
        if (url.includes(`cuenta_haber=in.(${VISA}`) || url.includes("or=(cuenta_debe.in.")) return { status: 200, body: ops.filter((x) => x.cuenta_haber === VISA || x.cuenta_debe === VISA) };
        return { status: 200, body: [] };
      },
    },
  ]);
  return escrito;
}

const HOJAS = [{
  nombre: "Beto Prueba",
  filas: [
    ["Consumos VISA - Beto Prueba (Tarjeta 2222)"],
    ["Fecha", "Descripción Item", "Monto", "Período Resumen"],
    ["27/10/2026", "DISTRIBUIDORA BAUDRACC (Comp. 552297)", "82946.15", "2026-10-01 al 2026-10-29"],
    ["28/10/2026", "MERPAGO*APPYPFCOMB (Comp. 166565)", "95034", "2026-10-01 al 2026-10-29"],
  ],
}];

test("/api/finanzas/tarjeta — ver marca el consumo con factura e importar lo carga como pago", async () => {
  mockApi({ ops: [factura()] });
  const d = await (await pedir({ accion: "ver", cuenta: VISA, hojas: HOJAS })).json();
  const [dist, ypf] = d.filas;
  assert.deepEqual([dist.paga?.op_id, dist.paga?.referencia, dist.paga?.proveedor, ypf.paga], [40, "FC A-00003-00001234", "DISTRIBUIDORA BAUDRACCO SA", undefined]);

  const escrito = mockApi({ ops: [factura()] });
  const r = await pedir({ accion: "importar", cuenta: VISA, hojas: HOJAS, claves: [dist.clave, ypf.clave], cuentas: { [ypf.clave]: COMB }, pagar: [dist.clave] });
  assert.equal(r.status, 200);
  const res = await r.json();
  assert.equal(res.pagos_de_factura, 1);
  const ops = escrito.find((x) => x.metodo === "POST").body;
  assert.deepEqual(ops.map((o) => [o.cuenta_debe, o.cuenta_haber, o.proveedor_id ?? null, o.referencia]), [[PROV, VISA, 7, "FC A-00003-00001234"], [COMB, VISA, null, null]]);
  // Sin pagar y sin cuenta: falta la cuenta
  mockApi({ ops: [factura()] });
  assert.equal((await pedir({ accion: "importar", cuenta: VISA, hojas: HOJAS, claves: [dist.clave] })).status, 400);
});

test("/api/finanzas/tarjeta — con_factura y ligar_factura: el consumo ya cargado pasa a pagar la factura", async () => {
  const consumo = { id: 5, fecha: "2026-10-27", cuenta_debe: MAT, cuenta_haber: VISA, total_ars: 82946.15, descripcion: "DISTRIBUIDORA BAUDRACCO - 552297 · Beto", origen: "tarjeta" };
  mockApi({ ops: [consumo, factura()] });
  const conFactura = async (rol = "gerencial") => api.GET(new Request("http://localhost/api/finanzas/tarjeta?con_factura=1", { headers: { Authorization: `Bearer ${await token(rol)}` } }));
  assert.equal((await conFactura("administrativo")).status, 403);
  const { parejas } = await (await conFactura()).json();
  assert.deepEqual(parejas.map((p) => [p.consumo.id, p.factura.id, p.consumo.cuenta, p.factura.proveedor]), [[5, 40, "Materias Primas", "DISTRIBUIDORA BAUDRACCO SA"]]);

  const escrito = mockApi({ ops: [consumo, factura()] });
  assert.equal((await pedir({ accion: "ligar_factura", op_id: 5, factura_id: 40 })).status, 200);
  const [p] = escrito;
  assert.match(p.url, new RegExp(`id=eq\\.5&empresa_id=eq\\.${E}&anulada_at=is\\.null&cuenta_debe=eq\\.${MAT}`));
  assert.deepEqual([p.body.cuenta_debe, p.body.proveedor_id, p.body.referencia], [PROV, 7, "FC A-00003-00001234"]);
  assert.match(p.body.descripcion, /· paga FC A-00003-00001234$/);

  mockApi({ ops: [{ ...consumo, cuenta_debe: PROV }, factura()] });
  assert.equal((await pedir({ accion: "ligar_factura", op_id: 5, factura_id: 40 })).status, 409, "ya es un pago");
  mockApi({ ops: [consumo, factura({ anulada_at: "x" })] });
  assert.equal((await pedir({ accion: "ligar_factura", op_id: 5, factura_id: 40 })).status, 404);
});

// ─── Pantalla ───

test("Movimientos — 💳 bandeja: muestra la pareja y 'Es la misma' la manda", async () => {
  const parejas = [{
    consumo: { id: 5, fecha: "2026-10-27", total: 82946.15, descripcion: "DISTRIBUIDORA BAUDRACCO - 552297 · Beto", tarjeta: "Tarjeta VISA a Pagar", cuenta: "Materias Primas" },
    factura: { id: 40, fecha: "2026-10-28", total: 82946.15, referencia: "FC A-3-1234", proveedor: "DISTRIBUIDORA BAUDRACCO SA", origen: "sos" },
  }];
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (!o.method || o.method === "GET") return new Response(JSON.stringify({ parejas: enviados.length ? [] : parejas }), { status: 200 });
    enviados.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  let cambios = 0;
  render(<TarjetaConFactura onCambio={() => { cambios += 1; }} />);
  fireEvent.click(await screen.findByRole("button", { name: /Consumos de tarjeta con su factura aparte \(1\)/ }));
  const lista = screen.getByRole("list", { name: "Consumos con factura aparte" });
  assert.ok(within(lista).getByText(/Tarjeta VISA a Pagar · como Materias Primas/));
  assert.ok(within(lista).getByText(/DISTRIBUIDORA BAUDRACCO SA · FC A-3-1234 · S\.O\.S/));
  fireEvent.click(within(lista).getByRole("button", { name: "Es la misma: pagar la factura de DISTRIBUIDORA BAUDRACCO SA" }));
  await waitFor(() => assert.equal(cambios, 1));
  assert.deepEqual(enviados, [{ accion: "ligar_factura", op_id: 5, factura_id: 40 }]);
  await waitFor(() => assert.equal(screen.queryByTestId("tarjeta-con-factura"), null));
});

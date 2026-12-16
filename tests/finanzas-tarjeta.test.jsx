// tests/finanzas-tarjeta.test.jsx — Finanzas: cargar los consumos de una
// tarjeta de crédito desde la planilla (16/12, sin migración). Datos de mentira.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  claveComercio, compararTarjeta, cuentasTarjeta, descripcionTarjeta, fechaTarjeta, leerPlanillaTarjeta, montoTarjeta, operacionTarjeta,
  partesConsumo, sugerirCuentas, titularDeTitulo,
} from "../app/lib/finanzasTarjeta.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/tarjeta/route.js");
const { default: FinanzasTarjeta } = await import("../app/components/FinanzasTarjeta.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const VISA = "02.01.02.005.002";
const CABAL = "02.01.02.005.003";
const PROV = "02.01.02.001.001";
const COMB = "04.02.01.001.020";
const MOV = "04.02.01.001.021";
const PASAJES = "04.02.01.001.052";
const SELLOS = "04.02.01.003.001";
const BANCO = "01.01.01.003.002";
const CUENTAS = [
  { codigo: BANCO, nombre: "Banco Uno", rubro: "ACTIVO CORRIENTE" },
  { codigo: PROV, nombre: "Proveedores", rubro: "PASIVO CORRIENTE" },
  { codigo: VISA, nombre: "Tarjeta VISA a Pagar", rubro: "PASIVO CORRIENTE" },
  { codigo: CABAL, nombre: "Tajeta CABAL a pagar", rubro: "PASIVO CORRIENTE" },
  { codigo: "04.02.01.001.006", nombre: "Comisiones Tarjetas", rubro: "RESULTADO" },
  { codigo: COMB, nombre: "Combustibles Y Lubricantes", rubro: "RESULTADO" },
  { codigo: MOV, nombre: "Movilidad", rubro: "RESULTADO" },
  { codigo: PASAJES, nombre: "Pasajes y Hoteles", rubro: "RESULTADO" },
  { codigo: SELLOS, nombre: "Egresos - Otros Impuestos", rubro: "RESULTADO" },
];

// Una hoja como la de la planilla real: título, períodos, títulos, consumos y total
const hoja = (nombre, ultimos, renglones) => ({
  nombre,
  filas: [
    [`Consumos VISA - ${nombre} (Tarjeta ${ultimos})`],
    ["Períodos: 2026-08-27 al 2026-11-26"],
    ["Fecha", "Descripción Item", "Monto", "Período Resumen"],
    ...renglones,
    ["", "TOTAL GENERAL", "1000"],
  ],
});
const HOJAS = [
  hoja("Ana Prueba", "1111", [
    ["46111", "EL PRACTICO P10 C.06/12 (Comp. 436573)", "7358.33", "2026-08-27 al 2026-10-01"],
    ["46261", "MERPAGO*APPYPFCOMB (Comp. 166565)", "95034", "2026-08-27 al 2026-10-01"],
    ["46266", "AUTOPISTAS URBAN 000000003262834 (Comp. 000001)", "3930.09", "2026-08-27 al 2026-10-01"],
    ["46266", "AUTOPISTAS URBAN 000000003262834 (Comp. 000001)", "3930.09", "2026-08-27 al 2026-10-01"],
    ["46296", "IMPUESTO DE SELLOS", "95820.88", "2026-08-27 al 2026-10-01"],
  ]),
  hoja("Beto Prueba", "2222", [
    ["46261", "MERPAGO GRUPOTORNADO (Comp. 455151)", "-54671.76", "2026-08-27 al 2026-10-01"],
    ["46282", "PAGOS360*MUNICORDOBA (Comp. 005599)", "2668082.41", "2026-08-27 al 2026-10-01"],
    ["46300", "DISTRIBUIDORA BAUDRACC (Comp. 552297)", "82946.15", "2026-10-01 al 2026-10-29"],
    ["xx", "SIN FECHA", "10", ""],
  ]),
  { nombre: "Notas", filas: [["algo suelto"]] },
];

// ─── Reglas ───

test("lectura — números, fechas de Excel, cuotas, comprobante y titular", () => {
  assert.equal(montoTarjeta("1.234,56"), 1234.56);
  assert.equal(montoTarjeta("-54671.76"), -54671.76);
  assert.equal(montoTarjeta("(100,00)"), -100);
  assert.ok(Number.isNaN(montoTarjeta("abc")));
  assert.equal(fechaTarjeta("46111"), "2026-03-30");
  assert.equal(fechaTarjeta("30/03/2026"), "2026-03-30");
  assert.equal(fechaTarjeta("2026-03-30 00:00:00"), "2026-03-30");
  assert.deepEqual(partesConsumo("C.07/12 EL PRACTICO P10 (Comp. 436573)"), { comercio: "EL PRACTICO P10", cuota: "07/12", comp: "436573" });
  assert.deepEqual(titularDeTitulo("Consumos VISA - Juan M Reyna (Tarjeta 9642)"), { titular: "Juan M Reyna", ultimos: "9642" });
  assert.equal(claveComercio("MERPAGO*YPF (Comp. 1)"), claveComercio("MERPAGO YPF"));
  assert.notEqual(claveComercio("MERPAGO*YPF"), claveComercio("MERPAGO*YPFVESCAP23"));
  assert.equal(cuentasTarjeta(CUENTAS).map((c) => c.codigo).join(), `${VISA},${CABAL}`, "con la errata «Tajeta», sin Comisiones Tarjetas");
});

test("lectura — todas las hojas, sin el TOTAL; cuotas al cierre; repetidos del mismo día con su propia clave", () => {
  const { filas, errores } = leerPlanillaTarjeta(HOJAS);
  assert.equal(filas.length, 8);
  assert.equal(errores.length, 2, "el renglón sin fecha y la hoja sin títulos");
  const cuota = filas[0];
  assert.deepEqual([cuota.fecha, cuota.fecha_consumo, cuota.cuota, cuota.titular, cuota.ultimos], ["2026-10-01", "2026-03-30", "06/12", "Ana Prueba", "1111"]);
  assert.equal(filas[1].fecha, filas[1].fecha_consumo, "sin cuota, con la fecha del consumo");
  assert.notEqual(filas[2].clave, filas[3].clave);
  assert.equal(filas.find((f) => f.comercio === "MERPAGO GRUPOTORNADO").signo, -1);
  assert.equal(descripcionTarjeta(cuota), "EL PRACTICO P10 C.06/12 - 436573 · Ana Prueba (1111)");
});

test("ya cargados — por comprobante e importe (respetando la cuota), por importe el mismo día, y lo importado antes", () => {
  const { filas } = leerPlanillaTarjeta(HOJAS);
  const ops = [
    { id: 1, fecha: "2026-06-24", total_ars: 7358.33, cuenta_debe: PASAJES, cuenta_haber: VISA, descripcion: "EL PRACTICO P10 C.05/12 - 436573", origen: "libro" },
    { id: 2, fecha: "2026-09-17", total_ars: 2668082.41, cuenta_debe: SELLOS, cuenta_haber: VISA, descripcion: null, origen: "libro" },
    { id: 3, fecha: "2026-08-28", total_ars: 95034, cuenta_debe: PROV, cuenta_haber: VISA, descripcion: "MERPAGO*APPYPFCOMB - 166565", origen: "libro" },
    { id: 4, fecha: "2026-08-28", total_ars: 54671.76, cuenta_debe: VISA, cuenta_haber: BANCO, descripcion: "pago del resumen", origen: "banco" },
  ];
  const c1 = compararTarjeta(filas, { operaciones: ops, cuenta: VISA });
  const por = (t) => c1.find((f) => f.descripcion_planilla.startsWith(t));
  assert.equal(por("EL PRACTICO").estado, "nueva", "otra cuota del mismo comprobante");
  assert.equal(por("MERPAGO*APPYPFCOMB").estado, "ya_esta");
  assert.equal(por("PAGOS360").estado, "ya_esta", "mismo importe el mismo día");
  assert.equal(por("MERPAGO GRUPOTORNADO").estado, "nueva", "el pago del resumen no es una devolución");
  const imp = compararTarjeta(filas, { operaciones: [{ id: 9, fecha: "2026-10-01", origen: "tarjeta", origen_id: c1[0].origen_id, anulada_at: "2026-12-01" }], cuenta: VISA });
  assert.equal(imp[0].estado, "importada", "aunque se haya anulado, no vuelve");
  assert.ok(c1.every((f) => f.origen_id.length <= 60));
});

test("cuenta sugerida — recordada, como antes (sin Proveedores) o por palabra; y el asiento", () => {
  const { filas } = leerPlanillaTarjeta(HOJAS);
  const tarjetas = new Set([VISA, CABAL]);
  const operaciones = [
    { fecha: "2026-06-01", cuenta_debe: PASAJES, cuenta_haber: VISA, descripcion: "EL PRACTICO P10 C.01/06 - 369330" },
    { fecha: "2026-06-01", cuenta_debe: PROV, cuenta_haber: VISA, descripcion: "AUTOPISTAS URBAN - 000000003262834 000001" },
    { fecha: "2026-06-01", cuenta_debe: PROV, cuenta_haber: VISA, descripcion: "DISTRIBUIDORA BAUDRACC - 565452" },
  ];
  const s = sugerirCuentas(compararTarjeta(filas, { operaciones: [], cuenta: VISA }), {
    cuentas: CUENTAS, operaciones, tarjetas, reglas: { "MERPAGO APPYPFCOMB": MOV }, excluir: new Set([PROV, BANCO]),
  });
  const por = (t) => s.find((f) => f.descripcion_planilla.startsWith(t));
  assert.deepEqual([por("EL PRACTICO").cuenta, por("EL PRACTICO").sugerida_por], [PASAJES, "historial"]);
  assert.deepEqual([por("MERPAGO*APPYPFCOMB").cuenta, por("MERPAGO*APPYPFCOMB").sugerida_por], [MOV, "recordada"]);
  assert.deepEqual([por("AUTOPISTAS").cuenta, por("AUTOPISTAS").sugerida_por], [MOV, "palabra"], "Proveedores no se aprende");
  assert.equal(por("IMPUESTO DE SELLOS").cuenta, SELLOS);
  assert.equal(por("DISTRIBUIDORA").cuenta, null);

  const op = operacionTarjeta({ ...por("EL PRACTICO"), cuenta: PASAJES }, { cuentaTarjeta: VISA, cuenta: PASAJES });
  assert.deepEqual([op.cuenta_debe, op.cuenta_haber, op.total, op.fecha, op.tipo, op.origen], [PASAJES, VISA, 7358.33, "2026-10-01", "TARJETA DE CRÉDITO", "tarjeta"]);
  const dev = operacionTarjeta({ ...por("MERPAGO GRUPOTORNADO"), cuenta: COMB }, { cuentaTarjeta: VISA, cuenta: COMB });
  assert.deepEqual([dev.cuenta_debe, dev.cuenta_haber, dev.total], [VISA, COMB, 54671.76], "la devolución va al revés");
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (body, rol = "gerencial") => api.POST(new Request("http://localhost/api/finanzas/tarjeta", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, body: JSON.stringify(body),
}));

function mockApi() {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ tabla: "config_sistema", body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        return { status: 200, body: [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO }] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") { escrito.push({ tabla: "fin_operaciones", body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        if (u.includes("origen=eq.tarjeta")) return { status: 200, body: [] };
        return { status: 200, body: [{ id: 3, fecha: "2026-08-28", total_ars: 95034, cuenta_debe: PROV, cuenta_haber: VISA, descripcion: "MERPAGO*APPYPFCOMB - 166565", origen: "libro" }] };
      },
    },
  ]);
  return escrito;
}

test("/api/finanzas/tarjeta — solo el Dueño; tarjetas, ver y cargar los elegidos", async () => {
  let escrito = mockApi();
  assert.equal((await pedir({ accion: "tarjetas" }, "administrativo")).status, 403);
  const t = await (await pedir({ accion: "tarjetas" })).json();
  assert.deepEqual(t.tarjetas.map((x) => x.codigo), [VISA, CABAL]);
  assert.equal((await pedir({ accion: "ver", cuenta: COMB, hojas: HOJAS })).status, 400, "solo una tarjeta");

  const ver = await pedir({ accion: "ver", cuenta: VISA, hojas: HOJAS });
  assert.equal(ver.status, 200);
  const d = await ver.json();
  const por = (x) => d.filas.find((f) => f.descripcion_planilla.startsWith(x));
  assert.equal(por("MERPAGO*APPYPFCOMB").estado, "ya_esta");
  assert.equal(por("AUTOPISTAS").cuenta, MOV);
  assert.ok(!d.opciones.some((c) => c.codigo === VISA || c.codigo === BANCO));
  assert.equal(escrito.length, 0);

  escrito = mockApi();
  const sellos = por("IMPUESTO DE SELLOS");
  const baud = por("DISTRIBUIDORA");
  assert.equal((await pedir({ accion: "importar", cuenta: VISA, hojas: HOJAS, claves: [baud.clave] })).status, 400, "sin cuenta no");
  assert.equal((await pedir({ accion: "importar", cuenta: VISA, hojas: HOJAS, claves: [baud.clave], cuentas: { [baud.clave]: BANCO } })).status, 400, "una caja no");
  escrito = mockApi();
  const r = await pedir({ accion: "importar", cuenta: VISA, hojas: HOJAS, claves: [sellos.clave, baud.clave, por("MERPAGO*APPYPFCOMB").clave], cuentas: { [baud.clave]: COMB }, recordar: [baud.clave] });
  assert.equal(r.status, 200);
  const x = await r.json();
  assert.equal(x.cargadas, 2, "lo que ya está no se carga");
  assert.equal(x.cuentas_recordadas, 1);
  const ops = escrito.filter((w) => w.tabla === "fin_operaciones").flatMap((w) => w.body);
  assert.deepEqual(ops.map((o) => [o.cuenta_debe, o.cuenta_haber, o.origen]), [[SELLOS, VISA, "tarjeta"], [COMB, VISA, "tarjeta"]]);
  assert.match(ops[1].descripcion, /DISTRIBUIDORA BAUDRACC - 552297 · Beto Prueba/);
  const cfg = escrito.find((w) => w.tabla === "config_sistema");
  assert.equal(cfg.body.valor.reglas["DISTRIBUIDORA BAUDRACC"], COMB);
});

// ─── Pantalla ───

test("💳 Consumos de tarjeta — elegir tarjeta, subir la planilla, cambiar la cuenta de un comercio y cargar", async () => {
  const filas = [
    { clave: "k1", estado: "nueva", comercio: "DISTRIBUIDORA BAUDRACC", descripcion_planilla: "DISTRIBUIDORA BAUDRACC (Comp. 1)", clave_comercio: "DISTRIBUIDORA BAUDRACC", titular: "Beto Prueba", fecha: "2026-10-01", fecha_consumo: "2026-10-01", total: 100, signo: 1, cuenta: null },
    { clave: "k2", estado: "nueva", comercio: "DISTRIBUIDORA BAUDRACC", descripcion_planilla: "DISTRIBUIDORA BAUDRACC (Comp. 2)", clave_comercio: "DISTRIBUIDORA BAUDRACC", titular: "Beto Prueba", fecha: "2026-10-02", fecha_consumo: "2026-10-02", total: 50, signo: 1, cuenta: null },
    { clave: "k3", estado: "nueva", comercio: "EL PRACTICO P10", descripcion_planilla: "EL PRACTICO P10 C.06/12 (Comp. 3)", clave_comercio: "EL PRACTICO", titular: "Ana Prueba", cuota: "06/12", fecha: "2026-10-01", fecha_consumo: "2026-03-30", total: 7358.33, signo: 1, cuenta: PASAJES, cuenta_nombre: "Pasajes y Hoteles", sugerida_por: "historial" },
    { clave: "k4", estado: "ya_esta", comercio: "MERPAGO*APPYPFCOMB", descripcion_planilla: "MERPAGO*APPYPFCOMB (Comp. 4)", titular: "Ana Prueba", fecha: "2026-08-28", fecha_consumo: "2026-08-28", total: 95034, signo: 1, op_descripcion: "MERPAGO*APPYPFCOMB - 166565", op_fecha: "2026-08-28" },
  ];
  const enviados = [];
  global.fetch = async (u, o) => {
    const b = JSON.parse(o.body);
    enviados.push(b);
    const resp = b.accion === "tarjetas" ? { tarjetas: [{ codigo: VISA, nombre: "Tarjeta VISA a Pagar" }, { codigo: CABAL, nombre: "Tajeta CABAL a pagar" }] }
      : b.accion === "ver" ? { filas, errores: [], opciones: [{ codigo: COMB, nombre: "Combustibles Y Lubricantes" }, { codigo: PASAJES, nombre: "Pasajes y Hoteles" }] }
        : { ok: true, cargadas: 3, total: 7508.33 };
    return new Response(JSON.stringify(resp), { status: 200 });
  };
  let listo = false;
  render(<FinanzasTarjeta onCerrar={() => {}} onImportado={() => { listo = true; }} />);
  await waitFor(() => assert.ok(screen.getByRole("option", { name: "Tarjeta VISA a Pagar" })));
  fireEvent.change(screen.getByLabelText("Tarjeta"), { target: { value: VISA } });
  const csv = "Fecha;Descripción Item;Monto;Período Resumen\n2026-10-01;DISTRIBUIDORA BAUDRACC (Comp. 1);100;2026-10-01 al 2026-10-29\n";
  fireEvent.change(screen.getByLabelText("Planilla de consumos"), { target: { files: [new File([csv], "visa.csv", { type: "text/csv" })] } });
  await waitFor(() => assert.ok(screen.getAllByText("DISTRIBUIDORA BAUDRACC").length === 2));
  assert.ok(screen.getByText(/cuota 06\/12/));
  assert.ok(!screen.getByRole("checkbox", { name: "Cargar DISTRIBUIDORA BAUDRACC (Comp. 1)" }).checked, "sin cuenta, sin tildar");
  assert.ok(screen.getByRole("checkbox", { name: "Cargar EL PRACTICO P10 C.06/12 (Comp. 3)" }).checked);
  // Elegir la cuenta de uno la copia al otro del mismo comercio
  fireEvent.change(screen.getByLabelText("Cuenta de DISTRIBUIDORA BAUDRACC (Comp. 1)"), { target: { value: COMB } });
  await waitFor(() => assert.ok(screen.getByRole("checkbox", { name: "Cargar DISTRIBUIDORA BAUDRACC (Comp. 2)" }).checked));
  assert.equal(enviados[1].hojas[0].filas[1][1], "DISTRIBUIDORA BAUDRACC (Comp. 1)");
  fireEvent.click(screen.getByRole("button", { name: /Ya están \(1\)/ }));
  assert.ok(screen.getByText("MERPAGO*APPYPFCOMB - 166565"));
  fireEvent.click(screen.getByRole("button", { name: "Cargar 3" }));
  await waitFor(() => assert.ok(listo));
  const imp = enviados.at(-1);
  assert.deepEqual([imp.accion, imp.cuenta, [...imp.claves].sort().join()], ["importar", VISA, "k1,k2,k3"]);
  assert.deepEqual(imp.cuentas, { k1: COMB, k2: COMB });
  assert.deepEqual(imp.recordar.sort(), ["k1", "k2"]);
});

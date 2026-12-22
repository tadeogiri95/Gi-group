// tests/finanzas-cheques-sin-pago.test.jsx — 22/12: los e-cheq que entraron sin
// su pago al proveedor. Se registran desde Cheques, sin correr un saldo que ya
// se ajustó, sin pagar dos veces si después se registra la orden, y anular el
// pago también anula su compensación.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { chequesSinPago, chequeYaPagadoPara, compensarPago, esCompensacion } from "../app/lib/finanzasChequesPago.js";
import { operacionAlta } from "../app/lib/finanzasCheques.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiCheques = await import("../app/api/finanzas/cheques/route.js");
const apiPagos = await import("../app/api/finanzas/pagos/route.js");
const { default: FinanzasCheques } = await import("../app/components/FinanzasCheques.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PROV = "02.01.02.001.001";
const CARTERA = "01.01.01.022.001";
const DIFERIDOS = "02.01.01.001.005";
const BANCO = "01.01.01.003.002";
const AJUSTE = "03.03.01.001.002";
const CUENTAS = [
  { codigo: BANCO, nombre: "Banco Credicoop CTA CTE", activa: true },
  { codigo: "01.01.01.002.001", nombre: "Valores A Depositar", activa: true },
  { codigo: CARTERA, nombre: "Valores A Depositar - E-Cheq", activa: true },
  { codigo: "01.01.02.001.001", nombre: "Deudores Por Ventas", activa: true },
  { codigo: DIFERIDOS, nombre: "E-cheq diferidos a pagar- Bco Credicoop", activa: true },
  { codigo: PROV, nombre: "Proveedores", activa: true },
];
const TESORERIA = [{ cuenta: BANCO, nombre: "Banco Credicoop CTA CTE", tipo: "banco", moneda: "ARS", activa: true }];
const PROVEEDORES = [{ id: 2, nombre: "MADERAS SA", activo: true }, { id: 3, nombre: "HERRAJES SRL", activo: true }];


function mockBase({ cheques = [], ops = [], ordenes = [] } = {}) {
  const db = { fin_cheques: cheques.map((x) => ({ ...x })), fin_operaciones: ops.map((x) => ({ anulada_at: null, ...x })), fin_ordenes_pago: ordenes.map((x) => ({ ...x })), fin_cuentas: CUENTAS, fin_tesoreria: TESORERIA, proveedores: PROVEEDORES, empleados: [{ id: EMP, nombre: "Tadeo" }], empresa: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] };
  let id = 900;
  const cumple = (fila, [k, v]) => {
    if (["select", "order", "limit", "offset", "or"].includes(k)) return true;
    const [col, dentro] = k.split("->>");
    const val = (dentro ? fila[col]?.[dentro] : fila[k]) ?? null;
    if (v.startsWith("eq.")) return String(val) === v.slice(3);
    if (v.startsWith("neq.")) return String(val) !== v.slice(4);
    if (v === "is.null") return val === null;
    if (v === "not.is.null") return val !== null;
    if (v.startsWith("in.(")) return v.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")).includes(String(val));
    return true;
  };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes("/rest/v1/"),
      respond: (u, o) => {
        const url = new URL(u);
        const tabla = url.pathname.split("/rest/v1/")[1];
        const filtros = [...url.searchParams].filter(([k]) => k !== "empresa_id");
        const filas = db[tabla] || [];
        if (o?.method === "POST") {
          const nuevas = [JSON.parse(o.body)].flat().map((x) => ({ id: id++, anulada_at: null, ...x }));
          db[tabla] = [...filas, ...nuevas];
          return { status: 201, body: nuevas };
        }
        const van = filas.filter((x) => filtros.every((f) => cumple(x, f)));
        if (o?.method === "PATCH") {
          const c = JSON.parse(o.body);
          if (c.id_banco && filas.some((x) => x.id_banco === c.id_banco && !van.includes(x))) return { status: 409, body: { code: "23505", message: "duplicate key fin_cheques_id_banco" } };
          van.forEach((x) => Object.assign(x, c));
        }
        return { status: 200, body: van.map((x) => ({ ...x })) };
      },
    },
  ]);
  return db;
}
const pedir = async (api, metodo, body, rol = "gerencial") => api[metodo](new Request("http://localhost/api/finanzas/x", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${(await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));
const saldo = (db, cuenta) => db.fin_operaciones.filter((o) => !o.anulada_at)
  .reduce((s, o) => s + (o.cuenta_debe === cuenta ? o.total : 0) - (o.cuenta_haber === cuenta ? o.total : 0), 0);


const CH = { id: 207, clase: "propio", tipo: "echeq_diferido", estado: "pendiente", numero: "41181394", importe: 900, fecha_pago: "2027-01-17", fecha_emision: null, origen: "listado", op_alta_id: null, op_cierre_id: null, proveedor_id: 3, beneficiario: "HERRAJES S R L", id_banco: "A1", created_at: "2026-11-20T01:30:00Z" };
const AJ = { id: 300, fecha: "2026-12-18", tipo: "AJUSTE DE SALDO", total: 900, cuenta_debe: PROV, cuenta_haber: AJUSTE, proveedor_id: 3, entidad: null, origen: "ajuste_saldo", origen_id: "p3:mxt7lz5b", anulada_at: null, created_at: "2026-12-18T16:35:29Z" };
const ORDEN = { id: 27, numero: 27, proveedor_id: 3, proveedor_nombre: "HERRAJES SRL", fecha: "2026-11-24", estado: "pagada", pagada_at: "2026-11-25T15:00:00Z", pagada_fecha: "2026-11-25", facturas: [], total: 900, formas: [{ forma: "echeq", importe: 900, fecha_pago: "2027-01-17", numero: null, cuenta: BANCO }], generado: { sin_registro: true, operaciones: [], cheques_emitidos: [], cheques_entregados: [], unidas: [] } };
const ids = (cheques, ctx) => chequesSinPago(cheques, ctx).map((x) => x.cheque.id);

// ─── Reglas ───

test("sin pago — cuáles sí y cuáles no", () => {
  assert.deepEqual(ids([CH]), [207]);
  assert.deepEqual(ids([{ ...CH, op_alta_id: 1 }]), []);
  assert.deepEqual(ids([{ ...CH, clase: "tercero" }]), []);
  assert.deepEqual(ids([{ ...CH, estado: "anulado" }]), []);
  const viejo = { ...CH, id: 65, numero: "1", id_banco: "A0", estado: "debitado", op_cierre_id: 7, created_at: "2026-11-16T02:00:00Z" };
  const debitado = { ...CH, estado: "debitado", op_cierre_id: 8 };
  assert.deepEqual(ids([viejo]), [], "lo de la primera subida viene del libro");
  assert.deepEqual(ids([viejo, debitado]), [207], "se debitó antes de registrar el pago: se sigue avisando");
  assert.deepEqual(ids([viejo, debitado], { pagadosDirecto: new Set([8]) }), [], "el débito se imputó directo al proveedor");
  assert.deepEqual(ids([CH, { ...CH, id: 227, origen: "manual", op_alta_id: 9, id_banco: null }]), [], "cargado dos veces: primero se une");
  assert.deepEqual(ids([CH, { ...CH, id: 208, numero: "2", id_banco: "A2" }], { pagosLibro: [{ total: 900 }] }), [208], "un pago del libro cubre un solo cheque");
});

test("sin pago — proveedor y fecha salen de la orden de pago, o del nombre", () => {
  const sin = { ...CH, proveedor_id: null, beneficiario: "OTRO NOMBRE" };
  const [a] = chequesSinPago([sin], { ordenes: [ORDEN], proveedores: PROVEEDORES });
  assert.deepEqual([a.proveedor_id, a.fecha, a.desde], [3, "2026-11-25", CH.created_at]);
  const [b] = chequesSinPago([sin], { ordenes: [ORDEN, { ...ORDEN, id: 28, proveedor_id: 2 }], proveedores: PROVEEDORES });
  assert.deepEqual([b.proveedor_id, b.fecha], [null, "2026-11-19"], "dos órdenes posibles: no adivina; la fecha es el día en Argentina");
  assert.equal(chequesSinPago([{ ...sin, beneficiario: "MADERAS S.A." }], { proveedores: PROVEEDORES })[0].proveedor_id, 2);
  assert.equal(chequesSinPago([{ ...CH, created_at: "2026-12-20T10:00:00Z" }], { ordenes: [ORDEN] })[0].desde, ORDEN.pagada_at, "el pago se sabía desde la orden");
});

test("compensar — solo si el saldo se ajustó cuando el pago ya existía", () => {
  const { op } = operacionAlta(CH, CUENTAS, "2026-11-25");
  const de = { chequeId: 207, desde: CH.created_at };
  const c = compensarPago(op, de, [AJ]);
  assert.deepEqual([c.cuenta_debe, c.cuenta_haber, c.total, c.fecha, c.origen_id], [AJUSTE, PROV, 900, "2026-12-18", "p3:alta207"]);
  assert.deepEqual(Object.keys(c).sort(), Object.keys(op).sort(), "la base pide las mismas columnas en los dos renglones");
  assert.deepEqual([compensarPago(op, de, [{ ...AJ, cuenta_debe: AJUSTE, cuenta_haber: PROV }])].map((x) => [x.cuenta_debe, x.cuenta_haber]), [[AJUSTE, PROV]]);
  assert.equal(compensarPago(op, { ...de, desde: "2026-12-21T10:00:00Z" }, [AJ]), null, "el pago es posterior al ajuste");
  assert.equal(compensarPago(op, de, [{ ...AJ, proveedor_id: 2 }]), null);
  assert.equal(compensarPago(op, de, [{ ...AJ, origen_id: "p3:alta99" }]), null, "una compensación no es un saldo ajustado");
  assert.deepEqual(["p3", "p3:mxt7lz5b", "p3:dup10", "p3:alta9"].map(esCompensacion), [false, false, true, true]);
});

test("orden sin registrar — reconoce el cheque que ya lleva el pago", () => {
  const nuevo = { importe: 900, fecha_pago: "2027-01-17", proveedor_id: 3 };
  assert.equal(chequeYaPagadoPara(nuevo, [{ ...CH, op_alta_id: 1 }])?.id, 207);
  assert.equal(chequeYaPagadoPara(nuevo, [CH]), null);
  assert.equal(chequeYaPagadoPara({ ...nuevo, proveedor_id: 2 }, [{ ...CH, op_alta_id: 1 }]), null);
});

// ─── Servidor ───

test("/api/finanzas/cheques — registrar_pagos: el e-cheq queda a pagar y la deuda ajustada no se mueve", async () => {
  const db = mockBase({ cheques: [CH, { ...CH, id: 208, numero: "2", id_banco: "A2", proveedor_id: 2, importe: 500 }], ops: [AJ] });
  const ver = await (await pedir(apiCheques, "GET")).json();
  assert.deepEqual(ver.sin_pago.map((x) => [x.id, x.proveedor_id, x.saldo_ajustado]), [[207, 3, true], [208, 2, false]]);
  const antes = saldo(db, PROV);
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] }, "administrativo")).status, 403);
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [] })).status, 400);
  const r = await (await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] })).json();
  assert.deepEqual([r.registrados, r.compensados, r.errores], [1, 1, []]);
  assert.equal(saldo(db, PROV), antes);
  assert.equal(saldo(db, DIFERIDOS), -900);
  assert.equal(db.fin_cheques[0].op_alta_id, db.fin_operaciones.find((o) => o.origen_id === "207:alta").id);
  assert.equal(db.fin_cheques[1].op_alta_id, null, "el no elegido no se toca");
  const n = db.fin_operaciones.length;
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] })).status, 409);
  assert.equal(db.fin_operaciones.length, n, "dos veces no paga dos veces");
  // Sin ajuste de saldo, el pago baja la deuda
  await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 208 }] });
  assert.equal(saldo(db, PROV), antes + 500);
});

test("/api/finanzas/cheques — sin proveedor pide elegirlo; si el pago ya estaba guardado solo lo liga", async () => {
  const db = mockBase({ cheques: [{ ...CH, proveedor_id: null, beneficiario: "NADIE" }] });
  const sin = await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] });
  assert.equal(sin.status, 409);
  assert.match((await sin.json()).error, /elegí el proveedor/);
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207, proveedor_id: 2 }] })).status, 200);
  assert.deepEqual([db.fin_cheques[0].proveedor_id, db.fin_operaciones[0].proveedor_id], [2, 2]);
  db.fin_cheques[0].op_alta_id = null;
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] })).status, 200);
  assert.equal(db.fin_operaciones.length, 1);
  assert.ok(db.fin_cheques[0].op_alta_id);
});

test("/api/finanzas/cheques — uno que se debitó sin su pago se registra y la cuenta e-cheq a pagar queda en cero", async () => {
  const viejo = { ...CH, id: 65, numero: "1", id_banco: "A0", op_alta_id: 1, created_at: "2026-11-16T02:00:00Z" };
  const debito = { id: 8, fecha: "2026-12-17", total: 900, cuenta_debe: DIFERIDOS, cuenta_haber: BANCO, origen: "banco", origen_id: "x" };
  const db = mockBase({ cheques: [viejo, { ...CH, estado: "debitado", op_cierre_id: 8 }], ops: [debito] });
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] })).status, 200);
  assert.deepEqual([saldo(db, DIFERIDOS), saldo(db, PROV)], [0, 900]);
  const directo = mockBase({ cheques: [viejo, { ...CH, estado: "debitado", op_cierre_id: 8 }], ops: [{ ...debito, cuenta_debe: PROV }] });
  assert.equal((await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] })).status, 409);
  assert.equal(directo.fin_operaciones.length, 1);
});

test("/api/finanzas/cheques — anular el cheque anula también la compensación", async () => {
  const db = mockBase({ cheques: [CH], ops: [AJ] });
  const antes = saldo(db, PROV);
  await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] });
  assert.equal((await pedir(apiCheques, "POST", { accion: "cambiar", id: 207, a: "anular", fecha: "2026-12-22" })).status, 200);
  assert.deepEqual([saldo(db, PROV), saldo(db, DIFERIDOS)], [antes, 0]);
  assert.equal(db.fin_operaciones.filter((o) => !o.anulada_at).length, 1, "solo queda el ajuste de la persona");
});

test("/api/finanzas/pagos — registrar después la orden marcada pagada no paga otra vez, y anularla deja el saldo como estaba", async () => {
  const db = mockBase({ cheques: [CH], ops: [AJ], ordenes: [ORDEN] });
  const antes = saldo(db, PROV);
  await pedir(apiCheques, "POST", { accion: "registrar_pagos", items: [{ id: 207 }] });
  const n = db.fin_operaciones.length;
  assert.equal((await pedir(apiPagos, "POST", { accion: "pagar", id: 27 })).status, 200);
  assert.deepEqual([db.fin_cheques.length, db.fin_operaciones.length, db.fin_ordenes_pago[0].generado.cheques_emitidos], [1, n, [207]]);
  assert.equal((await pedir(apiPagos, "POST", { accion: "anular", id: 27 })).status, 200);
  assert.deepEqual([saldo(db, PROV), saldo(db, DIFERIDOS), db.fin_cheques[0].estado, db.fin_cheques[0].op_alta_id], [antes, 0, "pendiente", null]);
});

test("/api/finanzas/pagos — registrar primero la orden: el pago va en el del listado sin correr el saldo ajustado", async () => {
  const db = mockBase({ cheques: [CH], ops: [AJ], ordenes: [ORDEN] });
  const antes = saldo(db, PROV);
  assert.equal((await pedir(apiPagos, "POST", { accion: "pagar", id: 27 })).status, 200);
  assert.deepEqual([db.fin_cheques.length, saldo(db, PROV), saldo(db, DIFERIDOS)], [1, antes, -900]);
});

// ─── Pantalla ───

test("Cheques — el cartel, elegir el proveedor que falta y destildar uno", async () => {
  const enviados = [];
  let sin_pago = [
    { id: 207, numero: "41181394", importe: 900, fecha_pago: "2027-01-17", estado: "pendiente", beneficiario: "X", proveedor_id: 3, saldo_ajustado: true },
    { id: 208, numero: "2", importe: 500, fecha_pago: "2026-11-27", estado: "debitado", beneficiario: "Y", proveedor_id: 2, saldo_ajustado: false },
    { id: 209, numero: "3", importe: 100, fecha_pago: "2027-01-17", estado: "pendiente", beneficiario: "NADIE", proveedor_id: null, saldo_ajustado: false },
  ];
  global.fetch = async (_u, o = {}) => {
    if (o.method === "POST") { enviados.push(JSON.parse(o.body)); sin_pago = []; return new Response(JSON.stringify({ ok: true, registrados: 1, compensados: 1, errores: [] }), { status: 200 }); }
    return new Response(JSON.stringify({ cuentas: CUENTAS, tesoreria: TESORERIA, proveedores: PROVEEDORES, clientes: [], cheques: [], feriados: [], repetidos: [], duplicados: [], sin_pago }), { status: 200 });
  };
  render(<FinanzasCheques />);
  fireEvent.click(await screen.findByRole("button", { name: /3 e-cheq no tienen cargado el pago/ }));
  const lista = screen.getByRole("list", { name: "E-cheq sin pago" });
  assert.match(lista.textContent, /HERRAJES SRL.*no cambia.*MADERAS SA.*ya debitado.*Baja la deuda.*NADIE/);
  assert.equal(screen.getByRole("checkbox", { name: /cheque 3$/ }).disabled, true, "sin proveedor no se puede");
  fireEvent.click(screen.getByRole("checkbox", { name: /cheque 2$/ }));
  fireEvent.click(screen.getByRole("button", { name: "Registrar 1 pago" }));
  await waitFor(() => assert.deepEqual(enviados, [{ accion: "registrar_pagos", items: [{ id: 207, proveedor_id: 3 }] }]));
  await waitFor(() => assert.equal(screen.queryByRole("button", { name: /no tienen cargado/ }), null));
});

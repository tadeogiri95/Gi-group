// tests/finanzas-cheques-cuenta.test.jsx — 22/12: la cuenta E-cheq diferidos a
// pagar se compara con los e-cheq por debitar y se corrige con un solo ajuste.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { ajusteDeEcheq, cuentaDeEcheq } from "../app/lib/finanzasChequesCuenta.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiCheques = await import("../app/api/finanzas/cheques/route.js");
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
  { codigo: AJUSTE, nombre: "Ajuste de resultados de ejercicios anteriores", activa: true },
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


const CH = { id: 207, clase: "propio", tipo: "echeq_diferido", estado: "pendiente", numero: "41181394", importe: 900, fecha_pago: "2027-01-17", origen: "manual", op_alta_id: 1, op_cierre_id: null, proveedor_id: 3, beneficiario: "HERRAJES SRL", id_banco: "A1", created_at: "2026-11-20T01:30:00Z" };
const ALTA = { id: 1, fecha: "2026-11-20", total: 900, cuenta_debe: PROV, cuenta_haber: DIFERIDOS, proveedor_id: 3, origen: "cheque", origen_id: "207:alta" };
// Uno viejo del libro: el débito está y su pago no
const DEBITO_VIEJO = { id: 2, fecha: "2026-10-01", total: 2000, cuenta_debe: DIFERIDOS, cuenta_haber: BANCO, origen: "libro", origen_id: "L1" };

test("cuenta — compara con los por debitar y el ajuste va para el lado que falta", () => {
  assert.deepEqual(cuentaDeEcheq([ALTA, DEBITO_VIEJO, { ...DEBITO_VIEJO, anulada_at: "x" }], [CH, { ...CH, estado: "debitado" }, { ...CH, clase: "tercero" }], DIFERIDOS), { saldo: -1100, deberia: 900, diferencia: 2000 });
  const de = { cuenta: DIFERIDOS, cuentaAjuste: AJUSTE, fecha: "2026-12-22", marca: "m" };
  assert.deepEqual([2000, -5].map((n) => ajusteDeEcheq(n, de)).map((o) => [o.cuenta_debe, o.cuenta_haber, o.total]), [[AJUSTE, DIFERIDOS, 2000], [DIFERIDOS, AJUSTE, 5]]);
  assert.equal(ajusteDeEcheq(0.001, de), null);
});

test("/api/finanzas/cheques — ajustar_cuenta_echeq deja la cuenta igual, una sola vez, sin tocar banco ni proveedores", async () => {
  const db = mockBase({ cheques: [CH], ops: [ALTA, DEBITO_VIEJO] });
  const ver = await (await pedir(apiCheques, "GET")).json();
  assert.deepEqual([ver.cuenta_echeq.saldo, ver.cuenta_echeq.deberia, ver.cuenta_echeq.diferencia], [-1100, 900, 2000]);
  const antes = [saldo(db, PROV), saldo(db, BANCO)];
  assert.equal((await pedir(apiCheques, "POST", { accion: "ajustar_cuenta_echeq", diferencia: 2000 }, "administrativo")).status, 403);
  assert.equal((await pedir(apiCheques, "POST", { accion: "ajustar_cuenta_echeq", diferencia: 1 })).status, 409, "cambió lo que se veía");
  assert.equal((await pedir(apiCheques, "POST", { accion: "ajustar_cuenta_echeq", diferencia: 2000 })).status, 200);
  assert.equal(saldo(db, DIFERIDOS), -900);
  assert.deepEqual([saldo(db, PROV), saldo(db, BANCO)], antes);
  const otra = await (await pedir(apiCheques, "POST", { accion: "ajustar_cuenta_echeq", diferencia: 2000 })).json();
  assert.equal(otra.ya, true);
  assert.equal(db.fin_operaciones.length, 3);
});

test("/api/finanzas/cheques — con un e-cheq sin su pago no se ofrece ni se deja ajustar", async () => {
  const db = mockBase({ cheques: [CH, { ...CH, id: 208, numero: "2", id_banco: "A2", origen: "listado", op_alta_id: null }], ops: [ALTA, DEBITO_VIEJO] });
  assert.equal((await (await pedir(apiCheques, "GET")).json()).cuenta_echeq, null);
  const r = await pedir(apiCheques, "POST", { accion: "ajustar_cuenta_echeq", diferencia: 2900 });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /otros avisos/);
  assert.equal(db.fin_operaciones.length, 2);
});

test("Cheques — el aviso de la cuenta y el botón que la ajusta", async () => {
  const enviados = [];
  let cuenta_echeq = { saldo: -1100, deberia: 900, diferencia: 2000 };
  global.fetch = async (_u, o = {}) => {
    if (o.method === "POST") { enviados.push(JSON.parse(o.body)); cuenta_echeq = { saldo: 900, deberia: 900, diferencia: 0 }; return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    return new Response(JSON.stringify({ cuentas: CUENTAS, tesoreria: TESORERIA, proveedores: PROVEEDORES, clientes: [], cheques: [], feriados: [], repetidos: [], duplicados: [], sin_pago: [], cuenta_echeq }), { status: 200 });
  };
  render(<FinanzasCheques />);
  fireEvent.click(await screen.findByRole("button", { name: /no coincide con tus e-cheq por debitar/ }));
  fireEvent.click(screen.getByRole("button", { name: "Ajustar la cuenta" }));
  await waitFor(() => assert.deepEqual([enviados[0]?.accion, enviados[0]?.diferencia, Boolean(enviados[0]?.op_id)], ["ajustar_cuenta_echeq", 2000, true]));
  await waitFor(() => assert.equal(screen.queryByRole("button", { name: /no coincide/ }), null));
});

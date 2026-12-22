// tests/finanzas-banco-pantalla.test.jsx — T7 (22/12): Finanzas → Tesorería →
// Banco. Los bancos con su extracto, los avisos en orden y las pantallas de
// Cheques y Plazos fijos adentro.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { avisosDelBanco, resumenBancos } from "../app/lib/finanzasBancoResumen.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/banco/route.js");
const { default: FinanzasBanco } = await import("../app/components/FinanzasBanco.jsx");

const HOY = "2026-12-22";
const B = "01.01.01.003.002";
const COMAFI = "01.01.01.003.004";
const NACION = "01.01.01.003.005";
const DOLARES = "01.01.01.003.006";
const TESORERIA = [
  { cuenta: B, nombre: "Credicoop", tipo: "banco", moneda: "ARS", activa: true },
  { cuenta: COMAFI, nombre: "Comafi", tipo: "banco", moneda: "ARS", activa: true },
  { cuenta: NACION, nombre: "Nación", tipo: "banco", moneda: "ARS", activa: true },
  { cuenta: DOLARES, nombre: "Dólares", tipo: "banco", moneda: "USD", activa: true },
  { cuenta: "01.01.01.001.001", nombre: "Caja", tipo: "caja", moneda: "ARS", activa: true },
];
const op = (id, fecha, cuenta, importe, usd = null) => ({ id, fecha, total: Math.abs(usd ?? importe), total_ars: Math.abs(importe), cuenta_debe: importe > 0 ? cuenta : "X", cuenta_haber: importe > 0 ? "X" : cuenta });
const OPS = [op(1, "2026-12-01", B, 1000), op(2, "2026-12-15", B, -200), op(3, "2026-03-01", COMAFI, 50), op(4, "2026-03-02", COMAFI, -50), op(5, "2026-03-01", NACION, 90), op(6, "2026-12-01", DOLARES, 145000, 100)];

test("bancos — solo los que se usan o tienen saldo; el extracto atrasado y si coincide", () => {
  const cargas = [{ cuenta: B, hasta: "2026-12-10" }, { cuenta: B, hasta: "2026-12-05" }, { cuenta: B, hasta: null }];
  const r = resumenBancos({ tesoreria: TESORERIA, operaciones: OPS, cargas, saldos: { [B]: { "2026-12-01": 1000, "2026-12-15": 850 } }, hoy: HOY });
  assert.deepEqual(r.map((b) => [b.nombre, b.saldo, b.hasta, b.atrasado]), [
    ["Credicoop", 800, "2026-12-10", true], ["Nación", 90, null, false], ["Dólares", 100, null, false],
  ], "Comafi en cero y sin uso no va; Nación con saldo pero sin uso no pide extracto");
  assert.deepEqual(r[0].control, { hasta: "2026-12-15", dif: -50, igual_hasta: "2026-12-01" });
  assert.equal(r[1].control, null);
  const [alDia] = resumenBancos({ tesoreria: TESORERIA, operaciones: OPS, cargas: [{ cuenta: B, hasta: "2026-12-24" }], hoy: HOY });
  assert.deepEqual([alDia.hasta, alDia.atrasado], [HOY, false], "el banco trae renglones con fecha de mañana");
});

test("avisos — en el orden en que conviene hacerlos y cada uno con su lugar", () => {
  const a = avisosDelBanco({
    hoy: HOY,
    bancos: [{ cuenta: B, nombre: "Credicoop", moneda: "ARS", atrasado: true, hasta: "2026-12-10", control: { hasta: "2026-12-15", dif: -50 } }],
    cheques: {
      duplicados: Array(8), repetidos: [], sin_pago: Array(17), cuenta_echeq: null,
      cheques: [{ clase: "propio", estado: "pendiente", fecha_pago: "2026-12-20" }, { clase: "propio", estado: "pendiente", fecha_pago: HOY }, { clase: "tercero", estado: "en_cartera", fecha_pago: "2026-12-01" }],
    },
    plazos: { repetidos: [], dentro: [], pendientes: Array(2), cuadre: [{ cuenta: "PF", nombre: "PF Credicoop", cuadra: false, importado: "2026-12-17", dif: 300 }, { cuenta: "PF2", nombre: "Sin planilla", cuadra: false, importado: null, dif: 5 }] },
  });
  assert.deepEqual(a.map((x) => [x.id, x.ir]), [
    [`extracto:${B}`, "extracto"], [`saldo:${B}`, "movimientos"], ["cheques_dobles", "cheques"], ["cheques_sin_pago", "cheques"], ["cheques_cumplidos", "cheques"], ["plazos_vencidos", "plazos"], ["cuadre:PF", "plazos"],
  ]);
  assert.match(a[2].texto, /^8 cheques están cargados dos veces/);
  assert.match(a[4].texto, /^1 cheque tuyo/, "el de hoy todavía puede entrar");
  assert.deepEqual(avisosDelBanco({ hoy: HOY }), []);
});

test("/api/finanzas/banco?resumen — el Dueño sí, el operario no", async () => {
  const E = "11111111-1111-1111-1111-111111111111";
  const urls = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?"), respond: () => ({ status: 200, body: [{ id: E, plan_activo: "planta_40", plan_vence: null }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA.slice(0, 1) }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: () => ({ status: 200, body: OPS }) },
    { match: (u) => u.includes("/rest/v1/fin_cargas_banco"), respond: (u) => { urls.push(u); return { status: 200, body: [{ cuenta: B, hasta: "2026-12-10" }] }; } },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const pedir = async (rol) => {
    const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 7, rol });
    return api.GET(new Request("http://localhost/api/finanzas/banco?resumen=1", { headers: { Authorization: `Bearer ${token}` } }));
  };
  const r = await pedir("gerencial");
  assert.equal(r.status, 200);
  const [b] = (await r.json()).bancos;
  assert.deepEqual([b.nombre, b.saldo, b.hasta], ["Credicoop", 800, "2026-12-10"]);
  assert.match(urls[0], /deshecha_at=is\.null/, "una carga deshecha no cuenta");
  assert.equal((await pedir("operario")).status, 403);
});

// ─── Pantalla ───

const BANCO = { cuenta: B, nombre: "Credicoop", moneda: "ARS", tipo: "banco", saldo: 800, hasta: "2026-12-20", atrasado: false, control: { hasta: "2026-12-19", dif: 0 } };
function responder({ cheques = {}, plazos = {}, falla = "" } = {}) {
  const pedidos = [];
  global.fetch = async (url) => {
    const u = String(url);
    pedidos.push(u);
    if (falla && u.includes(falla)) return new Response(JSON.stringify({ error: "x" }), { status: 500 });
    const body = u.includes("resumen=1") ? { bancos: [BANCO] }
      : u.includes("/cheques") ? { cheques: [], proveedores: [], tesoreria: [], cuentas: [], feriados: [], ...cheques }
        : u.includes("/plazos-fijos") ? { hoy: HOY, plazos: [], pendientes: [], repetidos: [], dentro: [], cuadre: [], ...plazos }
          : u.includes("/tesoreria") ? { tesoreria: TESORERIA, cuentas: [], tipos: [], personal: [], operaciones: [] } : { cargas: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return pedidos;
}

test("pantalla — sin avisos dice que está todo bien; subir el extracto abre la misma ventana de siempre", async () => {
  responder();
  const idas = [];
  render(<FinanzasBanco onIr={(id) => idas.push(id)} />);
  await waitFor(() => assert.ok(screen.getByText(/No hay nada para arreglar en el banco/)));
  assert.ok(screen.getByText(/coincide con el banco al 19\/12\/26/));
  fireEvent.click(screen.getByRole("button", { name: "Ver movimientos" }));
  assert.deepEqual(idas, ["fin-tesoreria"]);
  fireEvent.click(screen.getByRole("button", { name: "📥 Subir extracto" }));
  await waitFor(() => assert.ok(screen.getByLabelText("Archivo del extracto")));
});

test("pantalla — cada aviso lleva a su lugar, sin salir de Banco", async () => {
  responder({ cheques: { sin_pago: [{ id: 1, importe: 5 }] }, plazos: { pendientes: [{ certificado: "1", interes: 1, depositado: 1, vencimiento: "2026-12-18", falta: {} }] } });
  render(<FinanzasBanco />);
  await waitFor(() => assert.ok(screen.getByText(/1 e-cheq no tiene cargado el pago/)));
  fireEvent.click(screen.getByRole("button", { name: "Ir a Plazos fijos" }));
  await waitFor(() => assert.ok(screen.getByRole("region", { name: "Plazos fijos del banco" })));
  fireEvent.click(screen.getByRole("button", { name: /🏦 Cheques \(1\)/ }));
  await waitFor(() => assert.ok(screen.getByText(/Por debitar \(0\)/)));
});

test("pantalla — si no pudo revisar los cheques lo dice: no muestra \"nada para arreglar\"", async () => {
  responder({ falla: "/cheques" });
  render(<FinanzasBanco />);
  await waitFor(() => assert.ok(screen.getByText(/No pude revisar los cheques/)));
  assert.equal(screen.queryByText(/No hay nada para arreglar/), null);
});

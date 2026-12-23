// tests/finanzas-cajas-cc.test.jsx — 23/12 (pedido de Tadeo): las cajas que
// funcionan como cuenta corriente son activo si están en positivo y pasivo si
// están en negativo, en el Mayor y en la Situación patrimonial. Sin migración.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { sumasYSaldos, movimientosDeCuenta } from "../app/lib/finanzasMayor.js";
import { origenesAplicaciones, saldosHasta, situacionPatrimonial } from "../app/lib/finanzasPatrimonio.js";
import { RUBRO_CAJAS_CC, cajasCcValidas, leerCajasCc } from "../app/lib/finanzasCajasCc.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const mayor = await import("../app/api/finanzas/mayor/route.js");
const patrimonio = await import("../app/api/finanzas/patrimonio/route.js");
const { default: FinanzasMayor } = await import("../app/components/FinanzasMayor.jsx");

const E = "51515151-5151-5151-5151-515151515151";
const EMP = "61616161-6161-6161-6161-616161616161";
const [PPAL, ANA, BETO, BANCO, AJUSTE] = ["01.01.01.001.001.01", "01.01.01.001.001.02", "01.01.01.001.001.03", "01.01.01.003.002", "03.01.01.002.001"];
const CUENTAS = [[PPAL, "Caja Principal"], [ANA, "Caja Ana"], [BETO, "Caja Beto"], [BANCO, "Banco"], [AJUSTE, "Ajuste De Capital"]].map(([codigo, nombre]) => ({ codigo, nombre }));
const TESORERIA = [[PPAL, "Caja Principal"], [ANA, "Caja Ana"], [BETO, "Caja Beto"]].map(([cuenta, nombre]) => ({ cuenta, nombre, tipo: "caja", moneda: "ARS", activa: true })).concat({ cuenta: BANCO, nombre: "Banco", tipo: "banco", moneda: "ARS", activa: true });
const op = (id, fecha, debe, haber, total) => ({ id, fecha, tipo: "X", neto: total, total, total_ars: total, moneda: "ARS", cuenta_debe: debe, cuenta_haber: haber });
// Principal 1000 − 300 = 700; Ana −300 + 50 = −250; Beto +250; todo contra el patrimonio
const OPS = [op(1, "2026-05-31", PPAL, AJUSTE, 1000), op(2, "2026-05-31", AJUSTE, ANA, 300), op(3, "2026-06-10", ANA, PPAL, 50), op(4, "2026-06-10", BETO, PPAL, 250)];

test("lo guardado y lo que se puede elegir: solo cajas, sin repetir", () => {
  assert.equal(leerCajasCc(null), null);
  assert.deepEqual(leerCajasCc({ cuentas: [ANA, ANA, 3, ""] }), [ANA]);
  assert.deepEqual(cajasCcValidas([ANA, BANCO, "x", ANA], TESORERIA), [ANA]);
});

test("Mayor — activo o pasivo según el saldo, sin aviso; las demás cajas siguen avisando", () => {
  const de = (cajasCc) => Object.fromEntries(sumasYSaldos(OPS, { cuentas: CUENTAS, cajasCc }).map((s) => [s.codigo, s]));
  assert.match(de([])[ANA].al_reves, /activo no puede quedar en negativo/);
  const s = de([ANA, BETO]);
  assert.deepEqual([s[ANA].saldo, s[ANA].lado_cc, s[ANA].al_reves], [-250, "pasivo", null]);
  assert.deepEqual([s[BETO].lado_cc, s[PPAL].lado_cc], ["activo", null]);
});

test("Situación patrimonial — lo negativo pasa al pasivo, cuadra y el patrimonio no cambia", () => {
  const saldos = saldosHasta(OPS);
  const antes = situacionPatrimonial(saldos);
  const s = situacionPatrimonial(saldos, [ANA, BETO]);
  assert.deepEqual([antes.activo, antes.pasivo, antes.patrimonio], [700, 0, 700]);
  assert.deepEqual([s.activo, s.pasivo, s.patrimonio, s.cuadra], [950, 250, 700, true]);
  assert.deepEqual(s.secciones.find((x) => x.id === "PC").rubros.map((r) => [r.codigo, r.saldo]), [[RUBRO_CAJAS_CC, 250]]);
  const o = origenesAplicaciones(saldosHasta(OPS, "2026-05-31"), saldos, [ANA, BETO]);
  assert.deepEqual([o.fondos_inicio, o.fondos_fin, o.variacion, o.cuadra], [1000, 950, -50, true]);
});

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (ruta, metodo, rol, cuerpo) => ruta[metodo](new Request("http://localhost/api/finanzas/x?hasta=2026-12-31", { method: metodo, headers: { Authorization: `Bearer ${await token(rol)}` }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) }));
function mockApi(guardado) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: (u, o = {}) => {
      if (o.method && o.method !== "GET") { escrito.push([o.method, JSON.parse(o.body)]); return { status: 200, body: [] }; }
      return { status: 200, body: guardado && u.includes("finanzas_cajas_cc") ? [{ valor: guardado }] : [] };
    } },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: () => ({ status: 200, body: OPS }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return escrito;
}

test("servidor — guardar es solo del Dueño, descarta lo que no es caja y crea o actualiza", async () => {
  let escrito = mockApi();
  assert.equal((await pedir(mayor, "POST", "administrativo", { accion: "cajas_cc", cuentas: [ANA] })).status, 403);
  assert.equal((await pedir(mayor, "POST", "gerencial", { accion: "otra" })).status, 400);
  assert.equal(escrito.length, 0);
  const r = await pedir(mayor, "POST", "gerencial", { accion: "cajas_cc", cuentas: [ANA, BANCO] });
  assert.deepEqual((await r.json()).cajas_cc, [ANA]);
  assert.deepEqual([escrito[0][0], escrito[0][1].clave, escrito[0][1].valor], ["POST", "finanzas_cajas_cc", { cuentas: [ANA] }]);
  escrito = mockApi({ cuentas: [ANA] });
  await pedir(mayor, "POST", "gerencial", { accion: "cajas_cc", cuentas: [] });
  assert.deepEqual(escrito, [["PATCH", { valor: { cuentas: [] } }]]);
});

test("servidor — el Mayor y la Situación patrimonial usan lo guardado", async () => {
  mockApi({ cuentas: [ANA] });
  const m = await (await pedir(mayor, "GET", "gerencial")).json();
  assert.deepEqual([m.cajas_cc, m.saldos.find((s) => s.codigo === ANA).lado_cc], [[ANA], "pasivo"]);
  const p = await (await pedir(patrimonio, "GET", "gerencial")).json();
  assert.deepEqual([p.situacion.pasivo, p.situacion.cuadra], [250, true]);
});

test("pantalla — la primera vez propone las negativas; al guardar figura como pasivo", async () => {
  let cc = null;
  const posts = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { posts.push(JSON.parse(o.body)); cc = posts[0].cuentas; return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    const cuenta = new URL(String(url), "http://localhost").searchParams.get("cuenta");
    return new Response(JSON.stringify({
      hasta: "2026-12-23", saldos: sumasYSaldos(OPS, { cuentas: CUENTAS, cajasCc: cc || [] }), cajas_cc: cc, cuentas: CUENTAS, tipos: [], tesoreria: TESORERIA, centros: [], proveedores: [], proyectos: [],
      ...(cuenta ? { mayor: { ...movimientosDeCuenta(OPS, cuenta, { cuentas: CUENTAS }), cuenta, desde: "2026-01-01", recortado: false } } : {}),
    }), { status: 200 });
  };
  render(<FinanzasMayor />);
  fireEvent.click(await screen.findByRole("button", { name: /Caja Ana/ }));
  await screen.findByText(/activo no puede quedar en negativo/);
  fireEvent.click(screen.getByRole("button", { name: "Funciona como cuenta corriente" }));
  assert.equal(screen.getByLabelText("Caja Ana").checked, true);
  assert.equal(screen.getByLabelText("Caja Beto").checked, false);
  assert.ok(!screen.queryByLabelText("Banco"));
  fireEvent.click(screen.getByLabelText("Caja Beto"));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await screen.findByText(/es un pasivo, la empresa le debe/);
  await waitFor(() => assert.ok(!screen.queryByText(/activo no puede quedar en negativo/)));
  assert.deepEqual(posts, [{ accion: "cajas_cc", cuentas: [ANA, BETO] }]);
});

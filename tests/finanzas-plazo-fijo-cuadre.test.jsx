// tests/finanzas-plazo-fijo-cuadre.test.jsx — T6 (22/12): la cuenta de plazo
// fijo contra la planilla del banco, y qué certificados explican la diferencia.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { cuadreDeCuenta, cuadrePlazos, separarCruzadas } from "../app/lib/finanzasPlazosCuadre.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/plazos-fijos/route.js");
const { CuadrePlazos } = await import("../app/components/FinanzasPlazosFijos.jsx");

const PF = "01.01.01.006.001";
const BANCO = "01.01.01.003.002";
const HOY = "2026-12-22";
const plazo = (certificado, depositado, vencimiento = "2027-01-20", interes = 1000) => ({ certificado, depositado, interes, reembolsar: depositado + interes, vencimiento, moneda: "ARS", cuenta_pf: PF, banco: BANCO, importado: "2026-12-17", constituido: null, tipo: "" });
let id = 1;
const entra = (cert, total, fecha = "2026-11-20", mas = {}) => ({ id: id++, fecha, tipo: "PLAZO FIJO", total, cuenta_debe: PF, cuenta_haber: BANCO, descripcion: cert ? `Constitucion de Plazo Fijo (Exento) Operacion: ${cert} - Circular: 03` : "Constitución", origen: "libro", ...mas });
const vuelve = (cert, total, fecha = "2026-12-01", mas = {}) => ({ id: id++, fecha, tipo: "PLAZO FIJO", total, cuenta_debe: BANCO, cuenta_haber: PF, descripcion: cert ? `Vencimiento Plazo Fijo (Exento) Operacion: ${cert} - Circular: 037` : "Vencimiento", origen: "libro", ...mas });
const cuadre = (guardados, ops) => {
  const c = cuadreDeCuenta({ cuenta: PF, guardados, ops, hoy: HOY });
  // Lo que se muestra explica la diferencia (salvo centavos)
  if (!c.cuadra) assert.ok(Math.abs(c.partidas.reduce((t, x) => t + x.dif, 0) - c.dif) < 1, "las partidas suman la diferencia");
  return c;
};

test("cuadra — lo invertido es igual a la planilla; lo que ya volvió no cuenta", () => {
  const c = cuadre([plazo("17600001", 500000), plazo("17600002", 300000, "2026-12-01")], [entra("17600001", 500000), entra("17600002", 300000), vuelve("17600002", 300000)]);
  assert.deepEqual([c.saldo, c.planilla, c.invertidos, c.dif, c.cuadra, c.partidas, c.cruzadas], [500000, 500000, 1, 0, true, [], []]);
});

test("cuadra — con los números que el libro cruzó y 13 centavos, como en producción", () => {
  const ops = [
    entra("17517597", 1793003.34), entra("17361317", 1669200, "2026-06-30"), vuelve("17361317", 1669199.87, "2026-07-30"),
    entra("17413631", 5921923.88, "2026-07-28"), entra("17466946", 8866666.67, "2026-08-26"), entra("17516139", 1793003.34, "2026-09-23"),
    vuelve("17413631", 1793003.34, "2026-10-27"), vuelve("17466946", 5921923.88, "2026-10-27"), vuelve("17516139", 8866666.67, "2026-10-27"),
  ];
  const c = cuadre([plazo("17517597", 1793003.34, "2026-12-24")], ops);
  assert.deepEqual([c.cuadra, c.dif, c.partidas], [true, 0.13, []]);
  assert.deepEqual(c.cruzadas.map((x) => x.certificado).sort(), ["17413631", "17466946", "17516139"]);
});

test("no cuadra — cada diferencia con su certificado y su motivo", () => {
  const c = cuadre(
    [plazo("17600001", 500000), plazo("17600002", 300000), plazo("17600003", 700000), plazo("17600004", 410000, "2026-12-01", 9000)],
    [
      entra("17600001", 500000), entra("17600003", 650000),
      entra("17600004", 410000), vuelve("17600004", 410000), vuelve("17600004", 7000),
      entra("17600009", 90000),
      entra(null, 1234.5, "2026-03-01"),
    ],
  );
  assert.equal(c.cuadra, false);
  assert.deepEqual(c.partidas.map((x) => [x.certificado, x.dif, x.motivo]), [
    ["17600002", -300000, "falta"], ["17600009", 90000, "no_planilla"], ["17600003", -50000, "otro_importe"], ["17600004", -7000, "no_cero"], [null, 1234.5, "sin_numero"],
  ]);
  assert.equal(c.partidas[4].op.fecha, "2026-03-01");
});

test("cuadra — la constitución sin número se reconoce por el importe; el interés aparte deja el plazo en cero", () => {
  const p = plazo("17600005", 200000, "2026-12-01", 5000);
  const ops = [
    entra("17600005", 200000), vuelve("17600005", 205000, "2026-12-01", { origen: "banco" }),
    { id: id++, fecha: "2026-12-01", tipo: "RENDIMIENTOS FINANCIEROS", total: 5000, cuenta_debe: PF, cuenta_haber: "INT", descripcion: "Intereses", origen: "plazo_fijo", origen_id: "pf17600005:ij" },
    entra(null, 150000, "2026-11-20", { origen: "banco" }),
  ];
  const c = cuadre([p, plazo("17600006", 150000)], ops);
  assert.deepEqual([c.saldo, c.dif, c.cuadra], [150000, 0, true]);
});

test("cruzadas — pares y tríos que suman cero; lo que no se compensa queda", () => {
  const r = separarCruzadas([{ dif: 10.1 }, { dif: -10.1 }, { dif: 5 }, { dif: 7 }, { dif: -12 }, { dif: 3 }]);
  assert.deepEqual([r.cruzadas.length, r.quedan], [5, [{ dif: 3 }]]);
});

test("cuentas — las de pesos con saldo o planilla; en dólares y vacías no", () => {
  const tesoreria = [{ cuenta: PF, nombre: "Credicoop", tipo: "plazo_fijo", moneda: "ARS" }, { cuenta: "PF2", nombre: "Comafi", tipo: "plazo_fijo", moneda: "ARS" }, { cuenta: "PF3", nombre: "Nación", tipo: "plazo_fijo", moneda: "ARS" }, { cuenta: "PFU", nombre: "USD", tipo: "plazo_fijo", moneda: "USD" }];
  const otra = { ...entra("17600008", 100), cuenta_debe: "PF2" };
  const r = cuadrePlazos({ tesoreria, guardados: [{ ...plazo("17600007", 100), cuenta_pf: null }], ops: [entra("17600007", 100), otra], hoy: HOY, cuentasPf: ["PFU", PF, "PF2", "PF3"] });
  assert.deepEqual(r.map((c) => [c.nombre, c.cuadra, c.importado]), [["Credicoop", true, "2026-12-17"], ["Comafi", false, null]]);
});

test("/api/finanzas/plazos-fijos — GET trae el cuadre; lo de hace más de 2 años también suma", async () => {
  const E = "11111111-1111-1111-1111-111111111111";
  const vieja = entra("10000001", 40, "2020-01-10");
  const ops = [entra("17600001", 500000)];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [{ valor: { plazos: [plazo("17600001", 500000, "2099-01-20")] } }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: PF, nombre: "Credicoop", tipo: "plazo_fijo", moneda: "ARS", activa: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: (u) => ({ status: 200, body: u.includes("fecha=lt.") ? [vieja] : ops }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 7, rol: "gerencial" });
  const r = await api.GET(new Request("http://localhost/api/finanzas/plazos-fijos", { headers: { Authorization: `Bearer ${token}` } }));
  assert.equal(r.status, 200);
  const [c] = (await r.json()).cuadre;
  assert.deepEqual([c.nombre, c.saldo, c.planilla, c.dif, c.partidas.map((x) => x.certificado)], ["Credicoop", 500040, 500000, 40, ["10000001"]]);
});

test("pantalla — cuadra en verde; si no, el certificado, el motivo y primero los avisos", () => {
  const bien = { ...cuadre([plazo("17600001", 500000)], [entra("17600001", 500000)]), nombre: "Plazo Fijo Credicoop" };
  render(<CuadrePlazos cuadre={[bien]} />);
  assert.ok(screen.getByText(/Plazo Fijo Credicoop cuadra con la planilla del banco/));
  cleanup();
  const mal = { ...cuadre([plazo("17600002", 300000)], []), nombre: "Plazo Fijo Credicoop" };
  render(<CuadrePlazos cuadre={[mal]} avisos />);
  assert.ok(screen.getByText(/no cuadra con la planilla del banco/));
  assert.match(screen.getByLabelText("Qué explica la diferencia").textContent, /N° 17600002 .*de menos en Gypi.*no en Gypi/);
  assert.ok(screen.getByText(/Primero tocá los avisos/));
  cleanup();
  render(<CuadrePlazos />);
  assert.equal(document.querySelectorAll('[role="group"]').length, 0, "sin datos no muestra nada");
});

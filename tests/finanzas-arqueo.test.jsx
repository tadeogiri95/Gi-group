// tests/finanzas-arqueo.test.jsx — K4 (22/12): contar la plata de una caja y
// compararla con el saldo de Gypi. Sin migración.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { guardarArqueos, leerArqueos, operacionAjuste, pasesSinConfirmar, sumarConteo } from "../app/lib/finanzasArqueo.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/arqueo/route.js");
const { default: ArqueoCaja, textoDiferencia } = await import("../app/components/FinanzasArqueo.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const FUERTE = { cuenta: "01.01.01.001.001.02", nombre: "Caja Fuerte", tipo: "caja", moneda: "ARS", activa: true };
const DOLARES = { cuenta: "01.01.01.008.001", nombre: "USD Físico", tipo: "caja", moneda: "USD", activa: true };
const BANCO = { cuenta: "01.01.01.003.002", nombre: "Banco", tipo: "banco", moneda: "ARS", activa: true };
const SOBRANTES = { codigo: "04.02.01.001.064", nombre: "Faltantes y Sobrantes de Caja", activa: true };

// ─── Reglas ───

test("contar — suma billetes y monedas; lo mal escrito no se acepta", () => {
  assert.deepEqual(sumarConteo({ billetes: { 20000: 3, 1000: 2, 7: 9 }, otros: 150.5 }), { total: 62150.5, billetes: { 20000: 3, 1000: 2 }, otros: 150.5, errores: [] });
  assert.equal(sumarConteo({ billetes: { 100: 4, 20000: 9 } }, "USD").total, 400, "en dólares no hay billetes de 20.000");
  assert.match(sumarConteo({ billetes: { 1000: -1 } }).errores[0], /billetes de 1\.000/);
  assert.match(sumarConteo({ billetes: { 1000: 1.5 } }).errores[0], /billetes de 1\.000/);
  assert.match(sumarConteo({ otros: NaN, billetes: { 1000: 1 } }).total.toString(), /1000/);
  assert.match(sumarConteo({ otros: -5 }).errores[0], /monedas/);
});

test("ajuste — sobra al debe de la caja, falta al haber, contra Faltantes y Sobrantes", () => {
  const base = { caja: FUERTE, saldo: 1000, fecha: "2026-12-22", nota: "vuelto" };
  const sobra = operacionAjuste({ ...base, contado: 1200 }, [SOBRANTES]).op;
  assert.deepEqual([sobra.tipo, sobra.cuenta_debe, sobra.cuenta_haber, sobra.total], ["AJUSTE DE CAJA POSITIVO", FUERTE.cuenta, SOBRANTES.codigo, 200]);
  const falta = operacionAjuste({ ...base, contado: 700 }, [SOBRANTES]).op;
  assert.deepEqual([falta.tipo, falta.cuenta_debe, falta.cuenta_haber, falta.total], ["AJUSTE DE CAJA NEGATIVO", SOBRANTES.codigo, FUERTE.cuenta, 300]);
  assert.match(falta.descripcion, /Arqueo de Caja Fuerte: faltó plata al contar · vuelto/);
  assert.match(operacionAjuste({ ...base, contado: 700 }, []).error, /Falta la cuenta/);
  assert.match(operacionAjuste({ ...base, contado: 1000 }, [SOBRANTES]).error, /No hay diferencia/);
  assert.match(operacionAjuste({ ...base, caja: DOLARES, contado: 900 }, [SOBRANTES]).error, /tipo de cambio/);
  assert.equal(operacionAjuste({ ...base, caja: DOLARES, contado: 900, tipo_cambio: 1500 }, [SOBRANTES]).op.total_ars, 150000);
});

test("lista — el más nuevo primero, 60 por caja; los pases pendientes de esa caja", () => {
  let v = { arqueos: [{ id: "otra", cuenta: "x", at: "2026-01-01" }] };
  for (let i = 0; i < 65; i++) v = guardarArqueos(leerArqueos(v), { id: `a${i}`, cuenta: FUERTE.cuenta, at: `2026-12-22T10:${String(i % 60).padStart(2, "0")}:${i >= 60 ? "30" : "00"}` });
  assert.equal(v.arqueos.filter((a) => a.cuenta === FUERTE.cuenta).length, 60);
  assert.ok(v.arqueos.some((a) => a.id === "otra"));
  assert.deepEqual(pasesSinConfirmar([
    { id: "1", estado: "pendiente", desde: FUERTE.cuenta, hacia: "x", importe: 5, fecha: "f" },
    { id: "2", estado: "pendiente", desde: "x", hacia: FUERTE.cuenta, importe: 6, fecha: "f" },
    { id: "3", estado: "confirmado", desde: "x", hacia: FUERTE.cuenta, importe: 7, fecha: "f" },
    { id: "4", estado: "pendiente", desde: "x", hacia: "y", importe: 8, fecha: "f" },
  ], FUERTE.cuenta).map((p) => [p.id, p.entra]), [["1", false], ["2", true]]);
});

// ─── Ruta ───

function mockApi({ caja = FUERTE, config = {}, ops = [{ id: 1, fecha: "2026-01-02", total: 50000, total_ars: 50000, cuenta_debe: FUERTE.cuenta, cuenta_haber: "x" }], yaOp = [] } = {}) {
  const escrito = [];
  const json = (body, status = 200) => ({ status, body });
  const tabla = (nombre, fn) => ({ match: (u) => String(u).includes(`/rest/v1/${nombre}?`) || String(u).endsWith(`/rest/v1/${nombre}`), respond: fn });
  global.fetch = createFetchMock([
    tabla("fin_tesoreria", () => json([caja])),
    tabla("fin_cuentas", () => json([SOBRANTES])),
    { match: (u) => /\/empleados\?.*select=nombre&/.test(u), respond: () => json([{ nombre: "Tadeo" }]) },
    { match: (u) => /\/empresa\?/.test(u) && !/email_verificado/.test(u), respond: () => json([{ id: E, plan_activo: "pro", plan_vence: "2099-01-01", modulos_habilitados: ["finanzas"] }]) },
    tabla("fin_operaciones", (u, o) => {
      if (o?.method === "POST") { const b = JSON.parse(o.body); escrito.push({ tabla: "op", body: b }); return json([{ id: 77, ...b }]); }
      return json(/op_id/.test(decodeURIComponent(String(u))) && !/or=/.test(String(u)) ? yaOp : ops);
    }),
    tabla("config_sistema", (u, o) => {
      if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ tabla: "config", metodo: o.method, body: JSON.parse(o.body) }); return json([{}]); }
      const clave = /clave=eq\.([a-z_]+)/.exec(String(u))?.[1];
      return json(config[clave] ? [{ valor: config[clave] }] : []);
    }),
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => json([]) },
    ...authPassHandlers(),
  ]);
  return escrito;
}

async function pedir(metodo, { rol = "gerencial", cuenta = FUERTE.cuenta, body } = {}) {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol });
  return api[metodo](new Request(`http://localhost/api/finanzas/arqueo?cuenta=${cuenta}`, {
    method: metodo, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
  }));
}
const CONTEO = { cuenta: FUERTE.cuenta, billetes: { 20000: 2, 1000: 5 }, otros: 0, saldo_visto: 50000, op_id: "op-1" };

test("/api/finanzas/arqueo — solo el Dueño, solo cajas; el saldo y los pases que faltan", async () => {
  mockApi({ config: { finanzas_pases_caja: { pases: [{ id: "p", estado: "pendiente", desde: "z", hacia: FUERTE.cuenta, importe: 9, fecha: "2026-12-20" }] } } });
  assert.equal((await pedir("GET", { rol: "operativo" })).status, 403);
  const d = await (await pedir("GET")).json();
  assert.deepEqual([d.saldo, d.arqueos, d.pases.length, d.puede_ajustar], [50000, [], 1, true]);
  mockApi({ caja: BANCO });
  assert.equal((await pedir("GET", { cuenta: BANCO.cuenta })).status, 400);
});

test("/api/finanzas/arqueo — guardar sin ajustar no toca el saldo", async () => {
  const escrito = mockApi();
  const r = await pedir("POST", { body: CONTEO });
  assert.equal(r.status, 200);
  assert.deepEqual(escrito.map((x) => x.tabla), ["config"]);
  const a = escrito[0].body.valor.arqueos[0];
  assert.deepEqual([a.contado, a.saldo, a.dif, a.ajuste_op, a.pedido], [45000, 50000, -5000, null, "op-1"]);
});

test("/api/finanzas/arqueo — ajustar crea la operación por la diferencia", async () => {
  const escrito = mockApi();
  assert.equal((await pedir("POST", { body: { ...CONTEO, ajustar: true } })).status, 200);
  const op = [escrito.find((x) => x.tabla === "op").body].flat()[0];
  assert.deepEqual([op.tipo, op.total, op.cuenta_haber], ["AJUSTE DE CAJA NEGATIVO", 5000, FUERTE.cuenta]);
  assert.equal(escrito.find((x) => x.tabla === "config").body.valor.arqueos[0].ajuste_op, 77);
});

test("/api/finanzas/arqueo — si el saldo cambió avisa; el mismo pedido no se guarda dos veces", async () => {
  let escrito = mockApi();
  const r = await pedir("POST", { body: { ...CONTEO, saldo_visto: 40000 } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).saldo, 50000);
  assert.equal(escrito.length, 0);
  assert.equal((await pedir("POST", { body: { ...CONTEO, saldo_visto: undefined } })).status, 400);
  escrito = mockApi({ config: { finanzas_arqueos: { arqueos: [{ id: "a", cuenta: FUERTE.cuenta, pedido: "op-1" }] } } });
  assert.equal((await (await pedir("POST", { body: CONTEO })).json()).ya, true);
  assert.equal(escrito.length, 0);
  // El ajuste quedó pero el arqueo no (se cortó la señal): se completa sin otro ajuste
  escrito = mockApi({ yaOp: [{ id: 77, op_id: "op-1" }], ops: [{ id: 1, fecha: "2026-01-02", total: 45000, total_ars: 45000, cuenta_debe: FUERTE.cuenta, cuenta_haber: "x" }] });
  assert.equal((await pedir("POST", { body: { ...CONTEO, ajustar: true } })).status, 200);
  assert.deepEqual(escrito.map((x) => x.tabla), ["config"]);
});

// ─── Pantalla ───

test("🧮 Contar la caja — suma, muestra la diferencia y por defecto no ajusta", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    return new Response(JSON.stringify({ saldo: 50000, arqueos: [{ id: "a", cuenta: FUERTE.cuenta, fecha: "2026-12-01", contado: 100, dif: 0, moneda: "ARS" }], pases: [{ id: "p", fecha: "2026-12-20", importe: 5000, entra: false }], puede_ajustar: true }), { status: 200 });
  };
  let ajustes = 0;
  render(<ArqueoCaja caja={FUERTE} onAjuste={() => { ajustes++; }} />);
  assert.ok(await screen.findByText(/01\/12\/26: contaste \$ 100,00\. ✓ Coincide/));
  fireEvent.click(screen.getByRole("button", { name: "🧮 Contar la caja" }));
  assert.equal(screen.getByRole("button", { name: "Guardar" }).disabled, true, "sin contar no se guarda");
  fireEvent.change(screen.getByLabelText("Billetes de 20000"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Billetes de 1000"), { target: { value: "5" } });
  assert.ok(screen.getByText("Faltan $ 5.000,00"));
  assert.ok(screen.getByText(/salen \$ 5\.000,00/));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual([enviados[0].billetes, enviados[0].saldo_visto, enviados[0].ajustar], [{ 20000: 2, 1000: 5 }, 50000, false]);
  await waitFor(() => assert.equal(screen.queryByLabelText("Billetes"), null));
  assert.equal(ajustes, 0);
  assert.equal(textoDiferencia(300, "USD"), "Sobran USD 300,00");
});

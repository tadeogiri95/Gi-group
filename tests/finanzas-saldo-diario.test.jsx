// tests/finanzas-saldo-diario.test.jsx — T5 (22/12): el saldo de Gypi contra
// el del banco día por día, los saldos guardados y el control en Tesorería.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { emparejarExtracto, parecidosEnGypi } from "../app/lib/finanzasBanco.js";
import { MAX_DIAS_GUARDADOS, controlDiario, juntarSaldos, revisarGuardados, saldosParaGuardar, saldosPorDia } from "../app/lib/finanzasSaldoDiario.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/banco/route.js");
const { SaldoDiaPorDia, ControlSaldoBanco } = await import("../app/components/FinanzasSaldoDiario.jsx");

const E = "66666666-6666-6666-6666-666666666666";
const EMP = "77777777-7777-7777-7777-777777777777";
const B = "01.01.01.003.002";
let n = 100;
const op = (fecha, importe, mas = {}) => ({ id: n++, fecha, tipo: "OTRO", total: Math.abs(importe), total_ars: Math.abs(importe), cuenta_debe: importe > 0 ? B : "X", cuenta_haber: importe > 0 ? "X" : B, origen: "manual", descripcion: "", ...mas });
const mov = (fecha, importe, descripcion = "Movimiento") => ({ fecha, importe, descripcion });

function control(movimientos, operaciones, saldo_anterior = 1000) {
  const { filas, sin_banco } = emparejarExtracto(movimientos, operaciones, B, { todas: operaciones });
  const c = controlDiario({ movimientos, saldo_anterior }, filas, operaciones, B, { parecidos: parecidosEnGypi(filas, sin_banco, B) });
  // Las causas de cada día explican toda la diferencia, siempre
  let dif = c.anterior.gypi - c.anterior.banco;
  for (const d of c.dias) {
    dif += d.causas.reduce((t, k) => t + k.importe, 0);
    assert.ok(Math.abs(dif - d.dif) < 0.01, `el ${d.fecha} no se explica: ${dif} y ${d.dif}`);
  }
  return c;
}

test("saldo por día — el cierre de cada día, aunque vengan desordenados", () => {
  assert.deepEqual(saldosPorDia([mov("2026-12-02", -10.1), mov("2026-12-01", 100), mov("2026-12-02", -0.2)], 50), { "2026-12-01": 150, "2026-12-02": 139.7 });
  assert.deepEqual(saldosPorDia([mov("2026-12-02", 5)], null), {}, "sin saldo del banco no hay control");
});

test("control diario — todo igual: nada para revisar", () => {
  const c = control([mov("2026-12-01", 200), mov("2026-12-02", -50)], [op("2026-11-01", 1000), op("2026-12-01", 200), op("2026-12-02", -50)]);
  assert.deepEqual([c.anterior.dif, c.primero, c.revisar, c.cargar, c.fecha], [0, null, 0, 0, 0]);
  assert.deepEqual(c.dias.map((d) => [d.banco, d.gypi, d.dif]), [[1200, 1200, 0], [1150, 1150, 0]]);
});

test("control diario — dice qué día se cortó y por qué movimiento", () => {
  const demas = op("2026-12-03", -300, { tipo: "PAGO PROVEEDOR", entidad: "Maderas" });
  const c = control([mov("2026-12-01", 200), mov("2026-12-04", -50)], [op("2026-11-01", 1000), op("2026-12-01", 200), demas, op("2026-12-04", -50)]);
  assert.deepEqual([c.primero, c.revisar], ["2026-12-03", 1], "aunque ese día el banco no tenga nada");
  assert.deepEqual(c.dias.map((d) => [d.fecha, d.dif]), [["2026-12-01", 0], ["2026-12-03", -300], ["2026-12-04", -300]]);
  assert.equal(c.dias[1].causas[0].op.id, demas.id);
});

test("control diario — la diferencia que viene de antes no se le echa a estos días", () => {
  const c = control([mov("2026-12-01", 200)], [op("2026-11-01", 874), op("2026-12-01", 200)]);
  assert.deepEqual([c.anterior.dif, c.primero], [-126, null]);
});

test("control diario — otra fecha en Gypi se compensa sola, no es para revisar", () => {
  const c = control([mov("2026-12-01", 10), mov("2026-12-05", -400)], [op("2026-11-01", 1000), op("2026-12-01", 10), op("2026-12-03", -400)]);
  assert.deepEqual([c.primero, c.revisar, c.fecha], [null, 0, 1]);
  assert.deepEqual(c.dias.map((d) => d.dif), [0, -400, 0]);
  const antes = control([mov("2026-12-01", -400)], [op("2026-11-01", 1000), op("2026-11-29", -400)]);
  assert.deepEqual([antes.anterior.gypi, antes.anterior.dif, antes.fecha], [600, 0, 1], "anotado antes del primer día del extracto: tampoco es una diferencia vieja");
});

test("control diario — lo que se carga con el extracto va aparte; el mismo con otro importe es uno solo", () => {
  const vieja = op("2026-12-02", -80, { origen: "banco", origen_id: "otra:1", descripcion: "Ya no está" });
  const c = control([mov("2026-12-01", 200), mov("2026-12-02", -15, "Comision")], [op("2026-11-01", 1000), op("2026-12-01", 200), vieja]);
  assert.deepEqual([c.primero, c.revisar, c.cargar], [null, 0, 2], "falta en Gypi y sobra del extracto anterior: los arregla la carga");
  const centavos = control([mov("2026-12-01", 5170000.12, "Venta FCI")], [op("2026-11-01", 1000), op("2026-12-01", 5170000.16)]);
  assert.deepEqual([centavos.revisar, centavos.cargar, centavos.dias[0].causas[0].motivo, centavos.dias[0].causas[0].importe], [1, 0, "importe", 0.04]);
});

test("saldos guardados — sin el último día ni los de hoy en adelante, y solo lo que es un saldo", () => {
  const s = { "2026-12-01": 10, "2026-12-02": 20.555, "2026-12-03": 30, "2026-12-04": 40 };
  assert.deepEqual(saldosParaGuardar(s, "2026-12-22"), { "2026-12-01": 10, "2026-12-02": 20.56, "2026-12-03": 30 });
  assert.deepEqual(saldosParaGuardar(s, "2026-12-02"), { "2026-12-01": 10 });
  assert.deepEqual(saldosParaGuardar({ x: 1, "2026-12-01": "5", "2026-12-02": 7, "2026-12-03": 8 }, "2026-12-22"), { "2026-12-02": 7 });
  assert.deepEqual([saldosParaGuardar(null, "2026-12-22"), saldosParaGuardar([1], "2026-12-22")], [{}, {}]);
  assert.deepEqual(juntarSaldos({ otra: { a: 1 }, [B]: { "2026-12-01": 1, "2026-12-02": 2 } }, B, { "2026-12-02": 9 }), { otra: { a: 1 }, [B]: { "2026-12-01": 1, "2026-12-02": 9 } });
  const muchos = Object.fromEntries(Array.from({ length: MAX_DIAS_GUARDADOS + 5 }, (_, i) => [new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), i]));
  assert.equal(Object.keys(juntarSaldos(null, B, muchos)[B]).length, MAX_DIAS_GUARDADOS);
});

test("saldos guardados contra lo que hoy dice Gypi — hasta qué día daba igual", () => {
  const ops = [op("2026-12-03", -30), op("2026-12-01", 100), op("2026-12-02", 50), op("2026-12-02", 7, { anulada_at: "x" })];
  const c = revisarGuardados({ "2026-12-02": 150, "2026-12-01": 100, "2026-12-03": 150 }, ops, B);
  assert.deepEqual([c.hasta, c.banco, c.gypi, c.dif, c.igual_hasta], ["2026-12-03", 150, 120, -30, "2026-12-02"]);
  assert.equal(revisarGuardados({}, ops, B), null);
});

// ─── Ruta ───

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;

function mockApi({ ops = [], saldos = null } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: (u) => ({ status: 200, body: decodeURIComponent(u).includes(`cuenta=eq.${B}`) ? [{ cuenta: B, nombre: "Credicoop", tipo: "banco", moneda: "ARS" }] : [] }) },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: () => ({ status: 200, body: ops }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ metodo: o.method, body: JSON.parse(o.body) }); return { status: 200, body: [{}] }; }
        return { status: 200, body: u.includes("finanzas_saldos_banco") && saldos ? [{ valor: saldos }] : [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return escrito;
}

const CSV = "Fecha;Descripcion;Debito;Credito;Saldo\n01/09/2026;Cobro uno;;200,00;1.200,00\n02/09/2026;Pago dos;50,00;;1.150,00\n03/09/2026;Pago tres;10,00;;1.140,00\n";
async function subir(csv = CSV) {
  const form = new FormData();
  form.append("cuenta", B);
  form.append("file", new File([csv], "extracto.csv", { type: "text/csv" }));
  return api.POST(new Request("http://x/api/finanzas/banco", { method: "POST", headers: { Authorization: `Bearer ${await token()}` }, body: form }));
}

test("/api/finanzas/banco — leer el extracto: trae el control diario y guarda los saldos si es de esta cuenta", async () => {
  const ops = [op("2026-08-01", 1000), op("2026-09-01", 200), op("2026-09-02", -50)];
  let escrito = mockApi({ ops, saldos: { otra: { "2026-01-01": 1 } } });
  let r = await subir();
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.deepEqual([d.diario.revisar, d.diario.cargar, d.diario.dias.at(-1).dif], [0, 1, 10]);
  assert.deepEqual(escrito, [{ metodo: "PATCH", body: { valor: { otra: { "2026-01-01": 1 }, [B]: { "2026-09-01": 1200, "2026-09-02": 1150 } } } }]);
  // Nada en Gypi se le parece: puede ser el extracto de otro banco, no se guarda
  escrito = mockApi({ ops: [op("2026-08-01", 1000)] });
  r = await subir();
  assert.equal(r.status, 200);
  assert.deepEqual(escrito, []);
  // Renglones que no llegan al saldo final: no se compara
  mockApi({ ops });
  assert.equal((await (await subir(CSV.replace("1.140,00", "1.100,00"))).json()).diario, null);
});

test("/api/finanzas/banco?saldos — lo guardado contra lo que hoy dice Gypi", async () => {
  const pedir = async () => (await api.GET(new Request(`http://x/api/finanzas/banco?saldos=${B}`, { headers: { Authorization: `Bearer ${await token()}` } }))).json();
  mockApi({ ops: [op("2026-08-01", 1000), op("2026-09-01", 200)], saldos: { [B]: { "2026-09-01": 1200, "2026-09-02": 1150 } } });
  const { control: c } = await pedir();
  assert.deepEqual([c.dif, c.igual_hasta], [50, "2026-09-01"]);
  mockApi();
  assert.deepEqual(await pedir(), { control: null });
});

// ─── Pantalla ───

test("Saldo día por día — el día que se cortó, el movimiento y el botón para corregirlo", () => {
  const demas = op("2026-12-03", -300, { tipo: "PAGO PROVEEDOR", entidad: "Maderas" });
  const vistas = [];
  render(<SaldoDiaPorDia diario={control([mov("2026-12-01", 200), mov("2026-12-04", -50)], [op("2026-11-01", 1000), op("2026-12-01", 200), demas, op("2026-12-04", -50)])} onVer={(o) => vistas.push(o.id)} />);
  assert.ok(screen.getByText(/coincide hasta que llega el 03\/12\/26/));
  assert.ok(screen.getByText(/Está en Gypi y no en el banco: PAGO PROVEEDOR · Maderas/));
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir o anular" }));
  assert.deepEqual(vistas, [demas.id]);
});

test("Control con el banco en Tesorería — avisa solo si hay algo guardado", async () => {
  const responder = (c) => { global.fetch = async () => new Response(JSON.stringify({ control: c }), { status: 200 }); };
  const dias = [{ fecha: "2026-12-01", banco: 100, gypi: 100, dif: 0 }, { fecha: "2026-12-02", banco: 150, gypi: 120, dif: -30 }];
  responder({ hasta: "2026-12-02", banco: 150, gypi: 120, dif: -30, igual_hasta: "2026-12-01", dias });
  render(<ControlSaldoBanco cuenta={B} />);
  await waitFor(() => assert.ok(screen.getByText(/El saldo no coincide con el banco/)));
  assert.match(screen.getByLabelText("Control con el banco").textContent, /de menos.*El último día que daba igual fue el 01\/12\/26/);
  cleanup();
  responder({ hasta: "2026-12-01", banco: 100, gypi: 100, dif: 0, igual_hasta: "2026-12-01", dias: dias.slice(0, 1) });
  render(<ControlSaldoBanco cuenta={B} />);
  await waitFor(() => assert.ok(screen.getByText(/El saldo coincide con el banco/)));
});

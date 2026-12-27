// tests/sueldos-ligar.test.jsx — 27/12, cambio 3 del plan de integración
// (migración 264): los sueldos pagados por otro lado (Mi caja, extracto,
// asiento) se ligan a la liquidación sin cargarlos de nuevo, y dejan de salir
// "a pagar". Un mismo movimiento puede pagar a varios empleados.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { faltantes, movimientosSinLigar, nombraA, sugerencia, validarPartes } from "../app/lib/sueldosLigar.js";
import { leerConfigSueldos, pagadoPorEmpleado, partesSueldo } from "../app/lib/finanzasSueldos.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/sueldos/route.js");
const { default: FinanzasSueldos } = await import("../app/components/FinanzasSueldos.jsx");

const E = "88888888-8888-8888-8888-888888888888";
const EMP = "99999999-9999-9999-9999-999999999999";
const PROD = "04.02.01.007.001";
const APAGAR = "02.01.03.001.001";
const BANCO = "01.01.01.003.002";
const CAJA = "01.01.01.001.005";
const CUENTAS = [
  { codigo: PROD, nombre: "Sueldos, Jornales y Contribuciones" },
  { codigo: APAGAR, nombre: "Sueldos A Pagar" },
  { codigo: BANCO, nombre: "Banco Credicoop" },
  { codigo: CAJA, nombre: "Caja Manuel" },
];
const TESORERIA = [
  { cuenta: BANCO, nombre: "Credicoop", tipo: "banco", moneda: "ARS", activa: true },
  { cuenta: CAJA, nombre: "Caja de Manuel", tipo: "caja", moneda: "ARS", activa: true },
];
const { conceptos, areas } = leerConfigSueldos(null, CUENTAS);
const renglon = (id, nombre, basico) => ({ empleado_id: id, nombre, valores: { basico } });
const NOV = { id: 6, periodo: "Noviembre 2026", fecha: "2026-11-30", estado: "confirmada", renglones: [renglon("e1", "Juan Pérez", 800000), renglon("e2", "Ana Gómez", 700000)] };
const DIC = { id: 7, periodo: "Diciembre 2026", fecha: "2026-12-31", estado: "confirmada", renglones: [renglon("e1", "Juan Pérez", 900000), renglon("e2", "Ana Gómez", 700000), renglon("e3", "Luis Díaz", 650000)] };
const LIQS = [DIC, NOV];
const mov = (id, extra) => ({ id, fecha: "2027-01-05", cuenta_debe: APAGAR, cuenta_haber: CAJA, origen: "caja", origen_id: `c${id}`, total: 0, total_ars: 0, ...extra });

// ─── Reglas ───

test("el nombre del empleado en el texto, sin tildes ni orden", () => {
  assert.ok(nombraA("Transferencia a PEREZ JUAN CARLOS", "Juan Pérez"));
  assert.ok(nombraA("pago sueldo juan perez", "Pérez, Juan"));
  assert.equal(nombraA("Juan Martínez", "Juan Pérez"), false);
  assert.equal(nombraA("algo", ""), false);
});

test("la bandeja: solo lo que baja Sueldos A Pagar, sin ligar, ni de Sueldos, ni de antes de Gypi", () => {
  const ops = [
    mov(1, { total_ars: 900000 }),
    mov(2, { total_ars: 1, origen: "pago_sueldo" }),
    mov(3, { total_ars: 1, origen: "liquidacion" }),
    mov(4, { total_ars: 1, sueldo_partes: [{ liq: 7, emp: "e1", importe: 1 }] }),
    mov(5, { total_ars: 1, anulada_at: "x" }),
    mov(6, { total_ars: 1, cuenta_debe: PROD }),
    mov(7, { total_ars: 1, fecha: "2026-10-01" }),
    mov(8, { total_ars: 1, fecha: "2026-11-15" }),
  ];
  assert.deepEqual(movimientosSinLigar(ops, { cuentaAPagar: APAGAR, liquidaciones: LIQS }).map((o) => o.id), [8, 1]);
  assert.deepEqual(movimientosSinLigar(ops, { cuentaAPagar: APAGAR, liquidaciones: [{ ...DIC, estado: "borrador" }] }), [], "sin confirmadas no hay bandeja");
});

test("sugerencia: por el nombre (la liquidación más cercana con saldo) o por el importe justo", () => {
  const falta = faltantes({ liquidaciones: LIQS, conceptos, ops: [{ origen: "pago_sueldo", origen_id: "l6:e1:1", total_ars: 800000 }] });
  assert.deepEqual(falta.map((f) => `${f.liq}:${f.emp}:${f.falta}`), ["7:e1:900000", "7:e2:700000", "7:e3:650000", "6:e2:700000"]);
  const porNombre = sugerencia(mov(1, { entidad: "Juan Perez", total_ars: 900000 }), falta);
  assert.deepEqual([porNombre.liq, porNombre.emp, porNombre.importe, porNombre.por], [7, "e1", 900000, "nombre"]);
  // Ana: el pago del 10/12 va a noviembre (la más cercana antes)
  const ana = sugerencia(mov(2, { descripcion: "sueldo Ana Gómez", fecha: "2026-12-10", total_ars: 700000 }), falta);
  assert.deepEqual([ana.liq, ana.emp], [6, "e2"]);
  const porImporte = sugerencia(mov(3, { entidad: "Pago de sueldos", total_ars: 650000 }), falta);
  assert.deepEqual([porImporte.emp, porImporte.por], ["e3", "importe"]);
  assert.equal(sugerencia(mov(4, { entidad: "Pago de sueldos", total_ars: 700000 }), falta), null, "dos con 700.000: no adivina");
});

test("validarPartes: una transferencia que paga a tres, la suma justa y nadie cobra de más", () => {
  const ctx = { liquidaciones: LIQS, conceptos, ops: [] };
  const op = mov(9, { total_ars: 1500000 });
  const ok = validarPartes(op, [
    { liq: 7, empleado_id: "e1", importe: "500.000" }, { liq: 7, empleado_id: "e2", importe: 500000 }, { liq: 6, empleado_id: "e2", importe: "500000" },
  ], ctx);
  assert.deepEqual(ok.errores, []);
  assert.deepEqual(ok.partes, [{ liq: 7, emp: "e1", importe: 500000 }, { liq: 7, emp: "e2", importe: 500000 }, { liq: 6, emp: "e2", importe: 500000 }]);
  // Ligado, cuenta como pagado en cada liquidación
  const ligada = { ...op, sueldo_partes: ok.partes };
  assert.deepEqual(pagadoPorEmpleado(7, [ligada]), { e1: 500000, e2: 500000 });
  assert.deepEqual(pagadoPorEmpleado(6, [ligada]), { e2: 500000 });
  assert.deepEqual(partesSueldo({ sueldo_partes: [{ liq: "x", emp: "e1", importe: 1 }, { liq: 7, emp: "", importe: 1 }, { liq: 7, emp: "e1", importe: 0 }] }), []);

  const de = (partes, extra = {}) => validarPartes(op, partes, { ...ctx, ...extra }).errores[0];
  assert.match(de([{ liq: 7, empleado_id: "e1", importe: 1000000 }]), /Repartiste \$ 1\.000\.000,00 y el movimiento es de \$ 1\.500\.000,00/);
  assert.match(de([{ liq: 6, empleado_id: "e1", importe: 1500000 }]), /Juan Pérez: le falta cobrar \$ 800\.000,00 en Noviembre 2026/);
  assert.match(de([{ liq: 7, empleado_id: "e1", importe: 1500000 }], { ops: [{ origen: "pago_sueldo", origen_id: "l7:e1:1", total_ars: 100 }] }), /le falta cobrar \$ 899\.900,00/);
  assert.match(de([{ liq: 99, empleado_id: "e1", importe: 1 }]), /liquidación confirmada/);
  assert.match(de([{ liq: 6, empleado_id: "e3", importe: 1 }]), /no está en la liquidación Noviembre 2026/);
  assert.match(de([]), /Elegí a qué empleado/);
});

test("migración 264: columna en el esquema esperado y en un solo bloque", () => {
  const m = MIGRACIONES.find((x) => x.n === 264);
  assert.deepEqual(m.tablas, { fin_operaciones: ["sueldo_partes"] });
  const sql = readFileSync(new URL("../supabase/migrations/264_sueldo_partes.sql", import.meta.url), "utf8");
  assert.match(sql, /do \$mig\$[\s\S]*add column if not exists sueldo_partes jsonb[\s\S]*\$mig\$;/);
});

// ─── Servidor ───

function mockApi({ ops = [], sin264 = false } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ id: "e1", nombre: "Juan Pérez", activo: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_liquidaciones"), respond: () => ({ status: 200, body: LIQS }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        const url = decodeURIComponent(u);
        if (sin264 && url.includes("sueldo_partes")) return { status: 400, body: { code: "42703", message: "column fin_operaciones.sueldo_partes does not exist" } };
        if (o?.method === "PATCH") { escrito.push({ url, body: JSON.parse(o.body) }); return { status: 200, body: [{ id: 1 }] }; }
        const uno = url.match(/[?&]id=eq\.(\d+)/);
        if (uno) return { status: 200, body: ops.filter((x) => String(x.id) === uno[1]) };
        if (url.includes("origen=eq.pago_sueldo")) return { status: 200, body: ops.filter((x) => x.origen === "pago_sueldo") };
        if (url.includes("sueldo_partes=not.is.null")) return { status: 200, body: ops.filter((x) => x.sueldo_partes) };
        if (url.includes(`cuenta_debe=eq.${APAGAR}`)) return { status: 200, body: ops.filter((x) => x.cuenta_debe === APAGAR && !["pago_sueldo", "liquidacion"].includes(x.origen)) };
        return { status: 200, body: [] };
      },
    },
  ]);
  return escrito;
}
const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const auth = async (rol) => ({ Authorization: `Bearer ${await token(rol)}`, "Content-Type": "application/json" });
const pedir = async (rol, body) => api.POST(new Request("http://localhost/api/finanzas/sueldos", { method: "POST", headers: await auth(rol), body: JSON.stringify(body) }));
const leerGet = async () => api.GET(new Request("http://localhost/api/finanzas/sueldos", { headers: await auth("gerencial") }));

test("/api/finanzas/sueldos — GET trae la bandeja con sugerencia y suma lo ligado a lo pagado", async () => {
  const ligada = mov(20, { total_ars: 800000, sueldo_partes: [{ liq: 6, emp: "e1", importe: 800000 }] });
  mockApi({ ops: [mov(21, { entidad: "Juan Perez", total_ars: 900000 }), ligada] });
  const d = await (await leerGet()).json();
  assert.deepEqual(d.sin_ligar.map((o) => [o.id, o.sugerencia?.emp, o.sugerencia?.liq]), [[21, "e1", 7]]);
  assert.equal(d.falta_264, false);
  assert.deepEqual(pagadoPorEmpleado(6, d.pagos), { e1: 800000 });
});

test("/api/finanzas/sueldos — ligar: solo el Dueño, revisa el reparto y guarda las partes", async () => {
  mockApi({ ops: [mov(21, { total_ars: 900000 })] });
  assert.equal((await pedir("administrativo", { accion: "ligar", op_id: 21 })).status, 403);
  let escrito = mockApi({ ops: [mov(21, { total_ars: 900000 })] });
  const mal = await pedir("gerencial", { accion: "ligar", op_id: 21, partes: [{ liq: 6, empleado_id: "e1", importe: 900000 }] });
  assert.equal(mal.status, 400, "en noviembre a Juan le faltan 800.000");
  assert.equal(escrito.length, 0);
  escrito = mockApi({ ops: [mov(21, { total_ars: 900000 })] });
  const r = await pedir("gerencial", { accion: "ligar", op_id: 21, partes: [{ liq: 6, empleado_id: "e1", importe: 800000 }, { liq: 7, empleado_id: "e3", importe: "100.000" }] });
  assert.equal(r.status, 200);
  assert.match(escrito[0].url, /id=eq\.21&empresa_id=eq\.[^&]+&anulada_at=is\.null&sueldo_partes=is\.null/);
  assert.deepEqual(escrito[0].body.sueldo_partes, [{ liq: 6, emp: "e1", importe: 800000 }, { liq: 7, emp: "e3", importe: 100000 }]);
  // Un pago de Sueldos o ya ligado no se liga
  mockApi({ ops: [mov(22, { total_ars: 1, origen: "pago_sueldo" }), mov(23, { total_ars: 1, sueldo_partes: [{ liq: 7, emp: "e1", importe: 1 }] })] });
  assert.equal((await pedir("gerencial", { accion: "ligar", op_id: 22, partes: [] })).status, 400);
  assert.equal((await pedir("gerencial", { accion: "ligar", op_id: 23, partes: [] })).status, 409);
});

test("/api/finanzas/sueldos — desligar, y sin la 264 avisa en vez de romper", async () => {
  const escrito = mockApi();
  assert.equal((await pedir("gerencial", { accion: "desligar", op_id: 23 })).status, 200);
  assert.equal(escrito[0].body.sueldo_partes, null);
  mockApi({ ops: [mov(21, { total_ars: 900000 })], sin264: true });
  const r = await pedir("gerencial", { accion: "ligar", op_id: 21, partes: [] });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /migración 264/);
  const d = await (await leerGet()).json();
  assert.deepEqual([d.sin_ligar.length, d.falta_264], [1, true], "la bandeja se ve igual y avisa");
});

// ─── Pantalla ───

test("Sueldos — 🔗 bandeja: confirma la sugerencia, reparte entre dos y desliga desde el detalle", async () => {
  const ligada = mov(30, { entidad: "Transferencia", total_ars: 800000, cuenta_haber: BANCO, sueldo_partes: [{ liq: 6, emp: "e1", importe: 800000 }] });
  const datos = {
    conceptos, areas, config_guardada: true, cuentas: CUENTAS, cuentas_area: [], cuenta_a_pagar: APAGAR, empleados: [],
    tesoreria: TESORERIA, liquidaciones: LIQS, pagos: [ligada], clientes: [],
    sin_ligar: [
      { ...mov(21, { entidad: "Juan Perez", total_ars: 900000 }), sugerencia: { liq: 7, emp: "e1", nombre: "Juan Pérez", periodo: "Diciembre 2026", importe: 900000, por: "nombre" } },
      { ...mov(22, { entidad: "Pago de sueldos", total_ars: 1000000 }), sugerencia: null },
    ],
  };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (!o.method || o.method === "GET") return new Response(JSON.stringify(datos), { status: 200 });
    enviados.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  render(<FinanzasSueldos />);
  fireEvent.click(await screen.findByRole("button", { name: /Pagos a empleados sin ligar \(2\)/ }));
  const bandeja = screen.getByTestId("sueldos-sin-ligar");
  assert.ok(within(bandeja).getByText("Lo dice el texto."));
  fireEvent.click(within(bandeja).getByRole("button", { name: "✓ Sí, ligar" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual(enviados[0], { accion: "ligar", op_id: 21, partes: [{ liq: 7, empleado_id: "e1", importe: 900000 }] });

  // El de $ 1.000.000 sin sugerencia: Ana (noviembre) y Luis (diciembre)
  const caja = screen.getByTestId("sueldos-sin-ligar");
  fireEvent.click(within(caja).getByRole("button", { name: "Elegir" }));
  fireEvent.change(within(caja).getByLabelText("Empleado 1"), { target: { value: "6:e2" } });
  fireEvent.change(within(caja).getByLabelText("Importe 1"), { target: { value: "700.000" } });
  assert.ok(within(caja).getByText(/Falta repartir \$ 300\.000,00/));
  fireEvent.click(within(caja).getByRole("button", { name: "＋ Otro empleado" }));
  assert.equal(within(caja).getByLabelText("Importe 2").value, "300000");
  fireEvent.change(within(caja).getByLabelText("Empleado 2"), { target: { value: "7:e3" } });
  assert.ok(within(caja).getByText("✓ Repartido completo"));
  fireEvent.click(within(caja).getByRole("button", { name: "Ligar" }));
  await waitFor(() => assert.equal(enviados.length, 2));
  assert.deepEqual(enviados[1].partes, [{ liq: 6, empleado_id: "e2", importe: "700.000" }, { liq: 7, empleado_id: "e3", importe: "300000" }]);

  // En noviembre el pago ligado de Juan se ve y se desliga
  fireEvent.click(screen.getByText("Noviembre 2026"));
  const lista = await screen.findByRole("list", { name: "Pagos ligados" });
  assert.ok(within(lista).getByText(/Juan Pérez · Transferencia · Credicoop/));
  assert.equal(screen.getByRole("button", { name: "🚫 Anular" }).disabled, true, "con pagos ligados no se anula la liquidación");
  fireEvent.click(within(lista).getByRole("button", { name: "Desligar el pago de Juan Pérez" }));
  await waitFor(() => assert.equal(enviados.length, 3));
  assert.deepEqual(enviados[2], { accion: "desligar", op_id: 30 });
});

// tests/finanzas-imputar-tipo.test.jsx — 16/12 (pedido de Tadeo): cambiar el
// tipo de operación (la línea del Flujo de fondos) de registros ya cargados,
// uno o varios juntos, desde Imputar en Movimientos.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { imputacion, porQueNoImputar, CAMPOS_IMPUTAR, COLUMNAS_IMPUTAR } from "../app/lib/finanzasImputar.js";
import { lineaDe } from "../app/lib/finanzasFlujo.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/operaciones/route.js");
const { default: BarraImputar, opcionesImputar } = await import("../app/components/FinanzasImputar.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const CAJA = "01.01.01.001.001.01";
const TIPOS = [
  { codigo: "IMPUESTOS", nombre: "Impuestos", activo: true, cuenta_debe: "05.09", cuenta_haber: CAJA },
  { codigo: "GASTOS DE ADMINISTRACIÓN", nombre: "Gastos de administración", activo: true, cuenta_debe: "05.01", cuenta_haber: CAJA },
  { codigo: "VIEJO", nombre: "Viejo", activo: false },
];
const CTX = { tipos: TIPOS, tesoreria: [{ cuenta: CAJA, nombre: "Caja" }], cuentas: [] };
const op = { id: 7, fecha: "2026-11-10", tipo: "IMPUESTOS", total: 1000, moneda: "ARS", cuenta_debe: "05.01", cuenta_haber: CAJA, origen: "banco", historial: [], updated_at: "2026-11-10T10:00:00+00:00" };

test("el tipo se imputa en cualquiera, menos en las que Gypi reconoce por su tipo", () => {
  assert.equal(CAMPOS_IMPUTAR.tipo, "Tipo de operación");
  assert.equal(COLUMNAS_IMPUTAR.tipo, "Tipo de operación");
  for (const origen of ["banco", "libro", "mi_caja", "tarjeta", "cobro", "orden_pago", "liquidacion", "factura_oc", "cheque", "sos"]) {
    assert.equal(porQueNoImputar({ ...op, origen }, "tipo"), null, origen);
  }
  for (const origen of ["saldo_inicial", "plazo_fijo", "fci", "titulos", "dolares", "compensacion"]) {
    assert.match(porQueNoImputar({ ...op, origen }, "tipo"), /lo pone Gypi/, origen);
  }
  assert.match(porQueNoImputar({ ...op, anulada_at: "2026-11-11" }, "tipo"), /anulada/);
});

test("imputacion del tipo: solo cambia el tipo, con su historial", () => {
  const r = imputacion(op, "tipo", "GASTOS DE ADMINISTRACIÓN", CTX);
  assert.deepEqual(r.campos, { tipo: "GASTOS DE ADMINISTRACIÓN" }, "las cuentas quedan igual");
  assert.deepEqual(r.detalle, [{ campo: "tipo", antes: "IMPUESTOS", despues: "GASTOS DE ADMINISTRACIÓN" }]);
  assert.match(imputacion(op, "tipo", "IMPUESTOS", CTX).error, /Ya estaba así/);
  assert.match(imputacion(op, "tipo", "NO EXISTE", CTX).error, /no existe/);
  assert.match(imputacion(op, "tipo", "VIEJO", CTX).error, /desactivado/);
  assert.match(imputacion(op, "tipo", null, CTX).error, /Elegí el tipo/);
});

test("el tipo nuevo cambia la línea del flujo", () => {
  const antes = lineaDe(op, {});
  const despues = lineaDe({ ...op, ...imputacion(op, "tipo", "GASTOS DE ADMINISTRACIÓN", CTX).campos }, {});
  assert.notEqual(antes, despues);
  assert.equal(despues, "EGR_ADMIN");
});

test("las opciones de la barra: tipos activos por nombre", () => {
  assert.deepEqual(opcionesImputar("tipo", { tipos: TIPOS }), [["GASTOS DE ADMINISTRACIÓN", "Gastos de administración"], ["IMPUESTOS", "Impuestos"]]);
  render(<BarraImputar datos={{ tipos: TIPOS }} ids={[7]} total={1} onTodas={() => {}} onNinguna={() => {}} onHecho={() => {}} />);
  fireEvent.change(screen.getByLabelText("Qué imputar"), { target: { value: "tipo" } });
  assert.ok(screen.getByText(/línea del Flujo de fondos/));
});

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;
const pedir = async (body) => api.POST(new Request("http://localhost/api/finanzas/operaciones", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
}));

test("/api/finanzas/operaciones imputar tipo — varias juntas; plazo fijo se salta", async () => {
  const escrito = [];
  const lista = (body) => ({ status: 200, body });
  const ops = [op, { ...op, id: 8, origen: "libro" }, { ...op, id: 9, origen: "plazo_fijo" }];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => lista([{ plan_activo: "pro", plan_vence: "2099-01-01" }]) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => lista([{ id: EMP, nombre: "Tadeo" }]) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => lista([]) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => lista(TIPOS) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => lista(CTX.tesoreria) },
    { match: (u) => /\/rest\/v1\/(fin_cuentas|fin_clientes|proveedores|proyectos|fin_centros_costo|vehiculos|maquinas)/.test(u), respond: () => lista([]) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "PATCH") {
          const body = JSON.parse(o.body);
          escrito.push({ url: decodeURIComponent(u), body });
          return { status: 200, body: [{ id: 1, ...body }] };
        }
        return lista(ops);
      },
    },
  ]);
  const res = await pedir({ accion: "imputar", ids: [7, 8, 9], campo: "tipo", valor: "GASTOS DE ADMINISTRACIÓN" });
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.imputadas, 2);
  assert.equal(d.saltadas.length, 1);
  assert.equal(d.saltadas[0].id, 9);
  assert.equal(escrito[0].body.tipo, "GASTOS DE ADMINISTRACIÓN");
  assert.equal(escrito[0].body.cuenta_debe, undefined, "no toca las cuentas");
  assert.deepEqual(escrito[0].body.historial[0].cambios, [{ campo: "tipo", antes: "IMPUESTOS", despues: "GASTOS DE ADMINISTRACIÓN" }]);
});

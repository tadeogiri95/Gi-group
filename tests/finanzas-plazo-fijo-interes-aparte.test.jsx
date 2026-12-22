// tests/finanzas-plazo-fijo-interes-aparte.test.jsx — 22/12 (T2, auditoría:
// $497.925 de intereses quedaron dentro de la cuenta del plazo fijo). El
// banco devolvió capital e interés en un renglón de plazos que no estaban en
// la planilla, y nadie separó el interés. Gypi lo reconoce por el número de
// certificado y lo pasa a Intereses Ganados, una sola vez.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { interesesDentroDelPlazo } from "../app/lib/finanzasPlazosFijos.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/plazos-fijos/route.js");
const { registrarInteresesDelBanco, plazosSinInteres } = await import("../app/lib/finanzasPlazosFijosServidor.js");
const { default: FinanzasPlazosFijos } = await import("../app/components/FinanzasPlazosFijos.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PF = "01.01.01.006.001";
const PF_USD = "01.01.01.006.009";
const BANCO = "01.01.01.003.002";
const INTERESES = "04.01.02.002.001";
const TESORERIA = [
  { cuenta: PF, nombre: "PLAZO FIJO BCO CREDICOOP", tipo: "plazo_fijo", moneda: "ARS", activa: true },
  { cuenta: PF_USD, nombre: "PLAZO FIJO USD", tipo: "plazo_fijo", moneda: "USD", activa: true },
  { cuenta: BANCO, nombre: "BANCO CREDICOOP CTA CTE", tipo: "banco", moneda: "ARS", activa: true },
];
const TIPOS = [
  { codigo: "PLAZO FIJO", cuenta_debe: null, cuenta_haber: null, activo: true },
  { codigo: "RENDIMIENTOS FINANCIEROS", cuenta_debe: BANCO, cuenta_haber: INTERESES, activo: true },
];
const CUENTAS = [{ codigo: INTERESES, nombre: "Intereses Ganados", activa: true }];

const constitucion = (id, cert, total, extra = {}) => ({ id, fecha: "2026-10-20", tipo: "PLAZO FIJO", total, cuenta_debe: PF, cuenta_haber: BANCO, descripcion: `Constitucion de Plazo Fijo (Exento) Operacion: ${cert} - Circular: 037`, origen: "banco", ...extra });
const vencimiento = (id, cert, total, extra = {}) => ({ id, fecha: "2026-11-19", tipo: "PLAZO FIJO", total, cuenta_debe: BANCO, cuenta_haber: PF, descripcion: `Vencimiento Plazo Fijo (Exento) Operacion: ${cert} - Circular: 037`, origen: "banco", ...extra });

// Como en producción: dos vencimientos de noviembre con capital e interés todo contra el plazo fijo
const VIEJOS = [
  constitucion(1, "17421521", 10000000, { origen: "libro" }),
  vencimiento(2, "17421521", 10250000),
  constitucion(3, "17421516", 5000000),
  vencimiento(4, "17421516", 5125000.4, { origen: "libro" }),
];

test("interesesDentroDelPlazo — capital e interés del banco todo en el plazo fijo: el interés es lo que volvió de más", () => {
  const d = interesesDentroDelPlazo(VIEJOS, [PF]);
  assert.deepEqual(d.map((x) => [x.certificado, x.capital, x.devuelto, x.interes, x.cuenta_pf, x.banco]), [
    ["17421516", 5000000, 5125000.4, 125000.4, PF, BANCO],
    ["17421521", 10000000, 10250000, 250000, PF, BANCO],
  ]);
});

test("interesesDentroDelPlazo — no toca lo que no es seguro", () => {
  const c = constitucion(10, "17000001", 1000000);
  const r = vencimiento(11, "17000001", 1030000);
  assert.equal(interesesDentroDelPlazo([c, r], [PF]).length, 1, "el caso base sí");
  // Está en la planilla: lo maneja el registro de plazos fijos
  assert.equal(interesesDentroDelPlazo([c, r], [PF], { guardados: [{ certificado: "17000001" }] }).length, 0);
  // Ya tiene el interés registrado (el del registro, el del banco o uno contra Intereses Ganados)
  const ij = { id: 12, fecha: "2026-11-19", tipo: "RENDIMIENTOS FINANCIEROS", total: 30000, cuenta_debe: PF, cuenta_haber: INTERESES, origen: "plazo_fijo", origen_id: "pf17000001:ij", descripcion: "Intereses" };
  assert.equal(interesesDentroDelPlazo([c, r, ij], [PF]).length, 0);
  const delBanco = { id: 13, fecha: "2026-11-19", tipo: "OTROS INGRESOS", total: 30000, cuenta_debe: BANCO, cuenta_haber: INTERESES, origen: "banco", descripcion: "Intereses Plazo Fijo Operacion: 17000001" };
  assert.equal(interesesDentroDelPlazo([c, r, delBanco], [PF], { cuentasInteres: [INTERESES] }).length, 0);
  // Los dos renglones del libro: el libro a veces cruza los números de certificado
  assert.equal(interesesDentroDelPlazo([{ ...c, origen: "libro" }, { ...r, origen: "libro" }], [PF]).length, 0);
  // Volvió lo mismo, menos, o un "interés" de más del 25 %: no es interés
  assert.equal(interesesDentroDelPlazo([c, { ...r, total: 1000000 }], [PF]).length, 0);
  assert.equal(interesesDentroDelPlazo([c, { ...r, total: 900000 }], [PF]).length, 0);
  assert.equal(interesesDentroDelPlazo([c, { ...r, total: 1300000 }], [PF]).length, 0);
  // Dos vencimientos con el mismo número, anulado, sin número o en otra cuenta
  assert.equal(interesesDentroDelPlazo([c, r, { ...r, id: 14 }], [PF]).length, 0);
  assert.equal(interesesDentroDelPlazo([c, { ...r, anulada_at: "2026-12-01" }], [PF]).length, 0);
  assert.equal(interesesDentroDelPlazo([{ ...c, descripcion: "PF" }, { ...r, descripcion: "PF" }], [PF]).length, 0);
  assert.equal(interesesDentroDelPlazo([c, r], [PF_USD]).length, 0);
});

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}
const pedir = async (rol, metodo, body) => api[metodo](new Request("http://localhost/api/finanzas/plazos-fijos", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi(inicial = VIEJOS) {
  const insertado = [];
  const ops = inicial.map((o) => ({ ...o }));
  const tabla = { fin_tesoreria: TESORERIA, fin_tipos_operacion: TIPOS, fin_cuentas: CUENTAS, empleados: [{ nombre: "Tadeo" }] };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") {
          const filas = JSON.parse(o.body);
          filas.forEach((f, i) => { insertado.push(f); ops.push({ ...f, id: 500 + ops.length + i }); });
          return { status: 201, body: filas };
        }
        if (u.includes("hecho=")) return { status: 200, body: ops.filter((x) => x.hecho) };
        return { status: 200, body: ops };
      },
    },
    { match: (u) => /\/rest\/v1\/(fin_|empleados)/.test(u), respond: (u) => ({ status: 200, body: tabla[u.split("/rest/v1/")[1].split("?")[0]] || [] }) },
  ]);
  return { insertado, ops };
}

const sesion = { empresa_id: E, empleado_id: EMP, rol: "gerencial" };

test("al subir el extracto — el interés que quedó dentro del plazo fijo pasa solo a Intereses Ganados, una sola vez", async () => {
  const { insertado } = mockApi();
  const antes = await plazosSinInteres(sesion);
  assert.deepEqual([antes.cantidad, antes.importe], [2, 375000.4], "el aviso de intereses sin registrar los cuenta");
  const r = await registrarInteresesDelBanco(sesion, { quien: "Tadeo" });
  assert.deepEqual([r.cargadas, r.interes], [2, 375000.4]);
  assert.deepEqual(insertado.map((o) => [o.hecho, o.cuenta_debe, o.cuenta_haber, o.total, o.fecha]), [
    ["pf17421516:ij", PF, INTERESES, 125000.4, "2026-11-19"],
    ["pf17421521:ij", PF, INTERESES, 250000, "2026-11-19"],
  ], "Debe el plazo fijo / Haber Intereses Ganados: el banco no cambia");
  const otra = await registrarInteresesDelBanco(sesion, { quien: "Tadeo" });
  assert.equal(otra.cargadas, 0, "la segunda vez no repite");
  assert.equal((await plazosSinInteres(sesion)).cantidad, 0);
});

test("/api/finanzas/plazos-fijos — GET muestra los intereses dentro del plazo; separar_intereses los registra (solo el Dueño)", async () => {
  const { insertado } = mockApi();
  const ver = await (await pedir("gerencial", "GET")).json();
  assert.deepEqual(ver.dentro.map((x) => [x.certificado, x.interes]), [["17421516", 125000.4], ["17421521", 250000]]);
  assert.equal((await pedir("operario", "POST", { accion: "separar_intereses" })).status, 403);
  const r = await (await pedir("gerencial", "POST", { accion: "separar_intereses" })).json();
  assert.deepEqual([r.ok, r.intereses, r.interes], [true, 2, 375000.4]);
  assert.equal(insertado.length, 2);
  assert.equal((await (await pedir("gerencial", "GET")).json()).dentro.length, 0, "ya no queda nada dentro");
  const otra = await (await pedir("gerencial", "POST", { accion: "separar_intereses" })).json();
  assert.deepEqual([otra.ok, otra.intereses], [true, 0]);
});

test("Plazos fijos — el cartel de intereses dentro del plazo fijo y el botón que los pasa a Intereses Ganados", async () => {
  const enviado = [];
  let dentro = [
    { certificado: "17421516", capital: 5000000, devuelto: 5125000.4, interes: 125000.4, fecha: "2026-11-19", cuenta_pf: PF, banco: BANCO },
    { certificado: "17421521", capital: 10000000, devuelto: 10250000, interes: 250000, fecha: "2026-11-19", cuenta_pf: PF, banco: BANCO },
  ];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") {
      enviado.push(JSON.parse(o.body));
      dentro = [];
      return new Response(JSON.stringify({ ok: true, intereses: 2, interes: 375000.4 }), { status: 200 });
    }
    return new Response(JSON.stringify({
      hoy: "2026-12-22", plazos: [], pendientes: [], repetidos: [], dentro,
      bancos: TESORERIA.filter((t) => t.tipo === "banco"), cuentas_pf: TESORERIA.filter((t) => t.tipo === "plazo_fijo"),
      por_defecto: { banco: "", cuenta_pf: "" },
    }), { status: 200 });
  };
  render(<FinanzasPlazosFijos />);
  const cartel = await screen.findByRole("button", { name: /2 intereses quedaron dentro de la cuenta del plazo fijo/ });
  fireEvent.click(cartel);
  const lista = await screen.findByRole("list", { name: "Intereses para separar" });
  assert.match(lista.textContent, /17421516/);
  assert.match(lista.textContent, /17421521/);
  fireEvent.click(screen.getByRole("button", { name: /Pasar .* a Intereses Ganados/ }));
  await waitFor(() => assert.deepEqual(enviado, [{ accion: "separar_intereses" }]));
  await waitFor(() => assert.equal(screen.queryByRole("button", { name: /quedaron dentro de la cuenta/ }), null));
});

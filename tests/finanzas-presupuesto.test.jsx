// tests/finanzas-presupuesto.test.jsx — 📊 Presupuesto del Estado de
// Resultados (13/12, migración 242): leer la hoja BUDGET_EERR del libro
// "Budget Gi 2027", guardarla por mes y ver lo cargado.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { armarXlsx } from "../app/lib/xlsxSimple.js";
import { leerPresupuesto, mesDeEncabezado, numeroDeCelda, divisionDeConcepto, sumaAlResultado, renglonesParaGuardar, resumenPorAnio } from "../app/lib/finanzasPresupuesto.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/presupuesto/route.js");
const { default: FinanzasPresupuesto } = await import("../app/components/FinanzasPresupuesto.jsx");

const E = "12121212-1212-1212-1212-121212121212";
const EMP = "34343434-3434-3434-3434-343434343434";

// Como la hoja BUDGET_EERR del libro (dos meses, 46388 = ene-27 en Excel)
const GRILLA = [
  ["ESTADO DE RESULTADOS PRESUPUESTADO · ENE–DIC 2027"],
  ["Base devengada, ARS nominales."],
  [],
  ["CÓDIGO", "CONCEPTO", "BASE DIC-26", "46388", "46419", "TOTAL 2027", "% S/ INGRESOS"],
  ["", "I. INGRESOS"],
  ["ING_ENT", "    Entregas Madera", "", "1000", "1100", "2100", "0.8"],
  ["ING_ENT", "    Entregas Aluminio", "", "200", "-", "200", "0.1"],
  ["ING_ENT_BRU", "Entregas brutas", "", "1200", "1100", "2300", "1"],
  ["ING_NC", "    (−) Descuentos y notas de crédito", "", "50", "0", "50", ""],
  ["ING_ENT_NET", "ENTREGAS NETAS", "", "1150", "1100", "2250", ""],
  ["ING_ALQ", "    Alquileres cobrados", "", "10", "10", "20", ""],
  ["CMV_MAT", "    Costo de materiales", "", "460", "440", "900", ""],
  ["CMV", "COSTO DE VENTAS (CMV)", "", "460", "440", "900", ""],
  ["KPI_MB", "    % Margen bruto", "", "0.6", "0.6", "0.6", ""],
  ["GO_ADM", "    Gastos en administración", "", "100", "100", "200", ""],
  ["EBIT", "V. EBIT", "", "600", "570", "1170", ""],
  ["IMP_GAN", "    Impuesto a las ganancias (provisión)", "", "180", "171", "351", ""],
  ["KPI_MN", "VIII. RESULTADO NETO DEL EJERCICIO", "", "420", "399", "819", ""],
  ["", "    % Margen neto", "", "0.36", "0.36", "", ""],
  ["", "MEMO · EN DÓLARES (al TC del mes de SUPUESTOS)"],
  ["", "    Ingresos totales (USD)", "", "1", "1", "2", ""],
];

test("mesDeEncabezado — número de serie de Excel, AAAA-MM y ene-27", () => {
  assert.equal(mesDeEncabezado("46388"), "2027-01");
  assert.equal(mesDeEncabezado(46419), "2027-02");
  assert.equal(mesDeEncabezado("2027-03-01 00:00:00"), "2027-03");
  assert.equal(mesDeEncabezado("sept-27"), "2027-09");
  assert.equal(mesDeEncabezado("dic-2027"), "2027-12");
  assert.equal(mesDeEncabezado("TOTAL 2027"), null);
  assert.equal(mesDeEncabezado("12"), null);
});

test("numeroDeCelda, división y signo", () => {
  assert.equal(numeroDeCelda("268770000"), 268770000);
  assert.equal(numeroDeCelda("-"), 0);
  assert.equal(numeroDeCelda(""), 0);
  assert.equal(numeroDeCelda("$ 1.234,56"), 1234.56);
  assert.equal(numeroDeCelda("abc"), null);
  assert.equal(divisionDeConcepto("ING_ENT", "Entregas Grandes obras"), "Grandes obras");
  assert.equal(divisionDeConcepto("CMV_MAT", "Entregas Madera"), "");
  assert.equal(sumaAlResultado("ING_ALQ"), true);
  assert.equal(sumaAlResultado("ING_NC"), false);
  assert.equal(sumaAlResultado("CMV_MAT"), false);
});

test("leerPresupuesto — solo los renglones de detalle y cuadra con el resultado neto del libro", () => {
  const r = leerPresupuesto(GRILLA);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.meses, ["2027-01", "2027-02"]);
  assert.deepEqual(r.filas.map((f) => f.codigo), ["ING_ENT", "ING_ENT", "ING_NC", "ING_ALQ", "CMV_MAT", "GO_ADM", "IMP_GAN"]);
  assert.deepEqual(r.filas.map((f) => f.division), ["Madera", "Aluminio", "", "", "", "", ""]);
  assert.equal(r.filas[0].concepto, "Entregas Madera");
  assert.deepEqual(r.filas[1].valores, [200, 0]);
  assert.deepEqual(r.resumen[0], { mes: "2027-01", entregas: 1150, resultado: 420, resultado_libro: 420 });
  assert.deepEqual(r.avisos, []);
});

test("leerPresupuesto — avisa si no cuadra y si hay códigos raros", () => {
  const g = GRILLA.map((f) => [...f]);
  g[14] = ["GO_ADM", "    Gastos en administración", "", "90", "100"];
  g.splice(15, 0, ["XYZ", "Otra cosa", "", "5", "5"]);
  const r = leerPresupuesto(g);
  assert.equal(r.filas.length, 7);
  assert.match(r.avisos.join(" "), /XYZ/);
  assert.match(r.avisos.join(" "), /no da el resultado neto del libro \(2027-01\)/);
});

test("leerPresupuesto — errores claros", () => {
  assert.match(leerPresupuesto([]).error, /vacía/);
  assert.match(leerPresupuesto([["Hola"]]).error, /CÓDIGO/);
  assert.match(leerPresupuesto([["CODIGO", "CONCEPTO", "Total"]]).error, /meses/);
  assert.match(leerPresupuesto([["CODIGO", "CONCEPTO", "ene-27"], ["", "Nada"]]).error, /renglones/);
});

test("renglonesParaGuardar y resumenPorAnio", () => {
  const r = leerPresupuesto(GRILLA);
  const filas = renglonesParaGuardar(r, { empresaId: E, archivo: "Budget.xlsx", nombre: "Tadeo" });
  assert.equal(filas.length, 14);
  assert.deepEqual(filas[0], { empresa_id: E, mes: "2027-01", codigo: "ING_ENT", concepto: "Entregas Madera", division: "Madera", orden: 0, monto: 1000, archivo: "Budget.xlsx", importado_nombre: "Tadeo" });
  const anios = resumenPorAnio(filas.map((f) => ({ ...f, created_at: "2026-12-13T20:00:00Z" })));
  assert.deepEqual(anios, [{ anio: "2027", meses: ["2027-01", "2027-02"], entregas: 2250, resultado: 819, archivo: "Budget.xlsx", importado: "2026-12-13T20:00:00Z", importado_nombre: "Tadeo" }]);
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const libro = () => armarXlsx([{ nombre: "PORTADA", filas: [["Budget"]] }, { nombre: "BUDGET_EERR", filas: GRILLA.map((f) => f.map((c) => (/^-?\d+(\.\d+)?$/.test(c) ? Number(c) : c))) }]);

function mockApi({ falta242 = false } = {}) {
  const borrados = [];
  const guardados = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_presupuesto"),
      respond: (u, o) => {
        if (falta242) return { status: 404, body: { code: "42P01", message: 'relation "public.fin_presupuesto" does not exist' } };
        if (o?.method === "DELETE") { borrados.push(decodeURIComponent(u)); return { status: 204 }; }
        if (o?.method === "POST") { guardados.push(...JSON.parse(o.body)); return { status: 201, body: [] }; }
        return { status: 200, body: [{ mes: "2027-01", codigo: "ING_ENT", monto: 1000, created_at: "2026-12-13T20:00:00Z" }] };
      },
    },
  ]);
  return { borrados, guardados };
}

const subir = async (rol, { guardar = false, bytes = libro(), nombre = "Budget Gi 2027.xlsx" } = {}) => {
  const form = new FormData();
  form.append("file", new File([bytes], nombre));
  if (guardar) form.append("guardar", "1");
  return api.POST(new Request("http://localhost/api/finanzas/presupuesto", { method: "POST", headers: { Authorization: `Bearer ${await token(rol)}` }, body: form }));
};

test("/api/finanzas/presupuesto — solo el Dueño; ver sin guardar y guardar reemplazando los meses", async () => {
  mockApi();
  assert.equal((await subir("administrativo")).status, 403);
  const { borrados, guardados } = mockApi();
  const ver = await subir("gerencial");
  assert.equal(ver.status, 200);
  const v = await ver.json();
  assert.deepEqual(v.meses, ["2027-01", "2027-02"]);
  assert.equal(v.archivo, "Budget Gi 2027.xlsx");
  assert.equal(guardados.length, 0);
  const ok = await subir("gerencial", { guardar: true });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).renglones, 14);
  assert.match(borrados[0], /mes=in\.\(2027-01,2027-02\)/);
  assert.equal(guardados.length, 14);
  assert.equal(guardados[0].importado_nombre, "Tadeo");
});

test("/api/finanzas/presupuesto — archivo que no sirve y falta la migración", async () => {
  mockApi();
  const csv = await subir("gerencial", { bytes: new TextEncoder().encode("a,b\n1,2") });
  assert.equal(csv.status, 400);
  assert.match((await csv.json()).error, /Excel/);
  const sinHoja = await subir("gerencial", { bytes: armarXlsx([{ nombre: "Otra", filas: [["x"]] }]) });
  assert.equal(sinHoja.status, 400);
  assert.match((await sinHoja.json()).error, /BUDGET_EERR/);
  mockApi({ falta242: true });
  const sin = await subir("gerencial", { guardar: true });
  assert.equal(sin.status, 409);
  assert.match((await sin.json()).error, /242/);
});

test("/api/finanzas/presupuesto — GET resumen y DELETE por año", async () => {
  const { borrados } = mockApi();
  const get = await api.GET(new Request("http://localhost/api/finanzas/presupuesto", { headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(get.status, 200);
  assert.equal((await get.json()).anios[0].anio, "2027");
  const del = await api.DELETE(new Request("http://localhost/api/finanzas/presupuesto?anio=2027", { method: "DELETE", headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(del.status, 200);
  assert.match(borrados[0], /mes=gte\.2027-01&mes=lte\.2027-12/);
  const mal = await api.DELETE(new Request("http://localhost/api/finanzas/presupuesto?anio=x", { method: "DELETE", headers: { Authorization: `Bearer ${await token("gerencial")}` } }));
  assert.equal(mal.status, 400);
});

// ─── Pantalla ───

test("FinanzasPresupuesto — muestra lo cargado, lee el libro y guarda", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    pedidos.push(opts.method || "GET");
    if ((opts.method || "GET") === "GET") return new Response(JSON.stringify({ anios: [{ anio: "2027", meses: ["2027-01"], entregas: 338130000, resultado: 51690325, importado: "2026-12-13T20:00:00Z", importado_nombre: "Tadeo" }] }), { status: 200 });
    const guardar = opts.body.get("guardar") === "1";
    return new Response(JSON.stringify({ ok: true, guardado: guardar, archivo: "Budget.xlsx", meses: ["2027-01"], filas: [{ codigo: "ING_ENT" }], resumen: [{ mes: "2027-01", entregas: 338130000, resultado: 51690325, resultado_libro: 51690325 }], avisos: [] }), { status: 200 });
  };
  render(<FinanzasPresupuesto onCerrar={() => {}} />);
  await screen.findByText(/Presupuesto 2027 · 1 mes/);
  fireEvent.change(screen.getByLabelText("Libro del presupuesto"), { target: { files: [new File(["x"], "Budget.xlsx")] } });
  await screen.findByText(/Cuadra con el resultado neto del libro/);
  assert.ok(screen.getByText(/se reemplaza por lo del libro/));
  fireEvent.click(screen.getByRole("button", { name: "Guardar presupuesto" }));
  await waitFor(() => assert.equal(pedidos.filter((p) => p === "POST").length, 2));
});

// tests/finanzas-presupuesto.test.jsx — 📊 Presupuesto del Estado de
// Resultados (13/12, migración 242): leer la hoja BUDGET_EERR del libro
// "Budget Gi 2027", guardarla por mes y ver lo cargado.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { armarXlsx } from "../app/lib/xlsxSimple.js";
import { leerPresupuesto, mesDeEncabezado, numeroDeCelda, divisionDeConcepto, sumaAlResultado, renglonesParaGuardar, resumenPorAnio, linkLibro, leerDesglose } from "../app/lib/finanzasPresupuesto.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/presupuesto/route.js");
const { default: FinanzasPresupuesto, actualizarPresupuesto } = await import("../app/components/FinanzasPresupuesto.jsx");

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
  assert.equal(mesDeEncabezado("ene. 2027"), "2027-01");
  assert.equal(mesDeEncabezado("septiembre 2027"), "2027-09");
  assert.equal(mesDeEncabezado("1/3/2027"), "2027-03");
  assert.equal(mesDeEncabezado("3/1/2027"), "2027-03");
  assert.equal(mesDeEncabezado("TOTAL 2027"), null);
  assert.equal(mesDeEncabezado("BASE DIC-26"), null);
  assert.equal(mesDeEncabezado("12"), null);
});

test("numeroDeCelda, división y signo", () => {
  assert.equal(numeroDeCelda("268770000"), 268770000);
  assert.equal(numeroDeCelda("-"), 0);
  assert.equal(numeroDeCelda(""), 0);
  assert.equal(numeroDeCelda("$ 1.234,56"), 1234.56);
  assert.equal(numeroDeCelda("abc"), null);
  // Del link publicado: como se ve en la planilla
  assert.equal(numeroDeCelda("268.770.000", { texto: true }), 268770000);
  assert.equal(numeroDeCelda("$ 1.181.596,25", { texto: true }), 1181596.25);
  assert.equal(numeroDeCelda("1,181,596.25", { texto: true }), 1181596.25);
  assert.equal(numeroDeCelda("54.063", { texto: true }), 54063);
  assert.equal(numeroDeCelda("(1.234)", { texto: true }), -1234);
  assert.equal(numeroDeCelda("$ -", { texto: true }), 0);
  assert.equal(numeroDeCelda("54063.447"), 54063.447);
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

test("leerPresupuesto — la hoja publicada como CSV (números como se ven)", () => {
  const g = [
    ["CÓDIGO", "CONCEPTO", "BASE DIC-26", "ene-27", "feb-27", "TOTAL 2027"],
    ["ING_ENT", "Entregas Madera", "", "268.770.000", "274.145.400", "542.915.400"],
    ["CMV_MAT", "Costo de materiales", "", "107.508.000", "109.658.160", ""],
    ["IMP_INM", "Impuesto inmobiliario", "53.003", "54.063,45", "55.144,72", ""],
    ["KPI_MN", "RESULTADO NETO", "", "161.207.936,55", "164.432.095,28", ""],
  ];
  const r = leerPresupuesto(g, { texto: true });
  assert.deepEqual(r.meses, ["2027-01", "2027-02"]);
  assert.deepEqual(r.filas[2].valores, [54063.45, 55144.72]);
  assert.deepEqual(r.avisos, []);
});

test("linkLibro — solo Google Sheets, y lo pasa al libro entero en Excel", () => {
  assert.equal(linkLibro("https://docs.google.com/spreadsheets/d/e/2PACX-abc_1/pubhtml"), "https://docs.google.com/spreadsheets/d/e/2PACX-abc_1/pub?output=xlsx");
  assert.equal(linkLibro("https://docs.google.com/spreadsheets/d/e/2PACX-abc_1/pub?gid=5&single=true&output=csv"), "https://docs.google.com/spreadsheets/d/e/2PACX-abc_1/pub?output=xlsx");
  assert.equal(linkLibro("https://docs.google.com/spreadsheets/d/1x8YY1nNY0NhguBpQIyRPcpW4zUOQA7OH07MONSsxm2E/edit?gid=2113445586#gid=2113445586"), "https://docs.google.com/spreadsheets/d/1x8YY1nNY0NhguBpQIyRPcpW4zUOQA7OH07MONSsxm2E/export?format=xlsx");
  assert.equal(linkLibro("http://docs.google.com/spreadsheets/d/e/x/pub"), null);
  assert.equal(linkLibro("https://evil.com/spreadsheets/d/e/x/pub"), null);
  assert.equal(linkLibro("no es un link"), null);
});

// Como BUDGET_GASTOS_OP y BUDGET_CMV: detalle con sangría, subtotal sin sangría
const GASTOS = [
  ["CÓDIGO", "CONCEPTO", "BASE DIC-26", "46388", "46419"],
  ["", "GASTOS EN ADMINISTRACIÓN"],
  ["GO_ADM_SUE", "  Sueldos administrativos", "", "70", "70"],
  ["GO_ADM_INF", "  Informática", "", "30", "30"],
  ["GO_ADM", "SUBTOTAL GASTOS EN ADMINISTRACIÓN", "", "100", "100"],
  ["", "GASTOS EN REMUNERACIONES ADICIONALES"],
  ["GO_REM_OS", "  Obra social", "", "5", "5"],
  ["GO_BON", "Bonificaciones al personal", "", "1", "1"],
  ["GO_REM", "SUBTOTAL REMUNERACIONES", "", "6", "6"],
];
const CMV = [
  ["CÓDIGO", "CONCEPTO", "BASE DIC-26", "46388", "46419"],
  ["", "① MATERIALES Y TERCEROS"],
  ["", "  Materiales Madera", "", "400", "380"],
  ["", "  Materiales Aluminio", "", "60", "60"],
  ["CMV_MAT", "Costo de materiales", "", "460", "440"],
  ["CMV_TER", "Trabajos de terceros", "", "0", "0"],
];

test("leerDesglose y leerPresupuesto con desglose — cada rubro con su detalle, y avisa lo que suma dos veces", () => {
  const gastos = leerDesglose(GASTOS);
  assert.deepEqual([...gastos.keys()], ["GO_ADM", "GO_REM"]);
  assert.deepEqual(gastos.get("GO_REM").map((d) => d.codigo), ["GO_REM_OS", "GO_BON"]);
  const cmv = leerDesglose(CMV);
  assert.deepEqual([...cmv.keys()], ["CMV_MAT"]);
  assert.deepEqual(cmv.get("CMV_MAT").map((d) => d.division), ["Madera", "Aluminio"]);
  const g = [...GRILLA.slice(0, 16), ["GO_BON", "    Gastos en bonificaciones al personal", "", "0", "0"], ...GRILLA.slice(16)];
  const r = leerPresupuesto(g, { desglose: [cmv, gastos] });
  assert.deepEqual(r.filas.map((f) => f.concepto), ["Entregas Madera", "Entregas Aluminio", "(−) Descuentos y notas de crédito", "Alquileres cobrados", "Materiales Madera", "Materiales Aluminio", "Sueldos administrativos", "Informática", "Gastos en bonificaciones al personal", "Impuesto a las ganancias (provisión)"]);
  assert.deepEqual(r.filas.map((f) => f.orden), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(r.filas[4].valores, [400, 380]);
  assert.equal(r.resumen[0].resultado, 420);
  assert.deepEqual(r.avisos, []);
  // Si el detalle no suma lo mismo que el rubro, queda el total
  const mal = leerDesglose(GASTOS.map((f) => (f[0] === "GO_ADM_INF" ? ["GO_ADM_INF", "  Informática", "", "20", "30"] : f)));
  const r2 = leerPresupuesto(GRILLA, { desglose: [mal] });
  assert.ok(r2.filas.some((f) => f.codigo === "GO_ADM"));
  assert.match(r2.avisos.join(" "), /no suma lo mismo/);
  // GO_BON dentro de Remuneraciones y suelto en BUDGET_EERR
  const g3 = [...GRILLA.slice(0, 16), ["GO_REM", "Gastos en remuneraciones adicionales", "", "6", "6"], ["GO_BON", "Gastos en bonificaciones al personal", "", "1", "1"], ...GRILLA.slice(16)];
  const r3 = leerPresupuesto(g3, { desglose: [gastos] });
  assert.match(r3.avisos.join(" "), /suma dos veces/);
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

function mockApi({ falta242 = false, config = null, csv = null, csvStatus = 200 } = {}) {
  const borrados = [];
  const guardados = [];
  const configs = [];
  const bajadas = [];
  const base = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { configs.push({ metodo: o.method, ...JSON.parse(o.body) }); return { status: 201, body: [] }; }
        return { status: 200, body: config ? [{ clave: "finanzas_presupuesto_link", valor: config }] : [] };
      },
    },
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
  // El libro publicado: bytes del .xlsx (o una página, para probar el error)
  global.fetch = async (u, o) => {
    if (String(u).startsWith("https://docs.google.com/")) { bajadas.push(String(u)); return new Response(csv ?? libro(), { status: csvStatus }); }
    return base(u, o);
  };
  return { borrados, guardados, configs, bajadas };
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

const postJson = async (body) => api.POST(new Request("http://localhost/api/finanzas/presupuesto", { method: "POST", headers: { Authorization: `Bearer ${await token("gerencial")}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
const LINK = "https://docs.google.com/spreadsheets/d/e/2PACX-abc/pubhtml";

test("/api/finanzas/presupuesto — guardar el link publicado lo lee y lo importa", async () => {
  const { guardados, configs, bajadas, borrados } = mockApi();
  const r = await postJson({ accion: "link", link: LINK });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.renglones, 14);
  assert.match(bajadas[0], /\/d\/e\/2PACX-abc\/pub\?output=xlsx$/);
  assert.match(borrados[0], /mes=in\.\(2027-01,2027-02\)/);
  assert.equal(guardados.length, 14);
  assert.equal(guardados[0].archivo, "Link publicado");
  assert.equal(configs[0].metodo, "POST");
  assert.equal(configs[0].valor.link, LINK);
  assert.ok(configs[0].valor.actualizado);
  assert.equal((await postJson({ accion: "link", link: "https://evil.com/x" })).status, 400);
});

test("/api/finanzas/presupuesto — actualizar relee el link y guarda el error si falla", async () => {
  const sin = mockApi();
  assert.deepEqual(await (await postJson({ accion: "actualizar" })).json(), { ok: true, sin_link: true });
  assert.equal(sin.bajadas.length, 0);
  const valor = { link: LINK };
  const { guardados, configs } = mockApi({ config: valor });
  const ok = await postJson({ accion: "actualizar" });
  assert.equal(ok.status, 200);
  assert.equal(guardados.length, 14);
  assert.equal(configs[0].metodo, "PATCH");
  assert.ok(configs[0].valor.actualizado && !configs[0].valor.error);
  const mal = mockApi({ config: valor, csv: "<!DOCTYPE html><html>Iniciar sesión</html>" });
  const r = await postJson({ accion: "actualizar" });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Documento completo/);
  assert.equal(mal.guardados.length, 0);
  assert.match(mal.configs[0].valor.error, /Documento completo/);
});

test("actualizarPresupuesto — como mucho cada 5 minutos", async () => {
  let pedidos = 0;
  global.fetch = async () => { pedidos++; return new Response(JSON.stringify({ ok: true, sin_link: true }), { status: 200 }); };
  const datos = new Map();
  const almacen = { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v) };
  assert.deepEqual(await actualizarPresupuesto({ ahora: 1_000_000, almacen }), { ok: true, sin_link: true });
  assert.equal(await actualizarPresupuesto({ ahora: 1_100_000, almacen }), null);
  await actualizarPresupuesto({ ahora: 1_400_000, almacen });
  assert.equal(pedidos, 2);
});

// ─── Pantalla ───

test("FinanzasPresupuesto — muestra lo cargado, lee el libro y guarda", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    pedidos.push(opts.method || "GET");
    if ((opts.method || "GET") === "GET") return new Response(JSON.stringify({ anios: [{ anio: "2027", meses: ["2027-01"], entregas: 338130000, resultado: 51690325, importado: "2026-12-13T20:00:00Z", importado_nombre: "Tadeo" }], link: "https://docs.google.com/x", link_actualizado: "2026-12-13T20:00:00Z" }), { status: 200 });
    const guardar = opts.body.get("guardar") === "1";
    return new Response(JSON.stringify({ ok: true, guardado: guardar, archivo: "Budget.xlsx", meses: ["2027-01"], filas: [{ codigo: "ING_ENT" }], resumen: [{ mes: "2027-01", entregas: 338130000, resultado: 51690325, resultado_libro: 51690325 }], avisos: [] }), { status: 200 });
  };
  render(<FinanzasPresupuesto onCerrar={() => {}} />);
  await screen.findByText(/Presupuesto 2027 · 1 mes/);
  assert.ok(screen.getByText(/Leído el/));
  assert.equal(screen.getByLabelText("Link publicado de la hoja").value, "https://docs.google.com/x");
  fireEvent.change(screen.getByLabelText("Libro del presupuesto"), { target: { files: [new File(["x"], "Budget.xlsx")] } });
  await screen.findByText(/Cuadra con el resultado neto del libro/);
  assert.ok(screen.getByText(/se reemplaza por lo del libro/));
  fireEvent.click(screen.getByRole("button", { name: "Guardar presupuesto" }));
  await waitFor(() => assert.equal(pedidos.filter((p) => p === "POST").length, 2));
});

// ─── Parte 2: Real vs Presupuesto ───

const { presupuestoEnEstado, desvioPct, divisionComparable } = await import("../app/lib/finanzasPresupuesto.js");

const ESTADO = {
  meses: ["2027-01", "2027-02"],
  filas: [
    { tipo: "seccion", id: "ING", nombre: "Ingresos por entregas", valores: [1000, 1100], total: 2100 },
    { tipo: "grupo", id: "ING_ING_ENT", seccion: "ING", nombre: "Entregas", valores: [1000, 1100], total: 2100 },
    { tipo: "linea", id: "a", seccion: "ING", origen: "ING", grupo: "ENT", linea: "ING_ENT_PLAN", division: "MUEBLES", nombre: "Entregas a precio del Plan · MUEBLES", valores: [800, 900], total: 1700 },
    { tipo: "linea", id: "b", seccion: "ING", origen: "ING", grupo: "ENT", linea: "ING_ENT_PLAN", division: "HERRERÍA", nombre: "Entregas a precio del Plan · HERRERÍA", valores: [200, 200], total: 400 },
    { tipo: "seccion", id: "CMV", nombre: "Costo de ventas", valores: [400, 450], total: 850 },
    { tipo: "grupo", id: "CMV_CMV_MAT", seccion: "CMV", nombre: "Materiales", valores: [400, 450], total: 850 },
    { tipo: "linea", id: "c", seccion: "CMV", origen: "CMV", grupo: "MAT", linea: "CMV_MAT", division: "", nombre: "Costo de materiales (estimado)", valores: [400, 450], total: 850 },
    { tipo: "resultado", id: "UTIL_BRU", nombre: "Ganancia bruta", valores: [600, 650], total: 1250 },
    { tipo: "pct", id: "UTIL_BRU_PCT", nombre: "% sobre ingresos", valores: [60, 59], total: 59.5 },
    { tipo: "seccion", id: "COM", nombre: "Gastos de comercialización", valores: [0, 0], total: 0 },
    { tipo: "seccion", id: "ADM", nombre: "Gastos de administración", valores: [100, 100], total: 200 },
    { tipo: "linea", id: "d", seccion: "ADM", origen: "GO", grupo: "ADM", linea: "GO_ADM_SUE", division: "", nombre: "Sueldos Administración", valores: [100, 100], total: 200 },
    { tipo: "seccion", id: "OTR", nombre: "Otros", valores: [0, 0], total: 0 },
    { tipo: "resultado", id: "EBIT", nombre: "Resultado operativo", valores: [500, 550], total: 1050 },
    { tipo: "seccion", id: "FIN", nombre: "Financieros", valores: [0, 0], total: 0 },
    { tipo: "resultado", id: "RAI", nombre: "Antes de ganancias", valores: [500, 550], total: 1050 },
    { tipo: "seccion", id: "GAN", nombre: "Ganancias", valores: [0, 0], total: 0 },
    { tipo: "resultado", id: "RDO_NETO", nombre: "Resultado del período", valores: [500, 550], total: 1050 },
  ],
};
const PPTO = [
  { mes: "2027-01", codigo: "ING_ENT", concepto: "Entregas Madera", division: "Madera", monto: 900 },
  { mes: "2027-01", codigo: "ING_ENT", concepto: "Entregas Hierro", division: "Hierro", monto: 100 },
  { mes: "2027-02", codigo: "ING_ENT", concepto: "Entregas Madera", division: "Madera", monto: 900 },
  { mes: "2027-01", codigo: "CMV_MAT", concepto: "Materiales Madera", division: "Madera", monto: 360 },
  { mes: "2027-01", codigo: "GO_ADM_SUE", concepto: "Sueldos administrativos", monto: 80 },
  { mes: "2027-01", codigo: "GO_SEG_AUT", concepto: "Seguros automotor", monto: 10 },
  { mes: "2027-01", codigo: "IMP_GAN", concepto: "Ganancias", monto: 140 },
  { mes: "2026-12", codigo: "GO_ADM_SUE", concepto: "Fuera del lapso", monto: 999 },
];

test("presupuestoEnEstado — sección, rubro, renglón único, resultados y rubros sin real", () => {
  const v = presupuestoEnEstado(ESTADO, PPTO);
  assert.equal(v.hay, true);
  const f = (id) => v.filas.find((x) => x.id === id);
  assert.deepEqual(f("ING").ppto, [1000, 900]);
  assert.equal(f("ING").ppto_total, 1900);
  assert.deepEqual(f("ING_ING_ENT").ppto, [1000, 900]);
  assert.equal(f("a").ppto, undefined); // las entregas van por división
  assert.deepEqual(f("CMV_CMV_MAT").ppto, [360, 0]);
  assert.deepEqual(f("d").ppto, [80, 0]); // único renglón GO_ADM_SUE
  assert.deepEqual(f("UTIL_BRU").ppto, [640, 900]);
  assert.equal(f("UTIL_BRU_PCT").ppto, undefined);
  assert.deepEqual(f("ADM").ppto, [90, 0]);
  // Seguros: presupuestado sin movimientos reales → grupo con real 0 en Administración
  const seg = f("ADM_GO_SEG");
  assert.equal(seg.solo_presupuesto, true);
  assert.deepEqual(seg.valores, [0, 0]);
  assert.deepEqual(seg.ppto, [10, 0]);
  assert.ok(v.filas.indexOf(seg) > v.filas.indexOf(f("d")) && v.filas.indexOf(seg) < v.filas.indexOf(f("OTR")));
  assert.deepEqual(f("RDO_NETO").ppto, [410, 900]);
  // Entregas por división: Madera = MUEBLES, Hierro = HERRERÍA
  assert.deepEqual(v.por_division.map((d) => [d.division, d.real_total, d.ppto_total]), [["MUEBLES", 1700, 1800], ["HERRERÍA", 400, 100]]);
  // Sin presupuesto en el lapso
  assert.equal(presupuestoEnEstado(ESTADO, []).hay, false);
});

test("desvioPct y divisionComparable", () => {
  assert.equal(desvioPct(110, 100), 10);
  assert.equal(desvioPct(90, 100), -10);
  assert.equal(desvioPct(-50, -100), 50);
  assert.equal(desvioPct(10, 0), null);
  assert.equal(divisionComparable("Madera"), "MUEBLES");
  assert.equal(divisionComparable(" Herrería "), "HERRERIA");
  assert.equal(divisionComparable("Aluminio"), "ALUMINIO");
});

test("FinanzasResultados — Real vs Presupuesto muestra presupuesto, desvío y entregas por división", async (t) => {
  // Fecha fija: los datos son de diciembre 2026 a febrero 2027 y la pantalla
  // arranca en el mes de hoy (sin esto la prueba se rompió el 01/01/2027).
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-17T15:00:00Z") });
  const { default: FinanzasResultados } = await import("../app/components/FinanzasResultados.jsx");
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    pedidos.push(`${opts.method || "GET"} ${u}`);
    if (u.startsWith("/api/finanzas/resultados")) return new Response(JSON.stringify({ ...ESTADO, config: { materiales_pct: 30, ponderador: {} }, clasificado: true, sin_linea: [], hay_entregas: true, para_revisar: 0 }), { status: 200 });
    if (u.startsWith("/api/finanzas/presupuesto?desde=")) return new Response(JSON.stringify({ renglones: PPTO }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, sin_link: true }), { status: 200 });
  };
  render(<FinanzasResultados />);
  await screen.findByText("Sueldos Administración");
  assert.equal(screen.queryByText("Ppto."), null);
  fireEvent.click(screen.getByRole("button", { name: "Real vs Presupuesto" }));
  await screen.findByText(/Entregas por división: real contra presupuesto/);
  assert.ok(pedidos.some((p) => p === "GET /api/finanzas/presupuesto?desde=2027-01&hasta=2027-02"));
  assert.ok(screen.getAllByText("Ppto.").length >= 2);
  assert.ok(screen.getByText("(solo presupuesto)"));
  // Sueldos: real 100 contra 80 presupuestado = +25 % (gasto de más, en rojo)
  const fila = screen.getByText("Sueldos Administración").closest("tr");
  const celda = [...fila.querySelectorAll("td")].find((td) => td.textContent === "+25 %");
  assert.ok(celda);
  assert.match(celda.className, /text-gypi-red/);
});

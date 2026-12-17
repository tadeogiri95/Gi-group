// tests/finanzas-cierre-guiado.test.jsx — A7 de la auditoría del 17/12: cerrar
// el mes guiado (extractos, para revisar, lo de todos los meses, asientos para
// ordenar, sueldos) y el aviso del mes anterior sin cerrar.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { esDelMes, hastaExtracto, mesAnterior, pasosCierre, resumenPasos } from "../app/lib/finanzasCierrePasos.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/cierre-pasos/route.js");
const { CierreGuiado, AvisoMesAnterior } = await import("../app/components/FinanzasCierreGuiado.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");

const BANCO = "01.01.01.003.002";
const COMAFI = "01.01.01.003.004";

test("fechas: mes anterior y hasta dónde tiene que llegar el extracto", () => {
  assert.equal(mesAnterior("2026-01"), "2025-12");
  assert.equal(mesAnterior("2026-11"), "2026-10");
  assert.equal(hastaExtracto("2026-11", "2026-12-17"), "2026-11-27", "fin de mes menos 3 días");
  assert.equal(hastaExtracto("2026-12", "2026-12-17"), "2026-12-14", "mes sin terminar: hoy menos 3 días");
});

test("sueldos: el período escrito de muchas formas", () => {
  for (const p of ["Noviembre 2026", "nov 2026", "NOVIEMBRE-2026", "11/2026", "2026-11", "Sueldos noviembre de 2026"]) assert.ok(esDelMes(p, "2026-11"), p);
  assert.ok(esDelMes("Setiembre 2026", "2026-09"));
  assert.ok(esDelMes("1/2026", "2026-01"));
  assert.equal(esDelMes("11/2026", "2026-01"), false, "el 1 dentro del 11 no cuenta");
  for (const p of ["Octubre 2026", "Noviembre 2025", "", "1/2026"]) assert.equal(esDelMes(p, "2026-11"), false, p);
});

test("pasos: todo listo", () => {
  const pasos = pasosCierre({
    mes: "2026-11", hoy: "2026-12-17", bancos: [{ cuenta: BANCO, nombre: "Credicoop", movimientos: 40, hasta: "2026-11-30" }, { cuenta: COMAFI, nombre: "Comafi", movimientos: 0, hasta: null }],
    falta: 0, liquidaciones: [{ periodo: "Noviembre 2026", estado: "confirmada" }],
  });
  assert.deepEqual(pasos.map((p) => [p.id, p.ok]), [["extractos", true], ["revisar", true], ["falta", true], ["ordenar", true], ["sueldos", true]]);
  assert.match(pasos[0].texto, /El banco tiene el extracto subido/, "el banco sin movimientos no cuenta");
  assert.deepEqual(resumenPasos(pasos), { faltan: 0, total: 5, listo: true });
});

test("pasos: lo que falta, con su texto y a dónde ir", () => {
  const pasos = pasosCierre({
    mes: "2026-11", hoy: "2026-12-17", bancos: [{ cuenta: BANCO, nombre: "Credicoop", movimientos: 40, hasta: "2026-11-20" }, { cuenta: COMAFI, nombre: "Comafi", movimientos: 2, hasta: null }],
    paraRevisar: 3, falta: 1, paraOrdenar: 2, directos: 0, repetidosLibro: 18,
    liquidaciones: [{ periodo: "Noviembre 2026", estado: "borrador" }, { periodo: "Octubre 2026", estado: "confirmada" }],
  });
  const por = Object.fromEntries(pasos.map((p) => [p.id, p]));
  assert.match(por.extractos.texto, /Credicoop \(llega al 20\/11\), Comafi \(nunca se subió\)/);
  assert.equal(por.extractos.ir, "fin-tesoreria");
  assert.match(por.revisar.texto, /Quedan 3 movimientos/);
  assert.match(por.falta.texto, /Falta 1 cosa/);
  assert.equal(por.falta.ir, null, "se arregla en la misma pantalla");
  assert.equal(por.ordenar.texto, "2 proveedores cobraron sin factura devengada · 18 cargados en el libro y en Gypi: están arriba en esta pantalla.");
  assert.match(por.sueldos.texto, /cargada pero sin confirmar/);
  assert.equal(por.sueldos.ir, "fin-sueldos");
  assert.deepEqual(resumenPasos(pasos), { faltan: 5, total: 5, listo: false });
  // Sin "Falta este mes" (null) ni sueldos en Gypi: esos pasos no aparecen
  const corto = pasosCierre({ mes: "2026-11", hoy: "2026-12-17", liquidaciones: [{ periodo: "x", estado: "anulada" }] });
  assert.deepEqual(corto.map((p) => p.id), ["extractos", "revisar", "ordenar"]);
  assert.match(corto[0].texto, /Ningún banco tuvo movimientos/);
  assert.match(pasosCierre({ mes: "2026-11", hoy: "2026-12-17", liquidaciones: [{ periodo: "Octubre 2026", estado: "confirmada" }] }).at(-1).texto, /Falta la liquidación de sueldos de noviembre de 2026/);
});

// ─── Servidor ───

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (query, rol = "gerencial") => api.GET(new Request(`http://localhost/api/finanzas/cierre-pasos${query}`, { headers: { Authorization: `Bearer ${await token(rol)}` } }));

function mockApi() {
  const urls = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO, nombre: "Credicoop", tipo: "banco" }, { cuenta: COMAFI, nombre: "Comafi", tipo: "banco" }, { cuenta: "01.01.01.001.001.01", nombre: "Caja", tipo: "caja" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_cargas_banco"), respond: () => ({ status: 200, body: [{ cuenta: BANCO, hasta: "2026-11-30" }, { cuenta: BANCO, hasta: "2026-10-31" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_liquidaciones"), respond: () => ({ status: 200, body: [{ periodo: "Noviembre 2026", estado: "confirmada" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_meses_cerrados"), respond: () => ({ status: 200, body: [{ cerrado: true }] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u) => {
        urls.push(decodeURIComponent(u));
        if (u.includes("estado=eq.para_revisar")) return { status: 200, body: [{ id: 1 }, { id: 2 }] };
        if (u.includes("fecha=gte.2026-11-01")) return { status: 200, body: [{ cuenta_debe: BANCO, cuenta_haber: "x" }, { cuenta_debe: "y", cuenta_haber: BANCO }] };
        return { status: 200, body: [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return urls;
}

test("/api/finanzas/cierre-pasos — bancos con movimientos y extracto, para revisar, sueldos y el mes anterior", async () => {
  const urls = mockApi();
  const res = await pedir("?mes=2026-11");
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.bancos, [
    { cuenta: BANCO, nombre: "Credicoop", movimientos: 2, hasta: "2026-11-30" },
    { cuenta: COMAFI, nombre: "Comafi", movimientos: 0, hasta: null },
  ]);
  assert.equal(d.para_revisar, 2);
  assert.deepEqual(d.liquidaciones, [{ periodo: "Noviembre 2026", estado: "confirmada" }]);
  assert.deepEqual(d.anterior, { mes: "2026-10", nombre: "octubre de 2026", cerrado: true });
  assert.ok(urls.filter((u) => u.includes("fecha=gte.2026-11-01")).every((u) => u.includes("fecha=lte.2026-11-30") && u.includes(`empresa_id=eq.${E}`)));
  mockApi();
  assert.equal((await pedir("?mes=2026-11", "administrativo")).status, 403);
});

// ─── Pantalla ───

const CIERRE = { mes: "2026-11", nombre: "noviembre de 2026", cerrado: false, historial: [] };
const DATOS = {
  ok: true, mes: "2026-11", hoy: "2026-12-17", bancos: [{ cuenta: BANCO, nombre: "Credicoop", movimientos: 4, hasta: "2026-11-10" }],
  para_revisar: 0, para_ordenar: 0, directos: 0, repetidos_libro: 0, liquidaciones: [], anterior: { mes: "2026-10", cerrado: false },
};

function mockPantalla(datos = DATOS) {
  const posts = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { posts.push({ url: String(url), body: JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  return posts;
}

test("pantalla: los pasos con ✅/⚠, Ir a arreglarlo y Cerrar igual", async () => {
  const posts = mockPantalla();
  const idas = [];
  let cerrado = 0;
  let listo = 0;
  render(<ToastProvider><CierreGuiado cierre={CIERRE} falta={0} onIr={(x) => idas.push(x)} onCerrar={() => { cerrado += 1; }} onListo={() => { listo += 1; }} /></ToastProvider>);
  await screen.findByRole("list", { name: "Pasos del cierre" });
  assert.ok(screen.getByText("⚠ 1. 🏦 Extractos del banco subidos"));
  assert.ok(screen.getByText("✅ 3. 🧾 Lo de todos los meses, cargado"));
  assert.ok(screen.getByText(/Faltan 1 de 4 pasos/));
  fireEvent.click(screen.getByRole("button", { name: "Ir a arreglarlo" }));
  assert.deepEqual([idas, cerrado], [["fin-tesoreria"], 1]);
  fireEvent.click(screen.getByRole("button", { name: "🔒 Cerrar igual (faltan 1)" }));
  await waitFor(() => assert.equal(listo, 1));
  assert.deepEqual([posts[0].url, posts[0].body], ["/api/finanzas/meses", { accion: "cerrar", mes: "2026-11" }]);
});

test("pantalla: con todo listo, 🔒 Cerrar el mes", async () => {
  mockPantalla({ ...DATOS, bancos: [{ ...DATOS.bancos[0], hasta: "2026-11-30" }] });
  render(<ToastProvider><CierreGuiado cierre={CIERRE} falta={0} onCerrar={() => {}} onListo={() => {}} /></ToastProvider>);
  assert.ok(await screen.findByRole("button", { name: "🔒 Cerrar el mes" }));
  assert.ok(screen.getByText(/Los 4 pasos están listos/));
});

test("aviso del mes anterior: desde el día 5 y solo si sigue abierto", async () => {
  global.fetch = async () => new Response(JSON.stringify({ mes: { mes: "2026-11", cerrado: false } }), { status: 200 });
  let ir = null;
  render(<AvisoMesAnterior mes="2026-12" hoy="2026-12-17" onIrAlMes={(m) => { ir = m; }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Ir a cerrar noviembre de 2026" }));
  assert.equal(ir, "2026-11");
  cleanup();
  global.fetch = async () => new Response(JSON.stringify({ mes: { mes: "2026-11", cerrado: true } }), { status: 200 });
  const a = render(<AvisoMesAnterior mes="2026-12" hoy="2026-12-17" onIrAlMes={() => {}} />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(a.container.textContent, "", "ya cerrado");
  cleanup();
  let pedidos = 0;
  global.fetch = async () => { pedidos += 1; return new Response(JSON.stringify({ mes: { cerrado: false } }), { status: 200 }); };
  const b = render(<AvisoMesAnterior mes="2026-12" hoy="2026-12-03" onIrAlMes={() => {}} />);
  const c = render(<AvisoMesAnterior mes="2026-10" hoy="2026-12-17" onIrAlMes={() => {}} />);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(b.container.textContent + c.container.textContent, "");
  assert.equal(pedidos, 0, "antes del 5 o en otro mes, ni pregunta");
});

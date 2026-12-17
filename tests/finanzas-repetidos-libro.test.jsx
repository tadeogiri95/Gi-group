// tests/finanzas-repetidos-libro.test.jsx — A6 de la auditoría del 17/12: lo
// cargado en el libro de Google y también en Gypi (planilla de la tarjeta,
// extracto, cheque…). Se anula la copia del libro (o la de Gypi), o "No es lo
// mismo"; sin ninguna, el libro puede pasar a copia de Gypi.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  clavePareja, conRevisada, desdeParejas, leerRevisadas, parejasLibroGypi, puntosPareja, textoRepetidosLibro,
} from "../app/lib/finanzasRepetidosLibro.js";
import { pendientesFinanzas } from "../app/lib/finanzasInicio.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/repetidos-libro/route.js");
const { default: FinanzasRepetidosLibro } = await import("../app/components/FinanzasRepetidosLibro.jsx");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");

const PROV = "02.01.02.001.001";
const VISA = "02.01.02.005.002";
const BANCO = "01.01.01.003.002";
const CAJA = "01.01.01.001.001.01";
const COMB = "04.02.01.001.005";
const COMIS = "04.02.01.001.008";
const CAJAS = new Set([BANCO, CAJA]);
const op = (id, origen, fecha, total, debe, haber, extra = {}) => ({ id, origen, fecha, total, moneda: "ARS", cuenta_debe: debe, cuenta_haber: haber, tipo: "", ...extra });

test("pareja: mismo importe, hasta 3 días y una cuenta igual del mismo lado que no es caja", () => {
  const libro = op(1, "libro", "2026-10-27", 66105.61, COMB, PROV);
  assert.ok(puntosPareja(libro, op(2, "tarjeta", "2026-10-27", 66105.61, COMB, VISA), CAJAS) > 0, "libro a Proveedores, tarjeta a Tarjeta");
  assert.equal(puntosPareja(libro, op(2, "tarjeta", "2026-10-31", 66105.61, COMB, VISA), CAJAS), 0, "4 días: no");
  assert.equal(puntosPareja(libro, op(2, "tarjeta", "2026-10-27", 66105.62, COMB, VISA), CAJAS), 0, "un centavo: no");
  assert.equal(puntosPareja(libro, op(2, "tarjeta", "2026-10-27", 66105.61, VISA, COMB), CAJAS), 0, "cuentas cruzadas: no");
  assert.equal(puntosPareja(libro, op(2, "tarjeta", "2026-10-27", 66105.61, COMB, VISA, { moneda: "USD" }), CAJAS), 0, "otra moneda: no");
  // Solo la caja en común (un pase entre cajas): eso lo junta Posibles repetidos
  const pase = op(3, "libro", "2026-10-28", 150000, "01.02.04.001.001", CAJA);
  assert.equal(puntosPareja(pase, op(4, "banco", "2026-10-28", 150000, "01.01.01.001.001.03", CAJA), CAJAS), 0);
  // Las dos cuentas iguales, aunque sean de caja: sí
  const comision = op(5, "libro", "2026-11-02", 600, COMIS, BANCO);
  assert.ok(puntosPareja(comision, op(6, "banco", "2026-11-03", 600, COMIS, BANCO), CAJAS) > 0);
  // Proveedores distintos: no
  assert.equal(puntosPareja(op(7, "libro", "2026-11-02", 1e6, PROV, CAJA, { proveedor_id: 1 }), op(8, "cheque", "2026-11-04", 1e6, PROV, "01.01.01.002.001", { proveedor_id: 2 }), CAJAS), 0);
});

test("parejas: cada una se usa una vez, la más parecida primero; sin las revisadas ni las anuladas", () => {
  const ops = [
    op(1, "libro", "2026-11-02", 600, COMIS, BANCO), op(2, "libro", "2026-11-02", 600, COMIS, BANCO),
    op(3, "banco", "2026-11-03", 600, COMIS, BANCO), op(4, "banco", "2026-11-02", 600, COMIS, BANCO),
    op(5, "libro", "2026-10-27", 66105.61, COMB, PROV), op(6, "tarjeta", "2026-10-27", 66105.61, COMB, VISA),
    op(7, "libro", "2026-10-01", 900, COMIS, BANCO), op(8, "saldo_inicial", "2026-10-01", 900, COMIS, BANCO),
    op(9, "libro", "2026-10-05", 50, COMIS, BANCO), op(10, "banco", "2026-10-05", 50, COMIS, BANCO, { anulada_at: "2026-12-01" }),
  ];
  const p = parejasLibroGypi({ ops, cajas: CAJAS, nombres: { [COMB]: "Combustible", [PROV]: "Proveedores" } });
  assert.deepEqual(p.map((x) => x.clave), ["5:6", "1:4", "2:3"], "más grande primero; el saldo inicial y lo anulado no cuentan");
  assert.equal(p[0].nivel, "amarillo", "una sola cuenta igual");
  assert.equal(p[0].mismas_cuentas, false);
  assert.equal(p[0].libro.debe, `${COMB} Combustible`);
  assert.equal(p[0].gypi.se_anula, true, "la planilla de la tarjeta se anula acá");
  assert.equal(p[1].nivel, "rojo", "mismo día y mismas cuentas");
  assert.equal(p[2].nivel, "amarillo", "un día de diferencia");
  assert.deepEqual(parejasLibroGypi({ ops, cajas: CAJAS, revisadas: ["5:6", "1:4"] }).map((x) => x.clave), ["2:4", "1:3"], "sin 1:4, cada una busca otra");
  const cheque = parejasLibroGypi({ ops: [op(1, "libro", "2026-11-01", 10, PROV, VISA), op(2, "cheque", "2026-11-01", 10, PROV, VISA)], cajas: CAJAS });
  assert.equal(cheque[0].gypi.se_anula, false, "el cheque se deshace en Cheques");
});

test("revisadas, desde y textos", () => {
  assert.equal(clavePareja("3", 4), "3:4");
  assert.deepEqual(leerRevisadas({ no_son: ["1:2", "x", 3, "4:5"] }), ["1:2", "4:5"]);
  assert.deepEqual(leerRevisadas(null), []);
  assert.deepEqual(conRevisada(["1:2", "3:4"], 1, 2), ["3:4", "1:2"]);
  assert.equal(desdeParejas("2026-12-17"), "2025-12-01");
  assert.equal(desdeParejas("2026-01-05"), "2025-01-01");
  assert.match(textoRepetidosLibro(1), /^1 operación está cargada en el libro y también en Gypi/);
  assert.match(textoRepetidosLibro(18), /^18 operaciones/);
  const p = pendientesFinanzas({ hoy: "2026-12-17", repetidosLibro: 18 }).find((x) => x.id === "repetidos_libro");
  assert.deepEqual([p.ir, p.cantidad, p.tono], ["fin-devengamiento", 18, "ambar"]);
  assert.equal(pendientesFinanzas({ hoy: "2026-12-17" }).some((x) => x.id === "repetidos_libro"), false);
});

// ─── Servidor ───

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (metodo, body, rol = "gerencial") => api[metodo](new Request("http://localhost/api/finanzas/repetidos-libro", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi({ config = null, libro = { hash: "h" }, ops = null } = {}) {
  const escrito = [];
  const urls = [];
  const todas = ops || [op(1, "libro", "2026-10-27", 66105.61, COMB, PROV), op(2, "tarjeta", "2026-10-27", 66105.61, COMB, VISA)];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ url: u, metodo: o.method, body: JSON.parse(o.body) }); return { status: 200, body: [{}] }; }
        if (u.includes("finanzas_repetidos_libro")) return { status: 200, body: config ? [{ valor: config }] : [] };
        if (u.includes("clave=eq.finanzas_libro")) return { status: 200, body: libro ? [{ valor: libro }] : [] };
        return { status: 200, body: [] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u) => {
        urls.push(decodeURIComponent(u));
        if (u.includes("id=in.")) return { status: 200, body: todas.filter((o) => new RegExp(`[(,]${o.id}[,)]`).test(decodeURIComponent(u))) };
        if (u.includes("origen=eq.libro")) return { status: 200, body: todas.filter((o) => o.origen === "libro") };
        return { status: 200, body: todas.filter((o) => o.origen !== "libro") };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: [{ codigo: COMB, nombre: "Combustible" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO }] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return { escrito, urls };
}

test("/api/finanzas/repetidos-libro — GET trae las parejas y en qué está el libro (solo el Dueño)", async () => {
  const { urls } = mockApi();
  const res = await pedir("GET");
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.deepEqual(d.parejas.map((p) => [p.clave, p.libro.debe]), [["1:2", `${COMB} Combustible`]]);
  assert.deepEqual(d.libro, { conectado: true, solo_lectura_at: null });
  assert.ok(urls.every((u) => u.includes(`empresa_id=eq.${E}`) && u.includes("anulada_at=is.null")));
  assert.ok(urls.some((u) => u.includes("origen.not.in.(libro,saldo_inicial)")));
  mockApi({ config: { no_son: ["1:2"] } });
  assert.deepEqual((await (await pedir("GET")).json()).parejas, []);
  mockApi();
  assert.equal((await pedir("GET", null, "administrativo")).status, 403);
});

test("/api/finanzas/repetidos-libro — No es lo mismo se guarda; errores", async () => {
  let { escrito } = mockApi();
  assert.equal((await pedir("POST", { accion: "no_es", libro_id: 1, gypi_id: 2 })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.clave, escrito[0].body.valor], ["POST", "finanzas_repetidos_libro", { no_son: ["1:2"] }]);
  ({ escrito } = mockApi({ config: { no_son: ["5:6"], otra: 1 } }));
  assert.equal((await pedir("POST", { accion: "no_es", libro_id: 1, gypi_id: 2 })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.valor], ["PATCH", { no_son: ["5:6", "1:2"], otra: 1 }]);
  mockApi();
  assert.equal((await pedir("POST", { accion: "no_es", libro_id: 2, gypi_id: 1 })).status, 400, "la primera tiene que ser del libro");
  assert.equal((await pedir("POST", { accion: "no_es", libro_id: 1, gypi_id: 9 })).status, 404);
  assert.equal((await pedir("POST", { accion: "no_es", libro_id: 1 })).status, 400);
  assert.equal((await pedir("POST", { accion: "otra" })).status, 400);
  assert.equal((await pedir("POST", { accion: "no_es", libro_id: 1, gypi_id: 2 }, "administrativo")).status, 403);
});

// ─── Pantalla ───

const PAREJA = {
  clave: "1:2", nivel: "rojo", importe: 600, moneda: "ARS", mismas_cuentas: true,
  libro: { id: 1, fecha: "2026-11-02", origen: "libro", tipo: "GASTOS BANCARIOS", descripcion: "Comisión", debe: COMIS, haber: BANCO },
  gypi: { id: 2, fecha: "2026-11-02", origen: "banco", tipo: "GASTOS BANCARIOS", descripcion: "Comisión", debe: COMIS, haber: BANCO, se_anula: true },
};
const PAREJA2 = {
  ...PAREJA, clave: "5:6", nivel: "amarillo", importe: 66105.61, mismas_cuentas: false,
  libro: { ...PAREJA.libro, id: 5, debe: COMB, haber: PROV }, gypi: { ...PAREJA.gypi, id: 6, origen: "cheque", se_anula: false },
};

function mockPantalla(datos) {
  const pedidos = [];
  global.fetch = async (url, o) => {
    const u = String(url);
    if (o?.method === "POST") { pedidos.push({ url: u, ...JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true, anuladas: 1 }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  return pedidos;
}

async function conConfirmar(si, fn) {
  const viejo = window.confirm;
  window.confirm = () => si;
  try { await fn(); } finally { window.confirm = viejo; }
}

test("pantalla: anular la copia del libro, la de Gypi, o No es lo mismo", async () => {
  const pedidos = mockPantalla({ ok: true, parejas: [PAREJA, PAREJA2], libro: { conectado: true, solo_lectura_at: null } });
  render(<ToastProvider><FinanzasRepetidosLibro /></ToastProvider>);
  await screen.findByText("📚 Cargado en el libro y también en Gypi (2)");
  assert.ok(screen.getByText(/Coincide una sola cuenta/), "aviso en la de una sola cuenta");
  assert.equal(screen.getAllByRole("button", { name: "Anular la de Gypi" }).length, 1, "el cheque no se anula desde acá");
  await conConfirmar(true, async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "🗑 Anular la copia del libro" })[0]);
    await waitFor(() => assert.equal(pedidos.length, 1));
  });
  assert.deepEqual([pedidos[0].url, pedidos[0].accion, pedidos[0].ids], ["/api/finanzas/operaciones", "anular_varias", [1]]);
  await conConfirmar(true, async () => {
    fireEvent.click(screen.getByRole("button", { name: "Anular la de Gypi" }));
    await waitFor(() => assert.equal(pedidos.length, 2));
  });
  assert.deepEqual(pedidos[1].ids, [2]);
  fireEvent.click(screen.getAllByRole("button", { name: "No es lo mismo" })[1]);
  await waitFor(() => assert.equal(pedidos.length, 3));
  assert.deepEqual([pedidos[2].url, pedidos[2].accion, pedidos[2].libro_id, pedidos[2].gypi_id], ["/api/finanzas/repetidos-libro", "no_es", 5, 6]);
});

test("pantalla: tildar las 🔴 (suma a lo tildado) y anularlas juntas; si no confirma, nada", async () => {
  const pedidos = mockPantalla({ ok: true, parejas: [PAREJA, PAREJA2], libro: { conectado: true } });
  render(<ToastProvider><FinanzasRepetidosLibro /></ToastProvider>);
  await screen.findByText(/Cargado en el libro/);
  fireEvent.click(screen.getByRole("checkbox", { name: /Anular la copia del libro de \$ 66\.105,61/ }));
  fireEvent.click(screen.getByRole("button", { name: "☑ Tildar las 🔴 (1)" }));
  assert.equal(screen.queryByRole("button", { name: /Tildar las/ }), null, "ya están todas");
  const boton = screen.getByRole("button", { name: "🗑 Anular 2 copias del libro" });
  await conConfirmar(false, async () => { fireEvent.click(boton); await new Promise((r) => setTimeout(r, 20)); });
  assert.equal(pedidos.length, 0);
  await conConfirmar(true, async () => {
    fireEvent.click(boton);
    await waitFor(() => assert.equal(pedidos.length, 1));
  });
  assert.deepEqual(pedidos[0].ids, [1, 5]);
});

test("pantalla: sin parejas ofrece el libro solo para mirar; ya pasado o sin libro, nada", async () => {
  mockPantalla({ ok: true, parejas: [], libro: { conectado: true, solo_lectura_at: null } });
  render(<ToastProvider><FinanzasRepetidosLibro /></ToastProvider>);
  await screen.findByText(/No quedan operaciones cargadas en el libro y también en Gypi/);
  assert.ok(screen.getByRole("button", { name: "Pasar el libro a copia completa de Gypi" }));
  cleanup();
  for (const libro of [{ conectado: true, solo_lectura_at: "2026-12-17T10:00:00Z" }, { conectado: false }]) {
    mockPantalla({ ok: true, parejas: [], libro });
    const { container } = render(<ToastProvider><FinanzasRepetidosLibro /></ToastProvider>);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(container.textContent, "");
    cleanup();
  }
});

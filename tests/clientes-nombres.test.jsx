// tests/clientes-nombres.test.jsx — 27/12, cambio 7 del plan de integración:
// "¿Quién es este nombre?". CEVT es la Cooperativa de Electricidad de Venado
// Tuerto: una sigla, un nombre cortado o el mismo CUIT no partan la cuenta
// corriente del cliente en dos.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { claveNoEs, elQueQueda, esSiglaDe, leerNoEs, mismasPalabras, nombresParaRevisar, porQue, sigla } from "../app/lib/clientesNombres.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/clientes/route.js");
const { default: ClientesNombres } = await import("../app/components/ClientesNombres.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const COOP = { id: 1, nombre: "Cooperativa de Electricidad de Venado Tuerto Ltda.", alias: [], activo: true, cuit: "30-54563425-1" };
const CEVT = { id: 2, nombre: "CEVT", alias: [], activo: true };
const BAU = { id: 3, nombre: "DISTRIBUIDORA BAUDRACCO S.A.", alias: ["BAUDRACCO"], activo: true, cuit: "30111111118" };
const OTRO = { id: 4, nombre: "Baudracco Distribuidora", alias: [], activo: true, cuit: "30111111118" };
const MUNI = { id: 5, nombre: "Municipalidad de Venado Tuerto", alias: [], activo: true };
const VIEJO = { id: 6, nombre: "C.E.V.T.", alias: [], activo: false, unido_a: 1 };

// ─── Reglas ───

test("la sigla: sin 'de', 'S.A.' ni 'Ltda.', y con puntos o sin", () => {
  assert.equal(sigla(COOP.nombre), "CEVT");
  assert.ok(esSiglaDe("CEVT", COOP.nombre));
  assert.ok(esSiglaDe("C.E.V.T.", COOP.nombre));
  assert.equal(esSiglaDe("CE", "Cooperativa Eléctrica"), false, "dos letras no alcanzan");
  assert.equal(esSiglaDe("CEVT", "Comercial EVT"), false);
  assert.equal(esSiglaDe("MVT", MUNI.nombre), true);
});

test("mismas palabras: enteras o cortadas, y no por una palabra suelta corta", () => {
  assert.ok(mismasPalabras("DISTRIBUIDORA BAUDRACC", "DISTRIBUIDORA BAUDRACCO SA"));
  assert.ok(mismasPalabras("Baudracco Distribuidora", "DISTRIBUIDORA BAUDRACCO S.A."), "en otro orden");
  assert.equal(mismasPalabras("Venado", "Municipalidad de Venado Tuerto") , true);
  assert.equal(mismasPalabras("BCG", "BCG Construcciones"), false, "con menos de 4 letras no");
  assert.equal(mismasPalabras("Maderas Norte", "Maderas Sur"), false);
});

test("porQue: el CUIT manda, después la sigla y las palabras; lo que ya reconoce no se ofrece", () => {
  assert.equal(porQue("Baudracco Distribuidora", BAU, "30111111118"), "cuit");
  assert.equal(porQue("CEVT", COOP), "sigla");
  assert.equal(porQue("baudracco", BAU), null, "ya es un alias");
});

test("nombresParaRevisar: los nombres sueltos y los clientes repetidos, sin los descartados", () => {
  const clientes = [COOP, CEVT, BAU, OTRO, MUNI, VIEJO];
  const saldos = [
    { clave: "c1", cliente_id: 1, nombre: COOP.nombre, saldo: 500000 },
    { clave: "c2", cliente_id: 2, nombre: "CEVT", saldo: 1200000 },
    { clave: "eCEVTLTDA", cliente_id: null, nombre: "C.E.V.T. Ltda", saldo: 300000 },
    { clave: "eJUAN", cliente_id: null, nombre: "Juan", saldo: 10 },
  ];
  const items = nombresParaRevisar({ saldos, clientes });
  const por = Object.fromEntries(items.map((x) => [x.clave, x]));
  assert.deepEqual(por.eCEVTLTDA.candidatos.map((c) => [c.cliente.id, c.por]), [[1, "sigla"], [2, "palabras"]], "el suelto: la cooperativa por la sigla o el cliente CEVT");
  assert.deepEqual(por.c1.candidatos.map((c) => [c.cliente.id, c.por]), [[2, "sigla"]], "la cooperativa y CEVT, una sola vez");
  assert.equal(por.c2, undefined, "el par no se repite al revés");
  assert.deepEqual(por.c3.candidatos.map((c) => [c.cliente.id, c.por]), [[4, "cuit"]]);
  assert.equal(por.eJUAN, undefined);
  assert.ok(!items.some((x) => x.candidatos.some((c) => c.cliente.id === 6)), "el ya unido no cuenta");
  assert.equal(items[0].candidatos[0].por, "cuit", "primero lo más seguro");
  // Descartado: no vuelve
  const sin = nombresParaRevisar({ saldos, clientes, noEs: [claveNoEs("c2", "c1")] });
  assert.equal(sin.find((x) => x.clave === "c1"), undefined);
  // Al unir queda el de nombre más completo
  assert.equal(elQueQueda(CEVT, COOP).id, 1);
  assert.deepEqual(leerNoEs({ pares: ["c1|c2", "basura", "c1|c2", 5] }), ["c1|c2"]);
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (body, rol = "gerencial") => api.POST(new Request("http://localhost/api/finanzas/clientes", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, body: JSON.stringify(body),
}));

function mockApi(guardado = null) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ metodo: o.method, body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        return { status: 200, body: guardado && u.includes("clientes_no_es") ? [{ valor: guardado }] : [] };
      },
    },
  ]);
  return escrito;
}

test("/api/finanzas/clientes — no_es guarda el par una vez y solo con claves válidas", async () => {
  let escrito = mockApi();
  assert.equal((await pedir({ accion: "no_es", a: "c1", b: "c2" }, "administrativo")).status, 403);
  assert.equal((await pedir({ accion: "no_es", a: "c1", b: "c2" })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.clave, escrito[0].body.valor.pares], ["POST", "clientes_no_es", ["c1|c2"]]);
  escrito = mockApi({ pares: ["c1|c2"] });
  assert.equal((await pedir({ accion: "no_es", a: "eCEVTLTDA", b: "c1" })).status, 200);
  assert.deepEqual([escrito[0].metodo, escrito[0].body.valor.pares], ["PATCH", ["c1|c2", "c1|eCEVTLTDA"]]);
  assert.equal((await pedir({ accion: "no_es", a: "c1", b: "c1" })).status, 400);
  assert.equal((await pedir({ accion: "no_es", a: "x';drop", b: "c1" })).status, 400);
});

// ─── Pantalla ───

test("Clientes — 🔎 ¿Quién es este nombre?: un suelto es alias, dos clientes se unen y 'No es' se guarda", async () => {
  const datos = { clientes: [COOP, CEVT, BAU, OTRO], no_es: [] };
  const saldos = [
    { clave: "c1", cliente_id: 1, nombre: COOP.nombre, saldo: 0 },
    { clave: "eCEVTLTDA", cliente_id: null, nombre: "C.E.V.T. Ltda", saldo: 300000 },
  ];
  const enviados = [];
  global.fetch = async (url, o = {}) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  let cambios = 0;
  render(<ClientesNombres datos={datos} saldos={saldos} onCambio={() => { cambios += 1; }} />);
  fireEvent.click(screen.getByRole("button", { name: /¿Quién es este nombre\? \(3\)/ }));
  const lista = screen.getByRole("list", { name: "Nombres para revisar" });
  // El suelto: pasa a ser alias de la cooperativa
  fireEvent.click(within(lista).getByRole("button", { name: `C.E.V.T. Ltda es ${COOP.nombre}` }));
  await waitFor(() => assert.equal(cambios, 1));
  assert.deepEqual([enviados[0].accion, enviados[0].id, enviados[0].cliente.nombre, enviados[0].cliente.alias], ["editar", 1, COOP.nombre, ["C.E.V.T. Ltda"]]);
  // La cooperativa y CEVT: se unen, queda la cooperativa
  fireEvent.click(within(lista).getByRole("button", { name: `Unir ${COOP.nombre} y CEVT` }));
  await waitFor(() => assert.equal(cambios, 2));
  assert.deepEqual(enviados[1], { accion: "unir", a: 1, b: 2 });
  // "Que quede" el otro, y "No es"
  fireEvent.click(within(lista).getByRole("button", { name: "Que quede Baudracco Distribuidora" }));
  await waitFor(() => assert.equal(cambios, 3));
  assert.deepEqual(enviados[2], { accion: "unir", a: 4, b: 3 });
  fireEvent.click(within(lista).getAllByRole("button", { name: "No es" })[0]);
  await waitFor(() => assert.equal(cambios, 4));
  assert.equal(enviados[3].accion, "no_es");
});

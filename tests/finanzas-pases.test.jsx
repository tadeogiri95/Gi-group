// tests/finanzas-pases.test.jsx — Mi caja: pasar plata de una persona a otra
// (10/11). Queda pendiente hasta que el que recibe confirma; recién ahí se
// anota la transferencia entre las dos cajas.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { cajasQueConfirma, destinosPase, origenesPase, validarPase, validarRecibido, operacionDePase, pasesDe, guardarPases, leerPases, ORIGEN_PASE } from "../app/lib/finanzasPases.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/mi-caja/route.js");
const { default: MiCaja, detalleMiCaja } = await import("../app/components/MiCaja.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EZE = "22222222-2222-2222-2222-222222222222";
const MAYCO = "33333333-3333-3333-3333-333333333333";
const CAJA_EZE = { cuenta: "01.01.01.001.001.02", nombre: "Caja Ezequiel", tipo: "caja", moneda: "ARS", activa: true, responsable_id: EZE };
const CAJA_MAYCO = { cuenta: "01.01.01.001.001.03", nombre: "Caja Mayco", tipo: "caja", moneda: "ARS", activa: true, responsable_id: MAYCO };
const CAJA_USD = { cuenta: "01.01.01.001.002.01", nombre: "Caja dólares Mayco", tipo: "caja", moneda: "USD", activa: true, responsable_id: MAYCO };
const CAJA_PRINCIPAL = { cuenta: "01.01.01.001.001.01", nombre: "Caja Principal", tipo: "caja", moneda: "ARS", activa: true, responsable_id: null };
const PERSONAL = [{ id: EZE, nombre: "Ezequiel", legajo: 11 }, { id: MAYCO, nombre: "Mayco", legajo: 12 }];

// ─── Reglas ───

test("destinos — cajas de otras personas, activas y de la misma moneda", () => {
  const d = destinosPase(CAJA_EZE, [CAJA_EZE, CAJA_MAYCO, CAJA_USD, CAJA_PRINCIPAL, { ...CAJA_MAYCO, cuenta: "x", activa: false }], PERSONAL);
  assert.deepEqual(d.map((x) => [x.cuenta, x.persona]), [[CAJA_MAYCO.cuenta, "Mayco"]]);
  assert.deepEqual(destinosPase(null, [CAJA_MAYCO]), []);
});

test("pase — queda pendiente con quién lo pasó y a quién; lo que no corresponde se rechaza", () => {
  const destinos = destinosPase(CAJA_EZE, [CAJA_MAYCO], PERSONAL);
  const ctx = { caja: CAJA_EZE, destinos, quien: "Ezequiel", hoy: "2026-11-10", id: "pase-1", ahora: "2026-11-10T15:00:00Z" };
  const { pase, errores } = validarPase({ hacia: CAJA_MAYCO.cuenta, importe: 200000, fecha: "2026-11-10", descripcion: "para la obra" }, ctx);
  assert.deepEqual(errores, []);
  assert.equal(pase.estado, "pendiente");
  assert.deepEqual([pase.desde, pase.hacia, pase.de_nombre, pase.para_nombre, pase.para_id, pase.importe], [CAJA_EZE.cuenta, CAJA_MAYCO.cuenta, "Ezequiel", "Mayco", MAYCO, 200000]);
  assert.ok(validarPase({ hacia: CAJA_PRINCIPAL.cuenta, importe: 1, fecha: "2026-11-10" }, ctx).errores.includes("Elegí a quién le pasaste la plata"));
  assert.ok(validarPase({ hacia: CAJA_MAYCO.cuenta, importe: 0, fecha: "2026-11-10" }, ctx).errores.length);
  assert.ok(validarPase({ hacia: CAJA_MAYCO.cuenta, importe: 5, fecha: "2026-11-11" }, ctx).errores.includes("La fecha no puede ser más adelante que hoy"));
});

test("confirmado — transferencia de la caja que pasó a la que recibe, confirmada", () => {
  const pase = { id: "pase-1", desde: CAJA_EZE.cuenta, hacia: CAJA_MAYCO.cuenta, importe: 200000, fecha: "2026-11-10", de_nombre: "Ezequiel", para_nombre: "Mayco", nota: "obra" };
  const { op } = operacionDePase(pase, [CAJA_EZE, CAJA_MAYCO]);
  assert.deepEqual([op.cuenta_debe, op.cuenta_haber, op.total, op.estado, op.origen, op.origen_id, op.tipo], [CAJA_MAYCO.cuenta, CAJA_EZE.cuenta, 200000, "confirmada", ORIGEN_PASE, "pase-1", "TRANSFERENCIA ENTRE CAJAS"]);
  assert.equal(op.descripcion, "De Caja Ezequiel a Caja Mayco · obra");
  assert.equal(operacionDePase(pase, [CAJA_EZE]).op, undefined, "si una caja ya no está, no se anota");
});

test("lista — cada uno ve lo suyo; se guardan todos los pendientes y los últimos resueltos", () => {
  const pases = [
    { id: "a", estado: "pendiente", desde: CAJA_EZE.cuenta, hacia: CAJA_MAYCO.cuenta, importe: 1, fecha: "2026-11-10" },
    { id: "b", estado: "recibido", desde: CAJA_EZE.cuenta, hacia: CAJA_MAYCO.cuenta, importe: 2, fecha: "2026-11-09", resuelto_at: "2026-11-09" },
  ];
  assert.deepEqual(pasesDe(pases, [CAJA_MAYCO.cuenta]).para_confirmar.map((p) => p.id), ["a"]);
  assert.deepEqual(pasesDe(pases, [CAJA_EZE.cuenta]).esperando.map((p) => p.id), ["a"]);
  assert.deepEqual(pasesDe(pases, [CAJA_EZE.cuenta]).para_confirmar, []);
  const muchos = Array.from({ length: 250 }, (_, i) => ({ id: `r${i}`, estado: "rechazado", desde: "x", hacia: "y", resuelto_at: `2026-${String(i).padStart(4, "0")}` }));
  const guardado = guardarPases([...pases, ...muchos]);
  assert.equal(guardado.pases.length, 201);
  assert.equal(guardado.pases[0].id, "a");
  assert.deepEqual(leerPases({ pases: [{ id: "x" }, null, ...pases] }).map((p) => p.id), ["a", "b"]);
  assert.equal(detalleMiCaja([{ nombre: "C", saldo: 10, moneda: "ARS", para_revisar: 0 }], [{ id: "a" }]), "💸 1 pase para confirmar · Saldo $ 10,00");
});

// ─── Servidor ───

async function token(empleadoId) {
  return (await signAccessToken({ empleadoId, empresaId: E, legajo: 7, rol: "operativo" })).token;
}
const pedir = async (empleadoId, metodo, body) => api[metodo](new Request("http://localhost/api/mi-caja", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(empleadoId)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi({ pases = [] } = {}) {
  const estado = { pases: [...pases], existe: pases.length > 0 };
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: (u) => ({ status: 200, body: PERSONAL.filter((p) => !/[?&]id=eq\./.test(u) || new RegExp(`[?&]id=eq.${p.id}`).test(u)) }) },
    {
      match: (u) => u.includes("/rest/v1/fin_tesoreria"),
      respond: (u) => ({ status: 200, body: [CAJA_EZE, CAJA_MAYCO, CAJA_PRINCIPAL].filter((c) => (!u.includes("responsable_id=eq.") || u.includes(`responsable_id=eq.${c.responsable_id}`)) && (!u.includes("responsable_id=not.is.null") || c.responsable_id)) }),
    },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") {
          const body = JSON.parse(o.body);
          escrito.push({ tabla: "config_sistema", metodo: o.method, body });
          estado.pases = body.valor.pases;
          estado.existe = true;
          return { status: 201, body: [] };
        }
        if (u.includes("finanzas_pases_caja")) return { status: 200, body: estado.existe ? [{ valor: { pases: estado.pases } }] : [] };
        return { status: 200, body: [] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") { const body = JSON.parse(o.body); escrito.push({ tabla: "fin_operaciones", body }); return { status: 201, body: [{ id: 90, ...body }] }; }
        return { status: 200, body: [] };
      },
    },
    { match: (u) => u.includes("push_subscriptions") || u.includes("fcm") || u.includes("notificaciones"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return { estado, escrito };
}

test("/api/mi-caja — Ezequiel pasa, Mayco confirma: recién ahí se anota la transferencia", async () => {
  const m = mockApi();
  let r = await pedir(EZE, "GET");
  let d = await r.json();
  assert.deepEqual(d.cajas[0].destinos.map((x) => x.persona), ["Mayco"]);
  r = await pedir(EZE, "POST", { accion: "pasar", cuenta: CAJA_EZE.cuenta, hacia: CAJA_MAYCO.cuenta, importe: 200000, fecha: "2026-11-01" });
  assert.equal(r.status, 200);
  assert.equal(m.escrito.filter((x) => x.tabla === "fin_operaciones").length, 0, "pendiente: nada en las cajas");
  const id = m.estado.pases[0].id;
  d = await (await pedir(MAYCO, "GET")).json();
  assert.deepEqual(d.para_confirmar.map((p) => [p.id, p.de_nombre, p.importe]), [[id, "Ezequiel", 200000]]);
  d = await (await pedir(EZE, "GET")).json();
  assert.deepEqual(d.esperando.map((p) => p.id), [id]);
  // Ezequiel no puede confirmar su propio pase
  assert.equal((await pedir(EZE, "POST", { accion: "recibir", id })).status, 404);
  r = await pedir(MAYCO, "POST", { accion: "recibir", id });
  assert.equal(r.status, 200);
  const ops = m.escrito.filter((x) => x.tabla === "fin_operaciones");
  assert.equal(ops.length, 1);
  assert.deepEqual([ops[0].body.cuenta_debe, ops[0].body.cuenta_haber, ops[0].body.estado, ops[0].body.origen_id], [CAJA_MAYCO.cuenta, CAJA_EZE.cuenta, "confirmada", id]);
  assert.equal(m.estado.pases[0].estado, "recibido");
  assert.equal((await pedir(MAYCO, "POST", { accion: "recibir", id })).status, 404, "ya resuelto");
});

test("/api/mi-caja — no la recibió o la cancela: no se anota nada", async () => {
  const pase = { id: "pase-x", estado: "pendiente", desde: CAJA_EZE.cuenta, hacia: CAJA_MAYCO.cuenta, importe: 5000, moneda: "ARS", fecha: "2026-11-10", de_id: EZE, de_nombre: "Ezequiel", para_id: MAYCO, para_nombre: "Mayco" };
  let m = mockApi({ pases: [pase] });
  assert.equal((await pedir(MAYCO, "POST", { accion: "cancelar", id: "pase-x" })).status, 404, "cancelar es del que la pasó");
  assert.equal((await pedir(MAYCO, "POST", { accion: "rechazar", id: "pase-x" })).status, 200);
  assert.equal(m.estado.pases[0].estado, "rechazado");
  assert.equal(m.escrito.filter((x) => x.tabla === "fin_operaciones").length, 0);
  m = mockApi({ pases: [pase] });
  assert.equal((await pedir(EZE, "POST", { accion: "cancelar", id: "pase-x" })).status, 200);
  assert.equal(m.estado.pases[0].estado, "cancelado");
});

// ─── Pantalla ───

test("Mi caja — confirmar un pase y pasarle plata a otro", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  const datos = {
    hoy: "2026-11-10", conceptos: { gastos: [], ingresos: [] },
    cajas: [{ cuenta: CAJA_MAYCO.cuenta, nombre: "Caja Mayco", moneda: "ARS", saldo: 0, para_revisar: 0, movimientos: [], destinos: [{ cuenta: CAJA_EZE.cuenta, nombre: "Caja Ezequiel", persona: "Ezequiel", moneda: "ARS" }] }],
    para_confirmar: [{ id: "pase-1", fecha: "2026-11-10", importe: 200000, moneda: "ARS", de_nombre: "Ezequiel", hacia: CAJA_MAYCO.cuenta, nota: "" }],
    esperando: [],
  };
  let cambios = 0;
  render(<MiCaja datos={datos} onClose={() => {}} onCambio={() => { cambios++; }} />);
  assert.ok(screen.getByText(/Ezequiel te pasó \$ 200\.000,00/));
  fireEvent.click(screen.getByRole("button", { name: "✓ Sí, la recibí" }));
  await waitFor(() => assert.deepEqual(enviados[0], { accion: "recibir", id: "pase-1" }));
  await waitFor(() => assert.equal(cambios, 1));
  fireEvent.click(screen.getByRole("button", { name: "⇄ Le pasé plata a…" }));
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "15.000" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(enviados.length, 2));
  assert.deepEqual([enviados[1].accion, enviados[1].cuenta, enviados[1].hacia, enviados[1].importe], ["pasar", CAJA_MAYCO.cuenta, CAJA_EZE.cuenta, 15000]);
  await waitFor(() => assert.ok(screen.getByText(/cuando Ezequiel confirme/)));
});

// ─── K1 (22/12): Recibí de otra caja ───

const FUERTE = { cuenta: "01.01.01.001.001.09", nombre: "Caja Fuerte", tipo: "caja", moneda: "ARS", activa: true, responsable_id: null };
const BANCO = { cuenta: "01.01.01.003.002", nombre: "Banco", tipo: "banco", moneda: "ARS", activa: true, responsable_id: EZE };
const TITULAR = MAYCO;

test("recibí — de qué cajas: las de otros las confirman ellos, la Caja Fuerte el titular; sin bancos ni otra moneda", () => {
  const todas = [CAJA_EZE, CAJA_MAYCO, CAJA_USD, FUERTE, BANCO, { ...CAJA_EZE, cuenta: "z", activa: false }];
  assert.deepEqual(origenesPase(CAJA_EZE, todas, PERSONAL, TITULAR).map((o) => [o.nombre, o.persona, o.directo]), [["Caja Fuerte", "Mayco", false], ["Caja Mayco", "Mayco", false]]);
  assert.deepEqual(origenesPase(CAJA_MAYCO, todas, PERSONAL, TITULAR).map((o) => [o.nombre, o.directo]), [["Caja Ezequiel", false], ["Caja Fuerte", true]], "el titular recibe de la Caja Fuerte sin esperar a nadie");
  assert.deepEqual(origenesPase(CAJA_EZE, todas, PERSONAL, null).map((o) => o.nombre), ["Caja Mayco"], "sin titular conocido, la Caja Fuerte no se ofrece");
  assert.deepEqual(cajasQueConfirma([{ ...CAJA_MAYCO, propia: true }, { ...CAJA_EZE, propia: false }, { ...FUERTE, propia: false }, { ...BANCO, responsable_id: null, propia: false }]), [CAJA_MAYCO.cuenta, FUERTE.cuenta]);
});

test("recibí — el que lo anotó espera y el de la otra caja confirma", () => {
  const { pase, errores } = validarRecibido({ desde: FUERTE.cuenta, importe: 100000, fecha: "2026-11-10" }, { caja: CAJA_EZE, origenes: origenesPase(CAJA_EZE, [FUERTE], PERSONAL, TITULAR), quien: "Ezequiel", hoy: "2026-11-10", id: "p", ahora: "x" });
  assert.deepEqual(errores, []);
  assert.deepEqual([pase.pedido, pase.desde, pase.hacia, pase.de_id, pase.de_nombre, pase.para_nombre], [true, FUERTE.cuenta, CAJA_EZE.cuenta, MAYCO, "Mayco", "Ezequiel"]);
  const eze = pasesDe([pase], [CAJA_EZE.cuenta]);
  assert.deepEqual([eze.para_confirmar.length, eze.esperando.length], [0, 1], "no se confirma a sí mismo");
  const titular = pasesDe([pase], [CAJA_MAYCO.cuenta], [CAJA_MAYCO.cuenta, FUERTE.cuenta]);
  assert.deepEqual([titular.para_confirmar.length, titular.esperando.length], [1, 0]);
  assert.ok(validarRecibido({ desde: "nada", importe: 1, fecha: "2026-11-10" }, { caja: CAJA_EZE, origenes: [] }).errores.includes("Elegí de qué caja vino la plata"));
});

/** Mayco es el titular (gerencial); Ezequiel, otro Dueño que no lo es. */
function mockFuerte({ pases = [], anotada = null } = {}) {
  const estado = { pases: [...pases] };
  const ops = [];
  const cajas = [CAJA_EZE, CAJA_MAYCO, FUERTE];
  global.fetch = createFetchMock([
    { match: (u) => u.includes("/rest/v1/accesos_personas"), respond: () => ({ status: 200, body: [{ empleado_id: TITULAR, es_titular: true, modulos_ocultos: [] }, { empleado_id: EZE, es_titular: false, modulos_ocultos: [] }] }) },
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: (u) => ({ status: 200, body: PERSONAL.filter((p) => !/[?&]id=eq\./.test(u) || new RegExp(`[?&]id=eq.${p.id}`).test(u)) }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: (u) => ({ status: 200, body: cajas.filter((c) => !u.includes("responsable_id=eq.") || u.includes(`responsable_id=eq.${c.responsable_id}`)) }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { estado.pases = JSON.parse(o.body).valor.pases; return { status: 201, body: [] }; }
        return { status: 200, body: u.includes("finanzas_pases_caja") ? [{ valor: { pases: estado.pases } }] : [] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") { const b = JSON.parse(o.body); ops.push(...[b].flat()); return { status: 201, body: [{ id: 90, ...[b].flat()[0] }] }; }
        return { status: 200, body: anotada && u.includes("cuenta_debe=eq.") && u.includes("cuenta_haber=eq.") ? [anotada] : [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  return { estado, ops };
}
// Otra empresa: los accesos quedan en memoria un rato, y arriba se leyeron sin titular
const E2 = "44444444-4444-4444-4444-444444444444";
const pedirDueno = async (empleadoId, metodo, body) => {
  const { token: t } = await signAccessToken({ empleadoId, empresaId: E2, legajo: 7, rol: "gerencial" });
  return api[metodo](new Request("http://localhost/api/mi-caja", { method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, ...(body ? { body: JSON.stringify(body) } : {}) }));
};
const RECIBI = { accion: "recibi", cuenta: CAJA_EZE.cuenta, desde: FUERTE.cuenta, importe: 100000, fecha: "2026-11-10" };

test("/api/mi-caja recibi — de la Caja Fuerte confirma solo el titular, y recién ahí se anota", async () => {
  const m = mockFuerte();
  assert.equal((await pedirDueno(EZE, "POST", RECIBI)).status, 200);
  assert.equal(m.ops.length, 0);
  const { id } = m.estado.pases[0];
  assert.equal((await pedirDueno(EZE, "POST", { accion: "recibir", id })).status, 404, "ni el que la recibió ni otro Dueño");
  const d = await (await pedirDueno(MAYCO, "GET")).json();
  assert.deepEqual(d.para_confirmar.map((p) => [p.id, p.pedido, p.desde_nombre, p.para_nombre]), [[id, true, "Caja Fuerte", "Ezequiel"]]);
  // Uno igual mientras espera: pregunta
  const igual = await pedirDueno(EZE, "POST", RECIBI);
  assert.equal(igual.status, 409);
  assert.equal((await igual.json()).parecido, true);
  assert.equal((await pedirDueno(MAYCO, "POST", { accion: "recibir", id })).status, 200);
  assert.equal(m.ops.length, 1);
  assert.deepEqual([m.ops[0].tipo, m.ops[0].cuenta_debe, m.ops[0].cuenta_haber, m.ops[0].total], ["TRANSFERENCIA ENTRE CAJAS", CAJA_EZE.cuenta, FUERTE.cuenta, 100000]);
});

test("/api/mi-caja recibi — el titular de la Caja Fuerte: se anota en el momento", async () => {
  const m = mockFuerte();
  const r = await pedirDueno(MAYCO, "POST", { ...RECIBI, cuenta: CAJA_MAYCO.cuenta });
  assert.equal((await r.json()).directo, true);
  assert.deepEqual([m.ops.length, m.estado.pases.length], [1, 0]);
});

test("/api/mi-caja recibi — el mismo doble toque no pide dos veces; el otro lado no lo carga de nuevo", async () => {
  const m = mockFuerte();
  await pedirDueno(EZE, "POST", { ...RECIBI, desde: CAJA_MAYCO.cuenta, op_id: "op-1" });
  const r = await pedirDueno(EZE, "POST", { ...RECIBI, desde: CAJA_MAYCO.cuenta, op_id: "op-1" });
  assert.equal((await r.json()).ya, true);
  assert.equal(m.estado.pases.length, 1);
  const pasar = await pedirDueno(MAYCO, "POST", { accion: "pasar", cuenta: CAJA_MAYCO.cuenta, hacia: CAJA_EZE.cuenta, importe: 100000, fecha: "2026-11-10" });
  assert.equal(pasar.status, 409);
  assert.match((await pasar.json()).error, /Ezequiel ya anotó/);
});

test("/api/mi-caja — si ya estaba cargado a mano, pregunta antes de anotarlo dos veces", async () => {
  const pase = { id: "p1", estado: "pendiente", pedido: true, desde: FUERTE.cuenta, desde_nombre: "Caja Fuerte", hacia: CAJA_EZE.cuenta, importe: 100000, moneda: "ARS", fecha: "2026-11-10", de_id: MAYCO, de_nombre: "Mayco", para_id: EZE, para_nombre: "Ezequiel" };
  const anotada = { id: 55, fecha: "2026-11-09", total: 100000, descripcion: "De Caja Fuerte a Caja Ezequiel" };
  let m = mockFuerte({ pases: [pase], anotada });
  const r = await pedirDueno(MAYCO, "POST", { accion: "recibir", id: "p1" });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).op_id, 55);
  assert.equal(m.estado.pases[0].estado, "pendiente");
  assert.equal((await pedirDueno(MAYCO, "POST", { accion: "recibir", id: "p1", misma_op: 55 })).status, 200);
  assert.deepEqual([m.ops.length, m.estado.pases[0].estado, m.estado.pases[0].op_id], [0, "recibido", 55]);
  m = mockFuerte({ pases: [pase], anotada });
  assert.equal((await pedirDueno(MAYCO, "POST", { accion: "recibir", id: "p1", igual_confirmado: true })).status, 200);
  assert.equal(m.ops.length, 1);
});

test("Mi caja — recibí de la Caja Fuerte y, del otro lado, confirmar", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    const b = JSON.parse(o.body);
    enviados.push(b);
    if (b.accion === "recibir" && !b.misma_op) return new Response(JSON.stringify({ error: "Ya hay uno igual anotado.", parecido: true, op_id: 55 }), { status: 409 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const datos = {
    hoy: "2026-11-10", conceptos: { gastos: [], ingresos: [{ codigo: "otros_ingresos", nombre: "Otros ingresos", grupo: "Otros" }] },
    cajas: [{ cuenta: CAJA_EZE.cuenta, nombre: "Caja Ezequiel", moneda: "ARS", saldo: 0, para_revisar: 0, movimientos: [], destinos: [], origenes: [{ cuenta: FUERTE.cuenta, nombre: "Caja Fuerte", persona: "Mayco", directo: false }] }],
    para_confirmar: [{ id: "p9", pedido: true, fecha: "2026-11-10", importe: 5000, moneda: "ARS", para_nombre: "Lautaro", desde_nombre: "Caja Ezequiel", desde: CAJA_EZE.cuenta, hacia: "x", nota: "" }],
    esperando: [{ id: "p8", pedido: true, fecha: "2026-11-09", importe: 70, moneda: "ARS", de_nombre: "Mayco", desde_nombre: "Caja Fuerte", desde: FUERTE.cuenta, hacia: CAJA_EZE.cuenta, nota: "" }],
  };
  render(<MiCaja datos={datos} onClose={() => {}} onCambio={() => {}} />);
  assert.ok(screen.getByText(/Esperando que Mayco confirme \$ 70,00 de Caja Fuerte/));
  fireEvent.click(screen.getByRole("button", { name: "✓ Sí, se la pasé" }));
  await waitFor(() => assert.ok(screen.getByRole("button", { name: "Sí, es la misma" })));
  fireEvent.click(screen.getByRole("button", { name: "Sí, es la misma" }));
  await waitFor(() => assert.deepEqual(enviados[1], { accion: "recibir", id: "p9", misma_op: 55 }));
  // Desde "Recibí plata" se llega al mismo lugar
  fireEvent.click(screen.getByRole("button", { name: "➕ Recibí plata" }));
  fireEvent.click(screen.getByRole("button", { name: /Vino de la Caja Fuerte/ }));
  assert.ok(screen.getByText(/A Mayco le llega un aviso/));
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "100.000" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(enviados.length, 3));
  assert.deepEqual([enviados[2].accion, enviados[2].desde, enviados[2].importe], ["recibi", FUERTE.cuenta, 100000]);
  await waitFor(() => assert.ok(screen.getByText(/cuando Mayco confirme que te la pasó/)));
});

test("Mi caja — Otros ingresos: pregunta si vino de otra caja y el detalle es obligatorio (K5)", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  const datos = {
    hoy: "2026-11-10",
    conceptos: { gastos: [], ingresos: [{ codigo: "retazos", nombre: "Venta de retazos o chatarra", grupo: "Otros" }, { codigo: "otros_ingresos", nombre: "Otros ingresos", grupo: "Otros", pide_detalle: true }] },
    cajas: [{ cuenta: CAJA_EZE.cuenta, nombre: "Caja Ezequiel", moneda: "ARS", saldo: 0, para_revisar: 0, movimientos: [], destinos: [], origenes: [{ cuenta: FUERTE.cuenta, nombre: "Caja Fuerte", persona: "Mayco", directo: false }] }],
  };
  render(<MiCaja datos={datos} onClose={() => {}} onCambio={() => {}} />);
  const guardar = () => screen.getByRole("button", { name: "Guardar" });
  fireEvent.click(screen.getByRole("button", { name: "➕ Recibí plata" }));
  fireEvent.click(screen.getByRole("button", { name: "Venta de retazos o chatarra" }));
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "5000" } });
  assert.equal(guardar().disabled, false, "las demás opciones siguen igual");
  fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
  fireEvent.click(screen.getByRole("button", { name: "Otros ingresos" }));
  fireEvent.change(screen.getByLabelText("Detalle"), { target: { value: "premio de la cámara" } });
  assert.equal(guardar().disabled, true, "falta contestar si vino de otra caja");
  fireEvent.click(screen.getByRole("button", { name: "No, vino de afuera" }));
  assert.equal(guardar().disabled, false);
  fireEvent.change(screen.getByLabelText("Detalle"), { target: { value: "x 12" } });
  assert.equal(guardar().disabled, true, "un detalle que no dice nada no alcanza");
  fireEvent.change(screen.getByLabelText("Detalle"), { target: { value: "premio de la cámara" } });
  fireEvent.click(guardar());
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual([enviados[0].concepto, enviados[0].descripcion], ["otros_ingresos", "premio de la cámara"]);
  // "Sí" lleva a Recibí de otra caja
  cleanup();
  render(<MiCaja datos={datos} onClose={() => {}} onCambio={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Recibí plata" }));
  fireEvent.click(screen.getByRole("button", { name: "Otros ingresos" }));
  fireEvent.click(screen.getByRole("button", { name: "Sí, de otra caja" }));
  assert.ok(screen.getByText(/A Mayco le llega un aviso/));
});

// ─── K2 (22/12): pasar plata a la Caja Fuerte y entre cajas propias ───

const CAJA_EZE_2 = { ...CAJA_EZE, cuenta: "01.01.01.001.001.14", nombre: "Caja Obras" };

test("pasé — a la Caja Fuerte confirma el titular; entre dos cajas suyas, en el momento", () => {
  const todas = [CAJA_EZE, CAJA_EZE_2, CAJA_MAYCO, FUERTE];
  assert.deepEqual(destinosPase(CAJA_EZE, todas, PERSONAL, TITULAR).map((d) => [d.etiqueta, d.confirma_id, d.directo]), [
    ["Caja Fuerte", MAYCO, false], ["Caja Obras (tuya)", EZE, true], ["Mayco (Caja Mayco)", MAYCO, false],
  ]);
  assert.equal(destinosPase(CAJA_MAYCO, todas, PERSONAL, TITULAR).find((d) => d.nombre === "Caja Fuerte").directo, true);
  const pase = { id: "p", estado: "pendiente", sin_responsable: true, desde: CAJA_EZE.cuenta, hacia: FUERTE.cuenta, hacia_nombre: "Caja Fuerte", importe: 1, fecha: "2026-11-10" };
  assert.equal(pasesDe([pase], [CAJA_MAYCO.cuenta], [CAJA_MAYCO.cuenta, FUERTE.cuenta]).para_confirmar.length, 1);
  assert.equal(pasesDe([pase], [CAJA_EZE.cuenta]).esperando.length, 1);
});

test("/api/mi-caja pasar — a la Caja Fuerte: espera al titular y recién ahí se anota", async () => {
  const m = mockFuerte();
  const PASAR = { accion: "pasar", cuenta: CAJA_EZE.cuenta, hacia: FUERTE.cuenta, importe: 70000, fecha: "2026-11-10" };
  assert.equal((await pedirDueno(EZE, "POST", PASAR)).status, 200);
  assert.equal(m.ops.length, 0);
  const { id } = m.estado.pases[0];
  assert.equal((await (await pedirDueno(EZE, "POST", PASAR)).json()).parecido, true, "uno igual mientras espera: pregunta");
  assert.equal((await pedirDueno(EZE, "POST", { accion: "recibir", id })).status, 404);
  assert.equal((await pedirDueno(MAYCO, "POST", { accion: "cancelar", id })).status, 404, "cancela el que lo anotó");
  assert.equal((await pedirDueno(MAYCO, "POST", { accion: "recibir", id })).status, 200);
  assert.deepEqual([m.ops.length, m.ops[0].cuenta_debe, m.ops[0].cuenta_haber], [1, FUERTE.cuenta, CAJA_EZE.cuenta]);
  // El titular, de su caja a la Caja Fuerte: en el momento
  const r = await pedirDueno(MAYCO, "POST", { ...PASAR, cuenta: CAJA_MAYCO.cuenta });
  assert.equal((await r.json()).directo, true);
  assert.equal(m.ops.length, 2);
});

test("Mi caja — pasar a la Caja Fuerte y, el titular, confirmar que entró", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  const caja = { cuenta: CAJA_EZE.cuenta, nombre: "Caja Ezequiel", moneda: "ARS", saldo: 0, para_revisar: 0, movimientos: [], origenes: [], destinos: [{ cuenta: FUERTE.cuenta, nombre: "Caja Fuerte", etiqueta: "Caja Fuerte", persona: "Mayco", directo: false, sin_responsable: true }] };
  render(<MiCaja datos={{ hoy: "2026-11-10", conceptos: { gastos: [], ingresos: [] }, cajas: [caja], esperando: [], para_confirmar: [{ id: "p7", sin_responsable: true, fecha: "2026-11-10", importe: 900, moneda: "ARS", de_nombre: "Lautaro", hacia: FUERTE.cuenta, hacia_nombre: "Caja Fuerte", nota: "" }] }} onClose={() => {}} onCambio={() => {}} />);
  assert.ok(screen.getByText(/Lautaro anotó que pasó \$ 900,00 a Caja Fuerte/));
  fireEvent.click(screen.getByRole("button", { name: "✓ Sí, entró" }));
  await waitFor(() => assert.ok(screen.getByText(/ya está en Caja Fuerte/)));
  fireEvent.click(screen.getByRole("button", { name: "⇄ Le pasé plata a…" }));
  assert.ok(screen.getByText(/cuando Mayco confirme que entró en Caja Fuerte/));
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "70.000" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.deepEqual([enviados[1]?.accion, enviados[1]?.hacia, enviados[1]?.importe], ["pasar", FUERTE.cuenta, 70000]));
});

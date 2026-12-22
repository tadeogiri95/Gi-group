// tests/finanzas-pagos.test.jsx — Finanzas, parte F2b (2; migración 175):
// órdenes de pago con varias formas, link para que el CFO apruebe o rechace
// sin usuario, y al pagarla las operaciones y los cheques salen solos.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  validarOrden, generarPago, textoForma, accionesOrden, datosParaCfo, textoWhatsappCfo, htmlOrdenPago, cuentasParaPagar,
  movimientosParaUnir, cambioAlUnir, formasRepetidas, textoFormasRepetidas,
} from "../app/lib/finanzasPagos.js";
import { slugReservado } from "../app/lib/slugs.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/pagos/route.js");
const vistoApi = await import("../app/api/op/visto/route.js");
const { marcarVisto } = await import("../app/lib/ordenPagoCfo.js");
const { default: FinanzasPagos } = await import("../app/components/FinanzasPagos.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const TOKEN = "abcdefghijklmnopqrstuvwxyz012345";
const CUENTAS = [
  { codigo: "01.01.01.002.001", nombre: "Valores A Depositar", activa: true },
  { codigo: "01.01.01.022.001", nombre: "Valores A Depositar - E-Cheq", activa: true },
  { codigo: "02.01.01.001.005", nombre: "E-cheq diferidos a pagar- Bco Credicoop", activa: true },
  { codigo: "02.01.02.001.001", nombre: "Proveedores", activa: true },
];
const TESORERIA = [
  { cuenta: "01.01.01.001.001.01", nombre: "Caja Principal", tipo: "caja", moneda: "ARS", activa: true },
  { cuenta: "01.01.01.001.002", nombre: "Caja Dólares", tipo: "caja", moneda: "USD", activa: true },
  { cuenta: "01.01.01.003.002", nombre: "Banco Credicoop CTA CTE", tipo: "banco", moneda: "ARS", activa: true },
];
const PROVEEDORES = [{ id: 5, nombre: "EGGER ARGENTINA", activo: true }];
const CARTERA = { id: 11, clase: "tercero", tipo: "cheque_fisico", banco: "Bancor", numero: "389", importe: 300000, fecha_pago: "2026-11-20", librador: "Municipalidad", estado: "en_cartera" };
const CTX = { cuentas: CUENTAS, tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [CARTERA] };
const FORMAS = [
  { forma: "efectivo", cuenta: "01.01.01.001.001.01", importe: 100000 },
  { forma: "transferencia", cuenta: "01.01.01.003.002", importe: 200000 },
  { forma: "echeq", importe: 400000, fecha_pago: "2026-12-15" },
  { forma: "cheque_tercero", cheque_id: 11 },
];
const ORDEN = { id: 9, empresa_id: E, numero: 4, proveedor_id: 5, proveedor_nombre: "EGGER ARGENTINA", fecha: "2026-11-09", total: 1000000, estado: "aprobada", facturas: [], notas: null };

// ─── Reglas ───

test("validar — el total es la suma de las formas; el cheque de la cartera trae su importe", () => {
  const { orden, errores } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS, facturas: [{ op_id: 3, fecha: "2026-10-01", detalle: "Factura A 1", importe: 1000000 }] }, CTX);
  assert.deepEqual(errores, []);
  assert.equal(orden.total, 1000000);
  assert.equal(orden.formas[3].importe, 300000);
  assert.equal(orden.formas[2].cuenta, "01.01.01.003.002", "el e-cheq sale del Credicoop");
  assert.equal(orden.formas[0].cuenta_nombre, "Caja Principal");
  assert.equal(orden.facturas.length, 1);
});

test("validar — proveedor, formas, la caja en dólares no y el cheque una sola vez", () => {
  assert.match(validarOrden({ fecha: "2026-11-09", formas: FORMAS }, CTX).errores[0], /proveedor/);
  assert.match(validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: [] }, CTX).errores[0], /con qué/);
  assert.match(validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: [{ forma: "efectivo", cuenta: "01.01.01.001.002", importe: 5 }] }, CTX).errores[0], /caja/);
  assert.match(validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: [{ forma: "cheque_tercero", cheque_id: 11 }, { forma: "cheque_tercero", cheque_id: 11 }] }, CTX).errores[0], /ya está/);
  assert.match(validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: [{ forma: "echeq", importe: 5 }] }, CTX).errores[0], /fecha de pago/);
  assert.match(validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: [{ forma: "cheque_tercero", cheque_id: 11 }] }, { ...CTX, cheques: [{ ...CARTERA, estado: "depositado" }] }).errores[0], /cartera/);
  assert.equal(cuentasParaPagar(TESORERIA).cajas.length, 1);
});

test("estados — qué se puede hacer en cada uno", () => {
  // 13/11: se paga sin esperar al CFO; mandárselo es solo para que sepa
  for (const e of ["borrador", "para_aprobar", "aprobada", "rechazada"]) assert.deepEqual(accionesOrden(e), ["pagar", "marcar_pagada", "mandar", "anular"], e);
  assert.deepEqual(accionesOrden("pagada"), ["mandar", "anular"]);
  // 23/11: la marcada pagada sin registrar todavía se puede registrar
  assert.deepEqual(accionesOrden("pagada", { estado: "pagada", generado: { sin_registro: true } }), ["pagar", "mandar", "anular"]);
  assert.deepEqual(accionesOrden("anulada"), []);
  assert.ok(slugReservado("op"), "/op/ no puede ser el slug de una empresa");
});

test("pagar — efectivo y transferencia contra Proveedores, el e-cheq nuevo y el cheque a entregar", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS }, CTX);
  const plan = generarPago({ ...ORDEN, ...orden }, CTX, "2026-11-10");
  assert.equal(plan.error, undefined);
  assert.deepEqual(plan.operaciones.map((o) => [o.tipo, o.cuenta_debe, o.cuenta_haber, o.total, o.origen, o.origen_id]), [
    ["PAGO A PROVEEDORES", "02.01.02.001.001", "01.01.01.001.001.01", 100000, "orden_pago", "9:0"],
    ["PAGO A PROVEEDORES", "02.01.02.001.001", "01.01.01.003.002", 200000, "orden_pago", "9:1"],
  ]);
  assert.equal(plan.operaciones[0].referencia, "OP 4");
  assert.deepEqual([plan.emitir[0].banco, plan.emitir[0].estado, plan.emitir[0].origen, plan.emitir[0].fecha_pago, plan.emitir[0].proveedor_id], ["Credicoop", "pendiente", "pago", "2026-12-15", 5]);
  assert.deepEqual(plan.entregar, [{ cheque_id: 11 }]);
  assert.match(generarPago(ORDEN, { ...CTX, cuentas: [] }, "2026-11-10").error, /Proveedores/);
});

test("CFO — ve qué se paga y con qué, sin cuentas; el WhatsApp lleva el link", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS }, CTX);
  const o = { ...ORDEN, ...orden, estado: "para_aprobar", token: TOKEN };
  const d = datosParaCfo(o, { nombre: "Gi amoblamientos", logo_url: "javascript:x" });
  assert.equal(d.empresa.logo, null);
  assert.equal(JSON.stringify(d).includes("02.01.02"), false, "sin códigos de cuenta");
  assert.equal(JSON.stringify(d).includes(TOKEN), false);
  assert.match(d.formas[3].texto, /Bancor N° 389 · vence el 20\/11\/26/);
  const w = textoWhatsappCfo(o, `https://x/op/${TOKEN}`, { empresa: "Gi", cfo: "Juan" });
  assert.match(w, /Hola Juan/);
  assert.match(w, /firmar en el banco/);
  assert.equal(/aprob/i.test(w), false, "el CFO ya no aprueba");
  assert.match(w, new RegExp(`https://x/op/${TOKEN}`));
  assert.match(textoForma({ forma: "echeq", fecha_pago: "2026-12-15" }), /E-cheq Credicoop · vence el 15\/12\/26/);
  assert.match(htmlOrdenPago({ empresa: {}, orden: { ...o, proveedor_nombre: "<b>x</b>" } }), /&lt;b&gt;x&lt;\/b&gt;/);
});

test("migración 175 — fin_ordenes_pago con RLS solo Dueño y sin delete", () => {
  const sql = readFileSync(new URL("../supabase/migrations/175_finanzas_ordenes_pago.sql", import.meta.url), "utf8");
  assert.match(sql, /do \$mig\$/);
  assert.match(sql, /create table if not exists public\.fin_ordenes_pago/);
  assert.match(sql, /token\s+text unique/);
  assert.match(sql, /->>'rol'\) = 'gerencial'/);
  assert.doesNotMatch(sql, /grant[^;]*delete[^;]*fin_ordenes_pago/);
});

// ─── Servidor ───

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
}
const pedir = async (rol, metodo, body, query = "") => api[metodo](new Request(`http://localhost/api/finanzas/pagos${query}`, {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));

function mockApi({ ordenes: lista = [], cheques = [CARTERA], sin175 = false, enBanco = [] } = {}) {
  const escrito = [];
  // Copia: lo que se escribe en una orden queda (06/12, ✏ Corregir la cambia dos veces)
  const ordenes = lista.map((x) => ({ ...x }));
  let opId = 70;
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ nombre: "Gi", plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Tadeo", legajo: 7 }] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [{ valor: { nombre: "Juan", telefono: "351 555 1234" } }] }) },
    { match: (u) => u.includes("/rest/v1/push_tokens"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_ordenes_pago"),
      respond: (u, o) => {
        if (sin175) return { status: 404, body: { code: "42P01", message: 'relation "public.fin_ordenes_pago" does not exist' } };
        if (o?.method === "POST" || o?.method === "PATCH") {
          const body = JSON.parse(o.body);
          escrito.push({ tabla: "fin_ordenes_pago", url: u, metodo: o.method, body });
          if (o.method === "POST") return { status: 201, body: [{ id: 9, ...body }] };
          const or = ordenes.find((x) => u.includes(`id=eq.${x.id}&`));
          if (!or || (/estado=eq\./.test(u) && !u.includes(`estado=eq.${or.estado}&`) && !u.endsWith(`estado=eq.${or.estado}`))) return { status: 200, body: [] };
          Object.assign(or, body);
          return { status: 200, body: [{ ...or }] };
        }
        if (u.includes("token=eq.")) return { status: 200, body: ordenes.filter((x) => x.token && u.includes(`token=eq.${x.token}`)) };
        if (u.includes("order=numero.desc&limit=1")) return { status: 200, body: ordenes.slice(0, 1) };
        return { status: 200, body: /[?&]id=eq\./.test(u) ? ordenes.filter((x) => u.includes(`id=eq.${x.id}&`)) : ordenes };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_cheques"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") {
          const body = JSON.parse(o.body);
          escrito.push({ tabla: "fin_cheques", url: u, metodo: o.method, body });
          if (o.method === "POST") return { status: 201, body: [{ id: 60, ...body }] };
          const ch = cheques.find((c) => u.includes(`id=eq.${c.id}&`)) || { id: 60, estado: "pendiente" };
          if (/estado=eq\./.test(u) && !u.includes(`estado=eq.${ch.estado}`)) return { status: 200, body: [] };
          return { status: 200, body: [{ ...ch, ...body }] };
        }
        if (u.includes("id=in.")) return { status: 200, body: cheques };
        return { status: 200, body: cheques.filter((c) => c.estado === "en_cartera") };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        // Lo que ya está en las cajas y bancos (el extracto)
        if (!o?.method || o.method === "GET") return { status: 200, body: enBanco };
        const body = o?.body ? JSON.parse(o.body) : null;
        if (o.method === "PATCH") {
          escrito.push({ tabla: "fin_operaciones", url: u, metodo: "PATCH", body });
          const ya = enBanco.find((x) => u.includes(`id=eq.${x.id}&`));
          return { status: 200, body: [{ ...(ya || { id: Number(u.match(/id=eq\.(\d+)/)?.[1]) }), ...body }] };
        }
        escrito.push({ tabla: "fin_operaciones", url: u, metodo: o?.method || "GET", body });
        const lista = Array.isArray(body) ? body : [body];
        return { status: 201, body: lista.map((b) => ({ id: opId++, ...b })) };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: PROVEEDORES }) },
  ]);
  return { escrito };
}

test("/api/finanzas/pagos — solo el Dueño; sin la 175 avisa", async () => {
  const { escrito } = mockApi();
  for (const rol of ["administrativo", "operativo"]) {
    assert.equal((await pedir(rol, "GET")).status, 403, rol);
    assert.equal((await pedir(rol, "POST", { accion: "pagar", id: 9 })).status, 403, rol);
  }
  assert.equal(escrito.length, 0);
  mockApi({ sin175: true });
  const res = await pedir("gerencial", "GET");
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 175/);
});

test("/api/finanzas/pagos — crear y mandar: número siguiente, link largo para el CFO", async () => {
  const { escrito } = mockApi({ ordenes: [{ ...ORDEN, numero: 3 }] });
  const res = await pedir("gerencial", "POST", { accion: "crear", mandar: true, orden: { proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS } });
  assert.equal(res.status, 200);
  const d = await res.json();
  const [ins] = escrito;
  assert.deepEqual([ins.body.numero, ins.body.estado, ins.body.total, ins.body.cargada_por_nombre], [4, "para_aprobar", 1000000, "Tadeo"]);
  assert.ok(ins.body.token.length >= 30);
  assert.equal(d.url, `http://localhost/op/${ins.body.token}`);
  assert.equal(escrito.filter((x) => x.tabla !== "fin_ordenes_pago").length, 0, "crear no mueve plata");
});

test("/api/finanzas/pagos — pagar sin esperar al CFO; genera operaciones, e-cheq y entrega el cheque", async () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS }, CTX);
  mockApi({ ordenes: [{ ...ORDEN, ...orden, estado: "pagada" }] });
  const otraVez = await pedir("gerencial", "POST", { accion: "pagar", id: 9, fecha: "2026-11-10" });
  assert.equal(otraVez.status, 400);
  assert.match((await otraVez.json()).error, /ya está pagada/);

  const { escrito } = mockApi({ ordenes: [{ ...ORDEN, ...orden, estado: "borrador", token: null }] });
  const res = await pedir("gerencial", "POST", { accion: "pagar", id: 9, fecha: "2026-11-10" });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const marca = escrito[0];
  assert.match(marca.url, /estado=eq\.borrador/, "se marca primero, para no pagar dos veces");
  assert.equal(marca.body.estado, "pagada");
  assert.equal("token" in marca.body, false, "el link del CFO sigue sirviendo");
  const ops = escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "POST").flatMap((x) => (Array.isArray(x.body) ? x.body : [x.body]));
  assert.deepEqual(ops.map((o) => o.tipo), ["PAGO A PROVEEDORES", "PAGO A PROVEEDORES", "PAGO A PROVEEDORES", "PAGO A PROVEEDORES"]);
  const nuevo = escrito.find((x) => x.tabla === "fin_cheques" && x.metodo === "POST");
  assert.equal(nuevo.body.origen, "pago");
  const entrega = escrito.find((x) => x.tabla === "fin_cheques" && x.url.includes("id=eq.11&") && x.body.estado === "entregado");
  assert.match(entrega.url, /estado=eq\.en_cartera/);
  const { generado } = await res.json();
  assert.deepEqual([generado.operaciones.length, generado.cheques_emitidos, generado.cheques_entregados], [2, [60], [11]]);
});

test("/api/finanzas/pagos — 23/11: marcar pagada sin registrar no crea movimientos ni cheques; después se puede registrar", async () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS }, CTX);
  const { escrito } = mockApi({ ordenes: [{ ...ORDEN, ...orden, estado: "para_aprobar" }] });
  const res = await pedir("gerencial", "POST", { accion: "marcar_pagada", id: 9, fecha: "2026-11-10" });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.deepEqual(escrito.map((x) => x.tabla), ["fin_ordenes_pago"], "solo cambia la orden");
  const [marca] = escrito;
  assert.match(marca.url, /estado=eq\.para_aprobar/);
  assert.deepEqual([marca.body.estado, marca.body.pagada_fecha, marca.body.pagada_por_nombre, marca.body.generado.sin_registro], ["pagada", "2026-11-10", "Tadeo", true]);

  const marcada = { ...ORDEN, ...orden, estado: "pagada", pagada_fecha: "2026-11-10", generado: marca.body.generado };
  mockApi({ ordenes: [marcada] });
  const otraVez = await pedir("gerencial", "POST", { accion: "marcar_pagada", id: 9 });
  assert.equal(otraVez.status, 400);
  assert.match((await otraVez.json()).error, /ya está pagada/);

  const r2 = mockApi({ ordenes: [marcada] });
  const reg = await pedir("gerencial", "POST", { accion: "pagar", id: 9 });
  assert.equal(reg.status, 200, JSON.stringify(await reg.clone().json()));
  const [toma] = r2.escrito;
  assert.match(toma.url, /estado=eq\.pagada&generado->>sin_registro=eq\.true/, "dos clics no registran dos veces");
  assert.equal(toma.body.generado.sin_registro, undefined);
  const ops = r2.escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "POST").flatMap((x) => (Array.isArray(x.body) ? x.body : [x.body]));
  assert.ok(ops.length > 0 && ops.every((o) => o.fecha === "2026-11-10"), "se registra con la fecha en que se marcó");

  const r3 = mockApi({ ordenes: [marcada] });
  const anu = await pedir("gerencial", "POST", { accion: "anular", id: 9 });
  assert.equal(anu.status, 200);
  assert.deepEqual(r3.escrito.map((x) => x.tabla), ["fin_ordenes_pago"], "anular una marcada no tiene nada que deshacer");
});

test("pantalla — 23/11: ✓ Marcar pagada (sin registrar) y la orden marcada lo avisa", async () => {
  const sinPagar = { ...ORDEN, estado: "borrador", formas: [{ forma: "transferencia", importe: 1000000, cuenta_nombre: "Banco Credicoop" }] };
  const datos = { tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [], empresa: { nombre: "Gi" }, cfo: { nombre: "Juan", telefono: "" }, links: {}, ordenes: [sinPagar] };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true, orden: { ...sinPagar, estado: "pagada" } }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  render(<FinanzasPagos />);
  fireEvent.click(await screen.findByText("EGGER ARGENTINA"));
  assert.ok(screen.getByText(/no crea movimientos, ni e-cheq, ni entrega cheques de terceros/));
  fireEvent.click(await screen.findByRole("button", { name: "✓ Marcar pagada (sin registrar)" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual([enviados[0].accion, enviados[0].id], ["marcar_pagada", 9]);
  cleanup();

  datos.ordenes = [{ ...sinPagar, estado: "pagada", pagada_fecha: "2026-11-10", pagada_por_nombre: "Tadeo", generado: { sin_registro: true } }];
  render(<FinanzasPagos />);
  fireEvent.click(await screen.findByRole("button", { name: /^Pagadas/ }));
  assert.ok(await screen.findByText(/· sin registrar/));
  fireEvent.click(screen.getByText("EGGER ARGENTINA"));
  assert.ok(await screen.findByText(/Marcada pagada el .* por Tadeo, sin registrar/));
  assert.ok(screen.getByRole("button", { name: "💸 Registrar pago" }), "todavía se puede registrar a mano");
  assert.equal(screen.queryByRole("button", { name: "✓ Marcar pagada (sin registrar)" }), null);
});

test("/api/finanzas/pagos — anular una pagada deshace todo; no si el e-cheq ya se debitó", async () => {
  const pagada = { ...ORDEN, estado: "pagada", generado: { operaciones: [70, 71], cheques_emitidos: [60], cheques_entregados: [11] } };
  const { escrito } = mockApi({ ordenes: [pagada], cheques: [{ id: 60, clase: "propio", estado: "pendiente", op_alta_id: 72 }, { ...CARTERA, estado: "entregado", op_cierre_id: 73 }] });
  const res = await pedir("gerencial", "POST", { accion: "anular", id: 9 });
  assert.equal(res.status, 200);
  const anuladas = escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "PATCH").map((x) => Number(x.url.match(/id=eq\.(\d+)/)[1]));
  assert.deepEqual(anuladas.sort(), [70, 71, 72, 73]);
  assert.ok(escrito.some((x) => x.tabla === "fin_cheques" && x.url.includes("id=eq.60&") && x.body.estado === "anulado"));
  assert.ok(escrito.some((x) => x.tabla === "fin_cheques" && x.url.includes("id=eq.11&") && x.body.estado === "en_cartera"));

  const r2 = mockApi({ ordenes: [pagada], cheques: [{ id: 60, clase: "propio", numero: "77", estado: "debitado" }] });
  const mal = await pedir("gerencial", "POST", { accion: "anular", id: 9 });
  assert.equal(mal.status, 400);
  assert.match((await mal.json()).error, /ya se debitó/);
  assert.equal(r2.escrito.length, 0);
});

test("CFO — 👍 Visto: avisa sin cambiar el pago; una pagada sigue pagada; link de anulada no sirve", async () => {
  const mandada = { ...ORDEN, estado: "para_aprobar", token: TOKEN, decidida_at: null };
  const { escrito } = mockApi({ ordenes: [mandada] });
  const r = await marcarVisto(TOKEN, { nombre: "Juan" }, { messaging: { send: async () => {} } });
  assert.equal(r.ok, true);
  assert.deepEqual([r.estado, r.visto.por], ["aprobada", "Juan"]);
  const p = escrito.find((x) => x.tabla === "fin_ordenes_pago");
  assert.match(p.url, /estado=eq\.para_aprobar&token=eq\./);
  assert.deepEqual([p.body.estado, p.body.decidida_por_nombre], ["aprobada", "Juan"]);

  const pagada = mockApi({ ordenes: [{ ...mandada, estado: "pagada" }] });
  assert.equal((await marcarVisto(TOKEN, { nombre: "Juan" }, { messaging: { send: async () => {} } })).estado, "pagada");
  assert.equal(pagada.escrito.find((x) => x.tabla === "fin_ordenes_pago").body.estado, "pagada");

  const yaVista = mockApi({ ordenes: [{ ...mandada, estado: "aprobada", decidida_at: "2026-11-12T10:00:00Z", decidida_por_nombre: "Juan" }] });
  assert.deepEqual((await marcarVisto(TOKEN)).visto.por, "Juan");
  assert.equal(yaVista.escrito.length, 0, "dos veces no escribe de nuevo");

  mockApi({ ordenes: [{ ...mandada, estado: "anulada" }] });
  assert.equal((await marcarVisto(TOKEN)).status, 404);
  mockApi({ ordenes: [] });
  assert.equal((await marcarVisto("corto")).status, 404);
  const res = await vistoApi.POST(new Request("http://localhost/api/op/visto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: TOKEN }) }));
  assert.equal(res.status, 404);
});

// ─── Pantalla ───

test("pantalla — lista las órdenes y arma una nueva con el total de las formas", async () => {
  const datos = {
    tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [CARTERA], empresa: { nombre: "Gi" }, cfo: { nombre: "Juan", telefono: "" }, links: {},
    ordenes: [{ ...ORDEN, formas: [{ forma: "efectivo", importe: 1000000, cuenta_nombre: "Caja Principal" }] }],
  };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { const b = JSON.parse(o.body); enviados.push(b); return new Response(JSON.stringify({ ok: true, orden: { id: 10, numero: 5, ...b.orden } }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  render(<FinanzasPagos />);
  assert.ok(await screen.findByText("EGGER ARGENTINA"));
  assert.ok(screen.getByText(/CFO \(solo le avisamos\):/));
  fireEvent.click(screen.getByRole("button", { name: "+ Orden de pago" }));
  fireEvent.focus(await screen.findByLabelText("Proveedor"));
  await screen.findByRole("option", { name: "EGGER ARGENTINA" });
  fireEvent.change(screen.getByLabelText("Proveedor"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Efectivo" }));
  fireEvent.change(screen.getByLabelText("Importe en Efectivo"), { target: { value: "1.500,50" } });
  assert.ok(screen.getByText("$ 1.500,50"));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  const [b] = enviados;
  assert.deepEqual([b.accion, b.mandar, b.orden.proveedor_id, b.orden.formas[0].importe, b.orden.formas[0].cuenta], ["crear", false, 5, 1500.5, "01.01.01.001.001.01"]);
});

test("pantalla — una orden sin mandar al CFO ya se puede pagar (💸 Registrar pago)", async () => {
  const datos = {
    tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [], empresa: { nombre: "Gi" }, cfo: { nombre: "Juan", telefono: "" }, links: {},
    ordenes: [{ ...ORDEN, estado: "borrador", formas: [{ forma: "efectivo", importe: 1000000, cuenta_nombre: "Caja Principal" }] }],
  };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true, orden: { ...ORDEN, estado: "pagada" } }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  render(<FinanzasPagos />);
  fireEvent.click(await screen.findByText("EGGER ARGENTINA"));
  fireEvent.click(await screen.findByRole("button", { name: "💸 Registrar pago" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual([enviados[0].accion, enviados[0].id], ["pagar", 9]);
  assert.equal(screen.queryByText(/Aprobar|aprobad/), null);
});

// ─── 19/11: la orden se une con lo que ya trajo el extracto ───

const BANCO = "01.01.01.003.002";
const SALIDA = (id, extra = {}) => ({ id, fecha: "2026-11-11", tipo: "TRANSFERENCIA", total: 200000, total_ars: 200000, cuenta_debe: "05.09.09.001.001", cuenta_haber: BANCO, proveedor_id: null, entidad: "", referencia: null, descripcion: "TRANSF. EGGER", origen: "banco", ...extra });

test("movimientosParaUnir — uno solo se une solo; varios se preguntan; no otro proveedor, otra orden ni lejos", () => {
  const pago = { fecha: "2026-11-10", total: 200000, total_ars: 200000, cuenta_haber: BANCO };
  const uno = movimientosParaUnir([pago], [SALIDA(1)], { proveedorId: 5 });
  assert.equal(uno.unir.get(0)?.id, 1);
  assert.equal(uno.dudas.length, 0);
  const fuera = [
    SALIDA(2, { proveedor_id: 8 }), SALIDA(3, { referencia: "OP 2" }), SALIDA(4, { fecha: "2026-11-20" }),
    SALIDA(5, { total: 200000.5, total_ars: 200000.5 }), SALIDA(6, { cuenta_haber: "01.01.01.001.001.01" }), SALIDA(7, { origen: "plazo_fijo" }),
    SALIDA(8, { anulada_at: "2026-11-12" }), SALIDA(9, { cuenta_haber: "05.01", cuenta_debe: BANCO }),
  ];
  const nada = movimientosParaUnir([pago], fuera, { proveedorId: 5 });
  assert.deepEqual([nada.unir.size, nada.dudas.length], [0, 0]);
  const varios = movimientosParaUnir([pago], [SALIDA(1), SALIDA(2, { fecha: "2026-11-09" })], { proveedorId: 5 });
  assert.equal(varios.unir.size, 0);
  assert.deepEqual(varios.dudas[0].opciones.map((o) => o.id), [1, 2]);
  assert.equal(movimientosParaUnir([pago], [SALIDA(1), SALIDA(2)], { proveedorId: 5, elegidas: { 0: 2 } }).unir.get(0).id, 2);
  assert.equal(movimientosParaUnir([pago], [SALIDA(1), SALIDA(2)], { proveedorId: 5, elegidas: { 0: "nueva" } }).unir.size, 0);
  const dos = movimientosParaUnir([pago, pago], [SALIDA(1)], { proveedorId: 5 });
  assert.deepEqual([dos.unir.size, dos.unir.has(0)], [1, true], "un movimiento sirve para un solo pago");
});

test("cambioAlUnir — queda contra Proveedores con el proveedor y la orden; guarda cómo estaba", () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS }, CTX);
  const pago = generarPago({ ...ORDEN, ...orden }, CTX, "2026-11-10").operaciones[1];
  const c = cambioAlUnir(SALIDA(1), pago);
  assert.deepEqual([c.cambios.cuenta_debe, c.cambios.proveedor_id, c.cambios.referencia, c.cambios.tipo], ["02.01.02.001.001", 5, "OP 4", "PAGO A PROVEEDORES"]);
  assert.match(c.cambios.descripcion, /Orden de pago N° 4 .* · TRANSF\. EGGER/);
  assert.deepEqual(c.antes, { tipo: "TRANSFERENCIA", cuenta_debe: "05.09.09.001.001", proveedor_id: null, entidad: "", referencia: null, descripcion: "TRANSF. EGGER" });
});

test("/api/finanzas/pagos — pagar se une con el extracto; con varios pregunta; anular lo deja como estaba", async () => {
  const { orden } = validarOrden({ proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS }, CTX);
  const libre = { ...ORDEN, ...orden, estado: "borrador", token: null };
  const { escrito } = mockApi({ ordenes: [libre], enBanco: [SALIDA(1)] });
  const res = await pedir("gerencial", "POST", { accion: "pagar", id: 9, fecha: "2026-11-10" });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const d = await res.json();
  assert.equal(d.unidas, 1);
  const nuevas = escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "POST").flatMap((x) => (Array.isArray(x.body) ? x.body : [x.body]));
  assert.equal(nuevas.some((o) => o.origen_id === "9:1"), false, "la transferencia no se carga otra vez");
  assert.equal(nuevas.some((o) => o.origen_id === "9:0"), true, "el efectivo sí");
  const union = escrito.find((x) => x.tabla === "fin_operaciones" && x.metodo === "PATCH");
  assert.match(union.url, /id=eq\.1&/);
  assert.deepEqual([union.body.cuenta_debe, union.body.proveedor_id], ["02.01.02.001.001", 5]);
  assert.deepEqual(d.generado.unidas.map((u) => [u.id, u.antes.cuenta_debe]), [[1, "05.09.09.001.001"]]);

  const varios = mockApi({ ordenes: [libre], enBanco: [SALIDA(1), SALIDA(2, { fecha: "2026-11-12" })] });
  const r2 = await pedir("gerencial", "POST", { accion: "pagar", id: 9, fecha: "2026-11-10" });
  assert.equal(r2.status, 409);
  const j2 = await r2.json();
  assert.deepEqual(j2.elegir.map((x) => [x.i, x.opciones.map((o) => o.id)]), [[1, [1, 2]]]);
  assert.equal(varios.escrito.length, 0, "no se tocó nada");
  const r3 = await pedir("gerencial", "POST", { accion: "pagar", id: 9, fecha: "2026-11-10", unir: { 1: 2 } });
  assert.equal(r3.status, 200);
  assert.ok(varios.escrito.some((x) => x.metodo === "PATCH" && x.tabla === "fin_operaciones" && x.url.includes("id=eq.2&")));

  const pagada = { ...ORDEN, estado: "pagada", generado: { operaciones: [70], cheques_emitidos: [], cheques_entregados: [], unidas: [{ id: 1, antes: { tipo: "TRANSFERENCIA", cuenta_debe: "05.09.09.001.001", proveedor_id: null, entidad: "", referencia: null, descripcion: "TRANSF. EGGER" } }] } };
  const an = mockApi({ ordenes: [pagada], cheques: [] });
  assert.equal((await pedir("gerencial", "POST", { accion: "anular", id: 9 })).status, 200);
  const patches = an.escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "PATCH");
  assert.ok(patches.some((x) => x.url.includes("id=eq.70&") && x.body.anulada_at), "lo que cargó la orden se anula");
  const vuelta = patches.find((x) => x.url.includes("id=eq.1&"));
  assert.equal(vuelta.body.anulada_at, undefined, "el renglón del banco no se anula");
  assert.deepEqual([vuelta.body.cuenta_debe, vuelta.body.descripcion], ["05.09.09.001.001", "TRANSF. EGGER"]);
});

test("pantalla — si hay varios movimientos del banco, se elige cuál es el pago", async () => {
  const datos = {
    tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [], empresa: { nombre: "Gi" }, cfo: { nombre: "Juan", telefono: "" }, links: {},
    ordenes: [{ ...ORDEN, estado: "borrador", formas: [{ forma: "transferencia", importe: 200000, cuenta: BANCO, cuenta_nombre: "Banco Credicoop CTA CTE" }] }],
  };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") {
      const b = JSON.parse(o.body);
      enviados.push(b);
      if (!b.unir) return new Response(JSON.stringify({ error: "Hay más de un movimiento", elegir: [{ i: 0, importe: 200000, opciones: [{ id: 1, fecha: "2026-11-11", tipo: "TRANSFERENCIA", descripcion: "TRANSF. EGGER" }, { id: 2, fecha: "2026-11-12", tipo: "TRANSFERENCIA", descripcion: "TRANSF. OTRA" }] }] }), { status: 409 });
      return new Response(JSON.stringify({ ok: true, unidas: 1, orden: { ...ORDEN, estado: "pagada" } }), { status: 200 });
    }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  render(<FinanzasPagos />);
  fireEvent.click(await screen.findByText("EGGER ARGENTINA"));
  fireEvent.click(await screen.findByRole("button", { name: "💸 Registrar pago" }));
  const grupo = await screen.findByRole("group", { name: "Qué movimiento del banco es este pago" });
  assert.match(grupo.textContent, /TRANSF\. OTRA/);
  fireEvent.click(screen.getByLabelText(/TRANSF\. OTRA/));
  fireEvent.click(screen.getByRole("button", { name: "💸 Registrar pago" }));
  await waitFor(() => assert.equal(enviados.length, 2));
  assert.deepEqual(enviados[1].unir, { 0: "2" });
});

// ─── 19/11 (migración 198): facturas y presupuestos adjuntos a la orden ───

const BASE_ADJ = `https://test.supabase.co/storage/v1/object/public/reportes-obra/${E}/`;
const FACTURA_PDF = { url: `${BASE_ADJ}0b9e3c1a-1111-4222-8333-444455556666.pdf`, nombre: "Factura A 0003-0001234.pdf" };
const PRESUPUESTO = { url: `${BASE_ADJ}0b9e3c1a-1111-4222-8333-444455557777.jpg`, nombre: "Presupuesto" };

test("adjuntos de la orden — se ven en el link del CFO, el resumen y el PDF (solo https)", async () => {
  const { adjuntosDe } = await import("../app/lib/finanzasPagos.js");
  const { datosResumenParaCfo } = await import("../app/lib/finanzasResumenPago.js");
  const o = { ...ORDEN, adjuntos: [FACTURA_PDF, PRESUPUESTO, { url: "javascript:alert(1)", nombre: "malo" }] };
  assert.deepEqual(adjuntosDe(o).map((a) => [a.nombre, a.tipo]), [["Factura A 0003-0001234.pdf", "pdf"], ["Presupuesto", "foto"]]);
  assert.deepEqual(adjuntosDe({}), []);
  assert.equal(datosParaCfo(o).adjuntos.length, 2);
  assert.equal(datosResumenParaCfo({ numero: 1 }, [o]).ordenes[0].adjuntos.length, 2);
  const html = htmlOrdenPago({ empresa: {}, orden: o });
  assert.match(html, /Facturas y presupuestos adjuntos/);
  assert.match(html, /Factura A 0003-0001234\.pdf/);
  assert.doesNotMatch(html, /javascript:/);
});

test("migración 198 — adjuntos jsonb, lista de hasta 10, en el chequeo de la base", async () => {
  const sql = readFileSync(new URL("../supabase/migrations/198_adjuntos_orden_pago.sql", import.meta.url), "utf8");
  assert.match(sql, /do \$mig\$/);
  assert.match(sql, /add column if not exists adjuntos jsonb not null default '\[\]'::jsonb/);
  assert.match(sql, /jsonb_array_length\(adjuntos\) <= 10/);
  const { MIGRACIONES } = await import("../app/lib/esquemaMigraciones.js");
  assert.ok(MIGRACIONES.some((m) => m.n === 198 && m.tablas.fin_ordenes_pago.includes("adjuntos")));
});

test("/api/finanzas/pagos — crear con la factura adjunta; archivos de afuera no", async () => {
  let { escrito } = mockApi({ ordenes: [{ ...ORDEN, numero: 3 }] });
  let res = await pedir("gerencial", "POST", { accion: "crear", orden: { proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS, adjuntos: [FACTURA_PDF, FACTURA_PDF, PRESUPUESTO] } });
  assert.equal(res.status, 200);
  assert.deepEqual(escrito[0].body.adjuntos.map((a) => [a.nombre, a.tipo]), [["Factura A 0003-0001234.pdf", "pdf"], ["Presupuesto", "foto"]], "sin repetir");

  ({ escrito } = mockApi({ ordenes: [{ ...ORDEN, numero: 3 }] }));
  res = await pedir("gerencial", "POST", { accion: "crear", orden: { proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS, adjuntos: [{ url: "https://otro.com/x.pdf" }] } });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Un archivo no es válido/);
  assert.equal(escrito.length, 0);

  ({ escrito } = mockApi({ ordenes: [{ ...ORDEN, numero: 3 }] }));
  res = await pedir("gerencial", "POST", { accion: "crear", orden: { proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS } });
  assert.equal("adjuntos" in escrito[0].body, false, "sin adjuntos no manda la columna (anda sin la 198)");
});

test("/api/finanzas/pagos — cambiar los adjuntos de una orden; sin la 198 avisa", async () => {
  let { escrito } = mockApi({ ordenes: [{ ...ORDEN, estado: "pagada" }] });
  let res = await pedir("gerencial", "POST", { accion: "adjuntos", id: 9, lista: [PRESUPUESTO] });
  assert.equal(res.status, 200);
  assert.deepEqual(escrito[0].body.adjuntos, [{ ...PRESUPUESTO, tipo: "foto" }], "también en una pagada");

  mockApi({ ordenes: [{ ...ORDEN, estado: "anulada" }] });
  res = await pedir("gerencial", "POST", { accion: "adjuntos", id: 9, lista: [] });
  assert.equal(res.status, 400);

  // Sin la columna: el PATCH falla y se avisa qué migración correr
  ({ escrito } = mockApi({ ordenes: [{ ...ORDEN }] }));
  const original = global.fetch;
  global.fetch = async (url, o = {}) => {
    if (String(url).includes("/rest/v1/fin_ordenes_pago") && (o.method === "PATCH" || o.method === "POST") && String(o.body).includes("adjuntos")) {
      return new Response(JSON.stringify({ code: "PGRST204", message: "Could not find the 'adjuntos' column of 'fin_ordenes_pago' in the schema cache" }), { status: 400 });
    }
    return original(url, o);
  };
  res = await pedir("gerencial", "POST", { accion: "adjuntos", id: 9, lista: [PRESUPUESTO] });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /migración 198/);
  res = await pedir("gerencial", "POST", { accion: "crear", orden: { proveedor_id: 5, fecha: "2026-11-09", formas: FORMAS, adjuntos: [PRESUPUESTO] } });
  assert.equal(res.status, 200, "la orden se guarda igual");
  assert.match((await res.json()).aviso, /migración 198/);
  assert.equal("adjuntos" in escrito.at(-1).body, false);
});

// ─── 06/12: ✏ Corregir una orden de pago ───

test("/api/finanzas/pagos — corregir una sin pagar: la misma orden con lo nuevo; un error no escribe nada", async () => {
  const { escrito } = mockApi({ ordenes: [{ ...ORDEN, estado: "borrador", token: TOKEN }] });
  const res = await pedir("gerencial", "POST", { accion: "corregir", id: 9, orden: { proveedor_id: 5, fecha: "2026-11-12", formas: [{ forma: "efectivo", cuenta: "01.01.01.001.001.01", importe: 1500 }] } });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const d = await res.json();
  assert.equal(d.pagar_de_nuevo, undefined);
  assert.equal(escrito.length, 1, "solo cambia la orden");
  const [p] = escrito;
  assert.match(p.url, /id=eq\.9&.*estado=eq\.borrador/);
  assert.deepEqual([p.body.total, p.body.fecha, "estado" in p.body, "token" in p.body, "numero" in p.body], [1500, "2026-11-12", false, false, false]);

  const r2 = mockApi({ ordenes: [{ ...ORDEN, estado: "borrador" }] });
  const mal = await pedir("gerencial", "POST", { accion: "corregir", id: 9, orden: { proveedor_id: 5, fecha: "2026-11-12", formas: [] } });
  assert.equal(mal.status, 400);
  assert.equal(r2.escrito.length, 0);

  mockApi({ ordenes: [{ ...ORDEN, estado: "anulada" }] });
  assert.equal((await pedir("gerencial", "POST", { accion: "corregir", id: 9, orden: { proveedor_id: 5, fecha: "2026-11-12", formas: FORMAS } })).status, 404);
});

test("/api/finanzas/pagos — corregir una pagada: deshace el pago, queda sin pagar y pide pagar de nuevo; el cheque entregado se puede volver a usar", async () => {
  const pagada = { ...ORDEN, estado: "pagada", pagada_fecha: "2026-11-10", generado: { operaciones: [70, 71], cheques_emitidos: [60], cheques_entregados: [11] } };
  const cheques = [{ id: 60, clase: "propio", estado: "pendiente", op_alta_id: 72 }, { ...CARTERA, estado: "entregado", op_cierre_id: 73 }];
  const { escrito } = mockApi({ ordenes: [pagada], cheques });
  const res = await pedir("gerencial", "POST", { accion: "corregir", id: 9, orden: { proveedor_id: 5, fecha: "2026-11-09", formas: [{ forma: "efectivo", cuenta: "01.01.01.001.001.01", importe: 50000 }, { forma: "cheque_tercero", cheque_id: 11 }] } });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const d = await res.json();
  assert.deepEqual([d.pagar_de_nuevo, d.fecha_pago, d.orden.estado, d.orden.total], [true, "2026-11-10", "borrador", 350000]);
  const anuladas = escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "PATCH").map((x) => Number(x.url.match(/id=eq\.(\d+)/)[1]));
  assert.deepEqual(anuladas.sort(), [70, 71, 72, 73]);
  assert.ok(escrito.some((x) => x.tabla === "fin_cheques" && x.url.includes("id=eq.60&") && x.body.estado === "anulado"));
  assert.ok(escrito.some((x) => x.tabla === "fin_cheques" && x.url.includes("id=eq.11&") && x.body.estado === "en_cartera"));
  const [vuelta, cambio] = escrito.filter((x) => x.tabla === "fin_ordenes_pago");
  assert.deepEqual([vuelta.body.estado, vuelta.body.generado], ["borrador", null]);
  assert.match(cambio.url, /estado=eq\.borrador/);
  assert.equal(escrito.filter((x) => x.tabla === "fin_operaciones" && x.metodo === "POST").length, 0, "no paga solo: lo hace la pantalla");

  const r2 = mockApi({ ordenes: [pagada], cheques: [{ id: 60, clase: "propio", numero: "77", estado: "debitado" }, { ...CARTERA, estado: "entregado" }] });
  const mal = await pedir("gerencial", "POST", { accion: "corregir", id: 9, orden: { proveedor_id: 5, fecha: "2026-11-09", formas: [{ forma: "efectivo", cuenta: "01.01.01.001.001.01", importe: 50000 }] } });
  assert.equal(mal.status, 400);
  assert.match((await mal.json()).error, /ya se debitó: la orden no se puede corregir/);
  assert.equal(r2.escrito.length, 0);
});

test("pantalla — ✏ Corregir abre la orden cargada y manda accion corregir; si estaba pagada la vuelve a pagar", async () => {
  const orden = { ...ORDEN, estado: "pagada", pagada_fecha: "2026-11-10", generado: { operaciones: [70] }, formas: [{ forma: "efectivo", cuenta: "01.01.01.001.001.01", importe: 1000000, cuenta_nombre: "Caja Principal" }] };
  const datos = { tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [], empresa: { nombre: "Gi" }, cfo: { nombre: "Juan", telefono: "" }, links: {}, ordenes: [orden] };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") {
      const b = JSON.parse(o.body);
      enviados.push(b);
      if (b.accion === "corregir") return new Response(JSON.stringify({ ok: true, orden: { ...orden, estado: "borrador" }, pagar_de_nuevo: true, fecha_pago: "2026-11-10" }), { status: 200 });
      return new Response(JSON.stringify({ ok: true, orden: { ...orden } }), { status: 200 });
    }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  render(<FinanzasPagos />);
  fireEvent.click(await screen.findByRole("button", { name: /^Pagadas/ }));
  fireEvent.click(await screen.findByText("EGGER ARGENTINA"));
  fireEvent.click(await screen.findByRole("button", { name: "✏ Corregir" }));
  assert.ok(await screen.findByText("✏ Corregir la orden N° 4"));
  assert.ok(screen.getByText(/Ya está pagada: al guardar se deshace/));
  const importe = screen.getByLabelText("Importe en Efectivo");
  assert.equal(importe.value, "1000000");
  fireEvent.change(importe, { target: { value: "900.000" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
  await waitFor(() => assert.equal(enviados.length, 2));
  assert.deepEqual([enviados[0].accion, enviados[0].id, enviados[0].orden.formas[0].importe], ["corregir", 9, 900000]);
  assert.deepEqual([enviados[1].accion, enviados[1].id, enviados[1].fecha], ["pagar", 9, "2026-11-10"]);
});

test("/api/finanzas/pagos GET — A1 (17/12): cada proveedor con lo que se le debe hoy", async () => {
  mockApi({ enBanco: [
    { id: 1, fecha: "2026-12-01", total_ars: 1000, cuenta_debe: "04.01", cuenta_haber: "02.01.02.001.001", proveedor_id: 5 },
    { id: 2, fecha: "2026-12-05", total_ars: 300, cuenta_debe: "02.01.02.001.001", cuenta_haber: "01.01.01.003.002", proveedor_id: 5 },
  ] });
  const res = await pedir("gerencial", "GET");
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.proveedores.find((p) => p.id === 5).deuda, 700);
  assert.ok(Array.isArray(d.tipos) && Array.isArray(d.centros), "conceptos y centros para devengar al pagar");
  assert.equal(d.cuentas, undefined, "el plan de cuentas no viaja");
});

// ─── 22/12 (T3): la misma plata dos veces en la orden ───

const DOBLE = [
  { forma: "transferencia", cuenta: "01.01.01.003.002", importe: 1391818.71 },
  { forma: "echeq", importe: 1391818.71, fecha_pago: "2026-12-04" },
];

test("formasRepetidas — transferencia y e-cheq del mismo importe sí; varios e-cheq iguales no", () => {
  assert.deepEqual(formasRepetidas(DOBLE), [{ importe: 1391818.71, formas: ["Transferencia", "E-cheq Credicoop"] }]);
  assert.match(textoFormasRepetidas(formasRepetidas(DOBLE)), /Transferencia y E-cheq Credicoop por \$ 1\.391\.818,71 cada una/);
  // El mismo renglón dos veces (misma forma y misma cuenta)
  assert.equal(formasRepetidas([DOBLE[0], { ...DOBLE[0] }]).length, 1);
  // Partir el pago en e-cheq iguales, o transferencias desde bancos distintos, es normal
  assert.equal(formasRepetidas([DOBLE[1], { ...DOBLE[1], fecha_pago: "2027-01-04" }]).length, 0);
  assert.equal(formasRepetidas([DOBLE[0], { ...DOBLE[0], cuenta: "01.01.01.003.001" }]).length, 0);
  assert.equal(formasRepetidas(FORMAS).length, 0);
});

test("/api/finanzas/pagos — 22/12: la orden con la misma plata dos veces no se guarda sin confirmar", async () => {
  const { escrito } = mockApi({ ordenes: [{ ...ORDEN, numero: 3 }] });
  const res = await pedir("gerencial", "POST", { accion: "crear", orden: { proveedor_id: 5, fecha: "2026-11-19", formas: DOBLE } });
  assert.equal(res.status, 409);
  const d = await res.json();
  assert.match(d.error, /la misma plata dos veces/);
  assert.equal(d.formas_repetidas.length, 1);
  assert.equal(escrito.length, 0, "no guarda nada");
  const ok = await pedir("gerencial", "POST", { accion: "crear", confirmar_doble: true, orden: { proveedor_id: 5, fecha: "2026-11-19", formas: DOBLE } });
  assert.equal(ok.status, 200, "si de verdad son dos pagos, se confirma");
  mockApi({ ordenes: [{ ...ORDEN, estado: "borrador" }] });
  const corr = await pedir("gerencial", "POST", { accion: "corregir", id: 9, orden: { proveedor_id: 5, fecha: "2026-11-19", formas: DOBLE } });
  assert.equal(corr.status, 409, "corregir también frena");
});

test("pantalla — 22/12: la orden avisa la misma plata dos veces y no guarda hasta confirmar", async () => {
  const datos = { tesoreria: TESORERIA, proveedores: PROVEEDORES, cheques: [], empresa: { nombre: "Gi" }, cfo: { nombre: "Juan", telefono: "" }, links: {}, ordenes: [] };
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") { const b = JSON.parse(o.body); enviados.push(b); return new Response(JSON.stringify({ ok: true, orden: { id: 10, numero: 5, ...b.orden } }), { status: 200 }); }
    return new Response(JSON.stringify(datos), { status: 200 });
  };
  render(<FinanzasPagos />);
  fireEvent.click(await screen.findByRole("button", { name: "+ Orden de pago" }));
  fireEvent.focus(await screen.findByLabelText("Proveedor"));
  await screen.findByRole("option", { name: "EGGER ARGENTINA" });
  fireEvent.change(screen.getByLabelText("Proveedor"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Efectivo" }));
  fireEvent.change(screen.getByLabelText("Importe en Efectivo"), { target: { value: "1.000" } });
  fireEvent.click(screen.getByRole("button", { name: "+ E-cheq Credicoop" }));
  fireEvent.change(screen.getByLabelText("Importe en E-cheq Credicoop"), { target: { value: "1.000" } });
  assert.match((await screen.findByText(/La misma plata está dos veces/)).textContent, /Efectivo y E-cheq Credicoop/);
  assert.equal(screen.getByRole("button", { name: "Guardar" }).disabled, true);
  fireEvent.click(screen.getByLabelText("Sí, son dos pagos distintos"));
  assert.equal(screen.getByRole("button", { name: "Guardar" }).disabled, false);
});

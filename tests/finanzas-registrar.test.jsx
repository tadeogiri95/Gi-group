// tests/finanzas-registrar.test.jsx — A4 de la auditoría del 17/12: un solo
// botón ➕ Registrar con seis preguntas, "Lo que más cargás" y un buscador
// que entiende "pagué la luz de EDENOR 85.000".
import "./helpers/domSetup.js";
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CLAVE_USO, OPCIONES, PREGUNTAS, entenderTexto, importeDe, masUsadas, sumarUso } from "../app/lib/registrarTexto.js";
import BotonCargar, { DOCUMENTOS } from "../app/components/FinanzasCargar.jsx";

const LUZ = "04.02.01.001.011";
const HON = "04.02.01.001.021";
const CAJA = { cuenta: "01.01.01.001.001.01", nombre: "Caja Principal", tipo: "caja", moneda: "ARS", activa: true };
const BANCO = { cuenta: "01.01.01.003.002", nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true };
const GALICIA = { cuenta: "01.01.01.003.003", nombre: "Banco Galicia", tipo: "banco", moneda: "ARS", activa: true };
const LISTAS = {
  tipos: [
    { codigo: "LUZ", nombre: "Electricidad", grupo: "SERVICIOS", cuenta_debe: LUZ, cuenta_haber: "02.01", activo: true },
    { codigo: "HON", nombre: "Honorarios", grupo: "SERVICIOS", cuenta_debe: HON, cuenta_haber: "02.01", activo: true },
  ],
  cuentas: [
    { codigo: LUZ, nombre: "Electricidad", activa: true }, { codigo: HON, nombre: "Honorarios Profesionales", activa: true },
    { codigo: "04.01.01.001.001", nombre: "Ventas", activa: true }, { codigo: "02.01", nombre: "Proveedores", activa: true },
  ],
  tesoreria: [CAJA, BANCO, GALICIA],
  proveedores: [{ id: 5, nombre: "EDENOR S.A.", fin_tipo: "LUZ", activo: true }, { id: 7, nombre: "EGGER ARGENTINA SA", activo: true }, { id: 9, nombre: "VIEJO", activo: false }],
  clientes: [{ id: 1, nombre: "HOTEL NORTE", activo: true }, { id: 2, nombre: "HOTEL NORTE SRL", activo: true, unido_a: 1 }],
  proyectos: [], centros: [], operaciones: [],
};

test("las seis preguntas tienen todo lo que antes tenía ➕ Cargar, y más", () => {
  assert.deepEqual(PREGUNTAS.map((p) => p.nombre), ["Pagué algo", "Cobré algo", "Llegó una factura", "Moví plata", "Cheque", "Ajuste contable"]);
  const docs = new Set(Object.values(OPCIONES).map((o) => o.doc));
  for (const d of DOCUMENTOS) assert.ok(docs.has(d.id), d.id);
  assert.ok(docs.has("asiento") && docs.has("otra"));
  assert.deepEqual(OPCIONES.gasto_pagado.inicial, { pagado: true, con_factura: false });
});

test("importe: puntos de miles, coma decimal, mil y millones; sin fechas", () => {
  assert.equal(importeDe("pagué 85.000"), 85000);
  assert.equal(importeDe("$ 85.000,50"), 85000.5);
  assert.equal(importeDe("450 mil"), 450000);
  assert.equal(importeDe("2,5 millones"), 2500000);
  assert.equal(importeDe("el 12/11 pagué 3000"), 3000);
  assert.equal(importeDe("sin número"), null);
});

test("buscador: pagué la luz de EDENOR → un gasto ya pagado, devengado contra el proveedor", () => {
  const r = entenderTexto("pagué la luz de EDENOR 85.000", LISTAS);
  assert.equal(r.clave, "gasto_pagado");
  assert.deepEqual(r.inicial, { pagado: true, con_factura: false, proveedor_id: "5", cuenta_gasto: LUZ, tipo: "LUZ", neto: "85000" });
  assert.equal(r.resumen.join(" · "), "🧾 Un gasto que ya pagué · EDENOR S.A. · Electricidad · $ 85.000");
  const h = entenderTexto("pagué honorarios al contador 450 mil desde credicoop", LISTAS);
  assert.deepEqual([h.clave, h.inicial.cuenta_gasto, h.inicial.tipo, h.inicial.neto, h.inicial.cuenta_caja], ["gasto_pagado", HON, "HON", "450000", BANCO.cuenta]);
});

test("buscador: el resto de las preguntas", () => {
  const q = (t) => entenderTexto(t, LISTAS);
  const pago = q("le pagué a Egger 1.200.000");
  assert.deepEqual([pago.clave, pago.contexto.proveedorId], ["pago", 7]);
  const cobro = q("cobré a hotel norte 2,5 millones en efectivo");
  assert.deepEqual([cobro.clave, cobro.cliente, cobro.contexto.caja], ["cobro", { id: 1, nombre: "HOTEL NORTE" }, CAJA.cuenta]);
  assert.deepEqual([q("llegó la factura de egger").clave, q("llegó la factura de egger").inicial.con_factura], ["gasto", true]);
  const cajas = q("pasé 300000 de credicoop a galicia");
  assert.deepEqual([cajas.clave, cajas.contexto.caja, cajas.contexto.hacia], ["cajas", BANCO.cuenta, GALICIA.cuenta]);
  assert.equal(q("cheque que me dio hotel norte").clave, "cheque_tercero");
  assert.equal(q("le di un cheque a egger").clave, "cheque_propio");
  assert.equal(q("compré dólares").clave, "dolares");
  assert.equal(q("pagué las cargas sociales").clave, "otra_pago");
  assert.equal(q("asiento de amortización").clave, "asiento");
  assert.equal(q("cobré la seña del departamento").clave, "desarrollismo");
  assert.equal(q("consumos de la tarjeta visa").clave, "tarjeta");
  assert.equal(q("hola"), null);
  assert.equal(q("le pagué a viejo").contexto.proveedorId, undefined, "el proveedor inactivo no");
});

test("lo que más cargás: las tres más usadas, al menos dos veces", () => {
  let u = {};
  for (const c of ["pago", "pago", "pago", "gasto", "gasto", "cobro", "nada"]) u = sumarUso(u, c);
  assert.deepEqual(u, { pago: 3, gasto: 2, cobro: 1 });
  assert.deepEqual(masUsadas(u).map((o) => o.clave), ["pago", "gasto"]);
  assert.deepEqual(masUsadas(null), []);
});

// ─── Pantalla ───

beforeEach(() => globalThis.localStorage?.clear());
afterEach(() => cleanup());

function mock() {
  const pedidos = [];
  global.fetch = async (url) => {
    pedidos.push(String(url));
    return new Response(JSON.stringify(LISTAS), { status: 200 });
  };
  return pedidos;
}

test("pantalla: escribir qué pasó abre 🧾 con el proveedor, la cuenta, el importe y pagado", async () => {
  mock();
  render(<BotonCargar />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.change(screen.getByLabelText("Qué pasó, con tus palabras"), { target: { value: "pagué la luz de EDENOR 85.000" } });
  const card = await screen.findByRole("region", { name: "Lo que entendí" });
  await waitFor(() => assert.match(card.textContent, /EDENOR S\.A\. · Electricidad · \$ 85\.000/));
  fireEvent.click(screen.getByRole("button", { name: "Seguir con esto" }));
  await waitFor(() => assert.equal(screen.getByLabelText("Proveedor del gasto").value, "EDENOR S.A."));
  assert.equal(screen.getByDisplayValue("85000").tagName, "INPUT");
  assert.equal(screen.getByRole("checkbox", { name: "Ya está pagado" }).checked, true);
  assert.deepEqual(JSON.parse(globalThis.localStorage.getItem(CLAVE_USO)), { gasto_pagado: 1 });
});

test("pantalla: Pagué algo → Un gasto que ya pagué abre el gasto con Ya está pagado", async () => {
  mock();
  render(<BotonCargar />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(screen.getByRole("button", { name: "Pagué algo" }));
  fireEvent.click(screen.getByText("🧾 Un gasto que ya pagué"));
  await waitFor(() => assert.equal(screen.getByRole("checkbox", { name: "Ya está pagado" }).checked, true));
});

test("pantalla: lo que más cargás aparece arriba y no entiende → lo dice", async () => {
  mock();
  globalThis.localStorage.setItem(CLAVE_USO, JSON.stringify({ cajas: 4, cobro: 1 }));
  render(<BotonCargar />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  const frecuentes = screen.getByRole("region", { name: "Lo que más cargás" });
  assert.equal(frecuentes.textContent.includes("⇄ Entre cajas y bancos"), true);
  assert.equal(frecuentes.textContent.includes("Cobro"), false);
  fireEvent.change(screen.getByLabelText("Qué pasó, con tus palabras"), { target: { value: "hola qué tal" } });
  await screen.findByText(/No lo entendí/);
});

// ─── A5 (17/12): plazos fijos, títulos, FCI y sueldos también por ➕ Registrar ───

test("A5 buscador: sueldos, plazos fijos, FCI y títulos", () => {
  const q = (t) => entenderTexto(t, LISTAS)?.clave;
  assert.equal(q("pagué los sueldos de noviembre"), "sueldos_pago");
  assert.equal(q("pagué las cargas sociales"), "otra_pago");
  assert.equal(q("liquidación de sueldos de diciembre"), "sueldos");
  assert.equal(q("plazo fijo del credicoop"), "plazo_fijo");
  assert.equal(q("rendimiento del fci"), "fci");
  assert.equal(q("compré bonos AL30"), "titulo");
  for (const c of ["sueldos_pago", "sueldos", "plazo_fijo", "fci", "titulo"]) assert.ok(DOCUMENTOS.some((d) => d.id === OPCIONES[c].doc), c);
});

test("A5 sueldos por pagar: las confirmadas con algo sin pagar, de la más vieja a la más nueva", async () => {
  const { liquidacionesPorPagar } = await import("../app/components/FinanzasSueldos.jsx");
  const conceptos = [{ codigo: "BASICO", nombre: "Básico", clase: "remunerativo", activo: true }];
  const liq = (id, periodo, estado, importe) => ({ id, periodo, fecha: `${periodo}-28`, estado, renglones: [{ empleado_id: 1, nombre: "Ana", valores: { BASICO: importe } }] });
  const datos = { conceptos, liquidaciones: [liq(2, "2026-11", "confirmada", 1000), liq(1, "2026-10", "confirmada", 500), liq(3, "2026-12", "borrador", 900)], pagos: [] };
  const r = liquidacionesPorPagar(datos);
  assert.deepEqual(r.map((x) => [x.liq.id, x.falta > 0]), [[1, true], [2, true]]);
  assert.deepEqual(liquidacionesPorPagar(null), []);
});

test("A5 pantalla: Moví plata ofrece plazos fijos, títulos y FCI; el plazo fijo abre el importador del banco", async () => {
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/finanzas/plazos-fijos")) return new Response(JSON.stringify({ plazos: [], pendientes: [], repetidos: [], cuentas: [], bancos: [], por_defecto: {} }), { status: 200 });
    return new Response(JSON.stringify(LISTAS), { status: 200 });
  };
  render(<BotonCargar />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(screen.getByRole("button", { name: "Moví plata" }));
  for (const t of ["🏦 Plazos fijos del banco", "📈 Títulos o bonos", "📊 Rendimiento de un FCI"]) assert.ok(screen.getByText(t), t);
  fireEvent.click(screen.getByText("🏦 Plazos fijos del banco"));
  await screen.findByRole("dialog", { name: "🏦 Importar plazos fijos del banco" });
});

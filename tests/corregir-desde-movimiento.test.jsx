// tests/corregir-desde-movimiento.test.jsx — 06/12 (pedido de Tadeo): el
// movimiento que salió de una orden de pago o de un cobro se corrige desde
// donde se vea (Cajas y bancos, Movimientos, Mayor, Tesorería), sin ir a la
// pantalla de origen.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { corregirEnOrigen } from "../app/lib/finanzasCorregir.js";

const { Detalle } = await import("../app/components/FinanzasMovimientos.jsx");
afterEach(() => cleanup());

const BANCO = "01.01.01.003.002";
const CAJA = "01.01.01.001.001.01";
const DEU = "01.01.02.001.001";
const PROV = "02.01.02.001.001";
const CUENTAS = [
  { codigo: BANCO, nombre: "Banco Credicoop", activa: true }, { codigo: CAJA, nombre: "Caja Principal", activa: true },
  { codigo: DEU, nombre: "Deudores por ventas", activa: true }, { codigo: PROV, nombre: "Proveedores", activa: true },
];
const TESORERIA = [{ cuenta: CAJA, nombre: "Caja Principal", tipo: "caja", moneda: "ARS", activa: true }, { cuenta: BANCO, nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true }];
const DATOS = { cuentas: CUENTAS, tesoreria: TESORERIA, tipos: [] };
const PAGO = { id: 70, fecha: "2026-11-10", tipo: "PAGO A PROVEEDORES", total: 1000, total_ars: 1000, moneda: "ARS", cuenta_debe: PROV, cuenta_haber: BANCO, origen: "orden_pago", origen_id: "9:0", descripcion: "Orden de pago N° 4" };
const COBRO = { id: 8, fecha: "2026-10-10", tipo: "COBRO A CLIENTES", total: 3000, total_ars: 3000, moneda: "ARS", cuenta_debe: CAJA, cuenta_haber: DEU, origen: "cobro", origen_id: "cb0123456789ab:0", descripcion: "Cobro a BCG" };

test("qué corrector se abre según de dónde salió", () => {
  assert.deepEqual(corregirEnOrigen(PAGO), { tipo: "orden_pago", id: 9 });
  assert.deepEqual(corregirEnOrigen(COBRO), { tipo: "cobro", grupo: "cb0123456789ab" });
  assert.equal(corregirEnOrigen({ ...PAGO, anulada_at: "x" }), null, "la anulada no");
  assert.equal(corregirEnOrigen({ ...COBRO, origen_id: "raro" }), null);
  assert.equal(corregirEnOrigen({ origen: "manual" }), null);
  assert.deepEqual(corregirEnOrigen({ origen: "factura_suelta", origen_id: "31" }), { tipo: "factura_suelta", id: 31 });
  assert.deepEqual(corregirEnOrigen({ origen: "factura_oc", origen_id: "12" }), { tipo: "factura_oc", id: 12 });
  assert.deepEqual(corregirEnOrigen({ origen: "factura_oc_otra", origen_id: "5" }), { tipo: "factura_oc_otra", id: 5 });
});

test("Cajas y bancos — un pago de orden: ✏ Corregir la orden de pago abre la corrección ahí mismo", async () => {
  const orden = { id: 9, numero: 4, proveedor_id: 5, proveedor_nombre: "EGGER ARGENTINA", fecha: "2026-11-09", total: 1000, estado: "pagada", pagada_fecha: "2026-11-10", generado: { operaciones: [70] }, facturas: [], formas: [{ forma: "transferencia", cuenta: BANCO, importe: 1000, cuenta_nombre: "Banco Credicoop" }] };
  const pedidos = [];
  global.fetch = async (url) => {
    pedidos.push(String(url));
    return Response.json({ ordenes: [orden], tesoreria: TESORERIA, proveedores: [{ id: 5, nombre: "EGGER ARGENTINA", activo: true }], cheques: [], empresa: { nombre: "Gi" }, cfo: {}, links: {} });
  };
  render(<Detalle op={PAGO} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  assert.equal(screen.queryByText(/Se cambia o se anula desde/), null, "ya no manda a otra pantalla");
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir la orden de pago" }));
  assert.ok(await screen.findByText("✏ Corregir la orden N° 4"));
  assert.match(pedidos[0], /\/api\/finanzas\/pagos$/);
  assert.equal(screen.getByLabelText("Importe en Transferencia").value, "1000");
});

test("Cajas y bancos — un cobro: ✏ Corregir el cobro abre el cobro con lo cargado", async () => {
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (o.method === "POST") {
      const b = JSON.parse(o.body);
      enviados.push(b);
      return Response.json({ ok: true, grupo: b.grupo, cobro: { cliente_id: 2, fecha: "2026-10-10", proyecto_id: null, notas: "", formas: [{ forma: "efectivo", importe: "3000", cuenta: CAJA }] } });
    }
    return Response.json({ cuentas: CUENTAS, clientes: [{ id: 2, nombre: "BCG" }], tesoreria: TESORERIA, proyectos: [], operaciones: [], cuentas_deudores: [DEU] });
  };
  render(<Detalle op={COBRO} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir el cobro" }));
  assert.ok(await screen.findByText(/Corregir el cobro a BCG/));
  assert.deepEqual([enviados[0].accion, enviados[0].grupo], ["ver_cobro", "cb0123456789ab"]);
  assert.equal(screen.getByLabelText("Importe 1").value, "3000");
});

test("Movimientos — una compra de factura suelta: ✏ Corregir la factura abre el editor con lo cargado", async () => {
  const compra = { id: 90, fecha: "2026-11-20", tipo: "COMPRA", total: 1210, total_ars: 1210, moneda: "ARS", cuenta_debe: "05.01", cuenta_haber: PROV, origen: "factura_suelta", origen_id: "31", descripcion: "Factura de Herrajes Sur" };
  const pedidos = [];
  global.fetch = async (url) => {
    const u = String(url);
    pedidos.push(u);
    if (u.includes("/api/facturas-sueltas?id=31")) {
      return Response.json({ ok: true, factura: { id: 31, tipo: "factura", proveedor: "Herrajes Sur", numero: "A-0001-00000123", fecha: "2026-11-20", moneda: "ARS", iva: 210 }, renglones: [{ descripcion: "Bisagra", cantidad: 10, precio: 100 }] });
    }
    return Response.json({ data: [] });
  };
  render(<Detalle op={compra} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  assert.equal(screen.queryByText(/si la corregís o la anulás en Compras/), null);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir la factura" }));
  assert.ok(await screen.findByText(/Corregir la factura \(la compra en Finanzas se corrige sola\)/));
  assert.ok(screen.getByDisplayValue("Bisagra"));
  assert.ok(screen.getByRole("button", { name: "💾 Guardar corrección" }));
});

test("Movimientos — una compra de orden de compra: ✏ Corregir la factura abre la OC", async () => {
  const compra = { id: 91, fecha: "2026-11-20", tipo: "COMPRA", total: 1210, total_ars: 1210, moneda: "ARS", cuenta_debe: "05.01", cuenta_haber: PROV, origen: "factura_oc", origen_id: "12", descripcion: "OC 12" };
  const oc = { id: 12, numero: 12, proveedor_id: null, proveedor_nombre: "Maderas Norte", estado: "recibida", moneda: "ARS", created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-02T10:00:00Z" };
  global.fetch = async (url, o = {}) => {
    const path = o.body ? JSON.parse(o.body).path || "" : "";
    return Response.json({ data: path.startsWith("ordenes_compra?id=eq.12") ? [oc] : [] });
  };
  render(<Detalle op={compra} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir la factura" }));
  assert.ok((await screen.findAllByText("OC N° 12 · Maderas Norte")).length >= 1);
});

test("qué corrector se abre — sueldos y cheques", () => {
  assert.deepEqual(corregirEnOrigen({ id: 30, origen: "liquidacion", origen_id: "l7:e1:basico" }), { tipo: "sueldo", liqId: 7, pagoOpId: null });
  assert.deepEqual(corregirEnOrigen({ id: 50, origen: "pago_sueldo", origen_id: "l7:e1:2" }), { tipo: "sueldo", liqId: 7, pagoOpId: 50 });
  assert.deepEqual(corregirEnOrigen({ id: 51, origen: "pago_sueldo", origen_id: "l7:e1:a202611" }), { tipo: "sueldo", liqId: 7, pagoOpId: null }, "el descuento de anticipos abre la liquidación");
  assert.deepEqual(corregirEnOrigen({ id: 60, origen: "cheque", origen_id: "11:deposito" }), { tipo: "cheque", id: 11 });
});

test("Movimientos — un pago de sueldo: ✏ Corregir el sueldo abre ese pago para corregir", async () => {
  const { leerConfigSueldos } = await import("../app/lib/finanzasSueldos.js");
  const { conceptos, areas } = leerConfigSueldos(null, CUENTAS);
  const liq = { id: 7, periodo: "Octubre 2026", fecha: "2026-11-05", estado: "confirmada", renglones: [{ empleado_id: "e1", nombre: "Juan Pérez", valores: { basico: 850000 } }] };
  const pago = { id: 50, fecha: "2026-11-06", entidad: "Juan Pérez", tipo: "SUELDOS", origen: "pago_sueldo", origen_id: "l7:e1:1", total: 800000, total_ars: 800000, moneda: "ARS", cuenta_debe: "02.01.03.001.001", cuenta_haber: BANCO };
  global.fetch = async () => Response.json({ conceptos, areas, cuentas: CUENTAS, empleados: [{ id: "e1", nombre: "Juan Pérez" }], tesoreria: TESORERIA, liquidaciones: [liq], pagos: [pago], anticipos: {} });
  render(<Detalle op={pago} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir el sueldo" }));
  const importe = await screen.findByLabelText("Importe del pago corregido");
  assert.equal(importe.value, "800000");

  cleanup();
  render(<Detalle op={{ ...pago, id: 30, origen: "liquidacion", origen_id: "l7:e1:basico" }} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "✏ Corregir el sueldo" }));
  assert.ok(await screen.findByText("✏ Corregir la liquidación Octubre 2026"));
});

test("Movimientos — un movimiento de cheque: 🧾 Abrir el cheque", async () => {
  const ch = { id: 11, clase: "tercero", tipo: "cheque_fisico", banco: "Bancor", numero: "389", importe: 300000, fecha_pago: "2026-11-20", estado: "depositado" };
  const pedidos = [];
  global.fetch = async (url) => { pedidos.push(String(url)); return Response.json({ cheques: [ch], tesoreria: TESORERIA, proveedores: [], clientes: [] }); };
  render(<Detalle op={{ id: 60, fecha: "2026-11-20", tipo: "DEPOSITO", total: 300000, total_ars: 300000, moneda: "ARS", cuenta_debe: BANCO, cuenta_haber: CAJA, origen: "cheque", origen_id: "11:deposito" }} datos={DATOS} onCerrar={() => {}} onAnulada={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "🧾 Abrir el cheque" }));
  assert.ok(await screen.findByText(/N° 389/));
  assert.match(pedidos[0], /\/api\/finanzas\/cheques\?anulados=1$/);
});

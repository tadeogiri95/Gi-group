// tests/cc-forma-pago-detalle.test.jsx — 10/12, pedido de Tadeo: el resumen de
// cuenta aclara la forma de pago con su detalle (dólares con cantidad y tipo
// de cambio, cheques con banco, número y vencimiento). Sin migración. Datos de mentira.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { armarCobro } from "../app/lib/finanzasClientes.js";
import { contextoDetalle, detalleDePago, origenHermanaUsd, textoCheque } from "../app/lib/finanzasDetallePago.js";
import { detallesPorOperacion } from "../app/lib/finanzasDetallePagoServidor.js";
import { cuentasPorOt } from "../app/lib/finanzasOtClientes.js";
import { estadoCliente, estadoProveedor, htmlEstadoCuenta } from "../app/lib/finanzasEstadoCuenta.js";
import { xlsxEstadoCuenta } from "../app/lib/finanzasEstadoCuentaXlsx.js";

const DEU = "01.01.02.001.001";
const AJUSTE = "03.01.01.002";
const BANCO = "01.01.01.003.002";
const CAJA = "01.01.01.001.001";
const DOLARES = "01.01.01.002.001";
const CARTERA = "01.01.01.022.002";
const CUENTAS = [
  { codigo: DEU, nombre: "Deudores Por Ventas" },
  { codigo: AJUSTE, nombre: "Ajuste De Capital" },
  { codigo: CARTERA, nombre: "Valores a depositar" },
];
const TESORERIA = [
  { cuenta: BANCO, nombre: "Galicia", tipo: "banco", moneda: "ARS", activa: true },
  { cuenta: CAJA, nombre: "Caja oficina", tipo: "caja", moneda: "ARS", activa: true },
  { cuenta: DOLARES, nombre: "Caja USD", tipo: "caja", moneda: "USD", activa: true },
];
const CLIENTE = { id: 1, nombre: "Gabriel Ejemplo" };
const HOY = "2026-12-10";

test("cobro en dólares — la cuenta del cliente ve la parte en pesos y dice USD y el cambio", () => {
  const r = armarCobro({ fecha: "2026-12-01", formas: [{ forma: "dolares", importe: 1000, tipo_cambio: 1150, cuenta: DOLARES }] }, { cliente: CLIENTE, cuentas: CUENTAS, tesoreria: TESORERIA, grupo: "g1" });
  assert.deepEqual(r.errores, []);
  const ops = r.ops.map((o, i) => ({ ...o, id: 10 + i }));
  const [usd, pesos] = ops;
  assert.equal(origenHermanaUsd(pesos), usd.origen_id);
  const ctx = contextoDetalle({ tesoreria: TESORERIA, cuentas: CUENTAS, usd: [usd] });
  assert.equal(detalleDePago(pesos, ctx), "Dólares · USD 1.000 a $1.150 · Caja USD");
  // Sin la hermana a mano, queda lo de antes (vacío: no toca caja)
  assert.equal(detalleDePago(pesos, contextoDetalle({ tesoreria: TESORERIA, cuentas: CUENTAS })), "");
  // La operación misma en dólares (libro o carga a mano)
  assert.equal(detalleDePago({ id: 5, moneda: "USD", total: 250.5, tipo_cambio: 1200, cuenta_debe: DOLARES, cuenta_haber: DEU }, ctx), "Dólares · USD 250,5 a $1.200 · Caja USD");
  // El mapa para la pantalla
  assert.equal(detallesPorOperacion([pesos], ctx)[11], "Dólares · USD 1.000 a $1.150 · Caja USD");
});

test("cheque, efectivo, transferencia y compensación", () => {
  const ch = { id: 3, tipo: "echeq_diferido", banco: "Galicia", numero: "12345", fecha_pago: "2027-01-15", estado: "en_cartera", op_alta_id: 20 };
  assert.equal(textoCheque(ch), "E-cheq de pago diferido · Galicia N° 12345 · vence 15/01/27");
  const ctx = contextoDetalle({ tesoreria: TESORERIA, cuentas: CUENTAS, cheques: [ch, { ...ch, id: 4, estado: "anulado", op_alta_id: 21 }] });
  assert.equal(detalleDePago({ id: 20, cuenta_debe: CARTERA, cuenta_haber: DEU }, ctx), "E-cheq de pago diferido · Galicia N° 12345 · vence 15/01/27");
  // El cheque anulado no cuenta: queda el medio genérico
  assert.equal(detalleDePago({ id: 21, cuenta_debe: CARTERA, cuenta_haber: DEU }, ctx), "Cheque o e-cheq");
  assert.equal(detalleDePago({ id: 22, cuenta_debe: CAJA, cuenta_haber: DEU }, ctx), "Efectivo · Caja oficina");
  assert.equal(detalleDePago({ id: 23, cuenta_debe: BANCO, cuenta_haber: DEU }, ctx), "Transferencia · Galicia");
  assert.equal(detalleDePago({ id: 24, origen: "compensacion", cuenta_debe: "x", cuenta_haber: DEU }, ctx), "Compensación");
  // Un cheque de terceros entregado a un proveedor: unido por op_cierre_id
  const ctx2 = contextoDetalle({ tesoreria: TESORERIA, cheques: [{ ...ch, op_alta_id: 1, op_cierre_id: 30, estado: "entregado" }] });
  assert.match(detalleDePago({ id: 30, cuenta_debe: "02.01.01", cuenta_haber: CARTERA }, ctx2), /Galicia N° 12345/);
});

test("PDF y Excel — la forma de pago sale en el detalle y en su columna", () => {
  const r = armarCobro({ fecha: "2026-12-01", formas: [{ forma: "dolares", importe: 1000, tipo_cambio: 1150, cuenta: DOLARES }] }, { cliente: CLIENTE, cuentas: CUENTAS, tesoreria: TESORERIA, grupo: "g1" });
  const ops = r.ops.map((o, i) => ({ ...o, id: 10 + i, anulada_at: null }));
  const ctx = contextoDetalle({ tesoreria: TESORERIA, cuentas: CUENTAS, usd: ops });
  const c = cuentasPorOt({
    proyectos: [{ id: 1, ot: "7801", cliente: "Gabriel Ejemplo", cliente_id: 1, obra: "Casa Lago", descripcion: "Cocina", estado: "en_curso" }],
    precios: new Map([["7801", 2000000]]), ops, cuentasDeu: new Set([DEU]), clientes: [CLIENTE], medioDe: (op) => detalleDePago(op, ctx), hoy: HOY,
  })[0];
  assert.equal(c.cobros[0].medio, "Dólares · USD 1.000 a $1.150 · Caja USD");
  const cliente = estadoCliente({ ots: c.ots.map((o) => ({ ...o, valor: 2000000 })), cobros: c.cobros }, { hoy: HOY });
  const pago = cliente.movimientos.find((m) => m.concepto === "Pago recibido");
  assert.equal(pago.medio, "Dólares · USD 1.000 a $1.150 · Caja USD");
  assert.match(htmlEstadoCuenta({ empresa: { nombre: "Muebles" }, nombre: "Gabriel Ejemplo", cliente, hoy: HOY }), /USD 1\.000 a \$1\.150/);
  const z = unzipSync(xlsxEstadoCuenta({ nombre: "Gabriel Ejemplo", cliente, hoy: HOY }));
  const hoja = strFromU8(z["xl/worksheets/sheet1.xml"]);
  assert.match(hoja, /Forma de pago/);
  assert.match(hoja, /USD 1\.000 a \$1\.150/);
  // Proveedor: la columna también
  const prov = estadoProveedor([{ op: { fecha: "2026-12-02", referencia: "OP 9" }, compra: 0, pago: 500, medio: "E-cheq común · Galicia N° 7" }], { hoy: HOY });
  assert.equal(prov.movimientos[0].medio, "E-cheq común · Galicia N° 7");
  const hp = strFromU8(unzipSync(xlsxEstadoCuenta({ nombre: "Maderas", proveedor: prov, hoy: HOY }))["xl/worksheets/sheet1.xml"]);
  assert.match(hp, /Galicia N° 7/);
});

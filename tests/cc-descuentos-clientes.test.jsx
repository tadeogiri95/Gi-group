// tests/cc-descuentos-clientes.test.jsx — Descuentos a clientes (10/12, sin
// migración): con OT o a la cuenta en general, restan del saldo en todos
// lados, se muestran como descuento y en Resultados restan el neto en
// "Descuentos y notas de crédito". Datos de mentira.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ORIGEN_DESCUENTO, TIPO_DESCUENTO, armarDescuento, cuentaDescuentos, cuentaDescuentosNueva, esDescuento, importeDePct, motivoDe,
} from "../app/lib/finanzasDescuentos.js";
import { cuentaOtAl, cuentasPorOt, resumirCliente, saldosClientesSegunOt } from "../app/lib/finanzasOtClientes.js";
import { asientoDe } from "../app/lib/finanzasOperaciones.js";
import { estadoCliente } from "../app/lib/finanzasEstadoCuenta.js";
import { estadoResultados } from "../app/lib/finanzasResultados.js";

const DEU = "01.01.02.001.001";
const BANCO = "01.01.01.003.002";
const ENT = "04.01.001.001";
const DESC = "04.01.001.002";
const IVA_DEB = "02.03.01.001.001";
const CUENTAS = [
  { codigo: DEU, nombre: "Deudores por Ventas" },
  { codigo: BANCO, nombre: "Galicia" },
  { codigo: ENT, nombre: "Entregas Generales", rubro: "RESULTADO", linea_eerr: "ING_ENT" },
  { codigo: IVA_DEB, nombre: "IVA Debito Fiscal" },
];
const CLIENTE = { id: 5, nombre: "Hotel Norte", activo: true };
const PROYECTOS = [
  { id: 1, ot: "7001", cliente: "Hotel Norte", cliente_id: 5, lleva_iva: false },
  { id: 2, ot: "7002", cliente: "Hotel Norte", cliente_id: 5, lleva_iva: true },
  { id: 3, ot: "8001", cliente: "Otro", cliente_id: 6 },
];
const CLIENTES = [CLIENTE, { id: 6, nombre: "Otro", activo: true }];

test("cuenta de descuentos — usa la del plan y, si falta, arma una al lado de Entregas Generales con ING_NC", () => {
  assert.equal(cuentaDescuentos(CUENTAS), "");
  assert.equal(cuentaDescuentos([...CUENTAS, { codigo: "x", nombre: "Descuentos Otorgados" }]), "x");
  assert.equal(cuentaDescuentos([...CUENTAS, { codigo: "y", nombre: "Bonificaciones", linea_eerr: "ING_NC" }]), "y");
  const nueva = cuentaDescuentosNueva(CUENTAS);
  assert.deepEqual([nueva.codigo, nueva.nombre, nueva.linea_eerr, nueva.naturaleza], ["04.01.001.002", "Descuentos otorgados", "ING_NC", "D"]);
  assert.equal(cuentaDescuentosNueva([...CUENTAS, { codigo: "04.01.001.002", nombre: "Otra" }]).codigo, "04.01.001.003");
  assert.equal(cuentaDescuentosNueva([]).codigo, "04.09.001.001");
});

test("% de la OT — sobre el valor con IVA; 0 si no se puede", () => {
  assert.equal(importeDePct(121000, 10), 12100);
  assert.equal(importeDePct(0, 10), 0);
  assert.equal(importeDePct(1000, 150), 0);
});

test("armar el descuento — con OT sin IVA, con OT con IVA (neto + IVA), sin OT, y los errores", () => {
  const ctx = { cliente: CLIENTE, cuentas: CUENTAS, proyectos: PROYECTOS, clientes: CLIENTES, cuentaDesc: DESC, grupo: "dc1" };
  const a = armarDescuento({ fecha: "2026-12-10", importe: 5000, proyecto_id: 1, motivo: "Demora en la entrega" }, ctx);
  assert.deepEqual(a.errores, []);
  assert.equal(a.op.cuenta_debe, DESC);
  assert.equal(a.op.cuenta_haber, DEU);
  assert.equal(a.op.origen, ORIGEN_DESCUENTO);
  assert.equal(a.op.tipo, TIPO_DESCUENTO);
  assert.deepEqual([a.op.neto, a.op.iva, a.op.total, a.op.total_ars, a.op.proyecto_id, a.op.cliente_id], [5000, 0, 5000, 5000, 1, 5]);
  assert.equal(a.op.descripcion, "Descuento a Hotel Norte · OT 7001 · Demora en la entrega");
  assert.equal(motivoDe(a.op), "Demora en la entrega");
  assert.ok(esDescuento(a.op));

  const b = armarDescuento({ fecha: "2026-12-10", importe: 12100, proyecto_id: 2 }, ctx);
  assert.deepEqual([b.op.neto, b.op.iva, b.op.total], [10000, 2100, 12100]);

  const c = armarDescuento({ fecha: "2026-12-10", importe: "300" }, ctx);
  assert.deepEqual([c.op.proyecto_id, c.op.iva, c.op.total], [null, 0, 300]);
  assert.equal(motivoDe(c.op), "");

  assert.match(armarDescuento({ fecha: "2026-12-10", importe: 0 }, ctx).errores[0], /mayor a cero/);
  assert.match(armarDescuento({ fecha: "", importe: 10 }, ctx).errores[0], /fecha/);
  assert.match(armarDescuento({ fecha: "2026-12-10", importe: 10, proyecto_id: 3 }, ctx).errores[0], /La OT 8001 es de Otro/);
  assert.match(armarDescuento({ fecha: "2026-12-10", importe: 10, proyecto_id: 99 }, ctx).errores[0], /no está en la lista/);
  assert.match(armarDescuento({ fecha: "2026-12-10", importe: 10 }, { ...ctx, cuentaDesc: "" }).errores[0], /Descuentos otorgados/);
});

test("asiento — el descuento con IVA: neto y IVA débito al debe, Deudores por el total al haber", () => {
  const cuentas = [...CUENTAS, { codigo: DESC, nombre: "Descuentos otorgados" }];
  const { renglones, aviso } = asientoDe({ cuenta_debe: DESC, cuenta_haber: DEU, neto: 10000, iva: 2100, total: 12100, tipo: TIPO_DESCUENTO }, { cuentas, tipos: [] });
  assert.equal(aviso, null);
  assert.deepEqual(renglones.map((r) => [r.lado, r.cuenta, r.importe]), [["debe", DESC, 10000], ["debe", IVA_DEB, 2100], ["haber", DEU, 12100]]);
  // Una venta con IVA sigue igual
  const venta = asientoDe({ cuenta_debe: DEU, cuenta_haber: "04.00", neto: 100, iva: 21, total: 121, tipo: "VENTA" }, { cuentas, tipos: [{ codigo: "VENTA", grupo: "VENTAS" }] });
  assert.deepEqual(venta.renglones.map((r) => [r.lado, r.importe]), [["debe", 121], ["haber", 100], ["haber", 21]]);
});

const OPS = [
  { id: 10, fecha: "2026-11-01", cliente_id: 5, entidad: "Hotel Norte", proyecto_id: 1, total_ars: 2000, cuenta_debe: BANCO, cuenta_haber: DEU, origen: "cobro" },
  { id: 11, fecha: "2026-11-05", cliente_id: 5, entidad: "Hotel Norte", proyecto_id: 1, total_ars: 500, cuenta_debe: DESC, cuenta_haber: DEU, origen: ORIGEN_DESCUENTO, neto: 500, total: 500 },
  { id: 12, fecha: "2026-11-06", cliente_id: 5, entidad: "Hotel Norte", proyecto_id: null, total_ars: 300, cuenta_debe: DESC, cuenta_haber: DEU, origen: ORIGEN_DESCUENTO, neto: 300, total: 300 },
];

function cuenta() {
  const [c] = cuentasPorOt({
    proyectos: [{ id: 1, ot: "7001", cliente: "Hotel Norte", cliente_id: 5, estado: "", created_at: "2026-10-01T12:00:00Z" }],
    precios: new Map([["7001", 10000]]),
    ops: OPS,
    cuentasDeu: new Set([DEU]),
    clientes: CLIENTES,
    medioDe: () => "Transferencia",
  });
  return c;
}

test("cuenta por OT — el descuento resta del saldo pero va aparte de lo cobrado", () => {
  const c = cuenta();
  assert.deepEqual(c.cobros.map((x) => [x.id, Boolean(x.descuento), x.medio]), [[10, false, "Transferencia"], [11, true, ""], [12, true, ""]]);
  const r = resumirCliente(c);
  assert.deepEqual([r.valor, r.cobrado, r.descontado, r.saldo, r.sin_ot, r.descuento_sin_ot], [10000, 2000, 800, 7200, 300, 300]);
  const [o] = r.ots;
  assert.deepEqual([o.cobrado, o.descontado, o.saldo], [2000, 500, 7500]);
  assert.equal(r.pendientes.descontado, 500);
  const al = cuentaOtAl(c);
  assert.deepEqual([al.vendido, al.cobrado, al.descontado, al.saldo], [10000, 2000, 800, 7200]);
  // Lista, Cuentas corrientes, a cobrar y Reporte: mismo saldo
  const [s] = saldosClientesSegunOt([{ clave: "c5", cliente_id: 5, nombre: "Hotel Norte", vendido: 0, cobrado: 2800, saldo: -2800, ultimo: "" }], [c]);
  assert.deepEqual([s.saldo, s.cobrado, s.descontado], [7200, 2000, 800]);
});

test("estado de cuenta — el descuento sale como Descuento, sin medio de pago", () => {
  const c = cuenta();
  const e = estadoCliente(c, { hoy: "2026-12-10" });
  const filas = e.movimientos.filter((m) => m.abono).map((m) => [m.concepto, m.detalle, m.abono]);
  assert.deepEqual(filas, [["Pago recibido", "Transferencia · OT 7001", 2000], ["Descuento", "OT 7001", 500], ["Descuento", "", 300]]);
  assert.equal(e.saldo, 7200);
});

test("Resultados — el descuento resta el neto en Descuentos y notas de crédito", () => {
  const cuentas = [...CUENTAS, { codigo: DESC, nombre: "Descuentos otorgados", rubro: "RESULTADO", linea_eerr: "ING_NC" }];
  const ops = [{ id: 1, fecha: "2026-11-05", cuenta_debe: DESC, cuenta_haber: DEU, neto: 10000, iva: 2100, total: 12100, total_ars: 12100, origen: ORIGEN_DESCUENTO }];
  const r = estadoResultados({ ops, cuentas, hasta: "2026-11", desde: "2026-11" });
  const fila = r.filas.find((f) => /Descuentos otorgados/.test(f.nombre || ""));
  assert.ok(fila, "falta el renglón de descuentos");
  const valores = (fila.valores || []).filter((v) => v);
  assert.deepEqual(valores.map(Math.abs), [10000]);
});

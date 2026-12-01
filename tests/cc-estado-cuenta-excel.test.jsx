// tests/cc-estado-cuenta-excel.test.jsx — Estado de cuenta en Excel (01/12,
// sin migración): lo mismo que el PDF, con números y fechas de verdad y las
// OT entregadas por obra. Datos de mentira.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { estadoCliente, estadoProveedor } from "../app/lib/finanzasEstadoCuenta.js";
import { nombreArchivoXlsx, xlsxEstadoCuenta } from "../app/lib/finanzasEstadoCuentaXlsx.js";

const HOY = "2026-11-20";
const CLI = {
  ots: [
    { proyecto_id: 1, ot: "7801", obra: "Casa Lago", descripcion: "Cocina", fecha: "2026-03-10", valor: 1000, entregada: true, entrega: "2026-03-10" },
    { proyecto_id: 2, ot: "7802", obra: "Casa Lago", descripcion: "Placares", fecha: "2026-06-20", valor: 500, entregada: true, entrega: "2026-06-20" },
    { proyecto_id: 3, ot: "7804", obra: "Oficina Sur", descripcion: "Recepción", fecha: "2026-10-12", valor: 400, entregada: false },
  ],
  cobros: [{ fecha: "2026-04-01", importe: 1000, proyecto_id: 1, medio: "Efectivo" }],
};
const hojas = (bytes) => {
  const z = unzipSync(bytes);
  const libro = strFromU8(z["xl/workbook.xml"]);
  const nombres = [...libro.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  return Object.fromEntries(nombres.map((n, i) => [n, strFromU8(z[`xl/worksheets/sheet${i + 1}.xml`])]));
};

test("Excel del cliente — movimientos con saldo y la hoja de OT por obra con subtotales", () => {
  const cliente = estadoCliente(CLI, { hoy: HOY });
  const h = hojas(xlsxEstadoCuenta({ empresa: { nombre: "Muebles" }, nombre: "Gabriel Ejemplo", cliente, hoy: HOY }));
  assert.deepEqual(Object.keys(h), ["Estado de cuenta", "OT por obra"]);
  assert.match(h["Estado de cuenta"], /Gabriel Ejemplo/);
  assert.match(h["Estado de cuenta"], /Pago recibido/);
  assert.match(h["Estado de cuenta"], /<v>900<\/v>/, "saldo: 1900 - 1000");
  const obras = h["OT por obra"];
  assert.match(obras, /Casa Lago \(2 OT\)/);
  assert.match(obras, /Subtotal de la obra/);
  assert.match(obras, /<v>1500<\/v>/, "subtotal de Casa Lago");
  assert.match(obras, /OT pendientes de entrega/);
  assert.match(obras, /Oficina Sur/);
  // Las fechas van como fecha de Excel (número), no como texto
  assert.doesNotMatch(obras, /2026-03-10/);
});

test("Excel del proveedor y del que es las dos cosas", () => {
  const proveedor = estadoProveedor([
    { op: { fecha: "2026-10-01", referencia: "0005-00012001" }, compra: 1000, pago: 0 },
    { op: { fecha: "2026-10-15", referencia: "OP 12" }, compra: 0, pago: 400, medio: "Cheque o e-cheq" },
  ], { hoy: HOY });
  const solo = hojas(xlsxEstadoCuenta({ nombre: "Maderas", proveedor, hoy: HOY }));
  assert.deepEqual(Object.keys(solo), ["Estado de cuenta", "Pendiente de pago"]);
  assert.match(solo["Pendiente de pago"], /0005-00012001/);
  const ambos = hojas(xlsxEstadoCuenta({ nombre: "Ambos", cliente: estadoCliente(CLI, { hoy: HOY }), proveedor, hoy: HOY }));
  assert.deepEqual(Object.keys(ambos), ["Estado de cuenta", "OT por obra", "Pendiente de pago"]);
  assert.match(ambos["Estado de cuenta"], /Como cliente/);
  assert.match(ambos["Estado de cuenta"], /Como proveedor/);
  assert.equal(nombreArchivoXlsx("Estado de cuenta - Maderas - 2026-11-20.pdf"), "Estado de cuenta - Maderas - 2026-11-20.xlsx");
});

test("botón — la ventanita ofrece PDF y Excel", async () => {
  const { default: BotonEstadoCuenta } = await import("../app/components/FinanzasEstadoCuenta.jsx");
  render(<BotonEstadoCuenta cliente="c1" nombre="Hotel Norte" />);
  fireEvent.click(screen.getByRole("button", { name: /Estado de cuenta en PDF o Excel/ }));
  assert.ok(screen.getByRole("button", { name: "📥 Descargar PDF" }));
  assert.ok(screen.getByRole("button", { name: "📊 Descargar Excel" }));
  cleanup();
});

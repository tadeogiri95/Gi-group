// tests/filtros-finanzas.test.js — La barra de filtros de Finanzas (01/12,
// pedido de Tadeo): las reglas de app/lib/filtrosFinanzas.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FILTROS_VACIOS, filtrarFilas, cuantosFiltros, errorFiltros, montoFiltro, opcionesDe, entidadDeOperacion } from "../app/lib/filtrosFinanzas.js";

const FILAS = [
  { id: 1, fecha: "2026-11-01", monto: 1500, lado: "debe", tipo: "COMPRA", contra: ["02.01.02.001"], quien: "p:5", texto: "Compra de placas Egger" },
  { id: 2, fecha: "2026-11-10", monto: -250000.5, lado: "haber", tipo: "PAGO", contra: ["01.01.01.001.001.01"], quien: "c:8", texto: "Cobro OT 120 Pérez" },
  { id: 3, fecha: "2026-11-20", monto: 90000, lado: "debe", tipo: "COMPRA", contra: ["02.01.02.001.003"], quien: "", texto: "Herrajes Hafele" },
];
const LEE = { fecha: (r) => r.fecha, monto: (r) => r.monto, lado: (r) => r.lado, tipo: (r) => r.tipo, contra: (r) => r.contra, entidad: (r) => r.quien, texto: (r) => r.texto };
const ids = (f) => filtrarFilas(FILAS, { ...FILTROS_VACIOS, ...f }, LEE).map((r) => r.id);

test("sin filtros pasan todos", () => {
  assert.deepEqual(ids({}), [1, 2, 3]);
});

test("fechas desde y hasta, incluidas", () => {
  assert.deepEqual(ids({ desde: "2026-11-10" }), [2, 3]);
  assert.deepEqual(ids({ hasta: "2026-11-10" }), [1, 2]);
  assert.deepEqual(ids({ desde: "2026-11-02", hasta: "2026-11-19" }), [2]);
});

test("monto: sin signo, con puntos y comas como se escribe en Argentina", () => {
  assert.deepEqual(ids({ montoDesde: "100.000" }), [2]);
  assert.deepEqual(ids({ montoHasta: "1500" }), [1]);
  assert.deepEqual(ids({ montoDesde: "1.500", montoHasta: "$ 90000,00" }), [1, 3]);
  assert.deepEqual(ids({ montoDesde: "250.000,50", montoHasta: "250000,50" }), [2], "el monto exacto");
  assert.deepEqual(ids({ montoDesde: "abc" }), [1, 2, 3], "un monto mal escrito no filtra (se avisa aparte)");
});

test("texto sin acentos ni mayúsculas, todas las palabras", () => {
  assert.deepEqual(ids({ texto: "perez" }), [2]);
  assert.deepEqual(ids({ texto: "ot 120" }), [2]);
  assert.deepEqual(ids({ texto: "compra hafele" }), []);
});

test("proveedor o cliente, debe o haber, tipo y cuenta contra (con las de abajo)", () => {
  assert.deepEqual(ids({ entidad: "p:5" }), [1]);
  assert.deepEqual(ids({ lado: "haber" }), [2]);
  assert.deepEqual(ids({ tipo: "COMPRA" }), [1, 3]);
  assert.deepEqual(ids({ contra: "02.01.02.001" }), [1, 3]);
  assert.deepEqual(ids({ tipo: "COMPRA", montoDesde: "10000" }), [3], "se combinan");
});

test("un filtro sin lector no filtra", () => {
  assert.equal(filtrarFilas(FILAS, { tipo: "PAGO" }, {}).length, 3);
});

test("cuántos filtros, errores y montos", () => {
  assert.equal(cuantosFiltros({ ...FILTROS_VACIOS, texto: "x", montoDesde: "1" }), 1);
  assert.equal(cuantosFiltros({ ...FILTROS_VACIOS, texto: "x", montoDesde: "1" }, []), 2);
  assert.match(errorFiltros({ montoDesde: "abc" }), /número/);
  assert.match(errorFiltros({ montoDesde: "500", montoHasta: "100" }), /mayor/);
  assert.match(errorFiltros({ desde: "2026-12-01", hasta: "2026-11-01" }), /posterior/);
  assert.equal(errorFiltros({ montoDesde: "100", montoHasta: "500" }), null);
  assert.equal(montoFiltro(""), null);
  assert.equal(montoFiltro("-1.234,5"), 1234.5);
});

test("opciones sin repetir y ordenadas; proveedor, cliente o nombre escrito", () => {
  const mapas = { proveedores: new Map([["5", "Egger"]]), clientes: new Map([["8", "Pérez"]]) };
  assert.deepEqual(entidadDeOperacion({ proveedor_id: 5 }, mapas), { valor: "p:5", nombre: "Egger" });
  assert.deepEqual(entidadDeOperacion({ cliente_id: 8 }, mapas), { valor: "c:8", nombre: "Pérez" });
  assert.deepEqual(entidadDeOperacion({ entidad: "Ánibal " }, mapas), { valor: "t:anibal", nombre: "Ánibal" });
  assert.equal(entidadDeOperacion({}, mapas), null);
  const ops = [{ proveedor_id: 5 }, { cliente_id: 8 }, { proveedor_id: 5 }, {}];
  assert.deepEqual(opcionesDe(ops, (o) => entidadDeOperacion(o, mapas)).map((o) => o.nombre), ["Egger", "Pérez"]);
});

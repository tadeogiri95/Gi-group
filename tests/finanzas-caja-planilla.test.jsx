// tests/finanzas-caja-planilla.test.jsx — 30/11 (Tadeo: cargar cajas con la
// planilla que baja de la aplicación de gastos: Fecha, Hora, Cuenta,
// Categoría, Ingreso, Gasto, Descripción). Se lee tal cual, la categoría y
// la otra caja de un pase sugieren tipo y cuenta, y lo ya cargado no se repite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cajasDePlanilla, fechaExtracto, movimientosDeGrilla, paseDePlanilla } from "../app/lib/finanzasExtracto.js";
import { emparejarExtracto, reglasDeConfirmados, sugerir, TIPO_PASE } from "../app/lib/finanzasBanco.js";

const CAJA = "01.01.01.001.001.20";
const PRINCIPAL = "01.01.01.001.001.01";
const grilla = [
  ["Movimientos"], ["27/Noviembre/2026"], ["CAJA EZE"], [],
  ["", "Fecha", "Hora", "Cuenta", "Categoría", "Ingreso", "Gasto", "Descripción"],
  ["1", "46024.9875", "46024.9875", "CAJA EZE", "COMIDA", "0", "70000", "Socios"],
  ["2", "46041.7076", "46041.7076", "CAJA EZE", "Transferencia", "450000", "0", "A cuenta (Transferencia Origen: CAJA Gi -> Destino: CAJA EZE)"],
  ["3", "46042.5", "46042.5", "CAJA EZE", "COMIDA", "0", "37000", "Socios"],
];

test("la planilla de la aplicación se lee tal cual: fecha de Excel con hora, Gasto, categoría y pase", () => {
  assert.equal(fechaExtracto("46024.9875"), "2026-01-02");
  const r = movimientosDeGrilla(grilla);
  assert.equal(r.error, undefined);
  assert.equal(r.movimientos.length, 3);
  assert.deepEqual(r.movimientos.map((m) => m.importe), [-70000, 450000, -37000]);
  assert.equal(r.movimientos[0].descripcion, "COMIDA · Socios");
  assert.equal(r.movimientos[0].categoria, "COMIDA");
  assert.equal(r.movimientos[0].de, "CAJA EZE");
  assert.equal(r.movimientos[1].otra, "CAJA Gi");
  assert.deepEqual(cajasDePlanilla(r.movimientos), [{ nombre: "CAJA EZE", n: 3 }]);
  assert.deepEqual(paseDePlanilla("x (Transferencia Origen: CAJA Gi -> Destino: CAJA EZE)"), { origen: "CAJA Gi", destino: "CAJA EZE" });
});

test("la categoría y la otra caja del pase se aprenden y se sugieren", () => {
  const { movimientos } = movimientosDeGrilla(grilla);
  // Sin reglas: el pase sugiere el tipo, sin cuenta; lo demás, nada
  assert.deepEqual(sugerir(movimientos[1], {}), { tipo: TIPO_PASE, contra: null, entidad: "", por: "pase" });
  assert.equal(sugerir(movimientos[0], {}), null);
  const reglas = reglasDeConfirmados([
    { ...movimientos[0], tipo: "GASTOS VARIOS", contra: "05.01" },
    { ...movimientos[1], tipo: TIPO_PASE, contra: PRINCIPAL },
  ]);
  const otraComida = { ...movimientos[2], descripcion: "COMIDA · Almuerzo obra" };
  assert.equal(sugerir(otraComida, reglas).contra, "05.01");
  assert.equal(sugerir(otraComida, reglas).por, "categoria");
  assert.equal(sugerir(movimientos[1], reglas).contra, PRINCIPAL);
  assert.equal(sugerir(movimientos[1], reglas).por, "pase");
});

test("lo ya cargado no se repite: misma marca o el pase cargado desde la otra caja", () => {
  const { movimientos } = movimientosDeGrilla(grilla);
  const primera = emparejarExtracto(movimientos, [], CAJA);
  const yaCargada = { id: 1, fecha: movimientos[0].fecha, total: 70000, total_ars: 70000, moneda: "ARS", cuenta_debe: "05.01", cuenta_haber: CAJA, origen: "banco", origen_id: primera.filas[0].marca };
  const pase = { id: 2, fecha: movimientos[1].fecha, total: 450000, total_ars: 450000, moneda: "ARS", cuenta_debe: CAJA, cuenta_haber: PRINCIPAL, origen: "banco", origen_id: "otra" };
  const { filas } = emparejarExtracto(movimientos, [yaCargada, pase], CAJA);
  assert.equal(filas[0].op?.id, 1);
  assert.equal(filas[0].ya, true);
  assert.equal(filas[1].op?.id, 2);
  assert.equal(filas[2].op, null);
});

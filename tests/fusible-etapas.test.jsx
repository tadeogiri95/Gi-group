// tests/fusible-etapas.test.jsx — Fusible de etapas superadas (03/12): si la
// OT pasó por completo Corte, lo que falta de placas y fondos ya no se
// necesita; si pasó Canto, lo mismo con los cantos. No descuenta dos veces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { etapaFusible, etapaSuperada, cerradosPorEtapa, mapaCerrados, cerradosParaPlanilla } from "../app/lib/fusibleEtapas.js";
import { materialOt } from "../app/lib/stock.js";
import { piezasConManual } from "../app/lib/avanceManual.js";
import { scriptPlanilla } from "../app/lib/planillaMrp.js";
import { opcionesBoton } from "../app/lib/menuGestion.js";

const MELA = { sku: "P1", nombre: "MELAMINA MDF 18 MM BLANCO", familia: "Placas, chapas, mallas y paneles", division: "MADERA" };
const FONDO = { sku: "F1", nombre: "FONDO MDF 5,5 MM", familia: "Placas, chapas, mallas y paneles", division: "MADERA" };
const CANTO = { sku: "C1", nombre: "CANTO ABS 22 MM BLANCO", familia: "Herrajes y Accesorios" };
const BISAGRA = { sku: "H1", nombre: "BISAGRA CIERRE SUAVE", familia: "Herrajes y Accesorios" };
const CHAPA = { sku: "X1", nombre: "CHAPA HIERRO 1,2 MM", familia: "Placas, chapas, mallas y paneles", division: "HIERRO" };
const articulos = new Map([MELA, FONDO, CANTO, BISAGRA, CHAPA].map((a) => [a.sku, a]));
const codigos = { corte: 1, canteado: 2 };

test("etapaFusible — placas y fondos van con Corte, cantos con Canto, el resto nada", () => {
  assert.equal(etapaFusible(MELA), "corte");
  assert.equal(etapaFusible(FONDO), "corte");
  assert.equal(etapaFusible(CANTO), "canteado");
  assert.equal(etapaFusible(BISAGRA), null);
  assert.equal(etapaFusible(CHAPA), null, "la chapa de hierro no es placa de madera");
});

test("etapaSuperada — solo con un dato que lo diga", () => {
  assert.equal(etapaSuperada({ ot: "A", codigo: 1 }), false, "sin datos no se cierra");
  assert.equal(etapaSuperada({ ot: "A", codigo: null, avance: [{ ot: "A", etapa: 1, estado: "terminada" }] }), false);
  assert.equal(etapaSuperada({ ot: "A", codigo: 1, avance: [{ ot: "A", etapa: 1, estado: "terminada" }] }), true);
  assert.equal(etapaSuperada({ ot: "A", codigo: 1, avance: [{ ot: "A", etapa: 1, estado: "no_aplica" }] }), true);
  assert.equal(etapaSuperada({ ot: "A", codigo: 1, piezas: [{ ot: "A", etapa: 1, total: 10, pasaron: 10 }] }), true);
  assert.equal(etapaSuperada({ ot: "A", codigo: 1, piezas: [{ ot: "A", etapa: 1, total: 10, pasaron: 6 }] }), false, "parcial no dispara");
  // Checkeo manual al 100 % en un proceso sin escaneo
  const piezas = piezasConManual([], [{ ot: "A", avance_manual: { activo: true, etapas: { 1: 100, 2: 40 } } }]);
  assert.equal(etapaSuperada({ ot: "A", codigo: 1, piezas }), true);
  assert.equal(etapaSuperada({ ot: "A", codigo: 2, piezas }), false);
});

test("cerradosPorEtapa — apaga lo que falta de la etapa superada, sin descontar dos veces", () => {
  const necesidades = new Map([
    ["A", new Map([["P1", 10], ["F1", 2], ["C1", 50], ["H1", 8]])],
    ["B", new Map([["P1", 4], ["C1", 20]])],
  ]);
  const retirado = new Map([["A|P1", 7], ["A|F1", 2]]);
  const piezas = [{ ot: "A", etapa: 1, total: 30, pasaron: 30 }, { ot: "A", etapa: 2, total: 30, pasaron: 12 }, { ot: "B", etapa: 1, total: 5, pasaron: 2 }];
  const c = cerradosPorEtapa({ necesidades, retirado, articulos, codigos, piezas });
  assert.deepEqual(c, [
    { ot: "A", sku: "F1", etapa: "corte", nombreEtapa: "Corte", necesario: 2, retirado: 2, sinConsumo: 0 },
    { ot: "A", sku: "P1", etapa: "corte", nombreEtapa: "Corte", necesario: 10, retirado: 7, sinConsumo: 3 },
  ], "Canto al 40 % y la OT B a medio cortar no se tocan; la bisagra nunca");
  assert.equal(mapaCerrados(c).get("A|P1"), "corte");
  assert.deepEqual(cerradosParaPlanilla(c)[1], { ot: "A", sku: "P1", texto: "SÍ · Corte" });
});

test("materialOt — lo cerrado por etapa ya no falta y queda como sin consumo", () => {
  const nec = [{ sku: "P1", cantidad: 10 }, { sku: "F1", cantidad: 2 }, { sku: "H1", cantidad: 8 }];
  const mov = [{ sku: "P1", cantidad: 7, tipo: "consumo" }, { sku: "F1", cantidad: 2, tipo: "consumo" }];
  const m = materialOt(nec, mov, [], new Map([["P1", "corte"], ["F1", "corte"]]));
  const p1 = m.filas.find((f) => f.sku === "P1");
  assert.equal(p1.falta, 0);
  assert.equal(p1.cerradoPor, "corte");
  assert.equal(p1.sinConsumo, 3);
  const f1 = m.filas.find((f) => f.sku === "F1");
  assert.equal(f1.cerradoPor, null, "lo ya retirado completo sigue como completo");
  assert.equal(m.filas.find((f) => f.sku === "H1").falta, 8);
  assert.equal(m.conFalta, 1);
  assert.equal(m.completos, 1);
  assert.equal(m.cerradosSinConsumo, 1);
  // Sin fusible, como antes
  assert.equal(materialOt(nec, mov).filas.find((f) => f.sku === "P1").falta, 3);
});

test("script — marca la columna CERRADO POR ETAPA (GYPI) y la crea si no está", () => {
  const script = scriptPlanilla({ url: "https://gypi.test/api/stock/planilla", clave: "gyp_x" });
  const gypiCerrados = new Function("SpreadsheetApp", "console", `${script}\nreturn gypiCerrados_;`)({ flush: () => {} }, { warn: () => {} });
  const celdas = [
    ["Necesidades", "", "", ""],
    ["", "", "", ""],
    ["SKU", "ARTICULO", "CANTIDAD PRESUPUESTADA", "OT"],
    ["P1", "MELA", 10, "a"],
    ["H1", "BISAGRA", 8, "A"],
    ["P1", "MELA", 3, "B"],
    ["P1", "MELA", 2, "A"],
  ];
  const hoja = {
    getLastRow: () => celdas.length,
    getLastColumn: () => Math.max(...celdas.map((f) => f.length)),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => celdas[r - 1 + i]?.[c - 1 + j] ?? "")),
      setValues: (v) => v.forEach((f, i) => f.forEach((x, j) => { celdas[r - 1 + i][c - 1 + j] = x; })),
      setValue(x) { celdas[r - 1][c - 1] = x; return this; },
      setFontWeight() { return this; },
    }),
  };
  gypiCerrados(hoja, [{ ot: "A", sku: "P1", texto: "SÍ · Corte" }]);
  assert.equal(celdas[2][4], "CERRADO POR ETAPA (GYPI)");
  assert.deepEqual(celdas.slice(3).map((f) => f[4]), ["SÍ · Corte", "", "", "SÍ · Corte"]);
  // La vuelta siguiente reescribe la misma columna (lo que dejó de estar cerrado queda vacío)
  gypiCerrados(hoja, []);
  assert.equal(celdas[2].length, 5, "no agrega otra columna");
  assert.deepEqual(celdas.slice(3).map((f) => f[4]), ["", "", "", ""]);
});

test("menú — Cerrado sin consumo solo para la oficina", () => {
  const empresa = { modulos: { stock: true } };
  assert.ok(opcionesBoton("inventario", empresa, { rol: "gerencial" }).some((o) => o.id === "cerrado-sin-consumo"));
  assert.equal(opcionesBoton("inventario", empresa, { rol: "operativo" }).some((o) => o.id === "cerrado-sin-consumo"), false);
});

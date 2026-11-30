// tests/finanzas-extracto-sin-duplicar.test.jsx — 30/11 (Tadeo: cheques y
// plazos fijos duplicados al cargar extractos). El extracto reconoce el
// débito de un cheque que llega tarde, el renglón del banco con capital e
// interés de un plazo fijo que Gypi tiene en dos movimientos, y el plazo
// fijo que el banco pagó distinto o más tarde (manda el banco).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emparejarExtracto, parecidosEnGypi, plazosEnUnRenglon } from "../app/lib/finanzasBanco.js";
import { planPlazosFijos, vencidosPendientes, lineasDelBanco } from "../app/lib/finanzasPlazosFijos.js";
import { buscarRepetidos, textoRepetido } from "../app/lib/finanzasRepetidos.js";

const BCO = "01.01.01.003.002";
const ctx = { banco: BCO, nombre_banco: "Credicoop", cuenta_pf: "PF", tipo_c: "PLAZO FIJO", tipo_r: "PLAZO FIJO", tipo_i: "RENDIMIENTOS FINANCIEROS", cuenta_interes: "INT" };
const plazo = { certificado: "17546006", depositado: 1000000, reembolsar: 1030000, interes: 30000, vencimiento: "2026-11-20", constituido: "2026-10-21", moneda: "ARS", tipo: "" };
const constitucion = { id: 1, fecha: "2026-10-21", tipo: "PLAZO FIJO", total: 1000000, cuenta_debe: "PF", cuenta_haber: BCO, descripcion: "Constitucion plazo fijo", origen: "banco" };
const gypiR = { id: 10, fecha: "2026-11-20", tipo: "PLAZO FIJO", total: 1000000, total_ars: 1000000, cuenta_debe: BCO, cuenta_haber: "PF", origen: "plazo_fijo", origen_id: "pf17546006:r" };
const gypiI = { id: 11, fecha: "2026-11-20", tipo: "RENDIMIENTOS FINANCIEROS", total: 30000, total_ars: 30000, cuenta_debe: BCO, cuenta_haber: "INT", origen: "plazo_fijo", origen_id: "pf17546006:i" };

test("extracto — el renglón con capital e interés es el vencimiento y el interés que Gypi ya tenía", () => {
  const { filas, sin_banco } = emparejarExtracto([{ fecha: "2026-11-20", descripcion: "ACREDITACION PLAZO FIJO", importe: 1030000 }], [gypiR, gypiI], BCO);
  assert.equal(filas[0].op.id, 10);
  assert.deepEqual(filas[0].junto.map((o) => o.id), [11]);
  assert.equal(filas[0].ajuste_interes, null);
  assert.equal(sin_banco.length, 0);
  // Ya no propone "Dejar como dice el banco" sobre el capital (eso dejaba el interés dos veces)
  assert.equal(parecidosEnGypi(filas, sin_banco, BCO).size, 0);
});

test("extracto — si el banco pagó otro interés, se avisa para dejarlo como dice el banco", () => {
  const { filas } = emparejarExtracto([{ fecha: "2026-11-23", descripcion: "ACRED P.F.", importe: 1031250.5 }], [gypiR, gypiI], BCO);
  assert.equal(filas[0].op.id, 10);
  assert.deepEqual(filas[0].ajuste_interes, { id: 11, de: 30000, a: 31250.5 });
});

test("extracto — no confunde otra entrada de plata con el plazo fijo", () => {
  // Más del doble del interés, muy lejos del vencimiento, o un egreso
  const m = plazosEnUnRenglon([
    { fecha: "2026-11-20", importe: 1100000 },
    { fecha: "2026-12-15", importe: 1030000 },
    { fecha: "2026-11-20", importe: -1030000 },
  ], [gypiR, gypiI], BCO);
  assert.equal(m.size, 0);
});

test("extracto — el débito de un cheque que Gypi ya marcó se reconoce aunque el banco lo debite semanas después", () => {
  const cheque = { id: 20, fecha: "2026-11-05", total: 500000, total_ars: 500000, cuenta_debe: "ECHEQ", cuenta_haber: BCO, origen: "cheque", origen_id: "5:debitado" };
  const tarde = emparejarExtracto([{ fecha: "2026-11-30", descripcion: "ECHEQ PAGO CAMARA", importe: -500000 }], [cheque], BCO);
  assert.equal(tarde.filas[0].op?.id, 20);
  // Más de 35 días o mucho antes, no
  const lejos = emparejarExtracto([{ fecha: "2026-12-20", descripcion: "ECHEQ PAGO CAMARA", importe: -500000 }], [cheque], BCO);
  assert.equal(lejos.filas[0].op, null);
  // Lo cargado a mano sigue hasta 7 días
  const manual = emparejarExtracto([{ fecha: "2026-11-30", descripcion: "X", importe: -500000 }], [{ ...cheque, origen: "manual" }], BCO);
  assert.equal(manual.filas[0].op, null);
});

test("plazos fijos — manda el banco: pagó un poco más que la planilla o tardó una semana, no se vuelve a cargar", () => {
  for (const linea of [
    { fecha: "2026-11-27", total: 1030000 },
    { fecha: "2026-11-20", total: 1030005 },
    { fecha: "2026-11-24", total: 1045000 },
  ]) {
    const ops = [constitucion, { id: 2, tipo: "PLAZO FIJO", cuenta_debe: BCO, cuenta_haber: "PF", descripcion: "Acreditacion plazo fijo", origen: "banco", ...linea }];
    const plan = planPlazosFijos({ plazos: [plazo], ops, ctx, cuentasPf: ["PF"], cuentasInteres: ["INT"], hoy: "2026-11-30" });
    assert.deepEqual(plan.ops.map((o) => o.origen_id), ["pf17546006:ij"], `${linea.fecha} ${linea.total}`);
    // El interés que se registra es el que pagó el banco
    assert.equal(plan.ops[0].total, linea.total - 1000000);
    const v = vencidosPendientes([{ ...plazo, banco: BCO, cuenta_pf: "PF" }], ops, ["PF"], "2026-11-30", { cuentasInteres: ["INT"] });
    assert.equal(v[0].falta.r, false);
    assert.equal(v[0].falta.i, false);
  }
});

test("lineasDelBanco — de dos renglones parecidos elige el más cercano a la planilla; más del doble del interés no es del plazo", () => {
  const base = { cuenta_debe: BCO, cuenta_haber: "PF", origen: "banco", descripcion: "Acred" };
  const b = lineasDelBanco(plazo, [{ ...base, id: 3, fecha: "2026-11-21", total: 1050000 }, { ...base, id: 4, fecha: "2026-11-21", total: 1030100 }], { pfs: new Set(["PF"]), banco: BCO });
  assert.equal(b.juntos.id, 4);
  const nada = lineasDelBanco(plazo, [{ ...base, id: 5, fecha: "2026-11-21", total: 1070000 }], { pfs: new Set(["PF"]), banco: BCO });
  assert.equal(nada.juntos, null);
});

test("repetidos — con más días se dice cuántos", () => {
  const nueva = { fecha: "2026-11-05", total: 500000, total_ars: 500000, cuenta_debe: "ECHEQ", cuenta_haber: BCO };
  const existe = { id: 7, fecha: "2026-11-25", total: 500000, total_ars: 500000, cuenta_debe: "X", cuenta_haber: BCO, origen: "banco", tipo: "PAGO ECHEQ" };
  assert.equal(buscarRepetidos([nueva], [existe], [BCO]).length, 0);
  const r = buscarRepetidos([nueva], [existe], [BCO], { diasMax: 35 });
  assert.equal(r.length, 1);
  assert.match(textoRepetido(r[0]), /con 20 días de diferencia/);
});

// tests/feriados-nacionales.test.js — Cambio 2 de la auditoría del 01/01/2027:
// Producción usa los feriados nacionales sin cargarlos a mano, y Finanzas
// sigue con los mismos más el Día del Bancario.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FERIADOS_NACIONALES, FECHAS_NACIONALES, anioConFeriados, feriadoNacional } from "../app/lib/feriadosNacionales.js";
import { feriadosDe, calendario, diaLaborable } from "../app/lib/secuencia.js";
import { FERIADOS_BANCARIOS, feriadosFinanzas } from "../app/lib/finanzasDiasHabiles.js";

const GRILLA = [0, 9, 9, 9, 9, 9, 0]; // domingo a sábado

test("la lista: fechas válidas, sin repetidos y con 2026 y 2027", () => {
  assert.ok(FERIADOS_NACIONALES.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.fecha) && f.nombre));
  assert.equal(FECHAS_NACIONALES.size, FERIADOS_NACIONALES.length);
  assert.ok(anioConFeriados(2026) && anioConFeriados(2027));
  assert.equal(anioConFeriados(2031), false);
  assert.equal(feriadoNacional("2027-02-08"), "Carnaval");
  assert.equal(feriadoNacional("2027-02-10"), null);
  assert.ok(!FERIADOS_NACIONALES.some((f) => /bancario/i.test(f.nombre)), "el Día del Bancario la planta trabaja");
});

test("Producción: los nacionales entran solos y se suman los de la empresa", () => {
  const sinCargar = feriadosDe({});
  assert.ok(sinCargar.has("2027-02-08") && sinCargar.has("2027-03-26"), "Carnaval y Viernes Santo 2027");
  assert.equal(sinCargar.has("2027-11-06"), false, "Día del Bancario no");
  const conPropio = feriadosDe({ feriados: [{ fecha: "2027-01-04", nombre: "Cierre de planta" }] });
  assert.ok(conPropio.has("2027-01-04") && conPropio.has("2027-02-09"));
  assert.ok(feriadosDe(null).has("2027-04-02"));
});

test("el plan no cuenta horas en Carnaval 2027", () => {
  const f = feriadosDe({});
  const hab = diaLaborable(GRILLA, null, f);
  assert.equal(hab("2027-02-08"), false, "lunes de Carnaval");
  assert.equal(hab("2027-02-10"), true, "miércoles común");
  const cal = calendario("2027-02-08", GRILLA, null, f);
  assert.equal(cal.punto(0).fecha, "2027-02-10", "el primer día de trabajo es el miércoles");
});

test("Finanzas: los mismos nacionales más el Día del Bancario, ordenados", () => {
  const fechas = FERIADOS_BANCARIOS.map((x) => x.fecha);
  assert.ok(FERIADOS_NACIONALES.every((n) => fechas.includes(n.fecha)));
  assert.ok(fechas.includes("2026-11-06") && fechas.includes("2027-11-06"));
  assert.deepEqual(fechas, [...fechas].sort());
  assert.ok(feriadosFinanzas(null).has("2027-11-06"));
});

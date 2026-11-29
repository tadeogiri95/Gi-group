// tests/pantallas-partidas.test.js — C2 y C3 de la auditoría del 28/11:
// Planificación (1458 renglones) y Minuta (1263) quedaron partidas en partes
// chicas, cada una en su archivo. Que no vuelvan a crecer de golpe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const COMP = new URL("../app/components/", import.meta.url);
const renglones = (f) => readFileSync(new URL(f, COMP), "utf8").split("\n").length;
const TOPE = 650;

test("Planificación y Minuta: la pantalla y cada parte quedan por debajo del tope", () => {
  const archivos = [
    "PlanificacionScreen.jsx", "MinutaScreen.jsx",
    ...readdirSync(new URL("planificacion/", COMP)).map((n) => `planificacion/${n}`),
    ...readdirSync(new URL("minuta/", COMP)).map((n) => `minuta/${n}`),
  ];
  assert.ok(archivos.length >= 11, "las partes están en planificacion/ y minuta/");
  for (const f of archivos) assert.ok(renglones(f) <= TOPE, `${f}: ${renglones(f)} renglones (tope ${TOPE}); separá otra parte`);
});

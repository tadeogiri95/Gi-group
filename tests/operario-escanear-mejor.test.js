// tests/operario-escanear-mejor.test.js — Parte 3 de la mejora del operario
// en el celular (03/12): al escanear piezas el resultado suena y vibra
// distinto (bien, mirá, error), la cámara no suma otro bip encima, y en
// Retirar material lo primero es escanear o buscar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { SONIDOS_RESULTADO, sonarResultado } = await import("../app/lib/bip.js");
const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("bien, mirá y error suenan y vibran distinto", () => {
  const { verde, amarillo, rojo } = SONIDOS_RESULTADO;
  assert.equal(verde.notas.length, 1);
  assert.equal(amarillo.notas.length, 2, "amarillo: dos bips");
  assert.ok(rojo.notas[0][0] < verde.notas[0][0], "rojo es más grave");
  assert.ok(rojo.notas[0][1] > verde.notas[0][1], "rojo es más largo");
  assert.deepEqual(rojo.vibracion, [250, 80, 250]);
  assert.notDeepEqual(amarillo.vibracion, verde.vibracion);
});

test("sonarResultado: sin navegador no hace nada y un tono desconocido no rompe", () => {
  assert.doesNotThrow(() => sonarResultado("rojo"));
  assert.doesNotThrow(() => sonarResultado("otro"));
});

test("Escanear piezas: suena por resultado y la cámara no bipea encima", () => {
  const s = leer("app/components/EscanearPiezas.jsx");
  assert.match(s, /const agregar = \(r\) => \{\s*sonarResultado\(r\.tono\);/);
  assert.match(s, /<EscanerCodigo onCodigo=\{anotar\} mira sinBip /);
  assert.match(leer("app/components/EscanerCodigo.jsx"), /if \(!sinBipRef\.current\) bip\(\);/);
});

test("Retirar material: escanear y buscar primero; Traer de una OT y Placas abajo, en Otras formas", () => {
  const s = leer("app/components/RetirarMaterial.jsx");
  const escanear = s.indexOf("📷 Escanear el QR del artículo");
  const otras = s.indexOf("Otras formas");
  assert.ok(escanear > 0 && otras > escanear);
  assert.ok(s.lastIndexOf("📋 Traer lo que necesita una OT") > otras);
  assert.ok(s.indexOf("🪚 Placas cortadas (sin elegir OT)") > otras);
});

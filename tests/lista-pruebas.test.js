// tests/lista-pruebas.test.js — F2 de la auditoría del 28/11: la lista de
// pruebas es automática. Antes cada prueba nueva se anotaba a mano en
// package.json (dos veces: "test" y "test:coverage"), y cuatro habían quedado
// afuera de la cobertura. Ahora npm test corre todo lo que está en tests/ y
// termina en .test.js, .test.jsx, .test.ts, .test.tsx o .test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = new URL("..", import.meta.url).pathname;
const PATRON = '"tests/*.test.{js,jsx,ts,tsx,mjs}"';
const ES_PRUEBA = /\.test\.(js|jsx|ts|tsx|mjs)$/;
const scripts = JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8")).scripts;

test("npm test y la cobertura corren todas las pruebas de tests/, sin lista a mano", () => {
  for (const s of ["test", "test:coverage"]) {
    assert.ok(scripts[s].endsWith(` ${PATRON}`), `${s} usa el patrón`);
    assert.doesNotMatch(scripts[s], /tests\/[\w-]+\.test\./, `${s} sin pruebas anotadas una por una`);
  }
});

test("Todo archivo de código en tests/ es una prueba que el patrón encuentra (o un ayudante)", () => {
  const sueltos = readdirSync(join(RAIZ, "tests"))
    .filter((n) => statSync(join(RAIZ, "tests", n)).isFile() && /\.(c|m)?(j|t)sx?$/.test(n) && !ES_PRUEBA.test(n));
  assert.deepEqual(sueltos, [], "nombrarla algo.test.js (o .jsx); los ayudantes van en tests/helpers/");
});

test("Las carpetas de tests/ son solo de ayudantes y archivos de muestra (el patrón no entra en subcarpetas)", () => {
  const carpetas = readdirSync(join(RAIZ, "tests")).filter((n) => statSync(join(RAIZ, "tests", n)).isDirectory()).sort();
  assert.deepEqual(carpetas, ["fixtures", "helpers"]);
  for (const c of carpetas) {
    const pruebas = readdirSync(join(RAIZ, "tests", c)).filter((n) => ES_PRUEBA.test(n));
    assert.deepEqual(pruebas, [], `una prueba en tests/${c}/ no correría`);
  }
});

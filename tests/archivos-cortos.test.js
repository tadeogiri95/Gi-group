// tests/archivos-cortos.test.js — auditoría 24/12, C1: ningún archivo de app
// pasa las 1.000 líneas (los largos se partieron en C1a-C1e). Un archivo corto
// se lee, se prueba y se arregla sin tocar lo que no hace falta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = new URL("..", import.meta.url).pathname;
const MAX = 1000;
// schemas.ts es la lista de validaciones de cada pedido: una al lado de la otra.
const EXCEPCIONES = new Set(["app/lib/schemas.ts"]);

function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(jsx?|tsx?|mjs)$/.test(n) ? [p] : [];
  });
}

test("C1 — ningún archivo de app pasa las 1.000 líneas", () => {
  const largos = archivos(join(RAIZ, "app"))
    .map((p) => ({ r: relative(RAIZ, p), n: readFileSync(p, "utf8").split("\n").length }))
    .filter(({ r, n }) => n > MAX && !EXCEPCIONES.has(r))
    .map(({ r, n }) => `${r} (${n})`);
  assert.deepEqual(largos, [], `Partir en archivos más chicos: ${largos.join(", ")}`);
});

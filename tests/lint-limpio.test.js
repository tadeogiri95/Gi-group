// tests/lint-limpio.test.js — C1 de la auditoría del 28/11: la revisión del
// código (npm run lint) quedó en 0 avisos y no deja pasar ninguno nuevo. Antes
// había 1.914, casi todos falsas alarmas, y un aviso real no se notaba.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("npm run lint no deja pasar avisos", () => {
  assert.match(JSON.parse(leer("package.json")).scripts.lint, /--max-warnings 0\b/);
});

test("Cada regla apagada dice por qué", () => {
  const cfg = leer("eslint.config.mjs").split("\n");
  const apagadas = cfg.map((l, i) => [l, i]).filter(([l]) => /": "off"/.test(l));
  assert.ok(apagadas.length > 0);
  for (const [l, i] of apagadas) {
    const antes = cfg.slice(Math.max(0, i - 12), i).join("\n");
    assert.match(antes, /\/\/ /, `${l.trim()} sin comentario arriba`);
  }
});

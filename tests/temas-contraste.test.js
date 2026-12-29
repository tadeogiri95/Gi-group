// Cambio 17 (28/12): seis temas (Claro, Ejecutivo, Industrial, Formal,
// Nocturno, Alto contraste). Prueba de contraste para TODOS los temas: el
// texto, el texto secundario, el color de la marca como letra y la letra de
// los botones se tienen que leer (WCAG: 4,5 a 1; el texto común 7 a 1).
import { test } from "node:test";
import assert from "node:assert/strict";

const { THEME_PRESETS, deriveDimMute, contraste, textOnColor, tintaLegible } = await import("../app/lib/theme.js");

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const sobre = (rgba, fondo) => {
  const [r, g, b, a] = rgba.match(/[\d.]+/g).map(Number);
  return [r, g, b].map((c, i) => c * a + fondo[i] * (1 - a));
};

test("están los seis temas del plan", () => {
  const nombres = Object.values(THEME_PRESETS).map((p) => p.label);
  for (const n of ["Claro", "Ejecutivo", "Industrial", "Formal", "Nocturno", "Alto contraste"]) assert.ok(nombres.includes(n), n);
});

test("todos los temas se leen: texto, secundario, marca como letra y botones", () => {
  for (const [clave, p] of Object.entries(THEME_PRESETS)) {
    const fondo = rgb(p.bg);
    assert.ok(contraste(rgb(p.text), fondo) >= 7, `${clave}: texto común`);
    const { dim } = deriveDimMute(p.text, p.bg);
    assert.ok(contraste(sobre(dim, fondo), fondo) >= 4.5, `${clave}: texto secundario`);
    for (const color of [p.primary, p.secondary]) {
      assert.ok(contraste(rgb(tintaLegible(color, p.text, p.bg)), fondo) >= 4.5, `${clave}: ${color} como letra`);
    }
    assert.ok(contraste(rgb(textOnColor(p.primary)), rgb(p.primary)) >= 4.5, `${clave}: letra del botón`);
  }
});

test("Alto contraste: el máximo (texto 15 a 1 o más, marca sin mezclar)", () => {
  const p = THEME_PRESETS.alto_contraste;
  assert.ok(contraste(rgb(p.text), rgb(p.bg)) >= 15);
  assert.equal(tintaLegible(p.primary, p.text, p.bg), p.primary.toUpperCase());
  assert.ok(contraste(rgb(p.primary), rgb(p.bg)) >= 7);
});

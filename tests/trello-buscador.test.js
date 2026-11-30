// tests/trello-buscador.test.js — El buscador de Producción → OT también filtra
// el 🗂️ Trello (Tadeo, 30/11: escribía cliente, obra u OT y no cambiaba nada).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coincideBusquedaOt } from "../app/lib/buscarOt.js";

const ot = { ot: "7100", cliente: "Pérez SA", obra: "Torre Norte", proyecto: "Cocina", descripcion: "Bajo mesada" };

test("busca por OT, cliente, obra, proyecto y descripción, sin importar mayúsculas", () => {
  for (const q of ["710", "pérez", "TORRE", "cocina", "mesada", "  norte  "]) assert.ok(coincideBusquedaOt(ot, q), q);
  assert.equal(coincideBusquedaOt(ot, "López"), false);
});

test("sin texto pasan todas; un número de OT que llega como número no rompe", () => {
  assert.ok(coincideBusquedaOt(ot, ""));
  assert.ok(coincideBusquedaOt(ot, null));
  assert.ok(coincideBusquedaOt({ ot: 7100, cliente: null }, "7100"));
});

test("el Trello recibe las OT filtradas por el buscador y la división, no todas", () => {
  const src = readFileSync(new URL("../app/proyectos_screen.jsx", import.meta.url), "utf8");
  assert.match(src, /<TableroEtapas proyectos=\{paraTrello\}/);
  assert.match(src, /const paraTrello = proyectos\.filter\(p => \(!filtroDiv \|\| p\.division === filtroDiv\) && coincideBusquedaOt\(p, search\)\)/);
});

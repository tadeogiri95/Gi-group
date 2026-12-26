// tests/og-imagen.test.js — E3 (auditoría 24/12): la imagen de vista previa
// del link (/api/og) fallaba con "Expected <div> to have explicit display:
// flex ... if it has more than one child node". El generador de la imagen
// exige display flex en todo div con más de un hijo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../app/api/og/route.js", import.meta.url), "utf8");

test("/api/og — el título con dos partes va en un div con display flex", () => {
  const i = src.indexOf("vos controlás");
  assert.ok(i > 0);
  const div = src.slice(src.lastIndexOf("<div", i), i);
  assert.match(div, /display: 'flex'/);
  assert.match(div, /<span>Tu planta trabaja,&nbsp;<\/span>/);
});

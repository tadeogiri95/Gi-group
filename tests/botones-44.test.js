// tests/botones-44.test.js — M1 de la auditoría del 28/11: todos los botones
// (y lo que se toca: enlaces, listas, campos y casillas con etiqueta) miden
// 44 px de alto o más, para no errar con el dedo o con guantes. Esta prueba
// impide que vuelvan a aparecer botones chicos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = new URL("../app", import.meta.url).pathname;
const TOCABLES = new Set(["button", "a", "select", "input", "label", "li", "Link"]);
// min-h-[NNpx] o min-h-N (de a 4 px) por debajo de 44 px
const CHICO = /\bmin-h-(?:\[(\d+)px\]|(\d+))(?![\w[-])/g;

function archivos(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) archivos(p, out);
    else if (/\.(jsx?|tsx?)$/.test(n)) out.push(p);
  }
  return out;
}

/** Los tocables con alto mínimo menor a 44 px: [archivo:línea, etiqueta, clase]. */
export function botonesChicos() {
  const malos = [];
  for (const p of archivos(RAIZ)) {
    const s = readFileSync(p, "utf8");
    for (const m of s.matchAll(CHICO)) {
      const px = m[1] ? Number(m[1]) : Number(m[2]) * 4;
      if (px === 0 || px >= 44) continue;
      const i = s.lastIndexOf("<", m.index);
      const tag = /^<([A-Za-z.]+)/.exec(s.slice(i))?.[1];
      if (!TOCABLES.has(tag)) continue;
      malos.push([`${p.slice(RAIZ.length + 1)}:${s.slice(0, m.index).split("\n").length}`, tag, m[0]]);
    }
  }
  return malos;
}

test("Ningún botón ni cosa que se toca mide menos de 44 px de alto", () => {
  assert.deepEqual(botonesChicos(), [], "usar min-h-[44px] (o min-h-11) en lo que se toca");
});

test("Las clases de botón de uso común y las constantes de botón miden 44 px o más", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const gbtn = /\.g-btn \{[^}]*min-height: (\d+)px/.exec(css);
  assert.ok(gbtn && Number(gbtn[1]) >= 44, ".g-btn");
  for (const [f, re] of [["components/CostoFinalOt.jsx", /const boton = "min-h-\[44px\]/], ["components/DestinosOt.jsx", /const BOTON = "min-h-\[44px\]/]]) {
    assert.match(readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8"), re, f);
  }
});

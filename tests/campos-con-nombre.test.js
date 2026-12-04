// tests/campos-con-nombre.test.js — F1 (auditoría 04/12): cada campo de carga
// (input, select, textarea) tiene un nombre para los lectores de pantalla:
// aria-label, una <label> que lo envuelve o que lo nombra (htmlFor = id), o
// va dentro de <Field>/campo(), que se lo ponen. Revisión estática del código.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = new URL("../app/", import.meta.url).pathname;

function archivos(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== "api" && f !== "node_modules") archivos(p, out); }
    else if (/\.(jsx?|tsx?)$/.test(f)) out.push(p);
  }
  return out;
}

// <input …>, con atributos que pueden tener {…} anidadas
const ETIQUETA = /<(input|select|textarea)\b((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)\/?>/gs;

export function camposSinNombre(texto) {
  const faltan = [];
  let m;
  ETIQUETA.lastIndex = 0;
  while ((m = ETIQUETA.exec(texto))) {
    const a = m[2];
    if (/type=["'](hidden|submit|button|file)["']/.test(a)) continue;
    if (/aria-label|aria-labelledby|\{\.\.\./.test(a)) continue;
    const antes = texto.slice(0, m.index);
    if (antes.lastIndexOf("<label") > antes.lastIndexOf("</label>")) continue;
    if (antes.lastIndexOf("<Field ") > antes.lastIndexOf("</Field>")) continue;
    const linea = antes.slice(antes.lastIndexOf("\n") + 1);
    if (/campo\(/.test(linea) || /^\s*(\/\/|\*|\/\*)/.test(linea)) continue;
    const id = a.match(/\bid=(?:"([^"]+)"|\{)/);
    if (id && (!id[1] || texto.split(`"${id[1]}"`).length > 2)) continue;
    faltan.push(antes.split("\n").length);
  }
  return faltan;
}

test("F1 — el revisor reconoce los casos", () => {
  assert.deepEqual(camposSinNombre('<input value={x} />'), [1]);
  assert.deepEqual(camposSinNombre('<input aria-label="OT" value={x} />'), []);
  assert.deepEqual(camposSinNombre('<label>OT <input value={x} /></label>'), []);
  assert.deepEqual(camposSinNombre('<label htmlFor="ot">OT</label>\n<input id="ot" />'), []);
  assert.deepEqual(camposSinNombre('<Field label="OT"><input value={x} /></Field>'), []);
  assert.deepEqual(camposSinNombre('<input type="hidden" />'), []);
});

test("F1 — todos los campos de carga de la app tienen nombre para lectores de pantalla", () => {
  const sin = [];
  for (const f of archivos(RAIZ)) {
    for (const n of camposSinNombre(readFileSync(f, "utf8"))) sin.push(`${f.slice(RAIZ.length)}:${n}`);
  }
  assert.deepEqual(sin, [], `Campos sin nombre (poné aria-label o una <label>):\n${sin.join("\n")}`);
});

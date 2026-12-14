// tests/informe-pantalla.test.jsx — 14/12: el PDF del Estado de Resultados
// sale de lo que se ve en la pantalla (vista, fechas, filtros, gráficos).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { clonarPantalla, htmlDePantalla, informePantalla } from "../app/lib/informePantalla.js";

afterEach(() => { cleanup(); document.body.innerHTML = ""; });

function pantalla() {
  const div = document.createElement("div");
  div.innerHTML = `
    <header><button>📄 PDF</button><input type="month" value="2026-01"></header>
    <section data-pdf-bloque="">
      <h3>Simulador</h3>
      <input aria-label="Entregas" value="">
      <input type="range" value="5">
      <input type="checkbox" class="casilla">
      <button>Ir a</button><button aria-pressed="true">Presupuesto de enero</button><button aria-pressed="false">Promedio real</button>
      <details><summary>Los tramos</summary><table><tr><td>oculto</td></tr></table></details><svg role="img"><rect width="10" height="10"></rect></svg>
    </section>`;
  document.body.appendChild(div);
  div.querySelector('[aria-label="Entregas"]').value = "378.000.000";
  div.querySelector(".casilla").checked = true;
  return div;
}

test("clonarPantalla — sin botones ni controles, con los valores que se ven", () => {
  const c = clonarPantalla(pantalla());
  assert.equal(c.querySelector("header"), null);
  assert.equal(c.querySelectorAll("button").length, 0);
  assert.equal(c.querySelector('input[type="range"]'), null);
  assert.match(c.textContent, /378\.000\.000/);
  assert.match(c.textContent, /Presupuesto de enero/, "la opción elegida queda");
  assert.doesNotMatch(c.textContent, /Promedio real|Ir a/);
  assert.ok(c.querySelector(".casilla").hasAttribute("checked"));
  assert.ok(c.querySelector("svg rect"), "los gráficos van");
  assert.match(c.textContent, /Los tramos/);
  assert.doesNotMatch(c.textContent, /oculto/, "lo cerrado va cerrado");
});

test("htmlDePantalla / informePantalla — cabecera con la vista y hoja por bloque", () => {
  const nodo = pantalla();
  const html = htmlDePantalla(nodo, { titulo: "Estado de Resultados · Equilibrio y márgenes", subtitulo: "Ene 26 a Dic 26 · MUEBLES" });
  assert.match(html, /Estado de Resultados · Equilibrio y márgenes/);
  assert.match(html, /Ene 26 a Dic 26 · MUEBLES/);
  assert.match(html, /data-pdf-bloque/);
  assert.doesNotMatch(html, /📄 PDF/);
  const inf = informePantalla({ nodo, titulo: "Estado de Resultados · Real", subtitulo: "Ene 26 a Dic 26 · Toda la empresa", hojas: () => [] });
  assert.equal(inf.titulo, "Estado de Resultados · Real - Ene 26 a Dic 26");
  assert.equal(inf.paginaPorBloque, "[data-pdf-bloque]");
  assert.equal(inf.apaisado, true);
  assert.equal(informePantalla({ nodo: null, titulo: "x" }), null);
});

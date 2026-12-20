// tests/etiqueta-base.test.jsx — D2 del manual de gerencia (20/12): una sola
// plantilla de etiquetas (misma letra, mismo código y la marca del tipo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marcaTipo, cssEtiquetaBase, TIPOS_ETIQUETA } from "../app/lib/etiquetaBase.js";
import { htmlEtiquetasPiezas, htmlEtiquetasModulos } from "../app/lib/piezas.js";
import { htmlRotulos, TAMANOS_ETIQUETA } from "../app/lib/carga.js";
import { htmlEtiquetasArticulos } from "../app/lib/stock.js";

const T = TAMANOS_ETIQUETA[0];
const PROY = { ot: "7932", cliente: "Pérez" };

test("marca del tipo — negra con el nombre; un tipo raro no pone nada", () => {
  assert.equal(marcaTipo("pieza"), '<span class="tipo" data-tipo="pieza">PIEZA</span>');
  assert.equal(marcaTipo("otro"), "");
  assert.deepEqual(Object.keys(TIPOS_ETIQUETA), ["pieza", "modulo", "bulto", "articulo", "maquina"]);
  assert.match(cssEtiquetaBase(), /\.tipo \{[^}]*background: #000; color: #fff/);
});

test("las 5 etiquetas usan la misma letra y llevan su tipo", async () => {
  const etiquetas = {
    pieza: await htmlEtiquetasPiezas({ empresa: "GI", ot: "7932", proyecto: PROY, piezas: [{ id: 1, nombre: "M1-LAT", de: 1, etapas: [] }], tamano: T }),
    modulo: await htmlEtiquetasModulos({ empresa: "GI", ot: "7932", proyecto: PROY, modulos: [{ modulo: "M1", piezas: 3 }], tamano: T }),
    bulto: await htmlRotulos({ empresa: "GI", proyecto: PROY, bultos: [{ numero: 1 }], link: "https://x.y/c", tamano: T }),
    articulo: await htmlEtiquetasArticulos({ empresa: "GI", articulos: [{ sku: "A1", nombre: "Bisagra" }], origen: "https://x.y", slug: "gi", tamano: T }),
    maquina: await htmlEtiquetasArticulos({ empresa: "GI", articulos: [{ sku: "SEC-01", nombre: "Seccionadora" }], origen: "https://x.y", slug: "gi", tamano: T, tipo: "maquina", linkDe: () => "https://x.y/m" }),
  };
  for (const [tipo, html] of Object.entries(etiquetas)) {
    assert.ok(html.includes(`data-tipo="${tipo}"`), `${tipo}: lleva su marca`);
    assert.match(html, /font-family: "Helvetica Neue", Arial, Helvetica, sans-serif/, `${tipo}: misma letra`);
    assert.doesNotMatch(html, /system-ui/, `${tipo}: sin la letra del sistema`);
  }
  // Las etiquetas de módulo del rollo de bultos (EtiquetasModulos) dicen MÓDULO
  const mod = await htmlRotulos({ empresa: "GI", proyecto: PROY, bultos: [{ numero: 1 }], link: "https://x.y/c", tamano: T, titulo: "Módulo" });
  assert.ok(mod.includes('data-tipo="modulo"'));
});

test("la etiqueta de la máquina sale como MÁQUINA", () => {
  const src = readFileSync(new URL("../app/components/FichaMaquina.jsx", import.meta.url), "utf8");
  assert.match(src, /titulo: `Etiqueta \$\{maquina\.codigo\}`, tipo: "maquina",/);
});

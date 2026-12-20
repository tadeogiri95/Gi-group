// tests/identidad-modulos.test.jsx — D1 del manual de gerencia (20/12): un
// ícono y un color por módulo, los mismos del manual, en el menú, la barra de
// abajo, la franja de cada módulo y las secciones del Inicio de la planta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { IDENTIDAD_MODULOS, identidadModulo, claseModulo } from "../app/lib/identidadModulos.js";
import { BOTONES_GESTION } from "../app/lib/menuGestion.js";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const leer = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8");

test("cada botón de gestión tiene su ícono y su color, sin repetir", () => {
  for (const b of Object.keys(BOTONES_GESTION)) assert.ok(IDENTIDAD_MODULOS[b], `${b} sin identidad`);
  const clases = Object.values(IDENTIDAD_MODULOS).map((m) => m.clase);
  assert.equal(new Set(clases).size, clases.length);
  const iconos = Object.values(IDENTIDAD_MODULOS).map((m) => m.icono);
  assert.equal(new Set(iconos).size, iconos.length);
  assert.equal(claseModulo("equipo"), "mod-personal");
  assert.equal(identidadModulo("nada"), null);
  assert.equal(claseModulo(undefined), "");
});

test("los colores son los del manual y cada clase existe en el CSS", () => {
  const manual = { comercial: "#C2281F", produccion: "#E8640C", materiales: "#1D5FD1", logistica: "#0A5E66", finanzas: "#15803D", mantenimiento: "#B26A00", personal: "#0E7C86", config: "#4A505C" };
  for (const [id, color] of Object.entries(manual)) {
    assert.ok(css.includes(`--color-mod-${id}: ${color};`), `color de ${id}`);
    assert.ok(css.includes(`.mod-${id} { --mod: var(--color-mod-${id}); }`), `clase de ${id}`);
  }
  for (const c of ["mod-barra", "mod-activo", "mod-icono", "mod-franja"]) assert.ok(css.includes(`.${c} {`), c);
});

test("se usan en el menú, la barra de abajo, cada módulo y el Inicio de la planta", () => {
  assert.match(leer("components/nav/MenuLateral.jsx"), /className=\{`mb-3 \$\{claseModulo\(g\.id\)\}`\}/);
  assert.match(leer("components/nav/MenuLateral.jsx"), /'mod-activo'/);
  assert.match(leer("components/nav/BottomNav.jsx"), /\$\{claseModulo\(item\.id\)\}/);
  assert.match(leer("components/nav/BottomNav.jsx"), /isActive \? 'mod-activo mod-icono' : ''/);
  assert.match(leer("components/screens/BotonGestionScreen.jsx"), /<div aria-hidden="true" className="mod-franja shrink-0" \/>/);
  assert.match(leer("components/screens/HomeEmp.jsx"), /claseModulo\(MODULO_SECCION\[titulo\]\)/);
});

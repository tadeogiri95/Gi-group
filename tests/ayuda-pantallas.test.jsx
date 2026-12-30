// tests/ayuda-pantallas.test.jsx — Ayuda corta arriba de cada pantalla (29/12):
// cada pantalla de "Lo esencial" tiene sus dos líneas, y la cruz las achica.
import "./helpers/domSetup.js";
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const { AYUDA_PANTALLAS, ayudasCerradas, marcarAyuda } = await import("../app/lib/ayudaPantallas.js");
const { OPCIONES_ESENCIALES } = await import("../app/lib/modoEsencial.js");
const { default: AyudaPantalla } = await import("../app/components/AyudaPantalla.jsx");

beforeEach(() => { try { localStorage.clear(); } catch { /* sin almacenamiento */ } });
afterEach(() => cleanup());

test("cada pantalla esencial tiene su ayuda (OT, una por vista)", () => {
  for (const id of OPCIONES_ESENCIALES) {
    if (id === "ot") continue;
    assert.ok(AYUDA_PANTALLAS[id], id);
  }
  for (const v of ["lista", "etapas", "gantt", "obra"]) assert.ok(AYUDA_PANTALLAS[`ot-${v}`], v);
});

test("dos líneas cortas, sin textos vacíos", () => {
  for (const [id, a] of Object.entries(AYUDA_PANTALLAS)) {
    assert.ok(a.para && a.mira, id);
    assert.ok(a.para.length + a.mira.length < 200, `${id} es muy larga`);
  }
});

test("la cruz la achica y «Para qué sirve» la vuelve a abrir", () => {
  render(<AyudaPantalla id="panel" />);
  screen.getByText(AYUDA_PANTALLAS.panel.para);
  fireEvent.click(screen.getByRole("button", { name: "Cerrar la ayuda" }));
  assert.equal(screen.queryByText(AYUDA_PANTALLAS.panel.para), null);
  assert.deepEqual(ayudasCerradas(), ["panel"]);
  fireEvent.click(screen.getByText("ⓘ Para qué sirve"));
  screen.getByText(AYUDA_PANTALLAS.panel.para);
  assert.deepEqual(ayudasCerradas(), []);
});

test("cerrada en este aparato, sigue cerrada; sin texto no muestra nada", () => {
  marcarAyuda("stock", true);
  render(<AyudaPantalla id="stock" />);
  screen.getByText("ⓘ Para qué sirve");
  cleanup();
  const { container } = render(<AyudaPantalla id="no-existe" />);
  assert.equal(container.innerHTML, "");
});

// tests/confirmador.test.jsx — N3 de la auditoría del 28/11: confirmaciones
// propias de Gypi en vez de la ventanita del navegador (window.confirm).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import Confirmador, { confirmar } from "../app/components/ui/Confirmador.jsx";

afterEach(() => cleanup());

test("Con el Confirmador montado: ventana de Gypi con título, texto y botón claro", async () => {
  const viejo = window.confirm;
  window.confirm = () => { throw new Error("no debe usar la ventanita del navegador"); };
  try {
    render(<Confirmador />);
    let respuesta;
    await act(async () => { respuesta = confirmar("¿Descartar el remito R-1? No entra al stock.", { titulo: "Descartar remito", boton: "Descartar", peligro: true }); });
    assert.ok(screen.getByRole("alertdialog", { name: "Descartar remito" }));
    assert.ok(screen.getByText("¿Descartar el remito R-1? No entra al stock."));
    const si = screen.getByRole("button", { name: "Descartar" });
    assert.match(si.className, /bg-gypi-red/, "lo que borra va en rojo");
    await act(async () => { fireEvent.click(si); });
    assert.equal(await respuesta, true);
    assert.equal(screen.queryByRole("alertdialog"), null, "se cierra al responder");

    await act(async () => { respuesta = confirmar("Primera línea\n\nSegunda línea"); });
    assert.ok(screen.getByText("Primera línea"));
    assert.ok(screen.getByText("Segunda línea"), "cada renglón en su párrafo");
    assert.ok(screen.getByRole("button", { name: "Sí, seguir" }), "botón por defecto");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancelar" })); });
    assert.equal(await respuesta, false);
  } finally {
    window.confirm = viejo;
  }
});

test("Una pregunta nueva cancela la que estaba abierta", async () => {
  render(<Confirmador />);
  let a, b;
  await act(async () => { a = confirmar("Primera"); });
  await act(async () => { b = confirmar("Segunda"); });
  assert.equal(await a, false);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sí, seguir" })); });
  assert.equal(await b, true);
});

test("Sin Confirmador montado (pantalla suelta) usa la del navegador", async () => {
  const viejo = window.confirm;
  window.confirm = (t) => t === "ok";
  try {
    assert.equal(await confirmar("ok"), true);
    assert.equal(await confirmar("no"), false);
  } finally {
    window.confirm = viejo;
  }
});

test("Está montado una vez para toda la app y nadie usa window.confirm", () => {
  assert.match(readFileSync(new URL("../app/layout.js", import.meta.url), "utf8"), /<Confirmador \/>/);
  const raiz = new URL("../app", import.meta.url).pathname;
  const conConfirm = [];
  const recorrer = (dir) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) recorrer(p);
      else if (/\.(jsx?|tsx?)$/.test(n) && !p.endsWith("Confirmador.jsx") && /window\.confirm\(/.test(readFileSync(p, "utf8"))) conConfirm.push(p.slice(raiz.length + 1));
    }
  };
  recorrer(raiz);
  assert.deepEqual(conConfirm, [], "usar confirmar() de ui/Confirmador.jsx");
});

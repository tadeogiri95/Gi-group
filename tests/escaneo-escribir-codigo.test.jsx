// tests/escaneo-escribir-codigo.test.jsx — Auditoría para empleados (02/01):
//   E4: sin cámara o con la etiqueta rota se puede escribir el código completo
//       de la etiqueta de la máquina, no solo el N° de las de Gypi.
//   E5: el resultado de una pieza dice que es una pieza y de qué módulo.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanup, render, fireEvent, screen, waitFor } from "@testing-library/react";
import { createFetchMock } from "./helpers/mockFetch.js";
import { mensajeEscaneo } from "../app/lib/piezas.js";

afterEach(() => cleanup());

test("E5: la pieza dice Pieza y su módulo; sin módulo, solo Pieza; el módulo no cambia", () => {
  const base = { ok: true, requerida: true, etapa: 2, etapaNombre: "Armado", faltan: [], progreso: null };
  assert.equal(mensajeEscaneo({ ...base, pieza: { nombre: "GB2P-31", ot: "M-7932", unidad: 1, de: 1 } }).texto, "Pieza GB2P-31 del módulo GB2P pasó por Armado.");
  assert.equal(mensajeEscaneo({ ...base, pieza: { nombre: "32", ot: "M-7541", unidad: 1, de: 1 } }).texto, "Pieza 32 pasó por Armado.");
  assert.equal(mensajeEscaneo({ ...base, pieza: { nombre: "GB2P-31", ot: "M-7932", unidad: 1, de: 2 }, conteo: { pasaron: 1, de: 2 } }).texto, "Pieza GB2P-31 del módulo GB2P: 1 de 2 en Armado.");
  assert.equal(mensajeEscaneo({ ...base, ya: false, modulo: { ot: "M-7932", nombre: "GB2P", piezas: 8, nuevas: 8, requeridas: 8 } }).texto, "Módulo GB2P listo en Armado: 8 piezas.");
});

test("E4: se escribe el código de la etiqueta de la máquina o el N° de la de Gypi", async () => {
  const { default: EscanearPiezas } = await import("../app/components/EscanearPiezas.jsx");
  const enviados = [];
  global.fetch = createFetchMock([
    {
      match: (u) => u.includes("/api/piezas/paso"),
      respond: (u, o) => {
        enviados.push(JSON.parse(o.body).codigo);
        return { status: 200, body: { ok: true, ya: false, pieza: { id: 1, ot: "M-7932", nombre: "GB2P-31", unidad: 1, de: 1 }, etapa: 2, etapaNombre: "Armado", requerida: true, faltan: [], progreso: null } };
      },
    },
    { match: () => true, respond: () => ({ status: 200, body: [] }) },
  ]);
  render(<EscanearPiezas usuario={{ id: "e1", empresa_id: "x" }} etapas={[{ codigo: 2, nombre: "Armado", por_pieza: true, activa: true }]} onClose={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: /Armado/ }));
  const campo = screen.getByLabelText("Número de la pieza");
  assert.notEqual(campo.getAttribute("inputmode"), "numeric");
  for (const v of ["  M-7932-GB2P-31 ", "N° 7", "12"]) {
    fireEvent.change(campo, { target: { value: v } });
    fireEvent.click(screen.getByRole("button", { name: "Anotar" }));
    await waitFor(() => assert.equal(enviados.length > 0, true));
    await new Promise((r) => setTimeout(r, 20));
  }
  await waitFor(() => assert.deepEqual(enviados, ["M-7932-GB2P-31", "7", "12"]));
  await screen.findAllByText("Pieza GB2P-31 del módulo GB2P pasó por Armado.");
});

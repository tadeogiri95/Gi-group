// tests/polivalencia.test.jsx — H4 del manual de gerencia (20/12): matriz de
// polivalencia en Gestión de personal.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { matrizPolivalencia, puestosEnRiesgo } from "../app/lib/polivalencia.js";

afterEach(() => cleanup());
const { default: MatrizPolivalencia } = await import("../app/components/MatrizPolivalencia.jsx");

const PUESTOS = [
  { id: "corte", nombre: "Corte" }, { id: "canteado", nombre: "Canteado" }, { id: "mecanizado", nombre: "CNC" },
  { id: "e7", nombre: "Lustre", fuera: true }, { id: "otra_linea", nombre: "Otra línea" },
];
const EMP = [
  { id: 1, nombre: "Pérez Juan", rol: "operativo", puesto_planta: "corte", puesto_planta_2: "canteado" },
  { id: 2, nombre: "Gómez Ana", rol: "operativo", puesto_planta: "canteado", puesto_planta_2: "corte", puesto_planta_3: "mecanizado" },
  { id: 3, nombre: "Ruiz Leo", rol: "operativo", puesto_planta: null },
  { id: 4, nombre: "Otro", rol: "operativo", puesto_planta: "otra_linea" },
  { id: 5, nombre: "Baja", rol: "operativo", activo: false, puesto_planta: "mecanizado" },
  { id: 6, nombre: "Jefe", rol: "gerencial", puesto_planta: "corte" },
];

test("matriz — niveles 1°, 2° y 3°; cuántos por puesto; sin puesto y otra línea aparte", () => {
  const m = matrizPolivalencia(EMP, PUESTOS);
  assert.deepEqual(m.filas.map((f) => [f.nombre, f.niveles]), [
    ["Gómez Ana", { canteado: 1, corte: 2, mecanizado: 3 }],
    ["Pérez Juan", { corte: 1, canteado: 2 }],
    ["Ruiz Leo", {}],
  ]);
  assert.deepEqual(m.columnas.map((c) => [c.id, c.personas, c.primarios, c.riesgo]), [
    ["corte", 2, 1, null], ["canteado", 2, 1, null], ["mecanizado", 1, 0, "una"], ["e7", 0, 0, "nadie"],
  ], "otra línea no es columna; el de baja y el gerente no cuentan");
  assert.deepEqual(m.sinPuesto.map((s) => s.nombre), ["Ruiz Leo"]);
  assert.equal(m.otraLinea, 1);
  assert.deepEqual(puestosEnRiesgo(m).map((c) => c.id), ["mecanizado"], "la etapa que no se planifica no es riesgo");
});

test("pantalla — avisa los puestos de una sola persona y los que no tienen puesto; está en Gestión de personal", () => {
  render(<MatrizPolivalencia empleados={EMP} puestos={PUESTOS} />);
  assert.equal(screen.queryByText(/Sin puesto cargado/), null, "cerrada no dibuja el detalle (no repite nombres en la pantalla)");
  fireEvent.click(screen.getByText("🧩 Matriz de polivalencia"));
  assert.match(screen.getByRole("alert").textContent, /CNC \(1 persona\)/);
  assert.ok(screen.getByText(/Sin puesto cargado .*Ruiz Leo/));
  assert.ok(screen.getAllByText("1°").length >= 2);
  cleanup();
  const { container } = render(<MatrizPolivalencia empleados={[]} puestos={PUESTOS} />);
  assert.equal(container.textContent, "", "sin operarios no se muestra");
  const src = readFileSync(new URL("../app/gestion_personal_screen.jsx", import.meta.url), "utf8");
  assert.match(src, /<MatrizPolivalencia empleados=\{empleados\} puestos=\{puestos\} \/>/);
});

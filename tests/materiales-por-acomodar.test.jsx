// tests/materiales-por-acomodar.test.jsx — C1 (auditoría 04/12): Materiales
// tenía 7 pestañas; Placas por asignar, Cerrado sin consumo y Canto usado van
// juntas en 🧺 Por acomodar (un renglón en la PC, una pestaña en el celular,
// con sus tres pantallas como pestañas adentro). Los enlaces viejos siguen.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { opcionesBoton, renglonDe, RENGLONES_JUNTOS } from "../app/lib/menuGestion.js";
import { pestanasCelular, pestanasJuntas } from "../app/components/screens/BotonGestionScreen.jsx";

const empresa = { nombre: "Acme", modulos: ["proyectos", "actividad", "stock", "compras"] };
const oficina = { rol: "administrativo" };

test("Por acomodar — un renglón con las tres bandejas", () => {
  const r = RENGLONES_JUNTOS.find((x) => x.id === "mat-por-acomodar");
  assert.equal(r.label, "Por acomodar");
  for (const id of ["placas-por-asignar", "cerrado-sin-consumo", "canto-usado"]) assert.equal(renglonDe(id)?.id, "mat-por-acomodar", id);
});

test("celular — Materiales pasa de 8 pestañas a 5; adentro, las cuatro como pestañas (15/12: Stock a revisar primero)", () => {
  const ops = opcionesBoton("inventario", empresa, oficina);
  assert.equal(ops.length, 8);
  const arriba = pestanasCelular("inventario", ops, "stock");
  assert.deepEqual(arriba.map((o) => o.label), ["Stock", "Inventario valorizado", "Movimientos", "Por acomodar", "Compras"]);
  assert.equal(arriba.find((o) => o.label === "Por acomodar").id, "stock-a-revisar");
  // Parado en Canto usado, la pestaña de arriba queda marcada en esa pantalla
  assert.equal(pestanasCelular("inventario", ops, "canto-usado").find((o) => o.label === "Por acomodar").id, "canto-usado");
  assert.deepEqual(pestanasJuntas(ops, "cerrado-sin-consumo").map((o) => o.label), ["Stock a revisar", "Placas por asignar", "Cerrado sin consumo", "Canto usado"]);
});

test("operario — sin las bandejas de la oficina, Materiales no cambia", () => {
  const ops = opcionesBoton("inventario", empresa, { rol: "operativo" });
  assert.equal(pestanasCelular("inventario", ops, "stock"), ops);
});

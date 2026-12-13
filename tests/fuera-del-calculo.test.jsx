// tests/fuera-del-calculo.test.jsx — Tadeo, 13/12: avisar quién no tiene
// división cargada o queda fuera del cálculo de la planificación.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fueraDelCalculo } from "../app/lib/cargaPlanta.js";
import { normalizarParametros } from "../app/lib/planificacion.js";

const HORARIO = { lun: { in: "08:00", out: "17:00" } };
const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }, { id: "d2", clave: "herreria", label: "Herrería" }];
const op = (id, nombre, x = {}) => ({ id, nombre, rol: "operativo", activo: true, division: "muebles", diagrama: HORARIO, ...x });
const P = normalizarParametros({ division_id: "d1" });

test("Lista a los que no cuentan, con el motivo; los que faltan cargar primero", () => {
  const emp = [
    op(1, "Juan", { puesto_planta: "corte" }),
    op(2, "Kevin", { division: null, puesto_planta: "armado" }),
    op(3, "Lalo", { division: "Planta 2" }),
    op(4, "Hugo", { puesto_planta: "otra_linea" }),
    op(5, "Gabi", { es_instalador: true }),
    op(6, "Ivan", { division: "herreria" }),
    op(7, "Mora", { diagrama: {} }),
    { ...op(8, "Jose"), rol: "administrativo" },
    op(9, "Nico", { activo: false, division: null }),
  ];
  const r = fueraDelCalculo(emp, DIVS, DIVS[0], P);
  const por = Object.fromEntries(r.lista.map((x) => [x.nombre, x]));
  assert.equal(por.Kevin.motivo, "no tiene división cargada");
  assert.match(por.Lalo.motivo, /Planta 2/);
  assert.equal(por.Mora.motivo, "no tiene horario cargado: cuenta, pero no suma horas (se carga en Equipo y horarios → Horarios)");
  assert.equal(por.Hugo.motivo, "es de Otra línea");
  assert.match(por.Gabi.motivo, /instalador/);
  assert.equal(por.Juan, undefined, "el que cuenta no aparece");
  assert.equal(por.Jose, undefined, "solo operarios");
  assert.equal(por.Nico, undefined, "solo activos");
  assert.equal(por.Ivan, undefined, "los de otra división van como cantidad");
  assert.equal(r.otraDivision, 1);
  assert.deepEqual(r.lista.filter((x) => x.grave).map((x) => x.nombre).sort(), ["Kevin", "Lalo", "Mora"]);
  assert.ok(r.lista[0].grave && !r.lista[r.lista.length - 1].grave, "primero lo que falta cargar");
});

test("Puesto en una etapa que no se planifica", () => {
  const etapas = [{ codigo: 7, nombre: "Lustre", activa: true, orden: 7 }];
  const r = fueraDelCalculo([op(1, "Rita", { puesto_planta: "e7" })], DIVS, DIVS[0], P, etapas);
  assert.equal(r.lista[0].motivo, "su puesto (Lustre) es una etapa que no se planifica");
});

test("Planificación, Balanceo y Parámetros muestran el aviso", () => {
  for (const f of ["app/components/planificacion/CargaPlan.jsx", "app/components/BalanceoLinea.jsx", "app/components/planificacion/ParametrosPlan.jsx"]) {
    assert.match(readFileSync(f, "utf8"), /<FueraDelCalculo fuera=/, f);
  }
});

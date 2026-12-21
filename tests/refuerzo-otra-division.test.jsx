// tests/refuerzo-otra-division.test.jsx — Puestos del catálogo en la planta,
// parte 3 (Tadeo, 21/12): alguien de otra división (Aluminio) con su 2° o 3°
// puesto en la línea de Muebles es un refuerzo: apagado no cuenta (como
// antes) y se muestra; prendido cuenta con ese puesto.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup } from "@testing-library/react";
import { fueraDelCalculo, operariosDePlanta, personalPlanta, refuerzosOtraDivision } from "../app/lib/cargaPlanta.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { FueraDelCalculo } from "../app/components/planificacion/comun.jsx";

afterEach(() => cleanup());

const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }, { id: "d2", clave: "aluminio", label: "Aluminio" }];
const base = { rol: "operativo", activo: true };
const GENTE = [
  { ...base, id: 1, nombre: "Armador", division: "muebles", puesto_planta: "armado" },
  { ...base, id: 2, nombre: "Alu armador", division: "aluminio", puesto_planta: "e20", puesto_planta_2: "armado" },
  { ...base, id: 3, nombre: "Alu solo", division: "aluminio", puesto_planta: "e20" },
  { ...base, id: 4, nombre: "Alu chofer", division: "aluminio", puesto_planta: "sin_etapa", puesto_planta_3: "corte" },
];
const params = (on) => ({ ...normalizarParametros({ refuerzo_otras: on }) });

test("Parámetros: el interruptor se guarda y arranca apagado", () => {
  assert.equal(normalizarParametros({}).refuerzo_otras, false);
  assert.equal(normalizarParametros({ refuerzo_otras: true }).refuerzo_otras, true);
  assert.equal(normalizarParametros({ refuerzo_otras: "si" }).refuerzo_otras, false);
});

test("apagado no cuentan (como antes); prendido cuentan con su 2° o 3° de la línea", () => {
  assert.deepEqual(operariosDePlanta(GENTE, DIVS, DIVS[0], params(false)).map((e) => e.nombre), ["Armador"]);
  const on = operariosDePlanta(GENTE, DIVS, DIVS[0], params(true));
  assert.deepEqual(on.map((e) => e.nombre), ["Armador", "Alu armador", "Alu chofer"]);
  assert.equal(on.find((e) => e.id === 2).puesto_planta, "armado");
  assert.equal(on.find((e) => e.id === 4).puesto_planta, "corte");
  assert.ok(on.find((e) => e.id === 2).refuerzo);
  // Sin params (como antes) nunca
  assert.deepEqual(operariosDePlanta(GENTE, DIVS, DIVS[0]).map((e) => e.nombre), ["Armador"]);
  // Reparto: el de Aluminio arma
  const p = personalPlanta(on, params(true));
  assert.equal(p.armadores, 2);
});

test("lista de refuerzos y aviso", () => {
  assert.deepEqual(refuerzosOtraDivision(GENTE, DIVS, DIVS[0], params(false)).map((r) => [r.nombre, r.division, r.puestos]),
    [["Alu armador", "Aluminio", ["armado"]], ["Alu chofer", "Aluminio", ["corte"]]]);
  const apagado = fueraDelCalculo(GENTE, DIVS, DIVS[0], params(false));
  assert.equal(apagado.vienen, false);
  assert.equal(apagado.otraDivision, 3);
  assert.equal(apagado.refuerzos.length, 2);
  const prendido = fueraDelCalculo(GENTE, DIVS, DIVS[0], params(true));
  assert.equal(prendido.otraDivision, 1, "solo el que no tiene puesto de la línea");
  render(<FueraDelCalculo fuera={apagado} />);
  assert.ok(screen.getByLabelText("Pueden venir de otra división").textContent.includes("Alu armador (Aluminio → Armado)"));
  cleanup();
  render(<FueraDelCalculo fuera={{ lista: [], otraDivision: 0, refuerzos: prendido.refuerzos, vienen: true }} />);
  assert.match(screen.getByLabelText("Pueden venir de otra división").textContent, /Vienen de otra división/);
});

test("pantalla de Parámetros tiene el interruptor", () => {
  const src = readFileSync(new URL("../app/components/planificacion/ParametrosPlan.jsx", import.meta.url), "utf8");
  assert.match(src, /Contar gente de otras divisiones/);
  assert.match(src, /refuerzo_otras: refuerzo/);
});

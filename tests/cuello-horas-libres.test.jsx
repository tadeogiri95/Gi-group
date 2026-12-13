// tests/cuello-horas-libres.test.jsx — Tadeo, 13/12: "¿cómo es posible que si
// es el cuello de botella le queden horas libres?". El recuadro lo explica.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, cleanup } from "@testing-library/react";
import { TableroCarga } from "../app/components/planificacion/ResumenPlan.jsx";

afterEach(cleanup);

const carga = (necInst) => ({
  necesarias: 6600, disponibles: 9800, extra: 0, uso: 6600 / 9800,
  maquinas: [{ id: "corte", nombre: "Corte", cantidad: 1, paradas: 0, necesarias: 500, disponibles: 1000, extra: 0, uso: 0.5 }],
  gentes: [{ id: "inst", nombre: "Instalación", activo: true, personas: 3, necesarias: necInst, disponibles: 4600, extra: Math.max(0, necInst - 4600), uso: necInst / 4600 }],
});

test("Cuello con horas libres: explica que son ratos de espera", () => {
  const { getByLabelText } = render(<TableroCarga carga={carga(4000)} />);
  const txt = getByLabelText("Cuello de botella").textContent;
  assert.match(txt, /Instalación/);
  assert.match(txt, /Le quedan 600 h libres en el período/);
  assert.match(txt, /Es la etapa más cargada \(87 %\)/);
  assert.match(txt, /espera que le llegue trabajo/);
});

test("Cuello sin horas libres (faltan horas): no muestra la explicación", () => {
  const { getByLabelText } = render(<TableroCarga carga={carga(5000)} />);
  const txt = getByLabelText("Cuello de botella").textContent;
  assert.match(txt, /Faltan/);
  assert.doesNotMatch(txt, /espera que le llegue trabajo/);
});

// tests/banco-lugar-unico.test.jsx — N10 (auditoría 24/12): 🏛 Banco es el
// único lugar de los cheques y de subir el extracto. "fin-cheques" (avisos del
// Inicio, botón de Tesorería, enlaces viejos) abre Banco en 🏦 Cheques.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { opcionesBoton, RENGLONES_JUNTOS } from "../app/lib/menuGestion.js";
import { GRUPOS_FINANZAS } from "../app/lib/finanzasInicio.js";

const leer = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8");
const empresa = { modulos: ["finanzas", "ot"] };
const dueno = { rol: "gerencial" };

test("N10 — Cheques no tiene renglón propio: está dentro de Banco", () => {
  const ids = opcionesBoton("finanzas", empresa, dueno).map((o) => o.id);
  assert.ok(!ids.includes("fin-cheques"));
  assert.ok(ids.includes("fin-banco"));
  assert.deepEqual(RENGLONES_JUNTOS.find((r) => r.id === "fin-pagar").hijos, ["fin-pagos", "fin-sueldos"]);
  assert.ok(!GRUPOS_FINANZAS.some((g) => g.opciones.includes("fin-cheques")));
});

test("N10 — fin-cheques abre Banco en la pestaña Cheques", () => {
  const boton = leer("components/screens/BotonGestionScreen.jsx");
  assert.match(boton, /"fin-cheques": "fin-banco"/);
  assert.match(boton, /<FinanzasBanco key=\{pidioCheques \? "cheques" : "banco"\} vistaInicial=\{pidioCheques \? "cheques" : "resumen"\}/);
  assert.doesNotMatch(boton, /actual\.id === "fin-cheques"/);
  assert.match(leer("components/FinanzasBanco.jsx"), /useState\(\["resumen", "cheques", "plazos"\]\.includes\(vistaInicial\) \? vistaInicial : "resumen"\)/);
});

test("N10 — en Cajas y bancos, el extracto lleva a Banco (Administración contable lo sigue subiendo ahí)", () => {
  const t = leer("components/FinanzasTesoreria.jsx");
  assert.match(t, /onIr && !contable\s*\? <button[^>]*onClick=\{\(\) => onIr\("fin-banco"\)\}>🏛 Subir extracto en Banco/);
  assert.match(t, /: <button[^>]*onClick=\{\(\) => setExtracto\(una\.cuenta\)\}>📥 Subir extracto<\/button>\)/);
});

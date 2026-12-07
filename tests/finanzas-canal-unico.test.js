// tests/finanzas-canal-unico.test.js — plan de canales únicos (07/12): las
// rutas y libs que ya pasaron al motor único (app/lib/finanzasMotor.js) no
// vuelven a escribir el libro por su cuenta. Cada etapa H2 suma las suyas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// quedan: escrituras directas que todavía faltan (saldos iniciales, copiar del
// libro y corregir), que se pasan en H2f. Nunca pueden ser más.
const QUEDAN = {
  "app/api/finanzas/operaciones/route.js": 1,
  "app/api/finanzas/tesoreria/route.js": 1,
  "app/api/finanzas/clientes/route.js": 1,
  "app/api/finanzas/proveedores/route.js": 1,
};

const PASADAS = [
  // H1
  "app/api/finanzas/operaciones/route.js",
  // H2a
  "app/api/finanzas/tesoreria/route.js",
  "app/lib/finanzasPlazosFijosServidor.js",
  // H2b
  "app/api/finanzas/clientes/route.js",
  // H2c
  "app/api/finanzas/pagos/route.js",
  "app/api/mi-caja/route.js",
  "app/api/finanzas/sueldos/route.js",
  // H2d
  "app/lib/finanzasCompras.js",
  "app/lib/finanzasMantenimiento.js",
  "app/api/finanzas/proveedores/route.js",
  "app/api/finanzas/sos/route.js",
  // H2e
  "app/api/finanzas/cheques/route.js",
  "app/api/finanzas/cheques/listado/route.js",
  "app/api/finanzas/inversiones/route.js",
];

for (const archivo of PASADAS) {
  test(`canal único — ${archivo} guarda en el libro solo por el motor`, () => {
    const src = readFileSync(new URL(`../${archivo}`, import.meta.url), "utf8");
    const directas = (src.match(/sbPost\(\s*["']fin_operaciones["']/g) || []).length;
    assert.ok(directas <= (QUEDAN[archivo] || 0), `escribe fin_operaciones directo ${directas} veces`);
    assert.match(src, /registrarOperaciones/, "usa el motor");
  });
}

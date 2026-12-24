// tests/finanzas-canal-unico.test.js — plan de canales únicos (07/12): todo lo
// que se graba en el libro (fin_operaciones) pasa por el motor único
// (app/lib/finanzasMotor.js). H2a-H2e pasaron las rutas de a una; con H2f no
// queda ninguna escritura directa, y este test revisa toda la app para que no
// vuelva a aparecer una.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const MOTOR = "app/lib/finanzasMotor.js";

function archivos(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...archivos(p));
    else if (/\.(js|jsx|ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

const ESCRIBE = /sbPost\(\s*["'`]fin_operaciones["'`]/g;

test("canal único — nadie fuera del motor escribe el libro directo", () => {
  const directas = archivos(join(RAIZ, "app"))
    .map((p) => relative(RAIZ, p).split("\\").join("/"))
    .filter((r) => r !== MOTOR)
    .filter((r) => (readFileSync(join(RAIZ, r), "utf8").match(ESCRIBE) || []).length);
  assert.deepEqual(directas, []);
});

// Las que pasaron, por etapa (que sigan usando el motor y no otro atajo)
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
  // H2f
  "app/api/finanzas/banco/route.js",
  "app/api/finanzas/libro/manuales/route.js",
  "app/api/finanzas/unificados/route.js",
  "app/api/finanzas/historico/route.js",
  "app/lib/finanzasAjusteSaldoServidor.js",
  "app/lib/finanzasVentas.js",
];

for (const archivo of PASADAS) {
  test(`canal único — ${archivo} usa el motor`, () => {
    const src = readFileSync(join(RAIZ, archivo), "utf8");
    assert.match(src, /registrarOperaciones/);
  });
}

// C6 (07/12): en las pantallas tampoco hay formularios propios para cargar en
// el libro. Solo los formularios compartidos de ➕ Cargar crean operaciones
// (accion "crear" o "gasto" en /api/finanzas/operaciones); el resto de las
// pantallas los abre con lo que ya sabe (la caja, la persona, la cuenta).
const FORMULARIOS = [
  "app/components/FinanzasNuevaOperacion.jsx", // Otra operación, Desarrollismo
  "app/components/FinanzasCargarGasto.jsx", // Factura o gasto
  "app/components/FinanzasMayor.jsx", // NuevoAsiento (asiento de registro o de ajuste)
  "app/components/FinanzasPagosVarios.jsx", // Pagos: A1 (17/12) devenga el gasto sin factura antes del pago
  "app/components/FinanzasParaOrdenar.jsx", // Asientos para ordenar: A3 (17/12) devenga lo pagado sin factura
  "app/components/FinanzasPagosComun.jsx", // Orden de pago: P4 del manual (20/12) devenga el gasto sin factura antes de la orden (devengarGasto; C1 24/12 lo pasó de FinanzasPagos.jsx)
];

test("canal único (C6) — solo los formularios de ➕ Cargar crean operaciones en el libro", () => {
  const crean = archivos(join(RAIZ, "app/components"))
    .map((p) => relative(RAIZ, p).split("\\").join("/"))
    .filter((r) => {
      const src = readFileSync(join(RAIZ, r), "utf8");
      return /\/api\/finanzas\/operaciones/.test(src) && /accion:\s*"(crear|gasto)"/.test(src);
    });
  assert.deepEqual(crean.sort(), [...FORMULARIOS].sort());
});

test("canal único (C6) — Cheques, Inversiones, Mayor, Devengamiento, Clientes, Sueldos y Tesorería tienen el mismo ➕ Cargar", () => {
  for (const archivo of [
    "app/components/FinanzasCheques.jsx",
    "app/components/FinanzasInversiones.jsx",
    "app/components/FinanzasPaginas.jsx",
    "app/components/FinanzasMayor.jsx",
    "app/components/FinanzasDevengamiento.jsx",
    "app/components/FinanzasClientes.jsx",
    "app/components/FinanzasProveedores.jsx",
    "app/components/FinanzasSueldos.jsx",
    "app/components/FinanzasMovimientos.jsx",
    "app/components/FinanzasInicio.jsx",
  ]) {
    const src = readFileSync(join(RAIZ, archivo), "utf8");
    assert.match(src, /import BotonCargar from "\.\/FinanzasCargar"/, archivo);
  }
});

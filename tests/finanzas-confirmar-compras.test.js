// tests/finanzas-confirmar-compras.test.js — 14/12: las compras "para revisar"
// porque el proveedor no tenía cuenta se confirman cuando ya la tiene.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  comprasConCuentaDelProveedor, seConfirmaAlImputarCuenta, ORIGENES_SE_CONFIRMAN_CON_CUENTA,
} from "../app/lib/finanzasConfirmarCompras.js";

const PROV = "02.01.01.001.001";
const GASTO = "04.02.01.001.003";
const op = (id, extra = {}) => ({ id, origen: "sos", proveedor_id: 12, cuenta_debe: GASTO, cuenta_haber: PROV, estado: "para_revisar", anulada_at: null, ...extra });

test("confirma las del S.O.S que ya están en la cuenta del proveedor (compra y NC)", () => {
  const ops = [op(1), op(2, { cuenta_debe: PROV, cuenta_haber: GASTO })];
  assert.deepEqual(comprasConCuentaDelProveedor(ops, { p12: GASTO }).map((o) => o.id), [1, 2]);
});

test("no confirma si la cuenta es otra, si el proveedor no tiene cuenta o si no es para revisar", () => {
  const ops = [
    op(1, { cuenta_debe: "04.02.01.001.009" }),
    op(2, { proveedor_id: 99 }),
    op(3, { estado: "confirmada" }),
    op(4, { anulada_at: "2026-12-01" }),
    op(5, { proveedor_id: null }),
  ];
  assert.deepEqual(comprasConCuentaDelProveedor(ops, { p12: GASTO }), []);
});

test("solo compras: Mantenimiento, Mi caja y entregas estimadas siguen a mano", () => {
  for (const origen of ["gasto", "mi_caja", "entrega_estimada", "manual"]) {
    assert.equal(ORIGENES_SE_CONFIRMAN_CON_CUENTA.includes(origen), false, origen);
    assert.deepEqual(comprasConCuentaDelProveedor([op(1, { origen })], { p12: GASTO }), []);
    assert.equal(seConfirmaAlImputarCuenta(op(1, { origen })), false, origen);
  }
  for (const origen of ["sos", "factura_oc", "factura_oc_otra", "factura_suelta", "compra_manual"]) {
    assert.equal(comprasConCuentaDelProveedor([op(1, { origen })], { p12: GASTO }).length, 1, origen);
    assert.equal(seConfirmaAlImputarCuenta(op(1, { origen })), true, origen);
  }
  assert.equal(seConfirmaAlImputarCuenta(op(1, { estado: "confirmada" })), false);
});

test("guardar cuentas, importar el S.O.S con Recordar e Imputar → Cuenta confirman", () => {
  const prov = readFileSync(new URL("../app/api/finanzas/proveedores/route.js", import.meta.url), "utf8");
  assert.match(prov, /confirmarComprasConCuenta\(sesion, \{ cuentas: nuevas \}\)/);
  const sos = readFileSync(new URL("../app/api/finanzas/sos/route.js", import.meta.url), "utf8");
  assert.match(sos, /confirmarComprasConCuenta\(sesion/);
  const ops = readFileSync(new URL("../app/api/finanzas/operaciones/route.js", import.meta.url), "utf8");
  assert.match(ops, /campo === "cuenta" && seConfirmaAlImputarCuenta\(op\)\) fila\.estado = "confirmada"/);
});

test("el aviso de una compra del S.O.S dice el motivo real", () => {
  const mov = readFileSync(new URL("../app/components/FinanzasMovimientos.jsx", import.meta.url), "utf8");
  assert.match(mov, /cuando se importó del S\.O\.S, el proveedor no tenía su cuenta guardada/);
  assert.doesNotMatch(mov, /el proveedor no tiene tipo de compra\. Elegí el que corresponde/);
});

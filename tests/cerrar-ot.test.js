// tests/cerrar-ot.test.js — Cerrar OT pide el acta de instalación firmada (Tadeo, 03/12)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  puedeCerrar, camposCierre, cierresPorOt, textoCierre, limpiarMotivo,
  ERROR_SIN_ACTA, ERROR_SIN_MOTIVO, ERROR_USAR_BOTON, MAX_MOTIVO,
} from "../app/lib/cerrarOt.js";
import { validarPatch } from "../app/lib/dataPolicy.js";
import { describirCambio } from "../app/lib/historialOt.js";

test("con el acta firmada se cierra siempre, sin motivo", () => {
  assert.deepEqual(puedeCerrar({ firmada: true, comoDueno: false, motivo: "" }), { ok: true, sinActa: false });
});

test("sin el acta: administrativo no puede; Dueño o supervisor solo con motivo", () => {
  assert.deepEqual(puedeCerrar({ firmada: false, comoDueno: false, motivo: "lo que sea" }), { ok: false, error: ERROR_SIN_ACTA });
  assert.deepEqual(puedeCerrar({ firmada: false, comoDueno: true, motivo: "   " }), { ok: false, error: ERROR_SIN_MOTIVO });
  assert.deepEqual(puedeCerrar({ firmada: false, comoDueno: true, motivo: "No lleva instalación" }), { ok: true, sinActa: true });
});

test("motivo limpio y cortado", () => {
  assert.equal(limpiarMotivo("  no   lleva\ninstalación "), "no lleva instalación");
  assert.equal(limpiarMotivo("x".repeat(500)).length, MAX_MOTIVO);
  assert.deepEqual(camposCierre({ sinActa: true, motivo: " retiró el cliente " }), { estado: "cerrado", sin_acta: true, motivo: "retiró el cliente" });
  assert.deepEqual(camposCierre({ sinActa: false, motivo: "" }), { estado: "cerrado" });
});

test("/api/data ya no deja cerrar una OT con un PATCH directo; reactivar sí", () => {
  assert.deepEqual(validarPatch("proyectos", { estado: "cerrado" }, { rol: "gerencial" }), { status: 409, error: ERROR_USAR_BOTON });
  assert.equal(validarPatch("proyectos", { estado: "activo" }, { rol: "gerencial" }), null);
});

test("último cierre de cada OT, con motivo y sin acta", () => {
  const m = cierresPorOt([
    { created_at: "2026-11-01T10:00:00Z", actor_id: "a", entidad_id: "M-1", datos_despues: { campos: { estado: "cerrado" } } },
    { created_at: "2026-12-02T15:00:00Z", actor_id: "b", actor_rol: "gerencial", entidad_id: "M-1", datos_despues: { campos: { estado: "cerrado", sin_acta: true, motivo: "no lleva" } } },
    { created_at: "2026-12-03T10:00:00Z", actor_id: "c", entidad_id: "M-2", datos_despues: { campos: { estado: "activo" } } },
  ]);
  assert.equal(m.size, 1);
  assert.deepEqual(m.get("M-1"), { at: "2026-12-02T15:00:00Z", actor_id: "b", actor_rol: "gerencial", motivo: "no lleva", sinActa: true });
});

test("texto de quién la cerró en la Lista", () => {
  assert.equal(textoCierre({ estado: "activo" }, { at: "2026-12-02T15:00:00Z", quien: "Juan" }), null);
  assert.equal(textoCierre({ estado: "cerrado" }, { at: "2026-12-02T15:00:00Z", quien: "Juan", sinActa: true, motivo: "no lleva" }), "Cerrada por Juan el 02/12 · sin acta · no lleva");
  assert.equal(textoCierre({ estado: "cerrado", terminado_planilla: true }, null), "Cerrada por la planilla (TERMINADO = SI)");
  assert.equal(textoCierre({ estado: "cerrado" }, null), null);
});

test("el historial de la OT cuenta el cierre sin acta y el motivo", () => {
  assert.equal(describirCambio({ tabla: "proyectos", metodo: "PATCH", campos: { estado: "cerrado", sin_acta: true, motivo: "no lleva" } }), "Cerró la OT sin el acta firmada · no lleva");
  assert.equal(describirCambio({ tabla: "proyectos", metodo: "PATCH", campos: { estado: "cerrado" } }), "Cerró la OT");
});

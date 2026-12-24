// tests/reglas-repetidas.test.js — R2 (auditoría 24/12): se borran las reglas de
// acceso viejas que repetían a tenant_isolation_auth_* y 2 índices duplicados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/259_reglas_repetidas.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");

const TABLAS = ["divisiones", "empleados", "etapas", "fichadas", "notas_calendario", "notificaciones", "pagos",
  "proyectos", "push_tokens", "registro_actividades", "reglas_bot", "reportes_obra", "solicitudes", "suscripciones"];

test("migración 259 — un solo bloque, sin tocar datos ni permisos", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.doesNotMatch(sql, /\b(insert|update|delete|grant|revoke|create|truncate)\b(?!')/i);
  assert.doesNotMatch(sql, /drop table|drop column/i);
});

test("migración 259 — borra solo las 3 reglas viejas en las 14 tablas, nunca tenant_isolation_auth", () => {
  for (const t of TABLAS) assert.ok(sql.includes(`'${t}'`), t);
  for (const c of ["insert", "select", "update"]) {
    assert.match(sql, new RegExp(`drop policy if exists empresa_isolation_${c} on public\\.%I`));
  }
  assert.doesNotMatch(sql, /drop policy[^;]*tenant_isolation/i);
  assert.equal((sql.match(/drop policy/gi) || []).length, 3);
});

test("migración 259 — borra la copia de cada índice duplicado y deja el original", () => {
  assert.match(sql, /drop index if exists public\.uq_proyectos_emp_ot;/);
  assert.match(sql, /drop index if exists public\.idx_solicitudes_empleado;/);
  assert.doesNotMatch(sql, /drop index if exists public\.(uq_proyectos|idx_solicitudes_legajo);/);
});

test("migración 259 — las 2 reglas que quedaban leen el usuario con (select ...)", () => {
  assert.match(sql, /\(select current_setting\('request\.jwt\.claims', true\)\)/);
  assert.match(sql, /\(select auth\.jwt\(\)\) ->> 'eid'/);
  assert.doesNotMatch(sql.replace(/\(select auth\.jwt\(\)\)/g, ""), /auth\.jwt\(\)/);
});

test("el chequeo de la base sabe que la 259 no deja rastro", () => {
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /257, 258, 259[,)]/);
});

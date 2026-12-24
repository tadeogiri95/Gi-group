// tests/rls-una-vez-por-consulta.test.js — R1 (auditoría 24/12): las reglas de
// acceso leen el usuario una vez por consulta, no una vez por fila.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../supabase/migrations/", import.meta.url);
const sql = readFileSync(new URL("258_rls_una_vez_por_consulta.sql", dir), "utf8").replace(/--[^\n]*/g, "");

test("migración 258 — un solo bloque y nada que cree, borre o cambie datos", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.doesNotMatch(sql, /\b(insert|update|delete|drop|create|grant|revoke)\b/i);
});

test("migración 258 — envuelve current_setting en (select ...) y saltea lo que ya tiene select", () => {
  assert.match(sql, /regexp_replace\(q, 'current_setting\\\(\(\[\^\(\)\]\*\)\\\)', '\(select current_setting\(\\1\)\)', 'g'\)/);
  assert.match(sql, /regexp_replace\(w, /);
  assert.match(sql, /q !~\* '\\mselect\\M'/);
  assert.match(sql, /w !~\* '\\mselect\\M'/);
  assert.match(sql, /format\('alter policy %I on public\.%I'/);
});

test("guardián — las migraciones nuevas escriben las reglas con (select current_setting(...))", () => {
  const nuevas = readdirSync(dir).filter((f) => /^\d{3}_/.test(f) && Number(f.slice(0, 3)) > 258);
  for (const f of nuevas) {
    const txt = readFileSync(new URL(f, dir), "utf8").replace(/--[^\n]*/g, "");
    for (const m of txt.matchAll(/create policy[\s\S]*?;/gi)) {
      const suelto = m[0].replace(/select[\s(]*current_setting\(/gi, "").match(/current_setting\(/i);
      assert.ok(!suelto, `${f}: regla con current_setting suelto (usar (select current_setting(...)))`);
    }
  }
});

test("el chequeo de la base sabe que la 258 no deja rastro", () => {
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /256, 257, 258[,)]/);
});

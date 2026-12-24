// tests/indices-finanzas.test.js — R3b (auditoría 24/12): índices para las
// lecturas de fin_operaciones que más tardan. Solo crea índices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/261_indices_finanzas.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");

test("migración 261 — un solo bloque que solo crea índices (si no existen)", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.doesNotMatch(sql, /\b(insert|update|delete|drop|alter|grant|revoke|truncate)\b/i);
  assert.equal((sql.match(/create index if not exists/g) || []).length, 3);
  assert.doesNotMatch(sql, /create index (?!if not exists)/);
});

test("migración 261 — los 3 índices sobre lo que filtra Gypi", () => {
  assert.match(sql, /fin_operaciones_origen_fecha\s+on public\.fin_operaciones \(empresa_id, origen, fecha desc\)\s+where anulada_at is null;/);
  assert.match(sql, /fin_operaciones_para_revisar\s+on public\.fin_operaciones \(empresa_id, fecha\)\s+where anulada_at is null and estado = 'para_revisar';/);
  assert.match(sql, /fin_operaciones_proyecto\s+on public\.fin_operaciones \(empresa_id, proyecto_id\)\s+where proyecto_id is not null;/);
});

test("el chequeo de la base sabe que la 261 no deja rastro visible", () => {
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /258, 259, 261[,)]/);
});

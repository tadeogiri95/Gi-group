// tests/revocar-funciones-internas.test.js — S7 (auditoría 24/12): las 4
// funciones "security definer" que el control de Supabase marcaba como
// llamables desde afuera quedan cerradas; el freno de mes cerrado sigue
// andando porque su disparador pasa a correr como dueño de la base.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/256_revocar_funciones_internas.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");

test("migración 256 — un solo bloque y nada que cree o borre datos", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.doesNotMatch(sql, /\b(insert|update|delete|drop|create)\b/i);
});

test("migración 256 — las 3 funciones de disparador cerradas para public, anon y authenticated", () => {
  for (const f of ["anotar_cierre_ot", "asignar_planta_principal", "fin_agenda_copiar"]) {
    assert.match(sql, new RegExp(`revoke execute on function public\\.${f}\\(\\) from public, anon, authenticated;`));
  }
});

test("migración 256 — mes cerrado: el disparador corre como dueño y la función queda cerrada", () => {
  const sd = sql.indexOf("alter function public.fin_operaciones_mes_cerrado() security definer;");
  const cierre = sql.indexOf("revoke execute on function public.fin_mes_cerrado(uuid, date) from public, anon, authenticated;");
  assert.ok(sd > 0 && cierre > sd, "primero el disparador como dueño, después se cierra la función");
  assert.match(sql, /alter function public\.fin_operaciones_mes_cerrado\(\) set search_path = public, pg_temp;/);
});

test("el chequeo de la base sabe que la 256 solo cambia permisos", () => {
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /232, 234, 256[,)]/);
});

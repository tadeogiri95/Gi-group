// tests/search-path-funciones.test.js — S8 (auditoría 24/12): las 8 funciones
// que el control de Supabase marcaba con dirección de búsqueda suelta quedan fijas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/257_search_path_funciones.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");

test("migración 257 — un solo bloque y nada que cree, borre o cambie datos", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.doesNotMatch(sql, /\b(insert|update|delete|drop|create|grant|revoke)\b/i);
});

test("migración 257 — las 8 funciones con search_path fijo", () => {
  const firmas = [
    "validar_sesion(text)", "fichadas_hoy()", "fichadas_semana(integer)", "fn_calcular_duracion()",
    "fn_cerrar_tarea_previa()", "set_updated_at()", "trg_susc_updated()",
  ];
  for (const f of firmas) {
    const re = new RegExp(`alter function public\\.${f.replace(/[()]/g, "\\$&")} set search_path = public, pg_temp;`);
    assert.match(sql, re, f);
  }
});

test("migración 257 — crear_sesion sigue encontrando gen_random_bytes (extensions)", () => {
  assert.match(sql, /alter function public\.crear_sesion\(uuid, uuid, text, text\) set search_path = public, extensions, pg_temp;/);
});

test("el chequeo de la base sabe que la 257 solo cambia configuración", () => {
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /234, 256, 257[,)]/);
});

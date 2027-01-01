// Cambio 8 (auditoría 01/01/2027): la foto diaria del stock guarda 90 días
// y de antes solo el domingo y el último día de cada mes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

const sql = readFileSync(new URL("../supabase/migrations/269_podar_fotos_stock.sql", import.meta.url), "utf8");
const codigo = sql.replace(/--[^\n]*/g, "");

test("269 — un bloque, nunca menos de 90 días, deja domingos y fin de mes", () => {
  assert.match(codigo, /do \$mig\$/);
  assert.match(codigo, /f\.fecha < hoy - greatest\(coalesce\(p_dias, 90\), 90\)/);
  assert.match(codigo, /extract\(isodow from f\.fecha\) <> 7/);
  assert.match(codigo, /f\.fecha <> \(date_trunc\('month', f\.fecha\) \+ interval '1 month - 1 day'\)::date/);
  assert.match(codigo, /America\/Argentina\/Buenos_Aires/);
});

test("269 — solo el servidor la corre, los lunes después de la foto del domingo", () => {
  assert.match(codigo, /revoke all on function public\.gypi_podar_fotos_stock\(integer\) from public, anon, authenticated;/);
  assert.match(codigo, /grant execute on function public\.gypi_podar_fotos_stock\(integer\) to service_role;/);
  assert.match(codigo, /cron\.schedule\('gypi-podar-fotos-stock', '15 3 \* \* 1'/);
  assert.match(codigo, /cron\.unschedule\(jobid\) from cron\.job where jobname = 'gypi-podar-fotos-stock'/);
});

test("el chequeo de la base sabe de la 269 por su función", () => {
  const m = MIGRACIONES.find((x) => x.n === 269);
  assert.deepEqual(m.funciones, ["gypi_podar_fotos_stock"]);
});

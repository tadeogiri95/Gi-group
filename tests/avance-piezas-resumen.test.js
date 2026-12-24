// tests/avance-piezas-resumen.test.js — E2 (auditoría 24/12): la vista
// v_avance_piezas tardaba hasta 8 s porque sumaba las ~89.000 piezas en cada
// lectura. La 255 guarda la suma en avance_piezas_resumen, la mantiene con
// disparadores por sentencia y deja la vista con las mismas columnas.
// (Probada contra PostgreSQL 16 real: mismo resultado que la vista vieja tras
// escanear, cargar, cambiar y borrar piezas, y con escaneos a la vez.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

const sql = readFileSync(new URL("../supabase/migrations/255_avance_piezas_resumen.sql", import.meta.url), "utf8");

test("migración 255 — un solo bloque, tabla con clave por empresa, OT y etapa", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.match(sql, /create table if not exists public\.avance_piezas_resumen/);
  assert.match(sql, /primary key \(empresa_id, ot, etapa\)/);
});

test("migración 255 — cada empresa lee solo lo suyo y nadie escribe a mano", () => {
  assert.match(sql, /enable row level security/);
  assert.match(sql, /for select to authenticated/);
  assert.match(sql, /empresa_id = \(select \(\(current_setting\('request\.jwt\.claims', true\)\)::json ->> 'eid'\)::uuid\)/);
  assert.match(sql, /revoke all on table public\.avance_piezas_resumen from public, anon, authenticated;/);
  assert.match(sql, /grant select on table public\.avance_piezas_resumen to authenticated;/);
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]*to authenticated/);
});

test("migración 255 — funciones con search_path fijo y sin acceso desde afuera", () => {
  const sd = sql.match(/security definer\s+set search_path = public, pg_temp/g) || [];
  assert.equal(sd.length, 2);
  assert.match(sql, /revoke all on function public\.avance_piezas_recalcular\(uuid, text\[\]\) from public, anon, authenticated;/);
  assert.match(sql, /revoke all on function public\.trg_avance_piezas\(\) from public, anon, authenticated;/);
  // un candado por OT, en orden, para escaneos a la vez
  assert.match(sql, /array_agg\(distinct x order by x\)/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /on conflict \(empresa_id, ot, etapa\) do update/);
});

test("migración 255 — disparadores por sentencia en piezas y pasos, para alta, cambio y baja", () => {
  for (const tabla of ["piezas_ot", "pasos_pieza"]) {
    for (const [nombre, momento] of [["ins", "insert"], ["upd", "update"], ["del", "delete"]]) {
      assert.match(sql, new RegExp(`create trigger avance_piezas_${nombre} after ${momento} on public\\.${tabla}\\s+referencing [^\\n]*for each statement execute function public\\.trg_avance_piezas\\(\\);`));
    }
  }
});

test("migración 255 — la vista de siempre sigue con las mismas columnas", () => {
  assert.match(sql, /create or replace view public\.v_avance_piezas with \(security_invoker = true\) as\s+select empresa_id, ot, etapa, total, pasaron, primer_paso, ultimo_paso\s+from public\.avance_piezas_resumen;/);
  assert.deepEqual(MIGRACIONES.find((m) => m.n === 255)?.tablas, { avance_piezas_resumen: [] });
});

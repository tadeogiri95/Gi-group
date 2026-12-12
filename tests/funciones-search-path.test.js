// tests/funciones-search-path.test.js — S2 (auditoría 12/12): toda función
// SECURITY DEFINER de la base tiene su search_path fijo.
//
// Las anteriores a la 066 quedaron arregladas por la 066 (y la 240 lo repite
// por si acaso); desde ahí, cada función nueva con permisos especiales tiene
// que traer su "set search_path" en la misma migración.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const DIR = new URL("../supabase/migrations/", import.meta.url);
const archivos = readdirSync(DIR).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
const leer = (f) => readFileSync(new URL(f, DIR), "utf8").replace(/--[^\n]*/g, "");

/** Las funciones de una migración: nombre y lo que va fuera del cuerpo (encabezado y cola). */
function funciones(sql) {
  const out = [];
  for (const m of sql.matchAll(/create\s+or\s+replace\s+function\s+(?:public\.)?([a-z0-9_]+)/gi)) {
    const resto = sql.slice(m.index);
    const tag = resto.match(/\bas\s+(\$[a-z_]*\$)/i);
    if (!tag) continue;
    const abre = tag.index + tag[0].length;
    const cierra = resto.indexOf(tag[1], abre);
    const fin = resto.indexOf(";", cierra);
    out.push({ nombre: m[1], fuera: resto.slice(0, abre) + resto.slice(cierra, fin) });
  }
  return out;
}

test("desde la 066, toda función SECURITY DEFINER nueva fija su search_path", () => {
  const malas = [];
  for (const f of archivos.filter((x) => Number(x.slice(0, 3)) > 66)) {
    for (const fn of funciones(leer(f))) {
      if (/security\s+definer/i.test(fn.fuera) && !/search_path/i.test(fn.fuera)) malas.push(`${f}: ${fn.nombre}`);
    }
  }
  assert.deepEqual(malas, [], "agregá 'set search_path = public' a la función");
});

test("las de antes de la 066 las arregla la 066 y, por si acaso, la 240", () => {
  const viejas = archivos.filter((x) => Number(x.slice(0, 3)) < 66)
    .flatMap((f) => funciones(leer(f)).filter((fn) => /security\s+definer/i.test(fn.fuera) && !/search_path/i.test(fn.fuera)).map((fn) => fn.nombre));
  for (const n of ["empresa_publica", "refresh_scores_empleados", "rpc_health_score_empresas", "rpc_email_engagement"]) {
    assert.ok(viejas.includes(n), `${n} es de las viejas sin search_path propio`);
  }
  for (const f of ["066_limpieza_post_incidente.sql", "240_search_path_funciones.sql"]) {
    const sql = leer(f);
    assert.match(sql, /where n\.nspname = 'public' and p\.prosecdef/, f);
    assert.match(sql, /alter function %s set search_path = public, extensions, pg_temp/, f);
  }
  assert.match(leer("240_search_path_funciones.sql"), /not exists \(select 1 from unnest\(coalesce\(p\.proconfig, '\{\}'\)\) c where c like 'search_path=%'\)/, "la 240 toca solo las que lo tienen suelto");
});

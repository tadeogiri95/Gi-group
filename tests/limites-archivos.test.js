// tests/limites-archivos.test.js — S4 (auditoría 24/12): las carpetas públicas
// del storage (reportes-obra y logos) rechazan solas lo que no es imagen o PDF
// o pesa de más, con los mismos límites que revisa Gypi antes de subir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const sql = leer("supabase/migrations/262_limites_archivos.sql").replace(/--[^\n]*/g, "");

test("migración 262 — un solo bloque que solo pone límites a 2 carpetas", () => {
  assert.match(sql, /^do \$mig\$/m);
  assert.doesNotMatch(sql, /\b(insert|delete|drop|alter|grant|revoke|truncate|create)\b/i, "no toca archivos ni permisos");
  assert.equal((sql.match(/update storage\.buckets/g) || []).length, 2);
});

test("reportes-obra — los mismos tipos y 5 MB que /api/upload", () => {
  assert.match(sql, /set file_size_limit = 5242880,\s+allowed_mime_types = array\['image\/png', 'image\/jpeg', 'image\/webp', 'image\/gif', 'application\/pdf'\]\s+where id = 'reportes-obra';/);
  const ruta = leer("app/api/upload/route.js");
  assert.match(ruta, /const MAX_SIZE_BYTES = 5 \* 1024 \* 1024;/);
  assert.match(ruta, /\["image\/png", "image\/jpeg", "image\/webp", "image\/gif", \.\.\.\(uso === "comprobante" && sesion\.rol === "gerencial" \? \["application\/pdf"\] : \[\]\)\]/);
  assert.doesNotMatch(sql, /svg/i, "nunca SVG: puede llevar código y la carpeta es pública");
});

test("logos — PNG, JPG o WebP de hasta 2 MB, como /api/upload-logo", () => {
  assert.match(sql, /set file_size_limit = 2097152,\s+allowed_mime_types = array\['image\/png', 'image\/jpeg', 'image\/webp'\]\s+where id = 'logos';/);
  assert.match(leer("app/api/upload-logo/route.js"), /file\.size > 2 \* 1024 \* 1024/);
});

test("el chequeo de la base sabe que la 262 no deja tablas nuevas", () => {
  assert.match(leer("app/lib/esquemaMigraciones.js"), /259, 261, 262[,)]/);
});

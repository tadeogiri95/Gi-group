// tests/componentes-en-uso.test.js — auditoría 24/12, C2: no quedan pantallas
// sueltas. Cada archivo de app/components lo importa algún otro archivo de app
// (si nadie lo usa, se borra: así no se arregla ni se prueba código muerto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, basename, extname } from "node:path";

const RAIZ = new URL("..", import.meta.url).pathname;
const APP = join(RAIZ, "app");
const COMPONENTES = join(APP, "components");

function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(jsx?|tsx?|mjs)$/.test(n) ? [p] : [];
  });
}

const todos = archivos(APP).map((p) => ({ p, texto: readFileSync(p, "utf8") }));

// Cómo se nombra un componente desde otro archivo: ".../Nombre" o ".../carpeta" (index).
function nombresDe(p) {
  const sinExt = basename(p, extname(p));
  if (sinExt === "index") return [basename(join(p, ".."))];
  return [sinExt];
}

test("C2 — todo componente de app/components lo usa otro archivo de la app", () => {
  const sueltos = [];
  for (const p of archivos(COMPONENTES)) {
    const nombres = nombresDe(p);
    const usado = todos.some(({ p: otro, texto }) => otro !== p && nombres.some((n) =>
      new RegExp(`['"][^'"]*/${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\.(jsx?|tsx?))?['"]`).test(texto)));
    if (!usado) sueltos.push(relative(RAIZ, p));
  }
  assert.deepEqual(sueltos, [], `Componentes que nadie usa (borrarlos o montarlos): ${sueltos.join(", ")}`);
});

test("C2 — lo borrado el 24/12 no vuelve", () => {
  const borrados = ["DataTable", "FinanzasBuenasPracticas", "Indicadores", "LeadTimeTab", "ReporteDiaTab", "TarjetaMinuta", "TarjetaPlata"];
  const hay = archivos(COMPONENTES).map((p) => basename(p, extname(p)));
  for (const b of borrados) assert.ok(!hay.includes(b), `${b} se borró en C2`);
  assert.ok(!todos.some(({ p }) => p.includes(join("api", "finanzas", "buenas-practicas"))), "/api/finanzas/buenas-practicas se borró en C2");
});

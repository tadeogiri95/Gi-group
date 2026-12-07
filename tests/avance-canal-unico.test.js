// tests/avance-canal-unico.test.js — plan de canales únicos, etapa Avance (P1,
// 07/12): el avance de producción (escaneo, "Terminé esta etapa" y firmas,
// checkeo manual con "Completar a mano" y la cantidad de cada tarea) pasa por
// el registro único de avance (app/lib/avanceMotor.js), en el servidor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const MOTOR = "app/lib/avanceMotor.js";

function archivos(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...archivos(p));
    else if (/\.(js|jsx|ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}
const leer = (r) => readFileSync(join(RAIZ, r), "utf8");
const todos = () => archivos(join(RAIZ, "app")).map((p) => relative(RAIZ, p).split("\\").join("/"));

test("avance — nadie fuera del registro único escribe avance_etapas", () => {
  const re = /sb(Post|Patch|Delete)\(\s*[`"']avance_etapas/;
  const filtro = /avance_etapas\?empresa_id=/;
  const directas = todos().filter((r) => r !== MOTOR).filter((r) => {
    const t = leer(r);
    return re.test(t) || (filtro.test(t) && /sb(Patch|Delete)\(/.test(t) && /avance_etapas/.test(t) && r.startsWith("app/api/"));
  });
  assert.deepEqual(directas, []);
});

test("avance — el navegador ya no guarda el checkeo manual ni la cantidad por /api/data", () => {
  const pantallas = todos().filter((r) => r.startsWith("app/components/") || /^app\/[^/]+\.jsx$/.test(r));
  const malas = pantallas.filter((r) => /sb\.patch\(`proyectos[^`]*`,\s*\{\s*avance_manual/.test(leer(r)) || /sb\.patch\(`registro_actividades/.test(leer(r)) || /sb\.post\("avance_manual_historial"/.test(leer(r)));
  assert.deepEqual(malas, []);
});

test("avance — las rutas usan el registro único", () => {
  for (const r of ["app/api/avance/route.js", "app/api/piezas/paso/route.js", "app/api/actividad/route.js"]) {
    assert.match(leer(r), /lib\/avanceMotor"/, r);
  }
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
const { marcarEtapa, guardarAvanceManual, anotarCantidadTarea } = await import("../app/lib/avanceMotor.js");
const SESION = { empresa_id: "11111111-1111-1111-1111-111111111111", empleado_id: "22222222-2222-2222-2222-222222222222", legajo: 7, rol: "gerencial" };

function mockFetch(responder) {
  const llamadas = [];
  global.fetch = async (url, o = {}) => {
    const l = { url: String(url), method: o.method || "GET", body: o.body ? JSON.parse(o.body) : null };
    llamadas.push(l);
    const { status = 200, body = [] } = responder(l) || {};
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return llamadas;
}

test("avance — una etapa firmada no vuelve a 'terminada'", async () => {
  const llamadas = mockFetch((l) => (l.url.includes("avance_etapas") && l.method === "GET" ? { body: [{ id: 1, estado: "aprobada" }] } : { body: [] }));
  const r = await marcarEtapa(SESION, { ot: "M-1", etapa: 2, estado: "terminada" });
  assert.equal(r.cambiado, false);
  assert.equal(llamadas.filter((l) => l.method !== "GET").length, 0);
});

test("avance — el último escaneo solo crea la etapa si no tenía estado", async () => {
  const llamadas = mockFetch((l) => (l.method === "GET" ? { body: [] } : { body: [{ id: 3, estado: "terminada" }] }));
  const r = await marcarEtapa(SESION, { ot: "M-1", etapa: 1, estado: "terminada", soloSiNueva: true });
  assert.equal(r.cambiado, true);
  const post = llamadas.find((l) => l.method === "POST" && l.url.includes("avance_etapas"));
  assert.equal(post.body.estado, "terminada");
  assert.equal(post.body.terminada_por, SESION.empleado_id);
});

test("avance — el checkeo manual guarda el %, su historial (solo lo que cambió) y termina lo completado a mano", async () => {
  const llamadas = mockFetch((l) => {
    if (l.url.includes("/proyectos?") && l.method === "PATCH") return { body: [{ id: 7, ot: "M-1", avance_manual: l.body.avance_manual }] };
    if (l.url.includes("avance_etapas") && l.method === "GET") return { body: [] };
    return { body: [{}] };
  });
  const proyecto = { id: 7, ot: "M-1", avance_manual: { activo: true, etapas: { 1: 50, 2: 20 } } };
  const r = await guardarAvanceManual(SESION, { proyecto, valor: { activo: true, etapas: { 1: 100, 2: 20 }, por: "Tadeo" }, terminar: [1] });
  assert.equal(r.fallaron, 0);
  const historial = llamadas.find((l) => l.url.includes("avance_manual_historial"));
  assert.deepEqual(historial.body, [{ empresa_id: SESION.empresa_id, ot: "M-1", etapa: 1, pct: 100 }]);
  assert.ok(llamadas.some((l) => l.method === "POST" && l.url.includes("avance_etapas") && l.body.etapa === 1));
  assert.ok(llamadas.some((l) => l.url.includes("audit_log")), "queda en el historial de la OT");
});

test("avance — la cantidad de una tarea: el operario solo la suya", async () => {
  const llamadas = mockFetch(() => ({ body: [{ id: 50, cantidad: 12 }] }));
  await anotarCantidadTarea({ ...SESION, rol: "empleado" }, { id: 50, cantidad: 12 });
  assert.match(llamadas[0].url, /registro_actividades\?empresa_id=eq\.[^&]+&id=eq\.50&empleado_id=eq\.22222222/);
  await anotarCantidadTarea(SESION, { id: 50, cantidad: 3, gestion: true });
  assert.doesNotMatch(llamadas[1].url, /empleado_id=/);
});

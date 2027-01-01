// tests/uso-pantallas.test.jsx — Qué pantallas abre la oficina (29/12, punto 4
// del plan para simplificar Gypi; migración 268).
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { nombrePantalla, catalogoPantallas, resumenPantallas, contarDias, anotarPantalla } = await import("../app/lib/usoPantallas.js");
const { modulosEfectivos } = await import("../app/lib/modulos.js");

const EMPRESA = { modulos: modulosEfectivos({ plan: "planta_15" }), plan_activo: "planta_15" };

test("nombres legibles de cada tipo de pantalla", () => {
  assert.equal(nombrePantalla("home"), "Inicio");
  assert.equal(nombrePantalla("proyectos:panel"), "Producción → Panel de control");
  assert.equal(nombrePantalla("ot:etapas"), "Órdenes de trabajo → Trello");
  assert.equal(nombrePantalla("config:equipo"), "Más → Equipo y horarios");
});

test("el catálogo trae pestañas, vistas de OT y renglones de Más, sin repetidos", () => {
  const c = catalogoPantallas(EMPRESA);
  // Cambio 6 (01/01): el Panel salió del menú (es Semana de ¿Cómo vamos?)
  assert.ok(!c.includes("proyectos:panel"));
  for (const id of ["home", "proyectos:reportes", "proyectos:balanceo", "inventario:stock", "ot:gantt"]) assert.ok(c.includes(id), id);
  assert.equal(new Set(c).size, c.length);
  assert.ok(!c.includes("config:facturacion"));
});

test("cuenta un día por persona y pantalla", () => {
  const filas = contarDias([
    { empleado_id: "a", pantalla: "proyectos:panel", fecha: "2027-01-04" },
    { empleado_id: "a", pantalla: "proyectos:panel", fecha: "2027-01-05" },
    { empleado_id: "b", pantalla: "proyectos:panel", fecha: "2027-01-05" },
    { empleado_id: "b", pantalla: "x y z", fecha: "2027-01-05" },
  ]);
  assert.deepEqual(filas.sort((x, y) => x.empleado_id.localeCompare(y.empleado_id)), [
    { empleado_id: "a", pantalla: "proyectos:panel", dias: 2 },
    { empleado_id: "b", pantalla: "proyectos:panel", dias: 1 },
  ]);
});

test("resumen: la más usada arriba y las que nadie abrió", () => {
  const { usadas, nadie } = resumenPantallas(
    [{ empleado_id: "a", pantalla: "home", dias: 3 }, { empleado_id: "b", pantalla: "home", dias: 1 }, { empleado_id: "a", pantalla: "proyectos:panel", dias: 5 }],
    { a: "Ana", b: "Beto" },
    ["home", "proyectos:panel", "proyectos:balanceo"],
  );
  assert.deepEqual(usadas.map((p) => p.id), ["home", "proyectos:panel"]);
  assert.deepEqual(usadas[0].personas, [{ nombre: "Ana", dias: 3 }, { nombre: "Beto", dias: 1 }]);
  assert.deepEqual(nadie, [{ id: "proyectos:balanceo", nombre: "Producción → Balanceo" }]);
});

test("se anota una sola vez por día", async () => {
  const pedidos = [];
  const antes = globalThis.fetch;
  globalThis.fetch = async (url, init) => { pedidos.push([String(url), init?.body]); return new Response("{}", { status: 200 }); };
  try {
    anotarPantalla("proyectos:panel");
    anotarPantalla("proyectos:panel");
    anotarPantalla("inventario:stock");
    anotarPantalla("no vale");
    await new Promise((r) => setTimeout(r, 10));
  } finally { globalThis.fetch = antes; }
  const nuestros = pedidos.filter(([u]) => u.includes("/api/uso-pantallas"));
  assert.equal(nuestros.length, 2);
});

test("la migración 268 crea la tabla sin repetidos y con RLS", () => {
  const sql = readFileSync(new URL("../supabase/migrations/268_uso_pantallas.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.uso_pantallas/);
  assert.match(sql, /unique \(empresa_id, empleado_id, fecha, pantalla\)/);
  assert.match(sql, /enable row level security/);
});

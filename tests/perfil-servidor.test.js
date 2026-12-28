// Cambio 14 (28/12): el servidor aplica el perfil del nivel y los permisos
// especiales (solo con "Aplicar el perfil" prendido) + aviso de alta de
// proveedor y aprobó/pagó (app/lib/perfilServidor.js).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createFetchMock } from "./helpers/mockFetch.js";

before(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { rechazarSiPerfil, perfilDeja, invalidarCachePerfil, conflictosProveedores } = await import("../app/lib/perfilServidor.js");
const { invalidarCacheAccesos } = await import("../app/lib/accesosServidor.js");

const E = "55555555-5555-4555-8555-555555555555";
const TITULAR = "22222222-2222-4222-8222-222222222222";
const SUPER = "33333333-3333-4333-8333-333333333333";
const SIN_PUESTO = "44444444-4444-4444-8444-444444444444";

function base({ activo = true, permisos = [] } = {}) {
  global.fetch = createFetchMock([
    { match: (u) => u.includes("config_sistema") && u.includes("perfil_aplicado"), respond: () => ({ body: activo ? [{ valor: { activo: true } }] : [] }) },
    { match: (u) => u.includes("/empleados?"), respond: () => ({ body: [{ id: SUPER, puesto_id: "p1" }, { id: TITULAR, puesto_id: "p1" }] }) },
    { match: (u) => u.includes("/puestos_trabajo?"), respond: () => ({ body: [{ id: "p1", nivel_id: "n4" }] }) },
    { match: (u) => u.includes("/niveles_puesto?"), respond: () => ({ body: [{ id: "n4", orden: 4, perfil: {} }] }) },
    { match: (u) => u.includes("accesos_personas") && u.includes("select=empleado_id,permisos"), respond: () => ({ body: [{ empleado_id: SUPER, permisos }] }) },
    { match: (u) => u.includes("accesos_personas"), respond: () => ({ body: [{ empleado_id: TITULAR, es_titular: true, puede_configurar: true, modulos_ocultos: [] }] }) },
  ]);
}
beforeEach(() => { invalidarCachePerfil(); invalidarCacheAccesos(E); });

const ses = (id) => ({ empresa_id: E, empleado_id: id, rol: "administrativo" });

test("apagado: no corta nada", async () => {
  base({ activo: false });
  assert.equal(await rechazarSiPerfil(ses(SUPER), "sueldos"), null);
});

test("prendido: corta lo que el nivel dice No y deja Su área", async () => {
  base();
  const r = await rechazarSiPerfil(ses(SUPER), "sueldos");
  assert.equal(r.status, 403);
  const d = await r.json();
  assert.equal(d.tipo, "sin_permiso_perfil");
  assert.match(d.error, /titular/);
  assert.equal(await perfilDeja(ses(SUPER), "aprobar"), true);
});

test("Permiso: sin tilde no, con tilde sí", async () => {
  base();
  assert.equal(await perfilDeja(ses(SUPER), "costos"), false);
  invalidarCachePerfil();
  base({ permisos: ["costos"] });
  assert.equal(await perfilDeja(ses(SUPER), "costos"), true);
});

test("al titular y a quien no tiene puesto no se le aplica", async () => {
  base();
  assert.equal(await perfilDeja(ses(TITULAR), "sueldos"), true);
  assert.equal(await perfilDeja(ses(SIN_PUESTO), "sueldos"), true);
});

test("aviso: dio de alta el proveedor y le aprobó o pagó", () => {
  const gente = [{ id: "a", nombre: "Ana Pérez" }, { id: "b", nombre: "Beto" }];
  const altas = [{ actor_id: "a", entidad_id: "10", nombre: "Maderas SA" }, { actor_id: "b", entidad_id: "11", nombre: "Herrajes" }];
  const ordenes = [
    { proveedor_id: 10, decidida_por_nombre: "ana perez", pagada_por_nombre: "Ana Pérez" },
    { proveedor_id: 11, decidida_por_nombre: "Ana Pérez", pagada_por_nombre: null },
  ];
  const c = conflictosProveedores({ altas, ordenes, gente });
  assert.equal(c.length, 1);
  assert.equal(c[0].nombre, "Ana Pérez");
  assert.deepEqual(c[0].proveedores, [{ id: "10", nombre: "Maderas SA", que: "aprobó y pagó" }]);
});

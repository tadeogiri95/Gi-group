// tests/puestos-trabajo.test.jsx — 🪪 Puestos de trabajo por área y nivel
// (pedido de Tadeo, 21/12; migración 249; /api/puestos; Más → Configuración → Puestos).
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  armarPlantilla, armaCiclo, dotacionDeEtapa, catalogoPorArea, destinoEtapas, etapasSinPuesto, limpiar, lista,
  nombrePuestoDeEtapa, puestosDesdeEtapas, PLANTILLA_AREAS, PLANTILLA_NIVELES,
  areaNuevaDe, datosDelPuesto, nombreArea, puestoPlantaDeEtapa, puestoPorNombre, tieneAreaVieja,
} from "../app/lib/puestosTrabajo.js";
import { esDeDiseno, puedePresupuestar } from "../app/lib/presupuestos.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/puestos/route.js");
const { default: PuestosScreen } = await import("../app/components/PuestosScreen.jsx");
const { setToken } = await import("../app/lib/supabase.js");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const ETAPAS = [
  { id: 1, codigo: "corte", nombre: "Corte", orden: 1 },
  { id: 2, codigo: "canteado", nombre: "Canteado", orden: 2, plan: { planifica: true, tipo_puesto: "maquina", puestos: 1, personas_maquina: 2 } },
  { id: 3, codigo: "e5", nombre: "Pegado de espejos", orden: 3 },
  { id: 4, codigo: "viejo", nombre: "Vieja", orden: 4, activa: false },
];
let n = 0;
const nuevoId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

test("plantilla — 10 áreas, 6 niveles, jefes enlazados y un puesto por etapa activa", () => {
  const p = armarPlantilla(ETAPAS, nuevoId);
  assert.equal(p.areas.length, PLANTILLA_AREAS.length);
  assert.equal(p.areas.length, 10);
  assert.deepEqual(p.niveles.map((x) => x.orden), [1, 2, 3, 4, 5, 6]);
  assert.equal(PLANTILLA_NIVELES.at(-1).rol_sugerido, "gerencial");
  const ids = new Set(p.puestos.map((x) => x.id));
  assert.ok(p.puestos.every((x) => !x.reporta_a || ids.has(x.reporta_a)), "cada jefe existe");
  assert.equal(p.puestos.filter((x) => !x.reporta_a).length, 1, "una sola cabeza: el Dueño");
  const deEtapa = p.puestos.filter((x) => x.etapa_codigo);
  assert.deepEqual(deEtapa.map((x) => x.nombre), ["Operario de seccionadora", "Canteador/a", "Operario de pegado de espejos"]);
  const jefe = p.puestos.find((x) => x.nombre === "Jefe de planta");
  assert.ok(deEtapa.every((x) => x.reporta_a === jefe.id && x.area_id === jefe.area_id));
  // Sin etapas cargadas: los puestos típicos de la línea, sin etapa ligada
  const sin = armarPlantilla([], nuevoId).puestos.filter((x) => x.nombre === "Armador/a");
  assert.equal(sin.length, 1);
  assert.equal(sin[0].etapa_codigo, null);
});

test("etapas — nombre del puesto, solo las que no tienen puesto, y dónde se cuelgan", () => {
  assert.equal(nombrePuestoDeEtapa({ nombre: "Mecanizado" }), "Operario CNC");
  assert.equal(nombrePuestoDeEtapa({ nombre: "Lustre" }), "Lustrador/a");
  assert.deepEqual(etapasSinPuesto(ETAPAS, [{ etapa_codigo: "corte" }]).map((e) => e.codigo), ["canteado", "e5"]);
  const destino = destinoEtapas({
    areas: [{ id: "a1", nombre: "Comercial" }, { id: "a2", nombre: "Producción" }],
    niveles: [{ id: "n1", orden: 1 }, { id: "n2", orden: 2 }],
    puestos: [{ id: "p1", nombre: "Jefe de planta" }],
  });
  assert.deepEqual(destino, { area_id: "a2", nivel_id: "n2", reporta_a: "p1" });
  const nuevos = puestosDesdeEtapas(ETAPAS, [{ etapa_codigo: "corte" }], destino);
  assert.equal(nuevos.length, 2);
  assert.equal(nuevos[0].reporta_a, "p1");
  assert.equal(nuevos[0].dotacion, 2, "2 en la pegadora de canto, como en Configuración → Etapas");
  assert.equal(dotacionDeEtapa({ plan: { planifica: true, tipo_puesto: "gente", max_por_ot: 4, ot_a_la_vez: 1 } }), 4, "4 en Armado");
  assert.equal(dotacionDeEtapa({ nombre: "sin plan" }), null);
});

test("limpiar, listas y vueltas en 'reporta a'", () => {
  assert.deepEqual(lista("- Cortar placas\n\n• Limpiar\n"), ["Cortar placas", "Limpiar"]);
  assert.equal(limpiar("puesto", { nombre: "  " }).error, "Poné un nombre");
  const { fila } = limpiar("puesto", { nombre: "Armador", tareas: "Armar\nRegular", dotacion: "3", maquina_id: "" });
  assert.deepEqual(fila.tareas, ["Armar", "Regular"]);
  assert.equal(fila.dotacion, 3);
  assert.equal(fila.maquina_id, null);
  assert.equal(limpiar("nivel", { nombre: "X", rol_sugerido: "cualquiera" }).fila.rol_sugerido, null);
  const puestos = [{ id: "a", reporta_a: null }, { id: "b", reporta_a: "a" }, { id: "c", reporta_a: "b" }];
  assert.equal(armaCiclo(puestos, "a", "c"), true, "A no puede reportar a su nieto");
  assert.equal(armaCiclo(puestos, "c", "a"), false);
});

test("catálogo por área — del nivel más alto al más bajo, y los sin área al final", () => {
  const g = catalogoPorArea({
    areas: [{ id: "a2", nombre: "Producción", orden: 2 }, { id: "a1", nombre: "Comercial", orden: 1 }],
    niveles: [{ id: "n2", orden: 2, nombre: "Oficial" }, { id: "n4", orden: 4, nombre: "Jefe" }],
    puestos: [
      { id: "p1", nombre: "Armador", area_id: "a2", nivel_id: "n2" },
      { id: "p2", nombre: "Jefe de planta", area_id: "a2", nivel_id: "n4" },
      { id: "p3", nombre: "Suelto" },
    ],
  });
  assert.deepEqual(g.map((x) => x.area?.nombre ?? null), ["Comercial", "Producción", null]);
  assert.deepEqual(g[1].puestos.map((p) => p.nombre), ["Jefe de planta", "Armador"]);
  assert.equal(g[1].puestos[0].nivel.nombre, "Jefe");
});

async function req(rol, body = null) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request("http://localhost/api/puestos", body ? { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers: { Authorization: `Bearer ${token}` } });
}

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PB = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function mockApi({ areas = [], niveles = [], puestos = [], falta = false } = {}) {
  const escritos = [];
  const tabla = { areas_trabajo: areas, niveles_puesto: niveles, puestos_trabajo: puestos };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/etapas?"), respond: () => ({ status: 200, body: ETAPAS.slice(0, 3) }) },
    ...Object.keys(tabla).map((t) => ({
      match: (u) => u.includes(`/rest/v1/${t}`),
      respond: (u, o) => {
        const metodo = o.method || "GET";
        if (falta) return { status: 404, body: { code: "42P01", message: `relation "public.${t}" does not exist` } };
        if (metodo === "GET") return { status: 200, body: tabla[t] };
        const body = o.body ? JSON.parse(o.body) : null;
        escritos.push({ t, metodo, u, body });
        return { status: 201, body: Array.isArray(body) ? body : [body || {}] };
      },
    })),
  ]);
  return escritos;
}

test("/api/puestos — plantilla una sola vez, guardar sin vueltas, no borrar área con puestos, operario no", async () => {
  let escritos = mockApi();
  let res = await api.POST(await req("gerencial", { accion: "plantilla" }));
  assert.equal(res.status, 200);
  assert.deepEqual(escritos.map((x) => x.t), ["areas_trabajo", "niveles_puesto", "puestos_trabajo"]);
  assert.ok(escritos.every((x) => x.body.every((f) => f.empresa_id === E)));
  assert.ok(escritos[2].body.some((f) => f.etapa_codigo === "e5"));

  const puestos = [{ id: PA, nombre: "Jefe", area_id: A, reporta_a: null }, { id: PB, nombre: "Armador", area_id: A, reporta_a: PA }];
  mockApi({ areas: [{ id: A, nombre: "Producción" }], puestos });
  res = await api.POST(await req("gerencial", { accion: "plantilla" }));
  assert.equal(res.status, 409, "con catálogo cargado no pisa nada");

  escritos = mockApi({ areas: [{ id: A, nombre: "Producción" }], puestos });
  res = await api.POST(await req("gerencial", { accion: "guardar", tipo: "puesto", fila: { id: PA, nombre: "Jefe", reporta_a: PB } }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /vuelta/);
  res = await api.POST(await req("administrativo", { accion: "guardar", tipo: "puesto", fila: { id: PB, nombre: "Armador/a", tareas: "Armar\nRegular" } }));
  assert.equal(res.status, 200);
  assert.equal(escritos.at(-1).metodo, "PATCH");
  assert.match(escritos.at(-1).u, new RegExp(`id=eq\\.${PB}&empresa_id=eq\\.${E}`));
  assert.deepEqual(escritos.at(-1).body.tareas, ["Armar", "Regular"]);

  res = await api.POST(await req("gerencial", { accion: "borrar", tipo: "area", id: A }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /2 puestos/);

  res = await api.POST(await req("gerencial", { accion: "desde_etapas" }));
  assert.equal((await res.json()).creados, 3);

  res = await api.POST(await req("operativo", { accion: "plantilla" }));
  assert.equal(res.status, 403);
  mockApi({ falta: true });
  res = await api.GET(await req("gerencial"));
  assert.match((await res.json()).error, /migración 249/);
});

test("pantalla — vacía ofrece la plantilla; después muestra los puestos por área; está en Más y en el chequeo de la base", async () => {
  const p = armarPlantilla(ETAPAS.slice(0, 2), nuevoId);
  const enviados = [];
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/api/data") && o.method === "POST", respond: () => ({ status: 200, body: { data: [] } }) },
    { match: (u, o) => u.includes("/api/puestos") && (o.method || "GET") === "GET", respond: () => ({ status: 200, body: { ok: true, areas: [], niveles: [], puestos: [] } }) },
    { match: (u, o) => u.includes("/api/puestos") && o.method === "POST", respond: (u, o) => { enviados.push(JSON.parse(o.body)); return { status: 200, body: { ok: true, ...p } }; } },
  ]);
  render(<ToastProvider><PuestosScreen etapas={ETAPAS.slice(0, 2)} /></ToastProvider>);
  fireEvent.click(await screen.findByText("Cargar la plantilla"));
  await waitFor(() => assert.deepEqual(enviados, [{ accion: "plantilla" }]));
  assert.ok(await screen.findByText("Operario de seccionadora"));
  assert.ok(screen.getByText(/🏭 Producción ·/));
  assert.equal(screen.queryByText(/Traer puestos desde Etapas/), null, "las dos etapas ya tienen puesto");
  fireEvent.click(screen.getByText("Jefe de planta"));
  assert.ok(await screen.findByText("Editar puesto"));

  const menu = readFileSync(new URL("../app/lib/menuGestion.js", import.meta.url), "utf8");
  assert.match(menu, /id: "puestos", grupo: "personas".*config: true/);
  assert.match(readFileSync(new URL("../app/components/screens/ConfigScreen.jsx", import.meta.url), "utf8"), /id === "puestos"\s+&& <PuestosScreen/);
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /n: 249, archivo: "249_puestos_trabajo\.sql"/);
});

// ─── Parte 2: la persona y su puesto (migración 250) ───────────────────────

const AREAS = [
  { id: "ap", nombre: "Producción" }, { id: "ad", nombre: "Diseño y Técnica" }, { id: "aa", nombre: "Administración y Finanzas" },
  { id: "al", nombre: "Logística" }, { id: "ai", nombre: "Instalación" }, { id: "am", nombre: "Mantenimiento" },
];

test("áreas de antes → nuevas; el Presupuestero sigue abierto para Diseño y Técnica", () => {
  assert.equal(nombreArea("produccion"), "Producción");
  assert.equal(nombreArea("Comercial"), "Comercial");
  assert.equal(areaNuevaDe("diseño", AREAS).nombre, "Diseño y Técnica");
  assert.equal(areaNuevaDe("administracion", AREAS).nombre, "Administración y Finanzas");
  assert.equal(areaNuevaDe("administración", AREAS).nombre, "Administración y Finanzas", "como la escribe el alta de empresa");
  assert.equal(areaNuevaDe("Comercial", AREAS), null);
  assert.equal(tieneAreaVieja({ area: "logistica" }, AREAS), true);
  assert.equal(tieneAreaVieja({ area: "Logística" }, AREAS), false);
  assert.equal(esDeDiseno("Diseño y Técnica"), true);
  assert.equal(esDeDiseno("Técnica"), true);
  assert.equal(esDeDiseno("Producción"), false);
  assert.equal(puedePresupuestar({ rol: "operativo", area: "Diseño y Técnica" }), true);
});

test("elegir el puesto — área, puesto de la planta y marcas salen solos", () => {
  const procesos = [{ id: "corte", codigo: 1 }, { id: "canteado", codigo: 2 }, { id: "e5", codigo: 5 }];
  const lista = [{ id: "corte" }, { id: "canteado" }, { id: "e5" }, { id: "e9", fuera: true }, { id: "otra_linea" }];
  assert.equal(puestoPlantaDeEtapa("2", procesos, lista), "canteado", "el código de la etapa viene como texto");
  assert.equal(puestoPlantaDeEtapa("9", procesos, lista), "e9", "etapa que no se planifica");
  assert.equal(puestoPlantaDeEtapa("77", procesos, lista), null);
  assert.deepEqual(datosDelPuesto({ area_id: "ap", etapa_codigo: "1", nombre: "Operario de seccionadora" }, { areas: AREAS, procesos, puestosPlanta: lista }),
    { area: "Producción", puesto_planta: "corte" });
  assert.deepEqual(datosDelPuesto({ area_id: "ai", nombre: "Instalador" }, { areas: AREAS }), { area: "Instalación", es_instalador: true });
  assert.deepEqual(datosDelPuesto({ area_id: "am", nombre: "Técnico de máquinas" }, { areas: AREAS }), { area: "Mantenimiento", es_mantenimiento: true });
  assert.equal(puestoPorNombre("  operario cnc ", [{ id: "x", nombre: "Operario CNC" }]).id, "x");
  assert.equal(puestoPorNombre("Armador", [{ id: "x", nombre: "Armador", activo: false }]), null);
});

test("/api/puestos pasar_areas — cada área vieja a la nueva, solo de la empresa", async () => {
  const parches = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/empleados?") && o.method === "PATCH", respond: (u, o) => { parches.push({ u: decodeURIComponent(u), body: JSON.parse(o.body) }); return { status: 200, body: u.includes("area=eq.produccion") ? [{ id: 1 }, { id: 2 }] : [] }; } },
    { match: (u) => u.includes("/rest/v1/areas_trabajo"), respond: () => ({ status: 200, body: AREAS }) },
    { match: (u) => u.includes("/rest/v1/niveles_puesto") || u.includes("/rest/v1/puestos_trabajo"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const res = await api.POST(await req("gerencial", { accion: "pasar_areas" }));
  assert.equal((await res.json()).pasadas, 2);
  assert.ok(parches.every((p) => p.u.includes(`empresa_id=eq.${E}`)));
  assert.deepEqual(parches.find((p) => p.u.includes("area=eq.diseño")).body, { area: "Diseño y Técnica" });
  assert.ok(!parches.some((p) => p.body.area === "Comercial"));
});

test("ficha de la persona — elige el puesto del catálogo y el área sale del puesto", () => {
  const src = readFileSync(new URL("../app/gestion_personal_screen.jsx", import.meta.url), "utf8");
  assert.match(src, /id="emp-puesto"/);
  assert.match(src, /datosDelPuesto\(puesto/);
  assert.match(src, /puesto_id: form\.puesto_id \|\| null/);
  assert.match(readFileSync(new URL("../app/api/empleados/import-csv/route.js", import.meta.url), "utf8"), /puestoPorNombre\(row\.puesto/);
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /n: 250, archivo: "250_puesto_empleado\.sql"/);
});

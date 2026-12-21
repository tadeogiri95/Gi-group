// tests/puestos-documento.test.jsx — Parte 4 de Puestos de trabajo (21/12):
// ficha del puesto en PDF, manual, organigrama e inducción del puesto.
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { organigrama, textoOcupacion } from "../app/lib/puestosTrabajo.js";
import { htmlFichaPuesto, htmlManualPuestos, htmlOrganigrama } from "../app/lib/puestoDocumento.js";
import { avance, pasosDe, pasosDePuesto, plantillaPropuesta } from "../app/lib/induccion.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/induccion/route.js");
const { default: PuestosScreen } = await import("../app/components/PuestosScreen.jsx");
const { setToken } = await import("../app/lib/supabase.js");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "33333333-3333-3333-3333-333333333333";
const PU = "44444444-4444-4444-4444-444444444444";

const CAT = {
  areas: [{ id: "a1", nombre: "Dirección", orden: 1 }, { id: "a2", nombre: "Producción", orden: 5 }],
  niveles: [{ id: "n6", nombre: "Dirección", orden: 6 }, { id: "n3", nombre: "Supervisor", orden: 3 }, { id: "n2", nombre: "Operativo", orden: 2 }],
  puestos: [
    { id: "p1", nombre: "Gerente general", area_id: "a1", nivel_id: "n6", dotacion: 1, mision: "Conducir la empresa" },
    { id: "p2", nombre: "Jefe de planta", area_id: "a2", nivel_id: "n3", reporta_a: "p1", dotacion: 1 },
    { id: "p3", nombre: "Operario de canteadora", area_id: "a2", nivel_id: "n2", reporta_a: "p2", dotacion: 2, etapa_codigo: "2", tareas: ["Pegar canto", "Limpiar <cola>"] },
    { id: "p4", nombre: "Armador", area_id: "a2", nivel_id: "n2", reporta_a: "p2", dotacion: 4, etapa_codigo: "4" },
    { id: "p5", nombre: "Viejo", activo: false },
  ],
};
const GENTE = [
  { id: "e1", nombre: "Tadeo", puesto_id: "p1" },
  { id: "e2", nombre: "Ana", puesto_id: "p3" },
  { id: "e3", nombre: "Beto", puesto_id: "p4" },
  { id: "e4", nombre: "Ciro", puesto_id: "p4" },
];

test("organigrama — árbol de Reporta a, personas, dotación y faltantes; sin desactivados ni ciclos", () => {
  const arbol = organigrama(CAT, GENTE);
  assert.equal(arbol.length, 1);
  assert.equal(arbol[0].puesto.nombre, "Gerente general");
  const planta = arbol[0].hijos[0];
  assert.equal(planta.puesto.nombre, "Jefe de planta");
  assert.equal(planta.faltan, 1);
  assert.deepEqual(planta.hijos.map((h) => h.puesto.nombre), ["Armador", "Operario de canteadora"]);
  const armador = planta.hijos[0];
  assert.equal(textoOcupacion(armador), "2 de 4");
  assert.equal(armador.faltan, 2);
  assert.deepEqual(armador.personas.map((e) => e.nombre), ["Beto", "Ciro"]);
  // Ciclo: A→B, B→A aparecen una sola vez
  const ciclo = organigrama({ puestos: [{ id: "x", nombre: "X", reporta_a: "y" }, { id: "y", nombre: "Y", reporta_a: "x" }] });
  const nombres = [];
  const rec = (ns) => ns.forEach((n) => { nombres.push(n.puesto.nombre); rec(n.hijos); });
  rec(ciclo);
  assert.deepEqual(nombres.sort(), ["X", "Y"]);
});

test("ficha del puesto — datos, jefe, a cargo, listas escapadas y firmas", () => {
  const html = htmlFichaPuesto(CAT.puestos[2], { cat: CAT, empresa: { nombre: "Muebles SA" }, etapas: [{ codigo: 2, nombre: "Canteado" }], empleados: GENTE, hoy: new Date(2026, 11, 21) });
  assert.match(html, /Descripción de puesto/);
  assert.match(html, /Operario de canteadora/);
  assert.match(html, /Jefe de planta/);
  assert.match(html, /Canteado/);
  assert.match(html, /2 lugares \(hoy 1\)/);
  assert.match(html, /Limpiar &lt;cola&gt;/);
  assert.ok(!html.includes("<cola>"));
  assert.match(html, /Muebles SA/);
  assert.match(html, /Ocupante del puesto/);
  const jefe = htmlFichaPuesto(CAT.puestos[1], { cat: CAT });
  assert.match(jefe, /Le reportan.*Armador, Operario de canteadora/s);
});

test("manual y organigrama — una hoja por puesto activo en orden del organigrama", () => {
  const manual = htmlManualPuestos({ cat: CAT, empleados: GENTE });
  assert.equal((manual.match(/class="hoja"/g) || []).length, 5, "portada + 4 puestos activos");
  assert.ok(manual.indexOf("Puesto</span><b>Gerente general") < manual.indexOf("Puesto</span><b>Armador"));
  assert.ok(!manual.includes(">Viejo<"));
  const org = htmlOrganigrama({ cat: CAT, empleados: GENTE });
  assert.match(org, /faltan 2/);
  assert.match(org, /Beto, Ciro/);
});

test("inducción — los renglones de Inducción del puesto se suman como pasos", () => {
  const extra = pasosDePuesto({ induccion: ["Cambiar el rollo de canto", "  ", "Cambiar el rollo de canto", "Regular la temperatura"] });
  assert.deepEqual(extra.map((p) => p.id), ["pu_cambiar_el_rollo_de_canto", "pu_regular_la_temperatura"]);
  const ids = pasosDe("operario", extra).map((p) => p.id);
  assert.equal(ids.at(-1), "manual");
  assert.ok(ids.includes("pu_regular_la_temperatura"));
  assert.equal(avance({ pasos: {} }, "operario", extra).total, pasosDe("operario").length + 2);
  assert.deepEqual(pasosDePuesto(null), []);
  assert.equal(plantillaPropuesta({ rol: "operativo", area: "Instalación" }), "instalador");
  assert.equal(plantillaPropuesta({ rol: "administrativo", area: "Diseño y Técnica" }), "diseno");
  assert.equal(plantillaPropuesta({ rol: "operativo" }, { puesto: "Chofer" }), "chofer");
  assert.equal(plantillaPropuesta({ rol: "operativo", area: "Producción" }), "operario");
});

test("/api/induccion — un paso de la inducción del puesto se puede tildar", async () => {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol: "gerencial" });
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empleados?id=eq.22222222"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ id: EMP, rol: "operativo", area: "Producción", puesto_id: PU }] }) },
    { match: (u) => u.includes("/rest/v1/puestos_trabajo"), respond: () => ({ status: 200, body: [{ nombre: "Operario de canteadora", induccion: ["Regular la temperatura"] }] }) },
    { match: (u, o) => u.includes("/rest/v1/induccion_empleado") && (o.method || "GET") === "GET", respond: () => ({ status: 200, body: [] }) },
    { match: (u, o) => u.includes("/rest/v1/induccion_empleado") && o.method === "POST", respond: (u, o) => { escritos.push(JSON.parse(o.body)); return { status: 201, body: "" }; } },
  ]);
  const req = new Request("http://localhost/api/induccion", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ empleado_id: EMP, paso: "pu_regular_la_temperatura", hecho: true }) });
  const res = await api.POST(req);
  assert.equal(res.status, 200);
  assert.ok(escritos.at(-1).pasos.pu_regular_la_temperatura);
});

test("pantalla — pestaña Organigrama muestra el árbol con personas y faltantes", async () => {
  global.fetch = createFetchMock([
    { match: (u) => u.includes("/api/puestos"), respond: () => ({ status: 200, body: CAT }) },
    { match: (u, o) => u.includes("/api/data") && o.method === "POST", respond: (u, o) => {
      const b = JSON.parse(o.body);
      return { status: 200, body: { data: String(b.table || b.tabla || "").includes("empleados") || JSON.stringify(b).includes("empleados") ? GENTE : [] } };
    } },
  ]);
  render(<ToastProvider><PuestosScreen etapas={[]} empresa={{ nombre: "Muebles SA" }} /></ToastProvider>);
  fireEvent.click(await screen.findByRole("tab", { name: "Organigrama" }));
  assert.ok(await screen.findByText("Gerente general"));
  assert.ok(screen.getByText(/Organigrama en PDF/));
  assert.ok(await screen.findByText("Beto, Ciro"));
});

test("la ficha muestra el nombre del puesto grande arriba, no chico en la cabecera", () => {
  const cat = { areas: [{ id: "a1", nombre: "Producción" }], niveles: [{ id: "n1", nombre: "Operativo", numero: 1 }], puestos: [{ id: "p1", nombre: "Operario de CNC", area_id: "a1", nivel_id: "n1", activo: true }] };
  const html = htmlFichaPuesto(cat.puestos[0], { cat });
  assert.match(html, /class="puesto-tit"><span>Puesto<\/span><b>Operario de CNC<\/b><em>Producción · Operativo<\/em>/);
  assert.match(html, /\.puesto-tit b \{[^}]*font-size: 26px/);
  assert.doesNotMatch(html, /class="doc-num"/);
  const manual = htmlManualPuestos({ cat });
  assert.equal((manual.match(/class="puesto-tit"/g) || []).length, 1);
  assert.doesNotMatch(manual, /class="doc-num"/);
});

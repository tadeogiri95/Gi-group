// tests/fichas-genericas.test.jsx — Fichas base del rubro (Tadeo, 21/12):
// cada puesto toma una ficha genérica por su nombre (o área y nivel) y solo
// se completa lo vacío.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { FICHAS_BASE, completarFicha, fichaBaseDe, fichasParaCompletar } from "../app/lib/fichasGenericas.js";
import { limpiar } from "../app/lib/puestosTrabajo.js";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
const { signAccessToken } = await import("../app/lib/jwt.ts");

const niveles = [["op", "Operativo", 1], ["coo", "Coordinación", 2], ["sup", "Supervisión", 3], ["ger", "Gerencia", 4], ["asa", "Asamblea de Socios", 5]].map(([id, nombre, orden]) => ({ id, nombre, orden }));
const areas = [["pm", "Producción Muebles"], ["co", "Comercial"], ["te", "Técnica"], ["ad", "Administración"], ["lo", "Logística"], ["pp", "Producción Puertas"]].map(([id, nombre]) => ({ id, nombre }));
const ctx = { areas, niveles };
const base = (nombre, area_id, nivel_id) => fichaBaseDe({ nombre, area_id, nivel_id }, ctx).base;

test("cada ficha base entra en la ficha del puesto (largos y cantidad)", () => {
  for (const { id, ficha } of FICHAS_BASE) {
    assert.ok(ficha.mision && ficha.mision.length <= 500, id);
    for (const c of ["tareas", "requisitos", "competencias", "seguridad", "induccion"]) {
      assert.ok(Array.isArray(ficha[c]) && ficha[c].length > 0 && ficha[c].length <= 20, `${id}.${c}`);
      for (const x of ficha[c]) assert.ok(x.length <= 200, `${id}.${c}: ${x}`);
    }
    const { fila } = limpiar("puesto", { nombre: "X", ...ficha });
    assert.deepEqual(fila.tareas, ficha.tareas, "limpiar no recorta nada");
  }
});

test("la base sale por el nombre; si no, por área o nivel; un jefe no toma la de operario", () => {
  assert.equal(base("Operario de seccionadora", "pm", "op"), "Operario de seccionadora");
  assert.equal(base("Canteador/a", "pm", "op"), "Canteador/a");
  assert.equal(base("Operario CNC", "pm", "op"), "Operario CNC");
  assert.equal(base("Operario de Cepilladora", "pp", "op"), "Operario de máquinas de madera maciza");
  assert.equal(base("Operario de prensa hidráulica", "pp", "op"), "Operario de prensa");
  assert.equal(base("Operario de Armado", "pp", "op"), "Armador/a");
  assert.equal(base("Chofer de logística", "lo", "op"), "Chofer");
  assert.equal(base("Coordinador de la producción Puertas", "pp", "coo"), "Coordinador/a de producción");
  assert.equal(base("Supervisión de la producción Muebles", "pm", "sup"), "Supervisor/a de producción");
  assert.equal(base("Supervisión de logística", "lo", "sup"), "Supervisor/a de logística");
  assert.equal(base("Comercial", "co", "sup"), "Comercial / Ventas");
  assert.equal(base("Técnica", "te", "sup"), "Técnica / Diseño");
  assert.equal(base("Gestión de Personal", "ad", "sup"), "Gestión de personal / RR HH");
  assert.equal(base("Administración General", "ad", "sup"), "Administración");
  assert.equal(base("Gerencia de Finanzas", "ad", "ger"), "Gerencia de finanzas");
  assert.equal(base("Gerencia de Operaciones", null, "ger"), "Gerencia de operaciones");
  assert.equal(base("Asamblea de Socios", null, "asa"), "Asamblea de socios / Dirección");
  // Sin coincidencia por nombre
  assert.equal(base("Ayudante", "pm", "op"), "Operativo (general)");
  assert.equal(base("Jefe de calidad", "pm", "sup"), "Supervisión / coordinación (general)");
  assert.equal(base("Vendedora de mostrador", "co", "op"), "Comercial / Ventas");
  assert.equal(base("Cadete", "ad", "op"), "Administración");
  // Un supervisor de armado no toma la ficha de armador
  assert.notEqual(base("Supervisor de armado", "pm", "sup"), "Armador/a");
});

test("solo completa lo vacío; lo escrito no se toca", () => {
  const p = { id: "1", nombre: "Operario CNC", nivel_id: "op", mision: "La mía", tareas: ["Una"], requisitos: [], competencias: ["  "], seguridad: null };
  const { campos } = completarFicha(p, ctx);
  assert.deepEqual(Object.keys(campos).sort(), ["competencias", "induccion", "requisitos", "seguridad"]);
  assert.ok(campos.seguridad.some((x) => /auditiva/.test(x)));
  const llena = { ...p, ...campos, mision: "x", tareas: ["x"] };
  assert.deepEqual(completarFicha(llena, ctx).campos, {});
  const lista = fichasParaCompletar({ ...ctx, puestos: [p, llena, { ...p, id: "3", activo: false }] });
  assert.deepEqual(lista.map((x) => x.puesto.id), ["1"]);
});

const E = "11111111-1111-1111-1111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
afterEach(() => { delete global.fetch; });

test("/api/puestos completar_fichas: parchea solo los campos vacíos de los elegidos", async () => {
  const { POST } = await import("../app/api/puestos/route.js");
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol: "gerencial" });
  const parches = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/puestos_trabajo?id=eq.") && o?.method === "PATCH", respond: (u, o) => { parches.push([u, JSON.parse(o.body)]); return { status: 200, body: [{}] }; } },
    { match: (u) => u.includes("/rest/v1/puestos_trabajo?empresa_id"), respond: () => ({ status: 200, body: [
      { id: A, nombre: "Chofer", mision: "Ya escrita", tareas: [], activo: true },
      { id: B, nombre: "Armador", mision: "", tareas: [], activo: true },
    ] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const pedir = (body) => POST(new Request("http://x/api/puestos", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
  const r = await pedir({ accion: "completar_fichas", ids: [A] });
  const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  assert.equal(d.completadas, 1);
  assert.equal(parches.length, 1);
  assert.match(parches[0][0], new RegExp(`id=eq.${A}&empresa_id=eq.${E}`));
  assert.ok(!("mision" in parches[0][1]), "la misión ya escrita no se toca");
  assert.ok(parches[0][1].tareas.length > 0);
  parches.length = 0;
  assert.equal((await (await pedir({ accion: "completar_fichas" })).json()).completadas, 2);
  assert.equal((await pedir({ accion: "completar_fichas", ids: ["no"] })).status, 400);
});

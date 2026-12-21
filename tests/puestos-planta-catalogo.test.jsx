// tests/puestos-planta-catalogo.test.jsx — Puesto 1°, 2° y 3° del catálogo en
// la planta (pedido de Tadeo, 21/12; migración 252): la etapa de la planta
// sale de los puestos de trabajo; un puesto sin etapa no cuenta en Armado.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { pasarPlantaACatalogo, plantaDePuestos, puestoDePlanta, textoPlanta } from "../app/lib/puestosTrabajo.js";
import { SIN_ETAPA, esPuestoPlanta, fueraDelCalculo, operariosDePlanta, puestosPlanta } from "../app/lib/cargaPlanta.js";
import { etapasDePlanta } from "../app/lib/etapasProduccion.js";
import { esOtraLinea, misEtapas } from "../app/lib/queMeTocaHoy.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiEmpleados = await import("../app/api/empleados/route.js");
const apiPuestos = await import("../app/api/puestos/route.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "33333333-3333-4333-8333-333333333333";
const ETAPAS = [
  { id: 1, codigo: 1, nombre: "Corte", orden: 1, activa: true },
  { id: 2, codigo: 2, nombre: "Canteado", orden: 2, activa: true },
  { id: 3, codigo: 3, nombre: "Mecanizado", orden: 3, activa: true },
  { id: 4, codigo: 4, nombre: "Armado", orden: 4, activa: true },
  { id: 7, codigo: 7, nombre: "Garlopa", orden: 7, activa: true },
];
const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }, { id: "d2", clave: "aluminio", label: "Aluminio" }];
const P = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const PUESTOS = [
  { id: P(1), nombre: "Armador", etapa_codigo: "4", orden: 1 },
  { id: P(2), nombre: "Ayudante de armado", etapa_codigo: "4", orden: 2 },
  { id: P(3), nombre: "Operario de canteadora", etapa_codigo: "2", orden: 1 },
  { id: P(4), nombre: "Chofer", etapa_codigo: null, orden: 1 },
  { id: P(5), nombre: "Operario de garlopa", etapa_codigo: "7", orden: 1 },
];
const procesos = etapasDePlanta(ETAPAS, null, DIVS);
const lista = puestosPlanta(procesos, ETAPAS);

test("la etapa de la planta sale de los puestos; sin etapa = sin_etapa; sin puesto 1° no se toca", () => {
  assert.deepEqual(plantaDePuestos({ puesto_id: P(1), puesto_2_id: P(3), puesto_3_id: P(4) }, PUESTOS, procesos, lista),
    { puesto_planta: "armado", puesto_planta_2: "canteado", puesto_planta_3: null });
  assert.deepEqual(plantaDePuestos({ puesto_id: P(4), puesto_2_id: P(1) }, PUESTOS, procesos, lista),
    { puesto_planta: SIN_ETAPA, puesto_planta_2: "armado", puesto_planta_3: null });
  // Misma etapa dos veces: el 2° no suma
  assert.equal(plantaDePuestos({ puesto_id: P(1), puesto_2_id: P(2) }, PUESTOS, procesos, lista).puesto_planta_2, null);
  // Garlopa: etapa que no se planifica todavía
  assert.equal(plantaDePuestos({ puesto_id: P(5) }, PUESTOS, procesos, lista).puesto_planta, "e7");
  assert.equal(plantaDePuestos({ puesto_id: null, puesto_planta: "armado" }, PUESTOS, procesos, lista), null);
  assert.ok(esPuestoPlanta(SIN_ETAPA));
  assert.match(textoPlanta({ puesto_planta: SIN_ETAPA }, lista), /no tiene etapa/);
  assert.match(textoPlanta({ puesto_planta: "armado", puesto_planta_2: "canteado" }, lista), /Armado \(1°\) · Canteado \(2°\)/);
});

test("pasar lo ya cargado: cada etapa al puesto del catálogo, sin pisar ni repetir", () => {
  assert.equal(puestoDePlanta("armado", PUESTOS, procesos, lista).id, P(1));
  assert.equal(puestoDePlanta("otra_linea", PUESTOS, procesos, lista), null);
  const emp = { puesto_id: null, puesto_2_id: null, puesto_3_id: null, puesto_planta: "canteado", puesto_planta_2: "armado", puesto_planta_3: "e7" };
  assert.deepEqual(pasarPlantaACatalogo(emp, PUESTOS, procesos, lista), { puesto_id: P(3), puesto_2_id: P(1), puesto_3_id: P(5) });
  assert.deepEqual(pasarPlantaACatalogo({ ...emp, puesto_id: P(4) }, PUESTOS, procesos, lista), { puesto_2_id: P(1), puesto_3_id: P(5) });
  // Sin la 252 (no vienen las columnas) no propone nada para 2° y 3°
  assert.deepEqual(pasarPlantaACatalogo({ puesto_id: P(4), puesto_planta_2: "armado" }, PUESTOS, procesos, lista), {});
});

test("planificación: puesto sin etapa no cuenta en Armado; con 2° de la línea cuenta ahí; lo de antes igual", () => {
  const base = { rol: "operativo", activo: true, division: "muebles" };
  const gente = [
    { ...base, id: 1, nombre: "Sin puesto", puesto_planta: null },
    { ...base, id: 2, nombre: "Chofer", puesto_planta: SIN_ETAPA },
    { ...base, id: 3, nombre: "Chofer armador", puesto_planta: SIN_ETAPA, puesto_planta_2: "armado" },
    { ...base, id: 4, nombre: "Armador", puesto_planta: "armado" },
  ];
  const params = { procesos };
  const cuentan = operariosDePlanta(gente, DIVS, DIVS[0], params);
  assert.deepEqual(cuentan.map((e) => e.nombre), ["Sin puesto", "Chofer armador", "Armador"]);
  assert.equal(cuentan.find((e) => e.id === 3).puesto_planta, "armado");
  // Sin params (como antes): igual
  assert.deepEqual(operariosDePlanta(gente, DIVS, DIVS[0]).map((e) => e.nombre), ["Sin puesto", "Chofer armador", "Armador"]);
  const fuera = fueraDelCalculo(gente, DIVS, DIVS[0], params, ETAPAS);
  assert.match(fuera.lista.find((x) => x.nombre === "Chofer").motivo, /no tiene etapa/);
  // Qué me toca hoy
  assert.equal(esOtraLinea({ puesto_planta: SIN_ETAPA }), true);
  assert.equal(esOtraLinea({ puesto_planta: SIN_ETAPA, puesto_planta_2: "armado" }), false);
  assert.deepEqual([...misEtapas({ puesto_planta: SIN_ETAPA, puesto_planta_2: "armado" })], ["armado"]);
});

async function token(rol = "gerencial", url = "http://localhost/api/empleados", body = null, metodo = "POST") {
  const { token: t } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 1, rol });
  return new Request(url, { method: metodo, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
}

function mockBase({ empleados = [], con252 = true } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/etapas?"), respond: () => ({ status: 200, body: ETAPAS }) },
    { match: (u) => u.includes("/rest/v1/divisiones?"), respond: () => ({ status: 200, body: DIVS }) },
    { match: (u) => u.includes("/rest/v1/puestos_trabajo?id=eq."), respond: (u) => ({ status: 200, body: PUESTOS.filter((p) => u.includes(p.id)) }) },
    { match: (u) => u.includes("/rest/v1/puestos_trabajo"), respond: () => ({ status: 200, body: PUESTOS }) },
    { match: (u) => /\/rest\/v1\/(areas_trabajo|niveles_puesto)/.test(u), respond: () => ({ status: 200, body: [] }) },
    { match: (u, o) => u.includes("/rest/v1/empleados") && o.method === "PATCH", respond: (u, o) => { const b = JSON.parse(o.body); escritos.push({ u, b }); return { status: 200, body: [{ id: EMP, ...b }] }; } },
    { match: (u) => u.includes("/rest/v1/empleados") && u.includes("puesto_2_id") && !con252, respond: () => ({ status: 400, body: { message: "column empleados.puesto_2_id does not exist" } }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: empleados }) },
  ]);
  return escritos;
}

test("/api/empleados PATCH — con 2° y 3° del catálogo, la etapa la calcula el servidor", async () => {
  const actual = { id: EMP, puesto_id: P(4), puesto_2_id: null, puesto_3_id: null, puesto_planta: null };
  const escritos = mockBase({ empleados: [actual] });
  const res = await apiEmpleados.PATCH(await token("gerencial", `http://localhost/api/empleados?id=${EMP}`, { puesto_2_id: P(1), puesto_planta: "corte" }, "PATCH"));
  assert.equal(res.status, 200);
  const b = escritos.at(-1).b;
  assert.equal(b.puesto_2_id, P(1));
  assert.equal(b.puesto_planta, SIN_ETAPA, "el chofer ya no cuenta en Armado; lo que mande la pantalla no manda");
  assert.equal(b.puesto_planta_2, "armado");
  const ajeno = await apiEmpleados.PATCH(await token("gerencial", `http://localhost/api/empleados?id=${EMP}`, { puesto_3_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" }, "PATCH"));
  assert.equal(ajeno.status, 400);
});

test("/api/empleados PATCH — sin la 252, solo el 1° y solo si el puesto tiene etapa (como antes)", async () => {
  const escritos = mockBase({ empleados: [{ id: EMP, puesto_id: null }], con252: false });
  await apiEmpleados.PATCH(await token("gerencial", `http://localhost/api/empleados?id=${EMP}`, { puesto_id: P(4), puesto_planta: "corte", puesto_planta_2: "armado" }, "PATCH"));
  let b = escritos.at(-1).b;
  assert.equal(b.puesto_planta, "corte");
  assert.equal(b.puesto_planta_2, "armado");
  await apiEmpleados.PATCH(await token("gerencial", `http://localhost/api/empleados?id=${EMP}`, { puesto_id: P(3), puesto_planta: "corte" }, "PATCH"));
  b = escritos.at(-1).b;
  assert.equal(b.puesto_planta, "canteado");
});

test("/api/puestos pasar_planta — muestra antes de aplicar; aplica; sin la 252 avisa", async () => {
  const gente = [
    { id: "e1", nombre: "Ana", rol: "operativo", puesto_planta: "canteado", puesto_planta_2: "armado", puesto_planta_3: null, puesto_id: null, puesto_2_id: null, puesto_3_id: null },
    { id: "e2", nombre: "Beto", rol: "operativo", puesto_planta: null, puesto_planta_2: null, puesto_planta_3: null, puesto_id: P(4), puesto_2_id: null, puesto_3_id: null },
    { id: "e3", nombre: "Ofi", rol: "administrativo", puesto_planta: null, puesto_planta_2: null, puesto_planta_3: null, puesto_id: P(4), puesto_2_id: null, puesto_3_id: null },
  ];
  let escritos = mockBase({ empleados: gente });
  let res = await apiPuestos.POST(await token("gerencial", "http://localhost/api/puestos", { accion: "pasar_planta" }));
  let d = await res.json();
  assert.equal(res.status, 200, JSON.stringify(d));
  assert.deepEqual(d.cambios.map((c) => c.nombre), ["Ana", "Beto"]);
  assert.match(d.cambios[1].detalle.join(" "), /Planta 1°: — → sin etapa/);
  assert.equal(escritos.length, 0, "sin aplicar no escribe");
  res = await apiPuestos.POST(await token("gerencial", "http://localhost/api/puestos", { accion: "pasar_planta", aplicar: true }));
  assert.equal(res.status, 200);
  assert.deepEqual(escritos.map((x) => x.b), [{ puesto_id: P(3), puesto_2_id: P(1) }, { puesto_planta: SIN_ETAPA }]);
  mockBase({ empleados: gente, con252: false });
  res = await apiPuestos.POST(await token("gerencial", "http://localhost/api/puestos", { accion: "pasar_planta" }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /252/);
});

test("pantallas y chequeo de la base", () => {
  const ficha = readFileSync(new URL("../app/gestion_personal_screen.jsx", import.meta.url), "utf8");
  assert.match(ficha, /conTresPuestos/);
  assert.match(ficha, /PUESTOS_PERSONA\.map/);
  assert.match(readFileSync(new URL("../app/components/PuestosScreen.jsx", import.meta.url), "utf8"), /Revisar puestos de la planta/);
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /n: 252, archivo: "252_puestos_secundarios_catalogo\.sql"/);
  assert.match(readFileSync(new URL("../app/api/empleados/import-csv/route.js", import.meta.url), "utf8"), /puesto_\$\{n\}/);
});

test("migración 253: la app puede guardar puesto_id, puesto_2_id y puesto_3_id (la 219 solo dio permiso a las columnas de ese día)", () => {
  const sql = readFileSync(new URL("../supabase/migrations/253_grant_puestos_catalogo.sql", import.meta.url), "utf8");
  assert.match(sql, /grant update \(%s\) on public\.empleados to authenticated/);
  assert.match(sql, /'pin_hash'/, "las mismas excepciones que la 219");
  assert.match(sql, /do \$mig\$/);
});

// tests/polivalencia-grados.test.jsx — 🧩 Polivalencia con grados de 0 a 3
// (parte 3 de puestos de trabajo, 21/12; migración 251; /api/polivalencia).
import "./helpers/domSetup.js";
import { test, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { matrizGrados, semillaGrados, gradosEnPlanta, siguienteGrado, puestosBajoMeta, areasDeMatriz } from "../app/lib/polivalencia.js";

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/polivalencia/route.js");
const { default: MatrizGrados } = await import("../app/components/MatrizGrados.jsx");
const { setToken } = await import("../app/lib/supabase.js");
const { ToastProvider } = await import("../app/components/ui/Toast.jsx");
before(() => setToken("fake-token-de-test"));
afterEach(() => cleanup());

const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ANA, LEO, JUAN] = [u(1), u(2), u(3)];
const [CORTE, CANTEO, JEFE, VENDE] = [u(11), u(12), u(13), u(14)];
const CAT = {
  areas: [{ id: "ap", nombre: "Producción", orden: 1 }, { id: "ac", nombre: "Comercial", orden: 2 }],
  niveles: [{ id: "n2", orden: 2, nombre: "Oficial" }, { id: "n4", orden: 4, nombre: "Jefe" }],
  puestos: [
    { id: CORTE, nombre: "Operario de seccionadora", area_id: "ap", nivel_id: "n2", etapa_codigo: "1" },
    { id: CANTEO, nombre: "Canteador/a", area_id: "ap", nivel_id: "n2", etapa_codigo: "2", meta_polivalencia: 3 },
    { id: JEFE, nombre: "Jefe de planta", area_id: "ap", nivel_id: "n4" },
    { id: VENDE, nombre: "Vendedor/a", area_id: "ac", nivel_id: "n2" },
  ],
};
const EMP = [
  { id: ANA, nombre: "Ana", puesto_id: CORTE, puesto_planta: "corte", puesto_planta_2: "canteado" },
  { id: LEO, nombre: "Leo", puesto_id: CANTEO, puesto_planta: "canteado" },
  { id: JUAN, nombre: "Juan", puesto_id: VENDE },
];
const PLANTA = { procesos: [{ id: "corte", codigo: 1 }, { id: "canteado", codigo: 2 }], puestosPlanta: [{ id: "corte" }, { id: "canteado" }, { id: "otra_linea" }] };
const HOY = new Date("2026-12-21T12:00:00Z");

test("matriz por área — grados, principal, aptos contra meta y evaluaciones de más de un año", () => {
  const filas = [
    { empleado_id: ANA, puesto_id: CORTE, grado: 3, evaluado_at: "2026-12-01" },
    { empleado_id: ANA, puesto_id: CANTEO, grado: 1, evaluado_at: "2025-06-01" },
    { empleado_id: LEO, puesto_id: CANTEO, grado: 2, evaluado_at: "2026-12-01" },
    { empleado_id: JUAN, puesto_id: VENDE, grado: 3, evaluado_at: "2026-12-01" },
  ];
  const m = matrizGrados({ empleados: EMP, catalogo: CAT, filas, areaId: "ap", hoy: HOY });
  assert.deepEqual(m.columnas.map((c) => c.nombre), ["Jefe de planta", "Canteador/a", "Operario de seccionadora"], "del nivel más alto al más bajo");
  assert.deepEqual(m.filas.map((f) => f.nombre), ["Ana", "Leo"], "Juan es de Comercial");
  assert.equal(m.filas[0].celdas[CORTE].principal, true);
  assert.equal(m.filas[0].celdas[CANTEO].vencida, true);
  assert.equal(m.vencidas, 1);
  const canteo = m.columnas.find((c) => c.id === CANTEO);
  assert.deepEqual([canteo.aptos, canteo.enFormacion, canteo.meta, canteo.falta], [1, 1, 3, 2]);
  assert.deepEqual(puestosBajoMeta(m).map((c) => [c.nombre, c.aptos, c.meta]), [["Jefe de planta", 0, 2], ["Canteador/a", 1, 3], ["Operario de seccionadora", 1, 2]]);
  assert.deepEqual(areasDeMatriz(CAT).map((a) => a.nombre), ["Producción", "Comercial"]);
  assert.deepEqual([0, 1, 2, 3].map(siguienteGrado), [1, 2, 3, 0]);
});

test("empezar con lo ya cargado y grados en la planta para la ficha", () => {
  const semilla = semillaGrados(EMP, CAT, [{ empleado_id: LEO, puesto_id: CANTEO, grado: 3 }], PLANTA);
  assert.deepEqual(semilla, [
    { empleado_id: ANA, puesto_id: CORTE, grado: 2 },
    { empleado_id: ANA, puesto_id: CANTEO, grado: 2 },
    { empleado_id: JUAN, puesto_id: VENDE, grado: 2 },
  ], "principal y 2° de planta; no pisa lo ya evaluado");
  const g = gradosEnPlanta(ANA, [{ empleado_id: ANA, puesto_id: CANTEO, grado: 3 }, { empleado_id: LEO, puesto_id: CORTE, grado: 2 }], CAT, PLANTA);
  assert.deepEqual([...g], [["canteado", 3]]);
});

async function req(rol, body = null) {
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: u(99), legajo: 1, rol });
  return new Request("http://localhost/api/polivalencia", body ? { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers: { Authorization: `Bearer ${token}` } });
}

test("/api/polivalencia — guarda con quién; 0 borra; ajenos y grado 4 no; operario no; falta migración", async () => {
  const escritos = [];
  const mock = ({ falta = false } = {}) => { global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (x) => x.includes("/rest/v1/empleados?id=eq.22222222"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    { match: (x) => x.includes("/rest/v1/empleados?empresa_id"), respond: () => ({ status: 200, body: [{ id: ANA }] }) },
    { match: (x) => x.includes("/rest/v1/puestos_trabajo?empresa_id"), respond: () => ({ status: 200, body: [{ id: CORTE }] }) },
    { match: (x, o) => x.includes("/rest/v1/puestos_trabajo?id=eq.") && o.method === "PATCH", respond: (x, o) => ({ status: 200, body: [{ id: CORTE, ...JSON.parse(o.body) }] }) },
    { match: (x) => x.includes("/rest/v1/polivalencia"), respond: (x, o) => {
      if (falta) return { status: 404, body: { code: "42P01", message: 'relation "public.polivalencia" does not exist' } };
      escritos.push({ m: o.method || "GET", x, body: o.body ? JSON.parse(o.body) : null });
      return { status: (o.method || "GET") === "GET" ? 200 : 201, body: (o.method || "GET") === "GET" ? [] : "" };
    } },
  ]); };
  mock();
  let res = await api.POST(await req("administrativo", { filas: [{ empleado_id: ANA, puesto_id: CORTE, grado: 3 }] }));
  assert.equal(res.status, 200);
  const post = escritos.find((e) => e.m === "POST");
  assert.match(post.x, /on_conflict=empresa_id,empleado_id,puesto_id/);
  assert.equal(post.body[0].evaluado_por, "Tadeo");
  assert.equal(post.body[0].empresa_id, u(99));
  res = await api.POST(await req("gerencial", { filas: [{ empleado_id: ANA, puesto_id: CORTE, grado: 0 }] }));
  assert.equal(res.status, 200);
  assert.ok(escritos.some((e) => e.m === "DELETE" && e.x.includes(`empleado_id=eq.${ANA}`)));
  res = await api.POST(await req("gerencial", { filas: [{ empleado_id: LEO, puesto_id: CORTE, grado: 2 }] }));
  assert.equal(res.status, 404, "Leo no vino como de la empresa");
  res = await api.POST(await req("gerencial", { filas: [{ empleado_id: ANA, puesto_id: CORTE, grado: 4 }] }));
  assert.equal(res.status, 400);
  res = await api.POST(await req("gerencial", { accion: "meta", puesto_id: CORTE, meta: 3 }));
  assert.equal((await res.json()).meta, 3);
  res = await api.POST(await req("operativo", { filas: [{ empleado_id: ANA, puesto_id: CORTE, grado: 2 }] }));
  assert.equal(res.status, 403);
  mock({ falta: true });
  res = await api.GET(await req("gerencial"));
  assert.match((await res.json()).error, /migración 251/);
});

test("pantalla — tocar sube el grado y lo guarda; empezar con lo ya cargado; está en Gestión de personal", async () => {
  const enviados = [];
  global.fetch = createFetchMock([
    { match: (x, o) => x.includes("/api/polivalencia") && o.method === "POST", respond: (x, o) => { const b = JSON.parse(o.body); enviados.push(b); return { status: 200, body: { ok: true, guardadas: b.filas.length, filas: b.filas } }; } },
  ]);
  let filas = [];
  const { rerender } = render(<ToastProvider><MatrizGrados empleados={EMP} catalogo={CAT} filas={filas} onFilas={(f) => { filas = f; }} {...PLANTA} /></ToastProvider>);
  fireEvent.click(screen.getByText("🧩 Matriz de polivalencia"));
  fireEvent.click(screen.getByText(/Empezar con lo ya cargado \(4\)/));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.equal(enviados[0].filas.length, 4);
  await waitFor(() => assert.equal(filas.length, 4));
  rerender(<ToastProvider><MatrizGrados empleados={EMP} catalogo={CAT} filas={filas} onFilas={(f) => { filas = f; }} {...PLANTA} /></ToastProvider>);
  fireEvent.click(screen.getByLabelText(/^Ana en Operario de seccionadora: 2/));
  await waitFor(() => assert.deepEqual(enviados[1], { filas: [{ empleado_id: ANA, puesto_id: CORTE, grado: 3 }] }));
  assert.ok(screen.getByText(/Canteador\/a \(\d de 3\)/), "aviso de meta");
  const src = readFileSync(new URL("../app/gestion_personal_screen.jsx", import.meta.url), "utf8");
  assert.match(src, /<MatrizGrados empleados=\{empleados\}/);
  assert.match(src, /gradosEnPlanta\(modalEditar\.id/);
  assert.match(readFileSync(new URL("../app/lib/esquemaMigraciones.js", import.meta.url), "utf8"), /n: 251, archivo: "251_polivalencia_grados\.sql"/);
});

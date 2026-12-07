// tests/historial-documento.test.js — 🕓 Historial único por documento (plan
// de canales únicos, K1; 07/12): la columna historial y el registro de
// auditoría se juntan en una sola lista, con el mismo botón en cada documento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.JWT_SECRET ||= "test_secret_de_al_menos_32_caracteres_ok";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";

const { createFetchMock, authPassHandlers } = await import("./helpers/mockFetch.js");
const {
  DOCUMENTOS_HISTORIAL, idValido, entradaDeAudit, auditDeTarea, armarHistorialDocumento,
} = await import("../app/lib/historialDocumento.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/historial/route.js");

const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), "utf8");
const E = "33333333-3333-3333-3333-333333333333";
const EMP = "44444444-4444-4444-4444-444444444444";

test("historial — ids válidos por documento", () => {
  assert.equal(idValido("factura_suelta", "12"), true);
  assert.equal(idValido("factura_suelta", "12;drop"), false);
  assert.equal(idValido("articulo", "1.3.2.21.155.5.3.2912"), true);
  assert.equal(idValido("precio_ot", "M-7408"), true);
  assert.equal(idValido("nada", "1"), false);
  for (const d of Object.values(DOCUMENTOS_HISTORIAL)) assert.ok(d.tabla && d.clave && d.select && d.nombre);
});

test("historial — una fila de auditoría: qué cambió, quién y el motivo", () => {
  const nombres = new Map([["u1", "Tadeo"]]);
  const h = entradaDeAudit({ created_at: "2026-12-07T10:00:00Z", actor_id: "u1", accion: "articulo.corregir", datos_antes: { nombre: "A", unidad: "UN" }, datos_despues: { nombre: "B", unidad: "UN", motivo: "mal escrito" } }, nombres);
  assert.deepEqual(h, { at: "2026-12-07T10:00:00Z", por: "Tadeo", accion: "corregida", cambios: [{ campo: "nombre", antes: "A", despues: "B" }], nota: "mal escrito" });
  // El cambio de OT guarda { metodo, campos }
  const p = entradaDeAudit({ created_at: "x", datos_antes: { precio: 100 }, datos_despues: { metodo: "PATCH", campos: { precio: 120 } } });
  assert.deepEqual(p.cambios, [{ campo: "precio", antes: 100, despues: 120 }]);
  assert.equal(entradaDeAudit({ accion: "factura_suelta.anulada" }).accion, "anulada");
});

test("historial — la tarea se reconoce dentro del audit de la persona", () => {
  const filas = [{ datos_despues: { tarea_id: 5 } }, { datos_despues: { tarea_id: 6 } }];
  assert.equal(auditDeTarea(filas, 5).length, 1);
});

test("historial — carga, correcciones de la columna y del audit, y anulación, en orden", () => {
  const fila = {
    id: 1, created_at: "2026-12-01T10:00:00Z", cargada_por_nombre: "Ana", anulada_at: "2026-12-05T10:00:00Z", anulada_por_nombre: "Tadeo",
    historial: [{ at: "2026-12-02T10:00:00Z", por: "Ana", accion: "corregida", cambios: [{ campo: "total", antes: 1, despues: 2 }] }],
  };
  const audit = [
    { created_at: "2026-12-03T10:00:00Z", accion: "factura_suelta.corregida", datos_antes: { numero: "1" }, datos_despues: { numero: "2" } },
    { created_at: "2026-12-05T10:00:01Z", accion: "factura_suelta.anulada" },
  ];
  const h = armarHistorialDocumento({ doc: "factura_suelta", fila, audit });
  assert.deepEqual(h.map((x) => [x.accion, x.por]), [["cargada", "Ana"], ["corregida", "Ana"], ["corregida", null], ["anulada", "Tadeo"]]);
});

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (rol, qs) => api.GET(new Request(`http://localhost/api/historial?${qs}`, { headers: { Authorization: `Bearer ${await token(rol)}` } }));

test("GET /api/historial — solo gestión, con documento válido", async () => {
  global.fetch = createFetchMock([...authPassHandlers()]);
  assert.equal((await pedir("empleado", "doc=articulo&id=1")).status, 403);
  assert.equal((await pedir("gerencial", "doc=otra&id=1")).status, 400);
});

test("GET /api/historial — junta la fila y el audit, con el nombre de quien cambió", async () => {
  const urls = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: (u) => { urls.push(u); return { status: 200, body: [{ sku: "A1", created_at: "2026-12-01T10:00:00Z" }] }; } },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: (u) => { urls.push(u); return { status: 200, body: [{ created_at: "2026-12-02T10:00:00Z", actor_id: EMP, accion: "articulo.corregir", datos_antes: { nombre: "A" }, datos_despues: { nombre: "B" } }] }; } },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Tadeo Giri", apodo: "Tadeo" }] }) },
  ]);
  const r = await pedir("gerencial", "doc=articulo&id=A1");
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.deepEqual(d.historial.map((h) => [h.accion, h.por]), [["cargada", null], ["corregida", "Tadeo"]]);
  assert.ok(urls.some((u) => u.includes(`audit_log?empresa_id=eq.${E}&entidad=eq.articulos_stock&entidad_id=eq.A1`)));
});

test("historial — el mismo 🕓 Historial en factura suelta, artículo, precio de la OT y tarea", () => {
  assert.match(leer("app/components/FacturasSueltas.jsx"), /<BotonHistorial doc="factura_suelta"/);
  assert.match(leer("app/components/FichaArticulo.jsx"), /<BotonHistorial doc="articulo"/);
  assert.match(leer("app/components/CorregirPrecioOt.jsx"), /<BotonHistorial doc="precio_ot"/);
  assert.match(leer("app/components/CorregirTarea.jsx"), /<BotonHistorial doc="tarea"/);
});

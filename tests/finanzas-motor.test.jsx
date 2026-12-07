// tests/finanzas-motor.test.jsx — H1 (plan de canales únicos, 07/12;
// migración 230): el motor único de Finanzas revisa la forma, no graba dos
// veces la misma carga (número de operación), frena repetidos y guarda.
import "./helpers/domSetup.js";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { problemaDeForma, opIdsDe, faltaOpId, esOpRepetida } from "../app/lib/finanzasMotor.js";
import { MIGRACIONES } from "../app/lib/esquemaMigraciones.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/operaciones/route.js");
const apiTesoreria = await import("../app/api/finanzas/tesoreria/route.js");
const apiClientes = await import("../app/api/finanzas/clientes/route.js");
const { registrarOperaciones } = await import("../app/lib/finanzasMotor.js");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PROV = "02.01.02.001.001";
const DEU = "01.01.02.001.001";
const TERC = "05.01.07";
const CAJA = "01.01.01.001.001.01";
const BANCO = "01.01.01.003.002";
const CUENTAS = [
  { codigo: DEU, nombre: "Deudores Por Ventas", activa: true },
  { codigo: PROV, nombre: "Proveedores", activa: true }, { codigo: TERC, nombre: "Trabajos de terceros", activa: true },
  { codigo: CAJA, nombre: "Caja Principal", activa: true }, { codigo: BANCO, nombre: "Banco Credicoop", activa: true },
];
const TESORERIA = [
  { cuenta: CAJA, nombre: "Caja Principal", tipo: "caja", moneda: "ARS", activa: true },
  { cuenta: BANCO, nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true },
];
const TIPOS = [
  { codigo: "TRABAJOS DE TERCEROS", grupo: "SERVICIOS", cuenta_debe: TERC, cuenta_haber: PROV, activo: true },
  { codigo: "PAGO EFECTIVO", grupo: "PAGOS", cuenta_debe: PROV, cuenta_haber: CAJA, activo: true },
];
const OP_ID = "0b5c1f7e-4d1a-4c2b-9a77-1f2e3d4c5b6a";
const PAGO = { fecha: "2026-12-05", tipo: "PAGO EFECTIVO", proveedor_id: "", entidad: "Carpintería Sur", neto: "5000", iva: "", otros_impuestos: "", moneda: "ARS", cuenta_debe: PROV, cuenta_haber: CAJA, descripcion: "Pago" };

/** Base de mentira que guarda las operaciones y respeta el índice único de la 230. */
function mockBase({ sinColumna = false, carrera = false, previas = [] } = {}) {
  const filas = [...previas];
  const posts = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?"), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Tadeo" }] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: TESORERIA }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: TIPOS }) },
    { match: (u) => u.includes("/rest/v1/fin_centros_costo"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: [{ id: 2, nombre: "BCG", alias: [], activo: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_personas"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (!o?.method || o.method === "GET") {
          const d = decodeURIComponent(u);
          if (d.includes("op_id=")) {
            if (sinColumna) return { status: 400, body: { code: "42703", message: "column fin_operaciones.op_id does not exist" } };
            const ids = [...d.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
            return { status: 200, body: filas.filter((f) => ids.includes(f.op_id)) };
          }
          // Repetidos: las vivas de la misma caja
          return { status: 200, body: filas.filter((f) => !f.anulada_at) };
        }
        const body = JSON.parse(o.body);
        const lista = Array.isArray(body) ? body : [body];
        posts.push(lista);
        if (sinColumna && lista.some((f) => "op_id" in f)) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'op_id' column of 'fin_operaciones' in the schema cache" } };
        if (carrera) { filas.push(...lista.map((f, i) => ({ id: 100 + i, ...f }))); return { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint \"fin_operaciones_op_id\" (op_id)" } }; }
        if (lista.some((f) => f.op_id && filas.some((x) => x.op_id === f.op_id))) return { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint \"fin_operaciones_op_id\" (op_id)" } };
        const nuevas = lista.map((f) => ({ id: filas.length + 1, ...f }));
        filas.push(...nuevas);
        return { status: 201, body: nuevas };
      },
    },
  ]);
  return { filas, posts };
}

const token = async () => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" })).token;
const pedir = async (body) => api.POST(new Request("http://localhost/api/finanzas/operaciones", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
}));

test("problemaDeForma — fecha, debe y haber distintos, importe válido", () => {
  const bien = { fecha: "2026-12-05", cuenta_debe: PROV, cuenta_haber: CAJA, total: 100 };
  assert.equal(problemaDeForma(bien), null);
  assert.equal(problemaDeForma({ ...bien, total: 0 }), null, "un renglón en cero (quitado al corregir) pasa");
  assert.match(problemaDeForma({ ...bien, fecha: "05/12/2026" }), /fecha/);
  assert.match(problemaDeForma({ ...bien, cuenta_debe: "" }), /debe/);
  assert.match(problemaDeForma({ ...bien, cuenta_haber: " " }), /haber/);
  assert.match(problemaDeForma({ ...bien, cuenta_haber: PROV }), /misma cuenta/);
  assert.match(problemaDeForma({ ...bien, total: -5 }), /importe/);
  assert.match(problemaDeForma({ ...bien, total: "abc" }), /importe/);
  assert.match(problemaDeForma(null), /Falta/);
});

test("opIdsDe — uno igual, varios numerados, sin número ninguno", () => {
  assert.deepEqual(opIdsDe("abc", 1), ["abc"]);
  assert.deepEqual(opIdsDe("abc", 3), ["abc-1", "abc-2", "abc-3"]);
  assert.deepEqual(opIdsDe("", 2), []);
  assert.deepEqual(opIdsDe(null, 2), []);
});

test("faltaOpId y esOpRepetida reconocen los errores de la base", () => {
  assert.ok(faltaOpId(new Error("POST fin_operaciones: {\"code\":\"PGRST204\",\"message\":\"Could not find the 'op_id' column\"}")));
  assert.ok(!faltaOpId(new Error("otra cosa")));
  assert.ok(esOpRepetida(new Error("duplicate key value violates unique constraint \"fin_operaciones_op_id\" (op_id)")));
  assert.ok(!esOpRepetida(new Error("duplicate key value violates unique constraint \"otra\"")));
});

test("crear — la misma carga dos veces (doble toque) se graba una vez", async () => {
  const { filas } = mockBase();
  const r1 = await pedir({ accion: "crear", operacion: PAGO, op_id: OP_ID });
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.equal(d1.ya, undefined);
  assert.equal(d1.operacion.op_id, OP_ID);
  assert.equal(d1.operacion.cargada_por_nombre, "Tadeo");
  assert.equal(d1.operacion.empresa_id, E);
  const r2 = await pedir({ accion: "crear", operacion: PAGO, op_id: OP_ID });
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.equal(d2.ya, true);
  assert.equal(d2.operacion.id, d1.operacion.id);
  assert.equal(filas.length, 1);
});

test("crear — otra carga igual sin número frena por repetida y con confirmar se graba", async () => {
  const previa = { id: 9, fecha: "2026-12-05", tipo: "PAGO EFECTIVO", total: 5000, total_ars: 5000, cuenta_debe: PROV, cuenta_haber: CAJA, origen: "manual", anulada_at: null };
  const { filas } = mockBase({ previas: [previa] });
  const r = await pedir({ accion: "crear", operacion: PAGO });
  assert.equal(r.status, 409);
  assert.equal(filas.length, 1);
  const ok = await pedir({ accion: "crear", operacion: PAGO, confirmar_repetido: true });
  assert.equal(ok.status, 200);
  assert.equal(filas.length, 2);
});

test("sin la migración 230 se graba igual, sin el número", async () => {
  const { filas, posts } = mockBase({ sinColumna: true });
  const r = await pedir({ accion: "crear", operacion: PAGO, op_id: OP_ID });
  assert.equal(r.status, 200);
  assert.equal(filas.length, 1);
  assert.equal("op_id" in filas[0], false);
  assert.equal(posts.length, 2, "primero con op_id, después sin");
});

test("carrera — otro pedido igual ganó: se devuelve lo suyo como ya grabado", async () => {
  mockBase({ carrera: true });
  const sesion = { empresa_id: E, empleado_id: EMP };
  const op = { fecha: "2026-12-05", tipo: "PAGO EFECTIVO", total: 10, cuenta_debe: PROV, cuenta_haber: CAJA };
  const r = await registrarOperaciones(sesion, [op], { opId: OP_ID, avisar: false });
  assert.equal(r.ya, true);
  assert.equal(r.filas[0].op_id, OP_ID);
});

test("registrarOperaciones — un renglón mal armado no graba ninguno", async () => {
  const { filas } = mockBase();
  const sesion = { empresa_id: E, empleado_id: EMP };
  const bien = { fecha: "2026-12-05", total: 10, cuenta_debe: PROV, cuenta_haber: CAJA };
  const r = await registrarOperaciones(sesion, [bien, { ...bien, cuenta_haber: "" }], { avisar: false });
  assert.equal(r.respuesta.status, 400);
  assert.match(r.error, /haber/);
  assert.equal(filas.length, 0);
});

test("H2f registrarOperaciones omitirMalas — importaciones: el renglón mal formado se saltea, el resto entra", async () => {
  const { filas } = mockBase();
  const sesion = { empresa_id: E, empleado_id: EMP };
  const bien = { fecha: "2026-12-05", total: 10, cuenta_debe: PROV, cuenta_haber: CAJA };
  const r = await registrarOperaciones(sesion, [bien, { ...bien, cuenta_haber: PROV }, { ...bien, total: 20 }], { avisar: false, omitirMalas: true, quien: "Gypi (histórico del libro)" });
  assert.equal(r.respuesta, undefined);
  assert.equal(filas.length, 2);
  assert.equal(r.omitidas.length, 1);
  assert.match(r.omitidas[0].problema, /misma cuenta/);
  assert.ok(filas.every((f) => f.cargada_por_nombre === "Gypi (histórico del libro)" && f.empresa_id === E));
});

test("migración 230 — columna e índice único, y el chequeo de la base la conoce", () => {
  const sql = readFileSync(new URL("../supabase/migrations/230_op_id_finanzas.sql", import.meta.url), "utf8");
  assert.match(sql, /add column if not exists op_id text/);
  assert.match(sql, /create unique index if not exists fin_operaciones_op_id/);
  assert.match(sql, /do \$mig\$/);
  const m = MIGRACIONES.find((x) => x.n === 230);
  assert.deepEqual(m.tablas, { fin_operaciones: ["op_id"] });
});

// ─── H2a: pases entre cajas, dólares y plazos fijos por el motor ───

const pedirTesoreria = async (body) => apiTesoreria.POST(new Request("http://localhost/api/finanzas/tesoreria", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
}));

test("H2a transferir — el mismo pase dos veces (doble toque) se graba una vez", async () => {
  const { filas } = mockBase();
  const pase = { accion: "transferir", desde: BANCO, hacia: CAJA, importe: 5000, fecha: "2026-12-05", op_id: OP_ID };
  const r1 = await pedirTesoreria(pase);
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.deepEqual([d1.operacion.cuenta_debe, d1.operacion.cuenta_haber, d1.operacion.op_id, d1.operacion.cargada_por_nombre], [CAJA, BANCO, OP_ID, "Tadeo"]);
  const d2 = await (await pedirTesoreria(pase)).json();
  assert.equal(d2.ya, true);
  assert.equal(d2.operacion.id, d1.operacion.id);
  assert.equal(filas.length, 1);
});

test("H2a transferir — un pase igual en la misma caja frena por repetido; con confirmar pasa", async () => {
  const previa = { id: 9, fecha: "2026-12-05", tipo: "TRANSFERENCIA ENTRE CAJAS", total: 5000, total_ars: 5000, cuenta_debe: CAJA, cuenta_haber: BANCO, origen: "manual", anulada_at: null };
  const { filas } = mockBase({ previas: [previa] });
  const pase = { accion: "transferir", desde: BANCO, hacia: CAJA, importe: 5000, fecha: "2026-12-05" };
  assert.equal((await pedirTesoreria(pase)).status, 409);
  assert.equal((await pedirTesoreria({ ...pase, confirmar_repetido: true })).status, 200);
  assert.equal(filas.length, 2);
});

test("H2a plazos fijos — los renglones del banco entran por el motor y uno mal armado avisa", async () => {
  const { insertarOpsPlazos } = await import("../app/lib/finanzasPlazosFijosServidor.js");
  const { filas } = mockBase();
  const sesion = { empresa_id: E, empleado_id: EMP };
  await insertarOpsPlazos(sesion, [{ fecha: "2026-12-05", total: 120, cuenta_debe: BANCO, cuenta_haber: "04.03.01", origen: "plazo_fijo" }]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].cargada_por_nombre, "Gypi (plazo fijo)");
  await assert.rejects(() => insertarOpsPlazos(sesion, [{ fecha: "", total: 1, cuenta_debe: BANCO, cuenta_haber: "04.03.01" }]), /Plazo fijo: Falta la fecha/);
  assert.equal(filas.length, 1);
});

// ─── H2b: cobros por el motor ───

test("H2b cobrar — el mismo cobro dos veces (doble toque) se graba una vez", async () => {
  const { filas, posts } = mockBase();
  const cobro = { accion: "cobrar", cliente_id: 2, fecha: "2026-12-05", formas: [{ forma: "efectivo", importe: 1000, cuenta: CAJA }], op_id: OP_ID };
  const pedirClientes = async (body) => apiClientes.POST(new Request("http://localhost/api/finanzas/clientes", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body),
  }));
  const r1 = await pedirClientes(cobro);
  assert.equal(r1.status, 200);
  const d1 = await r1.json();
  assert.equal(filas.length, 1);
  assert.deepEqual([filas[0].cuenta_debe, filas[0].cuenta_haber, filas[0].cliente_id, filas[0].op_id, filas[0].cargada_por_nombre], [CAJA, DEU, 2, OP_ID, "Tadeo"]);
  const r2 = await pedirClientes(cobro);
  const d2 = await r2.json();
  assert.equal(d2.ya, true);
  assert.equal(d2.grupo, d1.grupo);
  assert.equal(filas.length, 1);
  assert.equal(posts.length, 1);
});

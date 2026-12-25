// tests/ot-corregida.test.js — Correcciones de OT en Gypi que la planilla no
// pisa (Tadeo, 06/12; migración 228, app/lib/otCorregida.js)
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});

const { anotarCorrecciones, volverAPlanilla, resolverCorrecciones, camposCorregidos, validarCambios, mismoValor } = await import("../app/lib/otCorregida.js");

const AHORA = "2026-12-06T20:00:00Z";
const E = "11111111-1111-1111-1111-111111111111";
const ID = "33333333-3333-3333-3333-333333333333";

test("anotarCorrecciones — anota lo que decía la planilla; volver al valor de la planilla borra la corrección", () => {
  const p = { cliente: "Acme", obra: "Planta", cantidad: 2, correcciones_app: null };
  const c1 = anotarCorrecciones(p, { cliente: "ACME SA", obra: "Planta" }, { ahora: AHORA, por: "e1" });
  assert.deepEqual(c1, { cliente: { valor: "ACME SA", planilla: "Acme", at: AHORA, por: "e1" } }, "solo lo que cambió");
  // Segunda corrección del mismo dato: la planilla sigue siendo la original
  const p2 = { ...p, cliente: "ACME SA", correcciones_app: c1 };
  const c2 = anotarCorrecciones(p2, { cliente: "Acme S.A." }, { ahora: AHORA });
  assert.equal(c2.cliente.planilla, "Acme");
  assert.equal(c2.cliente.valor, "Acme S.A.");
  // Volver a escribir lo de la planilla a mano: ya no hay corrección
  assert.equal(anotarCorrecciones(p2, { cliente: "Acme" }), null);
  // Número y texto, vacío y null, cuentan como lo mismo
  assert.equal(anotarCorrecciones(p, { cantidad: "2" }), null);
  assert.ok(mismoValor("", null));
});

test("volverAPlanilla — pone lo que dice la planilla y borra solo ese dato", () => {
  const p = { correcciones_app: { cliente: { valor: "X", planilla: "Acme" }, obra: { valor: "Y", planilla: "Planta" } } };
  const v = volverAPlanilla(p, "cliente");
  assert.deepEqual(v.cambios, { cliente: "Acme" });
  assert.deepEqual(Object.keys(v.correcciones_app), ["obra"]);
  assert.equal(volverAPlanilla({ correcciones_app: { obra: { valor: "Y", planilla: "P" } } }, "obra").correcciones_app, null);
  assert.equal(volverAPlanilla(p, "cantidad"), null, "no estaba corregido");
  assert.deepEqual(camposCorregidos(p), ["cliente", "obra"]);
});

test("resolverCorrecciones — queda lo de Gypi; si la planilla cambió después, gana la planilla; si ya llegó, se borra", () => {
  const corr = {
    cliente: { valor: "ACME SA", planilla: "Acme" },       // planilla igual → Gypi
    obra: { valor: "Nave 2", planilla: "Planta" },         // planilla cambió → planilla
    cantidad: { valor: 3, planilla: 2 },                   // planilla ya dice 3 → llegó
    total_modulos: { valor: 12, planilla: null },          // la planilla no tiene la columna → no se toca
    terminado_planilla: { valor: false, planilla: true },  // reactivada en Gypi
  };
  const r = resolverCorrecciones(corr, { cliente: "Acme", obra: "Depósito", cantidad: 3, terminado_planilla: true });
  assert.deepEqual(r.valores, { cliente: "ACME SA", terminado_planilla: false });
  assert.deepEqual(r.ganoPlanilla, ["obra"]);
  assert.deepEqual(Object.keys(r.correcciones).sort(), ["cliente", "terminado_planilla", "total_modulos"]);
  assert.equal(resolverCorrecciones({ cliente: { valor: "A", planilla: "B" } }, { cliente: "A" }).correcciones, null);
});

test("validarCambios — datos válidos; cerrar la OT solo con su botón", () => {
  assert.deepEqual(validarCambios({ cliente: "  Acme ", fecha_entrega: "2026-12-20", cantidad: "2.5", total_modulos: "4", estado: "activo" }).cambios,
    { cliente: "Acme", fecha_entrega: "2026-12-20", cantidad: 2.5, total_modulos: 4, estado: "activo" });
  assert.ok(validarCambios({ estado: "cerrado" }).error);
  assert.ok(validarCambios({ fecha_entrega: "20/12" }).error);
  assert.ok(validarCambios({ empresa_id: "x" }).error);
  assert.ok(validarCambios({ total_modulos: "1.5" }).error);
});

// ─── Sincronización ───
async function sincronizar(csv, corregidas, { conMigracion = true } = {}) {
  const CSV_URL = "https://files.example.com/ot.csv";
  const lotes = [];
  const patches = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/config_sistema") && u.includes("proyectos_csv_url") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: [{ valor: { url: CSV_URL, ultima_sync: "2026-12-05T12:00:00Z" } }] }) },
    { match: (u) => u === CSV_URL, respond: () => ({ status: 200, body: csv }) },
    { match: (u, o) => u.includes("correcciones_app=not.is.null") && (!o?.method || o.method === "GET"), respond: () => (conMigracion ? { status: 200, body: corregidas } : { status: 400, body: { message: "column proyectos.correcciones_app does not exist" } }) },
    { match: (u, o) => u.includes("/rest/v1/proyectos?on_conflict=") && o?.method === "POST", respond: (u, o) => { lotes.push(JSON.parse(o.body)); return { status: 200, body: null }; } },
    { match: (u, o) => u.includes("/rest/v1/proyectos?empresa_id=") && o?.method === "PATCH", respond: (u) => { patches.push(decodeURIComponent(u)); return { status: 200, body: null }; } },
    { match: (u, o) => u.includes("/rest/v1/config_sistema") && o?.method === "PATCH", respond: () => ({ status: 200, body: null }) },
  ]);
  const { syncEmpresa } = await import("../app/lib/syncOt.js");
  const res = await syncEmpresa(E);
  return { res, por: Object.fromEntries(lotes.flat().map((r) => [r.ot, r])), patches, lotes };
}

test("sync — la corrección de Gypi se respeta mientras la planilla no cambie ese dato", async () => {
  const { res, por, patches } = await sincronizar("OT,CLIENTE,OBRA,TERMINADO\nM-1,Acme,Nave,SI\nM-2,Beta,Taller,NO\nM-3,Gama,Local,NO", [
    { ot: "M-1", correcciones_app: { cliente: { valor: "ACME SA", planilla: "Acme" }, terminado_planilla: { valor: false, planilla: true } } },
    { ot: "M-2", correcciones_app: { obra: { valor: "Taller 2", planilla: "Galpón" } } },
    { ot: "M-3", correcciones_app: { terminado_planilla: { valor: true, planilla: false } } },
  ]);
  assert.equal(por["M-1"].cliente, "ACME SA", "corregido en Gypi, la planilla no cambió");
  assert.equal(por["M-1"].terminado_planilla, false, "reactivada en Gypi: no se vuelve a cerrar");
  assert.ok(por["M-1"].correcciones_app.cliente);
  assert.equal(por["M-2"].obra, "Taller", "la planilla cambió la obra después: gana la planilla");
  assert.equal(por["M-2"].correcciones_app, null);
  assert.equal(res.ganoPlanilla, 1);
  assert.equal(por["M-3"].terminado_planilla, true, "cerrada en Gypi aunque la planilla diga NO");
  // Reabrir: solo las que quedaron "no terminada" (M-1 y M-2), no la M-3 cerrada en Gypi
  const reabrir = patches.find((u) => u.includes("estado=eq.cerrado&terminado_planilla=is.false"));
  assert.ok(reabrir.includes('"M-1"') && reabrir.includes('"M-2"') && !reabrir.includes('"M-3"'));
});

test("sync — sin la migración 228 manda la planilla y no manda la columna nueva", async () => {
  const { por, lotes } = await sincronizar("OT,CLIENTE\nM-1,Acme", [], { conMigracion: false });
  assert.equal(por["M-1"].cliente, "Acme");
  assert.equal("correcciones_app" in por["M-1"], false);
  assert.equal(lotes.length, 1, "sin reintentos");
});

// ─── /api/proyectos/corregir ───
async function pedir(body, { previa, rol = "gerencial", clientes = [] } = {}) {
  const enviados = [];
  const urls = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/proyectos?") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: previa ? [previa] : [] }) },
    { match: (u, o) => u.includes("/rest/v1/proyectos?") && o?.method === "PATCH", respond: (u, o) => { const b = JSON.parse(o.body); enviados.push(b); return { status: 200, body: [{ ...previa, ...b }] }; } },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 201, body: null }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes?"), respond: (u) => { urls.push(u); return { status: 200, body: clientes }; } },
  ]);
  const { signAccessToken } = await import("../app/lib/jwt.ts");
  const { POST } = await import("../app/api/proyectos/corregir/route.js");
  const { token } = await signAccessToken({ empleadoId: "22222222-2222-2222-2222-222222222222", empresaId: E, legajo: 7, rol });
  const res = await POST(new Request("http://localhost/api/proyectos/corregir", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
  return { res, json: await res.json(), enviados, urls };
}

test("/api/proyectos/corregir — guarda el cambio y anota la corrección", async () => {
  const previa = { id: ID, ot: "M-1", cliente: "Acme", terminado_planilla: null, correcciones_app: null };
  const { res, json, enviados } = await pedir({ id: ID, cambios: { cliente: "ACME SA" } }, { previa });
  assert.equal(res.status, 200);
  assert.equal(enviados[0].cliente, "ACME SA");
  assert.equal(enviados[0].correcciones_app.cliente.planilla, "Acme");
  assert.equal(json.aviso, undefined);
});

test("/api/proyectos/corregir — Reactivar una OT terminada en la planilla anota 'Terminada: No'", async () => {
  const previa = { id: ID, ot: "M-1", estado: "cerrado", terminado_planilla: true, correcciones_app: null };
  const { enviados } = await pedir({ id: ID, cambios: { estado: "activo" } }, { previa });
  assert.equal(enviados[0].estado, "activo");
  assert.equal(enviados[0].terminado_planilla, false);
  assert.deepEqual(enviados[0].correcciones_app.terminado_planilla.planilla, true);
});

test("/api/proyectos/corregir — volver a la planilla", async () => {
  const previa = { id: ID, ot: "M-1", cliente: "ACME SA", correcciones_app: { cliente: { valor: "ACME SA", planilla: "Acme" } } };
  const { enviados } = await pedir({ id: ID, volver: "cliente" }, { previa });
  assert.deepEqual(enviados[0], { cliente: "Acme", correcciones_app: null });
});

test("/api/proyectos/corregir — sin la migración guarda igual y avisa; operario no puede", async () => {
  const previa = { id: ID, ot: "M-1", cliente: "Acme" };
  const { json, enviados } = await pedir({ id: ID, cambios: { cliente: "B" } }, { previa });
  assert.equal(json.aviso, "falta_migracion");
  assert.equal("correcciones_app" in enviados[0], false);
  const op = await pedir({ id: ID, cambios: { cliente: "B" } }, { previa, rol: "operario" });
  assert.equal(op.res.status, 403);
  const cerrar = await pedir({ id: ID, cambios: { estado: "cerrado" } }, { previa });
  assert.equal(cerrar.res.status, 400);
});

test("/api/proyectos/corregir — unir a un cliente de la agenda una OT que no tiene (D2)", async () => {
  const clientes = [{ id: 7, nombre: "NERI DAVID" }];
  const conNombre = await pedir({ id: ID, cliente_id: 7 }, { previa: { id: ID, ot: "H-805", cliente: "DAVID NERI", cliente_id: null, correcciones_app: null }, clientes });
  assert.equal(conNombre.res.status, 200);
  assert.deepEqual(conNombre.enviados[0], { cliente_id: 7, correcciones_app: null }, "el nombre de la planilla no se toca");
  assert.ok(conNombre.urls[0].includes(`empresa_id=eq.${E}`) && conNombre.urls[0].includes("id=eq.7"));
  const sinNombre = await pedir({ id: ID, cliente_id: 7 }, { previa: { id: ID, ot: "M-1", cliente: null, cliente_id: null, correcciones_app: null }, clientes });
  assert.equal(sinNombre.enviados[0].cliente, "NERI DAVID");
  assert.equal(sinNombre.enviados[0].correcciones_app.cliente.valor, "NERI DAVID", "la sincronización no lo borra");
  const previa = { id: ID, ot: "M-1", cliente: "X", cliente_id: 3, correcciones_app: null };
  assert.equal((await pedir({ id: ID, cliente_id: 7 }, { previa, clientes })).res.status, 409, "no cambia el cliente de una OT que ya tiene");
  const libre = { ...previa, cliente_id: null };
  assert.equal((await pedir({ id: ID, cliente_id: 99 }, { previa: libre })).res.status, 404);
  assert.equal((await pedir({ id: ID, cliente_id: "7;x" }, { previa: libre, clientes })).res.status, 400);
  assert.equal((await pedir({ id: ID, cliente_id: 7 }, { previa: libre, clientes, rol: "operario" })).res.status, 403);
});

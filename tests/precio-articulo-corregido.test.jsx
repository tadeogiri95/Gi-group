// tests/precio-articulo-corregido.test.jsx — El precio de la OT y los datos
// de los artículos corregidos en Gypi no los pisa la planilla (Tadeo, 06/12;
// migración 229)
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

async function token(rol = "gerencial") {
  const { signAccessToken } = await import("../app/lib/jwt.ts");
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
}

// ─── Precio de la OT ───
async function pedirPrecio(metodo, body, { fila, url = "", rol } = {}) {
  const guardados = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/precios_ot") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: fila ? [fila] : [] }) },
    { match: (u, o) => u.includes("/rest/v1/precios_ot") && o?.method === "POST", respond: (u, o) => { guardados.push(JSON.parse(o.body)); return { status: 201, body: null }; } },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 201, body: null }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const ruta = await import("../app/api/proyectos/precio/route.js");
  const req = new Request(`http://localhost/api/proyectos/precio${url}`, { method: metodo, headers: { Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const res = await ruta[metodo](req);
  return { res, json: await res.json(), guardados };
}

test("/api/proyectos/precio — corregir anota lo que decía la planilla; volver lo borra", async () => {
  const fila = { empresa_id: E, ot: "M-1", precio: 1000, correccion_app: null };
  const { json, guardados } = await pedirPrecio("POST", { ot: "M-1", precio: "1500,5" }, { fila });
  assert.equal(json.corregido, true);
  assert.equal(guardados[0].precio, 1500.5);
  assert.equal(guardados[0].correccion_app.planilla, 1000);
  const corregida = { ...fila, precio: 1500.5, correccion_app: { valor: 1500.5, planilla: 1000 } };
  const g = await pedirPrecio("GET", null, { fila: corregida, url: "?ot=M-1" });
  assert.deepEqual(g.json, { precio: 1500.5, planilla: 1000, corregido: true, conMigracion: true });
  const v = await pedirPrecio("POST", { ot: "M-1", volver: true }, { fila: corregida });
  assert.equal(v.guardados[0].precio, 1000);
  assert.equal(v.guardados[0].correccion_app, null);
  const op = await pedirPrecio("POST", { ot: "M-1", precio: 1 }, { fila, rol: "operativo" });
  assert.equal(op.res.status, 403);
});

test("sync — el precio corregido queda mientras la planilla no cambie el suyo", async () => {
  const CSV_URL = "https://files.example.com/ot.csv";
  const precios = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("/rest/v1/config_sistema") && u.includes("proyectos_csv_url") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: [{ valor: { url: CSV_URL } }] }) },
    { match: (u) => u === CSV_URL, respond: () => ({ status: 200, body: "OT,CLIENTE,PRECIO\nM-1,A,1000\nM-2,B,3000\nM-3,C,500" }) },
    { match: (u, o) => u.includes("/rest/v1/precios_ot") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: [
      { ot: "M-1", correccion_app: { valor: 1500, planilla: 1000 } },
      { ot: "M-2", correccion_app: { valor: 2500, planilla: 2000 } },
    ] }) },
    { match: (u, o) => u.includes("/rest/v1/precios_ot") && o?.method === "POST", respond: (u, o) => { precios.push(...JSON.parse(o.body)); return { status: 201, body: null }; } },
    { match: (u, o) => u.includes("/rest/v1/proyectos") && o?.method === "POST", respond: () => ({ status: 201, body: null }) },
    { match: (u, o) => u.includes("/rest/v1/") && o?.method === "PATCH", respond: () => ({ status: 200, body: null }) },
  ]);
  const { syncEmpresa } = await import("../app/lib/syncOt.js");
  await syncEmpresa(E);
  const por = Object.fromEntries(precios.map((p) => [p.ot, p]));
  assert.equal(por["M-1"].precio, 1500, "corregido en Gypi, la planilla sigue en 1000");
  assert.ok(por["M-1"].correccion_app);
  assert.equal(por["M-2"].precio, 3000, "la planilla cambió su precio: gana la planilla");
  assert.equal(por["M-2"].correccion_app, null);
  assert.equal(por["M-3"].correccion_app, null);
});

// ─── Artículos ───
async function pedirArticulo(body, { previa, rol } = {}) {
  const enviados = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u, o) => u.includes("/rest/v1/articulos_stock") && (!o?.method || o.method === "GET"), respond: () => ({ status: 200, body: previa ? [previa] : [] }) },
    { match: (u, o) => u.includes("/rest/v1/articulos_stock") && o?.method === "PATCH", respond: (u, o) => { const b = JSON.parse(o.body); enviados.push(b); return { status: 200, body: [{ ...previa, ...b }] }; } },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: () => ({ status: 201, body: null }) },
  ]);
  const { POST } = await import("../app/api/stock/articulos/corregir/route.js");
  const res = await POST(new Request("http://localhost/api/stock/articulos/corregir", { method: "POST", headers: { Authorization: `Bearer ${await token(rol)}` }, body: JSON.stringify(body) }));
  return { res, json: await res.json(), enviados };
}

test("/api/stock/articulos/corregir — corrige y recuerda; volver a la planilla; sin nombre no", async () => {
  const previa = { sku: "PL-1", nombre: "Placa blanca", unidad: "MT2", origen: "planilla", correcciones_app: null };
  const { res, enviados } = await pedirArticulo({ sku: "PL-1", cambios: { unidad: "UN" } }, { previa });
  assert.equal(res.status, 200);
  assert.equal(enviados[0].unidad, "UN");
  assert.equal(enviados[0].correcciones_app.unidad.planilla, "MT2");
  const corregido = { ...previa, unidad: "UN", correcciones_app: { unidad: { valor: "UN", planilla: "MT2" } } };
  const v = await pedirArticulo({ sku: "PL-1", volver: "unidad" }, { previa: corregido });
  assert.deepEqual(v.enviados[0], { unidad: "MT2", correcciones_app: null });
  const sinNombre = await pedirArticulo({ sku: "PL-1", cambios: { nombre: " " } }, { previa });
  assert.equal(sinNombre.res.status, 400);
  const otro = await pedirArticulo({ sku: "PL-1", cambios: { stock: "5" } }, { previa });
  assert.equal(otro.res.status, 400, "el stock no se corrige acá");
  const sinMig = await pedirArticulo({ sku: "PL-1", cambios: { unidad: "UN" } }, { previa: { sku: "PL-1", nombre: "x", unidad: "MT2", origen: "planilla" } });
  assert.equal(sinMig.json.aviso, "falta_migracion");
});

test("syncStock — el dato corregido del artículo queda mientras la planilla no lo cambie", async () => {
  const { resolverCorrecciones } = await import("../app/lib/otCorregida.js");
  const r = resolverCorrecciones({ unidad: { valor: "UN", planilla: "MT2" }, nombre: { valor: "Placa A", planilla: "Placa" } }, { unidad: "MT2", nombre: "Placa 18mm" });
  assert.deepEqual(r.valores, { unidad: "UN" });
  assert.deepEqual(r.ganoPlanilla, ["nombre"]);
});

// ─── Pantallas ───
const { default: CorregirPrecioOt } = await import("../app/components/CorregirPrecioOt.jsx");
const { default: CorregirArticulo } = await import("../app/components/CorregirArticulo.jsx");

test("CorregirPrecioOt — muestra lo de la planilla y guarda el precio", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    if ((opts.method || "GET") === "POST") { pedidos.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ precio: 2000, corregido: true }), { status: 200 }); }
    return new Response(JSON.stringify({ precio: 1500, planilla: 1000, corregido: true }), { status: 200 });
  };
  let hecho = null;
  render(<CorregirPrecioOt ot="M-1" onCerrar={() => {}} onHecho={(d) => { hecho = d; }} />);
  assert.ok(await screen.findByText(/La planilla dice:/));
  fireEvent.change(screen.getByLabelText("Precio (sin IVA)"), { target: { value: "2.000,00" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar precio" }));
  await waitFor(() => assert.ok(hecho));
  assert.deepEqual(pedidos[0], { ot: "M-1", precio: 2000 });
});

test("CorregirArticulo — manda solo lo que cambió; Volver a la planilla", async () => {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => { pedidos.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ articulo: {} }), { status: 200 }); };
  let guardados = 0;
  render(<CorregirArticulo articulo={{ sku: "PL-1", nombre: "Placa", unidad: "UN", correcciones_app: { unidad: { valor: "UN", planilla: "MT2" } } }} onCancelar={() => {}} onGuardado={() => { guardados++; }} />);
  assert.ok(screen.getByText("La planilla dice: MT2"));
  fireEvent.change(screen.getByLabelText("Familia"), { target: { value: "Placas" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await waitFor(() => assert.equal(guardados, 1));
  assert.deepEqual(pedidos[0], { sku: "PL-1", cambios: { familia: "Placas" } });
  fireEvent.click(screen.getByRole("button", { name: "Volver a la planilla" }));
  await waitFor(() => assert.equal(guardados, 2));
  assert.deepEqual(pedidos[1], { sku: "PL-1", volver: "unidad" });
});

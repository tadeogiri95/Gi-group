// tests/presupuestos.test.jsx — 🧮 Presupuestero, parte 1 (Tadeo, 10/12;
// migración 233): código correlativo, materiales por familia, totales y
// quién entra (la oficina y el área Diseño).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  codigoPresupuesto, leerCodigo, siguienteNumero, esDeDiseno, puedePresupuestar, porFamilia, totalRenglon,
  totalesItem, totalesPresupuesto, renglonDeArticulo, renglonAMano, precioCambiado, faltantes, leerNumero,
  buscarPresupuestos, SIN_FAMILIA,
} from "../app/lib/presupuestos.js";
import { MODULOS, INCLUIDOS_CON } from "../app/lib/modulos.js";
import { BOTONES_GESTION, seccionesMas } from "../app/lib/menuGestion.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/presupuestos/route.js");
const { default: PresupuestosScreen } = await import("../app/components/PresupuestosScreen.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

// ─── Reglas ───

test("código correlativo — P-2026-226, versión con -1, y el número que sigue en el año", () => {
  assert.equal(codigoPresupuesto({ anio: 2026, numero: 226 }), "P-2026-226");
  assert.equal(codigoPresupuesto({ anio: 2026, numero: 225, version: 1 }), "P-2026-225-1");
  assert.deepEqual(leerCodigo("P-2026-225-1"), { anio: 2026, numero: 225, version: 1 });
  assert.equal(leerCodigo("2026-225"), null);
  const existentes = [{ anio: 2026, numero: 225 }, { anio: 2026, numero: 227 }, { anio: 2025, numero: 900 }];
  assert.equal(siguienteNumero(existentes, 2026), 228);
  assert.equal(siguienteNumero(existentes, 2027), 1, "año nuevo: arranca de nuevo");
  assert.equal(siguienteNumero([], 2026, 226), 226, "sin ninguno: el inicial");
});

test("quién presupuesta — la oficina y el área Diseño (con o sin tilde)", () => {
  assert.equal(esDeDiseno("diseño"), true);
  assert.equal(esDeDiseno("Diseno"), true);
  assert.equal(esDeDiseno("produccion"), false);
  assert.equal(puedePresupuestar({ rol: "operativo", area: "diseño" }), true);
  assert.equal(puedePresupuestar({ rol: "operativo", area: "produccion" }), false);
  assert.equal(puedePresupuestar({ rol: "administrativo", area: "administracion" }), true);
  assert.equal(puedePresupuestar({ rol: "gerencial" }), true);
});

test("cómputo — cantidad × precio, agrupado por familia en el orden de la hoja Computo", () => {
  const placa = renglonDeArticulo({ sku: "1.1", nombre: "MELAMINA 18MM BLANCO", familia: "PLACAS", unidad: "UN" }, { precio: 86699.56, fecha: "2026-11-20" });
  assert.equal(placa.precio, 86699.56);
  assert.equal(placa.precio_sugerido, 86699.56);
  assert.equal(placa.fecha_precio, "2026-11-20");
  const items = [{
    id: "a", nombre: "Cocina", descripcion: "", cantidad: 1,
    materiales: [
      { ...placa, cantidad: 2.25 },
      { id: "2", sku: "2.1", nombre: "CANTO 22/045", familia: "CANTOS", cantidad: 10, precio: 263.19 },
      { id: "3", sku: "1.2", nombre: "FIBROPLUS 3MM", familia: "PLACAS", cantidad: 1, precio: 29304.66 },
      { ...renglonAMano("Caño rectangular 30x20"), cantidad: 1, precio: 10632.86 },
    ],
  }];
  assert.equal(totalRenglon(items[0].materiales[0]), 195074.01);
  const grupos = porFamilia(items[0].materiales);
  assert.deepEqual(grupos.map((g) => [g.familia, g.renglones.length, g.total]), [["PLACAS", 2, 224378.67], ["CANTOS", 1, 2631.9], [SIN_FAMILIA, 1, 10632.86]]);
  assert.equal(totalesItem(items[0]).total, 237643.43);
  items.push({ id: "b", nombre: "Placard", descripcion: "", cantidad: 2, materiales: [{ id: "4", nombre: "Bisagra", familia: "HERRAJES", cantidad: 4, precio: 1000 }] });
  const t = totalesPresupuesto({ items });
  assert.deepEqual(t.items.map((i) => i.total), [237643.43, 8000]);
  assert.equal(t.total, 245643.43);
});

test("precio cambiado, faltantes y números con coma", () => {
  assert.equal(precioCambiado({ precio: 100, precio_sugerido: 100 }), false);
  assert.equal(precioCambiado({ precio: 120, precio_sugerido: 100 }), true);
  assert.equal(precioCambiado({ precio: 120, precio_sugerido: null }), false, "escrito a mano");
  assert.equal(leerNumero("1,25"), 1.25);
  assert.equal(leerNumero("113.049,76"), 113049.76);
  assert.equal(leerNumero("26000"), 26000);
  assert.equal(leerNumero(""), null);
  const f = faltantes({ cliente: "", items: [{ nombre: "Cocina", materiales: [{ cantidad: null, precio: 1 }, { cantidad: 1, precio: null }] }] });
  assert.deepEqual(f, ["Falta el cliente.", "Cocina: 1 artículo sin cantidad.", "Cocina: 1 artículo sin precio."]);
  assert.equal(buscarPresupuestos([{ codigo: "P-2026-225", cliente: "Aguilar Cecilia" }, { codigo: "P-2026-202", cliente: "Gastaudo" }], "agui").length, 1);
});

test("módulo — viene con las OT, se apaga aparte y tiene su botón y su renglón en Más", () => {
  assert.equal(MODULOS.presupuestos.disponible, true);
  assert.ok(INCLUIDOS_CON.proyectos.includes("presupuestos"));
  assert.deepEqual(BOTONES_GESTION.presupuestos.opciones.map((o) => o.id), ["presupuestar"]);
  const empresa = { modulos: ["proyectos", "presupuestos"], modulos_apagados: [] };
  assert.ok(seccionesMas({ empresa, usuario: { rol: "administrativo" } }).some((s) => s.id === "presupuestos"));
  const apagado = { modulos: ["proyectos"], modulos_apagados: ["presupuestos"] };
  assert.ok(!seccionesMas({ empresa: apagado, usuario: { rol: "gerencial" } }).some((s) => s.id === "presupuestos"));
});

// ─── Ruta ───

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
}
const pedido = async (metodo, rol, { query = "", body } = {}) => api[metodo](new Request(`http://localhost/api/presupuestos${query}`, {
  method: metodo, headers: { Authorization: `Bearer ${await token(rol)}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
}));

function mockApi({ area = "diseño", presupuestos = [] } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq.") && !u.includes("email_verificado"), respond: () => ({ status: 200, body: [{ plan_activo: "planta_40", plan_vence: "2099-01-01", addons: [] }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Arquitecta Uno", rol: "operativo", area }] }) },
    { match: (u) => u.includes("/rest/v1/articulos_stock"), respond: () => ({ status: 200, body: [{ sku: "1.1", nombre: "MELAMINA", familia: "PLACAS", unidad: "UN", activo: true, ultimo_precio: 50 }, { sku: "9.9", nombre: "SIN PRECIO", familia: "OTROS", activo: true }] }) },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: () => ({ status: 200, body: [{ sku: "1.1", fecha: "2026-11-20", precio: 86699.56, moneda: "ARS", precio_ars: 86699.56, origen: "mrp" }] }) },
    {
      match: (u) => u.includes("/rest/v1/presupuestos"),
      respond: (u, o) => {
        const url = decodeURIComponent(u);
        if (o?.method === "POST") { const b = JSON.parse(o.body); escritos.push({ metodo: "POST", url, body: b }); return { status: 201, body: [{ id: 7, ...b }] }; }
        if (o?.method === "PATCH") { const b = JSON.parse(o.body); escritos.push({ metodo: "PATCH", url, body: b }); return { status: 200, body: [{ id: 7, codigo: "P-2026-226", ...b }] }; }
        escritos.push({ metodo: "GET", url });
        if (url.includes("numero=eq.")) return { status: 200, body: presupuestos.filter((p) => url.includes(`numero=eq.${p.numero}&`)) };
        return { status: 200, body: presupuestos };
      },
    },
    { match: (u) => /\/rest\/v1\/[a-z_]+\?/.test(u), respond: () => ({ status: 200, body: [] }) },
  ]);
  return escritos;
}

test("/api/presupuestos — entra el área Diseño aunque sea operario; producción no", async () => {
  mockApi({ area: "produccion" });
  assert.equal((await pedido("GET", "operativo")).status, 403);
  const escritos = mockApi({ area: "diseño", presupuestos: [{ id: 1, anio: 2026, numero: 225, codigo: "P-2026-225" }] });
  const res = await pedido("GET", "operativo");
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.presupuestos.length, 1);
  assert.equal(d.siguiente.numero, 226);
  assert.ok(escritos.every((e) => e.url.includes(`empresa_id=eq.${E}`)), "siempre filtra por la empresa");
});

test("/api/presupuestos — artículos con el último precio (la compra más nueva o el de la planilla)", async () => {
  mockApi();
  const d = await (await pedido("GET", "administrativo", { query: "?articulos=1" })).json();
  const de = (sku) => d.articulos.find((a) => a.sku === sku);
  assert.deepEqual(de("1.1").ultimo, { precio: 86699.56, fecha: "2026-11-20" });
  assert.equal(de("9.9").ultimo, null);
  assert.equal(de("1.1").familia, "PLACAS");
});

test("/api/presupuestos — crear con código del año; número usado = 409", async () => {
  let escritos = mockApi({ presupuestos: [{ id: 1, anio: 2026, numero: 225 }] });
  const ok = await pedido("POST", "gerencial", { body: { numero: 226, cliente: "Aguilar Cecilia", fecha: "2026-12-10" } });
  assert.equal(ok.status, 200);
  const post = escritos.find((e) => e.metodo === "POST");
  assert.equal(post.body.codigo, "P-2026-226");
  assert.equal(post.body.empresa_id, E);
  assert.equal(post.body.creado_nombre, "Arquitecta Uno");
  escritos = mockApi({ presupuestos: [{ id: 1, anio: 2026, numero: 225 }] });
  const repetido = await pedido("POST", "gerencial", { body: { numero: 225, cliente: "", fecha: "2026-12-10" } });
  assert.equal(repetido.status, 409);
  assert.match((await repetido.json()).error, /P-2026-225 ya está usado/);
});

test("/api/presupuestos — guardar recalcula el total en el servidor y valida los renglones", async () => {
  const escritos = mockApi();
  const items = [{ id: "a", nombre: "Cocina", descripcion: "Muebles", cantidad: 1, materiales: [{ id: "r", sku: "1.1", nombre: "MELAMINA", familia: "PLACAS", unidad: "UN", cantidad: 2, precio: 1000, precio_sugerido: 900, fecha_precio: "2026-11-20" }] }];
  const res = await pedido("PATCH", "administrativo", { body: { id: 7, cliente: "Gastaudo", fecha: "2026-12-10", items } });
  assert.equal(res.status, 200);
  const patch = escritos.find((e) => e.metodo === "PATCH");
  assert.equal(patch.body.total, 2000);
  assert.ok(patch.url.includes(`empresa_id=eq.${E}`));
  const malo = await pedido("PATCH", "administrativo", { body: { id: 7, cliente: "", fecha: "2026-12-10", items: [{ ...items[0], materiales: [{ ...items[0].materiales[0], precio: -5 }] }] } });
  assert.equal(malo.status, 400);
});

// ─── Pantalla ───

test("Presupuestar — lista, nuevo con el número que sigue y el código armado", async () => {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/api/presupuestos"), respond: () => ({ status: 200, body: { ok: true, presupuestos: [{ id: 1, codigo: "P-2026-225", cliente: "Aguilar Cecilia", fecha: "2026-11-27", estado: "borrador", total: 3530659.95 }], siguiente: { anio: 2026, numero: 226 } } }) },
  ]);
  render(<PresupuestosScreen />);
  await screen.findByText(/P-2026-225 · Aguilar Cecilia/);
  assert.ok(screen.getByText("$ 3.530.659,95"));
  fireEvent.click(screen.getByRole("button", { name: /Nuevo presupuesto/ }));
  await waitFor(() => assert.ok(screen.getByText(/P-\d{4}-226/)));
});

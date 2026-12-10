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
  totalesItem, totalesPresupuesto, totalMateriales, ajustesDe, aplicarGeneral, renglonDeArticulo, renglonAMano, precioCambiado, faltantes, leerNumero,
  buscarPresupuestos, siguienteVersion, cuentaPorEstado, filtrarPorEstado, numeracionResumen, combinacionesOpciones, CONDICIONES_DEFECTO, SIN_FAMILIA,
} from "../app/lib/presupuestos.js";
import { datosResumen, htmlResumen, nombreResumen } from "../app/lib/presupuestoResumen.js";
import { datosComputo, xlsxComputo, htmlComputo, nombreArchivo } from "../app/lib/presupuestoExportar.js";
import { unzipSync, strFromU8 } from "fflate";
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
  assert.equal(totalMateriales(items[0]), 237643.43);
});

test("cuentas del ítem — materiales + mano de obra con rentabilidad, otros y tercerizados con la suya, descuento e IVA", () => {
  const aj = ajustesDe({ valor_hora: 26000 });
  assert.deepEqual(aj, { valor_hora: 26000, rentabilidad: 80, descuento: 0, iva: 21, rentabilidad_otros: 35, condiciones: CONDICIONES_DEFECTO, contacto: "" });
  const item = {
    id: "a", cantidad: 1, horas_produccion: 10, horas_instalacion: 4, descuento: 10,
    materiales: [{ cantidad: 1, precio: 237643.43 }],
    otros: [{ nombre: "Granito Gris Perla", cantidad: 1, precio: 1209510 }],
    tercerizados: [{ nombre: "Lustrado", cantidad: 1, precio: 100000, rentabilidad: 50 }],
  };
  const t = totalesItem(item, aj);
  assert.deepEqual([t.mo_produccion, t.mo_instalacion, t.mano_obra], [260000, 104000, 364000], "un solo valor hora para las dos");
  assert.equal(t.ganancia, 481314.74, "80 % sobre materiales + mano de obra");
  assert.equal(t.otros.venta, 1632838.5, "otros con el 35 % general");
  assert.equal(t.tercerizados.venta, 150000, "tercerizado con su propio 50 %");
  assert.equal(t.subtotal, 2865796.67);
  assert.deepEqual([t.descuento_pct, t.descuento_propio, t.descuento], [10, true, 286579.67], "el descuento va después de la rentabilidad");
  assert.deepEqual([t.neto, t.iva, t.total], [2579217, 541635.57, 3120852.57], "y el IVA al final");
  const p = totalesPresupuesto({ items: [item, { id: "b", cantidad: 2, rentabilidad: 50, materiales: [{ cantidad: 4, precio: 1000 }] }], ajustes: { valor_hora: 26000 } });
  assert.deepEqual(p.items.map((i) => i.total), [3120852.57, 14520], "ítem × 2 con su rentabilidad propia");
  assert.deepEqual([p.neto, p.iva, p.total], [2591217, 544155.57, 3135372.57]);
  assert.equal(totalesPresupuesto({ items: [item], ajustes: {} }, 30000).ajustes.valor_hora, 30000, "sin valor propio: el de la empresa");
  assert.deepEqual(aplicarGeneral([{ id: "x", rentabilidad: 50, descuento: 5 }], "rentabilidad"), [{ id: "x", rentabilidad: null, descuento: 5 }]);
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

test("versiones y estados — la versión que sigue, cuántos hay en cada estado y el filtro", () => {
  assert.equal(siguienteVersion([{ version: 0 }]), 1, "la primera copia es la -1");
  assert.equal(siguienteVersion([{ version: 0 }, { version: 2 }, { version: 1 }]), 3);
  const lista = [{ estado: "borrador" }, { estado: "enviado" }, { estado: "enviado" }, { estado: "aprobado" }, { estado: null }];
  assert.deepEqual(cuentaPorEstado(lista), { todos: 5, borrador: 2, enviado: 2, aprobado: 1, rechazado: 0 });
  assert.equal(filtrarPorEstado(lista, "enviado").length, 2);
  assert.equal(filtrarPorEstado(lista, "borrador").length, 2, "sin estado cuenta como borrador");
  assert.equal(filtrarPorEstado(lista, "todos").length, 5);
});

const PPTO = {
  codigo: "P-2026-225-1", cliente: "Aguilar Cecilia", fecha: "2026-12-10", estado: "enviado",
  ajustes: { valor_hora: 26000 },
  items: [{
    id: "a", nombre: "Cocina", descripcion: "Muebles bajo mesada", cantidad: 1, horas_produccion: 10, horas_instalacion: 4, descuento: 10,
    materiales: [{ id: "r1", sku: "1.1", nombre: "MELAMINA <BLANCA>", familia: "PLACAS", unidad: "UN", cantidad: 1, precio: 237643.43 }],
    otros: [{ id: "o1", nombre: "Granito Gris Perla", cantidad: 1, precio: 1209510 }],
    tercerizados: [{ id: "t1", nombre: "Lustrado", cantidad: 1, precio: 100000, rentabilidad: 50 }],
  }],
};

test("cómputo en Excel y PDF — mismas cuentas que la pantalla, por familia, con otros y tercerizados", () => {
  const d = datosComputo(PPTO);
  assert.equal(d.totales.total, 3120852.57, "las mismas cuentas que totalesItem");
  assert.equal(d.items[0].otros[0].venta, 1632838.5);
  assert.equal(d.items[0].tercerizados[0].rentabilidad, 50);
  assert.equal(nombreArchivo(d), "P-2026-225-1 - Aguilar Cecilia - Computo");
  assert.equal(nombreArchivo({ codigo: "P-2026-1", cliente: "A/B: C" }), "P-2026-1 - A B C - Computo", "sin caracteres raros en el nombre del archivo");
  const zip = unzipSync(xlsxComputo(d, { empresa: "GI" }));
  const hoja1 = strFromU8(zip["xl/worksheets/sheet1.xml"]);
  const hoja2 = strFromU8(zip["xl/worksheets/sheet2.xml"]);
  assert.match(strFromU8(zip["xl/workbook.xml"]), /name="Computo".*name="Resumen"/);
  for (const t of ["Cómputo P-2026-225-1", "MELAMINA &lt;BLANCA&gt;", "PLACAS", "Granito Gris Perla", "TERCERIZADOS", "Total Cocina"]) assert.ok(hoja1.includes(t), t);
  assert.ok(hoja1.includes("<v>260000</v>") && hoja1.includes("<v>3120852.57</v>"), "mano de obra y total como números");
  assert.ok(hoja2.includes("<v>3120852.57</v>"), "el resumen con el total");
  const html = htmlComputo(d, { empresa: "GI" });
  assert.ok(html.includes("MELAMINA &lt;BLANCA&gt;"), "escapa el HTML");
  for (const t of ["Cómputo P-2026-225-1", "Aguilar Cecilia", "Enviado", "Servicios tercerizados", "Descuento 10 %", "$ 3.120.852,57"]) assert.ok(html.includes(t), t);
});

// Como el RESUMEN de P-2026-225: cocina, especiero y la mesada en dos opciones
const CECILIA = {
  codigo: "P-2026-225-1", cliente: "Aguilar Cecilia", fecha: "2026-11-27",
  ajustes: { valor_hora: 26000, contacto: "Tel: 351-153471822\nMail: gi@ejemplo.com" },
  items: [
    { id: "c", nombre: "COCINA", descripcion: "Muebles de cocina según diseño.", cantidad: 1, materiales: [{ cantidad: 1, precio: 1000 }] },
    { id: "e", nombre: "ACCESORIO COCINA - Especiero", descripcion: "", cantidad: 2, materiales: [{ cantidad: 1, precio: 100 }] },
    { id: "m1", nombre: "MESADA COCINA Op 01", opcion: "Mesada", descripcion: "Granito Gris Perla", cantidad: 1, materiales: [{ cantidad: 1, precio: 500 }] },
    { id: "m2", nombre: "MESADA COCINA Op 02", opcion: " mesada ", descripcion: "Granito Negro Boreal", cantidad: 1, materiales: [{ cantidad: 1, precio: 600 }] },
  ],
};

test("opciones — numeración 3.1 / 3.2, el total cuenta la primera y hay un total por opción", () => {
  assert.deepEqual([...numeracionResumen(CECILIA.items).values()], ["1", "2", "3.1", "3.2"]);
  assert.equal(combinacionesOpciones(CECILIA.items).length, 2);
  const t = totalesPresupuesto(CECILIA);
  // (1000 + 200 + 500) × 1,8 × 1,21
  assert.equal(t.total, 3702.6, "con la Op 1");
  assert.deepEqual(t.opciones.map((o) => [o.nombres.at(-1), o.total]), [["MESADA COCINA Op 01", 3702.6], ["MESADA COCINA Op 02", 3920.4]]);
  const dos = [...CECILIA.items, { id: "x1", nombre: "Frente A", opcion: "Frentes", cantidad: 1, materiales: [] }, { id: "x2", nombre: "Frente B", opcion: "Frentes", cantidad: 1, materiales: [] }];
  assert.equal(combinacionesOpciones(dos).length, 4, "dos grupos de dos: cuatro combinaciones");
  assert.deepEqual(totalesPresupuesto({ items: [CECILIA.items[0]] }).opciones, [], "sin opciones, un solo total");
});

test("resumen para el cliente — precios finales con IVA, sin costos, un total por opción, contacto, CUIT y condiciones", () => {
  const d = datosResumen(CECILIA);
  assert.equal(nombreResumen(d), "P-2026-225-1-Aguilar Cecilia");
  assert.deepEqual(d.items.map((it) => [it.numero, it.unitario, it.cantidad, it.total]), [["1", 2178, 1, 2178], ["2", 217.8, 2, 435.6], ["3.1", 1089, 1, 1089], ["3.2", 1306.8, 1, 1306.8]]);
  assert.deepEqual(d.totales, [{ texto: "con MESADA COCINA Op 01", total: 3702.6 }, { texto: "con MESADA COCINA Op 02", total: 3920.4 }]);
  assert.deepEqual(d.condiciones, ["Forma de pago a convenir", "Este presupuesto tiene una validez de 5 días", "Mano de obra de instalación incluida en cada ítem"]);
  const html = htmlResumen(d, { nombre: "GI Amoblamientos", cuit: "30714467073", logo_url: "javascript:alert(1)" });
  for (const t of ["GI Amoblamientos", "P-2026-225-1", "Aguilar Cecilia", "27/11/2026", "3.2", "Granito Negro Boreal", "con MESADA COCINA Op 02", "$ 3.920,40", "Tel: 351-153471822", "CUIT: 30-71446707-3", "validez de 5 días", "IVA incluido"]) assert.ok(html.includes(t), t);
  assert.ok(!html.includes("javascript:"), "solo logos por https");
  assert.ok(!/Rentabilidad|Costo|valor hora/i.test(html), "el cliente no ve costos ni rentabilidad");
  const simple = datosResumen({ ...CECILIA, items: CECILIA.items.slice(0, 1) });
  assert.deepEqual(simple.totales, [{ texto: "", total: 2178 }]);
});

async function token(rol) {
  return (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol })).token;
}
const pedido = async (metodo, rol, { query = "", body } = {}) => api[metodo](new Request(`http://localhost/api/presupuestos${query}`, {
  method: metodo, headers: { Authorization: `Bearer ${await token(rol)}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
}));

function mockApi({ area = "diseño", presupuestos = [], falta234 = false } = {}) {
  const escritos = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq.") && u.includes("logo_url"), respond: () => ({ status: 200, body: [{ nombre: "GI Amoblamientos", cuit: "30714467073" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa?id=eq.") && !u.includes("email_verificado"), respond: () => ({ status: 200, body: [{ plan_activo: "planta_40", plan_vence: "2099-01-01", addons: [] }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados?id=eq."), respond: () => ({ status: 200, body: [{ id: EMP, nombre: "Arquitecta Uno", rol: "operativo", area }] }) },
    { match: (u) => u.includes("/rest/v1/costos_empresa"), respond: () => ({ status: 200, body: [{ costo_hora: 26000 }] }) },
    {
      match: (u) => u.includes("/rest/v1/precios_articulos"),
      respond: (u, o) => { escritos.push({ metodo: "POST", url: decodeURIComponent(u), body: JSON.parse(o.body), headers: o.headers }); return falta234 ? { status: 400, body: { code: "23514", message: "violates check constraint \"precios_articulos_origen_check\"" } } : { status: 201 }; },
    },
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
  assert.equal(d.costo_hora, 26000, "el valor hora de Más → Producción → Costo");
});

test("/api/presupuestos — confirmar precio: queda en el historial del artículo con origen presupuesto", async () => {
  let escritos = mockApi({ presupuestos: [{ id: 7, codigo: "P-2026-226" }] });
  const res = await pedido("POST", "operativo", { body: { accion: "confirmar_precio", presupuesto_id: 7, sku: "1.1", precio: 120000 } });
  assert.equal(res.status, 200);
  const fila = escritos.find((e) => e.url.includes("precios_articulos"));
  assert.ok(fila.url.includes("on_conflict=empresa_id,origen,referencia"));
  assert.match(fila.headers.Prefer, /merge-duplicates/);
  assert.deepEqual([fila.body.empresa_id, fila.body.sku, fila.body.precio_ars, fila.body.origen, fila.body.comprobante, fila.body.referencia], [E, "1.1", 120000, "presupuesto", "P-2026-226", "P-2026-226|1.1"]);
  escritos = mockApi({ presupuestos: [{ id: 7, codigo: "P-2026-226" }], falta234: true });
  const sin = await pedido("POST", "operativo", { body: { accion: "confirmar_precio", presupuesto_id: 7, sku: "1.1", precio: 120000 } });
  assert.equal(sin.status, 503);
  assert.match((await sin.json()).error, /migración 234/);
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
  assert.equal(patch.body.total, 4356, "2.000 de materiales + 80 % + 21 % de IVA");
  assert.deepEqual(patch.body.ajustes, { valor_hora: 26000, rentabilidad: 80, descuento: 0, iva: 21, rentabilidad_otros: 35, condiciones: CONDICIONES_DEFECTO, contacto: "" }, "el valor hora de la empresa");
  assert.ok(patch.url.includes(`empresa_id=eq.${E}`));
  const malo = await pedido("PATCH", "administrativo", { body: { id: 7, cliente: "", fecha: "2026-12-10", items: [{ ...items[0], materiales: [{ ...items[0].materiales[0], precio: -5 }] }] } });
  assert.equal(malo.status, 400);
});

test("/api/presupuestos — nueva versión: copia todo con la versión que sigue, en borrador", async () => {
  const items = [{ id: "a", nombre: "Cocina", descripcion: "", cantidad: 1, materiales: [] }];
  const presupuestos = [
    { id: 7, anio: 2026, numero: 225, version: 0, codigo: "P-2026-225", cliente: "Aguilar", estado: "enviado", items, ajustes: { valor_hora: 20000 }, total: 10 },
    { id: 8, anio: 2026, numero: 225, version: 1, codigo: "P-2026-225-1" },
  ];
  const escritos = mockApi({ presupuestos });
  const res = await pedido("POST", "operativo", { body: { accion: "nueva_version", id: 7 } });
  assert.equal(res.status, 200);
  const post = escritos.find((e) => e.metodo === "POST");
  assert.deepEqual([post.body.codigo, post.body.version, post.body.numero, post.body.estado, post.body.cliente], ["P-2026-225-2", 2, 225, "borrador", "Aguilar"]);
  assert.deepEqual(post.body.items, items);
  assert.equal(post.body.ajustes.valor_hora, 20000, "conserva el valor hora del presupuesto");
  assert.ok(escritos.filter((e) => e.metodo === "GET").every((e) => e.url.includes(`empresa_id=eq.${E}`)));
});

test("/api/presupuestos — abrir trae los datos de la empresa; uno nuevo hereda contacto y condiciones del último", async () => {
  let escritos = mockApi({ presupuestos: [{ id: 7, codigo: "P-2026-226", anio: 2026, numero: 226, ajustes: { contacto: "Tel: 351", condiciones: "Pago contado" } }] });
  const d = await (await pedido("GET", "operativo", { query: "?id=7" })).json();
  assert.deepEqual(d.empresa, { nombre: "GI Amoblamientos", cuit: "30714467073" });
  escritos = mockApi({ presupuestos: [{ id: 7, codigo: "P-2026-226", anio: 2026, numero: 226, ajustes: { contacto: "Tel: 351", condiciones: "Pago contado" } }] });
  assert.equal((await pedido("POST", "gerencial", { body: { numero: 227, cliente: "Gastaudo", fecha: "2026-12-10" } })).status, 200);
  const post = escritos.find((e) => e.metodo === "POST");
  assert.deepEqual([post.body.ajustes.contacto, post.body.ajustes.condiciones, post.body.ajustes.valor_hora], ["Tel: 351", "Pago contado", 26000]);
});

test("/api/presupuestos — guardar el estado (Enviado, Aprobado…); uno inventado no", async () => {
  const escritos = mockApi();
  const base = { id: 7, cliente: "Gastaudo", fecha: "2026-12-10", items: [] };
  assert.equal((await pedido("PATCH", "gerencial", { body: { ...base, estado: "aprobado" } })).status, 200);
  assert.equal(escritos.find((e) => e.metodo === "PATCH").body.estado, "aprobado");
  assert.equal((await pedido("PATCH", "gerencial", { body: { ...base, estado: "perdido" } })).status, 400);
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

test("Presupuestar — filtro por estado con cuántos hay en cada uno", async () => {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/api/presupuestos"), respond: () => ({ status: 200, body: { ok: true, presupuestos: [
      { id: 2, codigo: "P-2026-225-1", version: 1, cliente: "Aguilar Cecilia", fecha: "2026-12-10", estado: "enviado", total: 10 },
      { id: 1, codigo: "P-2026-225", version: 0, cliente: "Aguilar Cecilia", fecha: "2026-11-27", estado: "borrador", total: 5 },
    ], siguiente: { anio: 2026, numero: 226 } } }) },
  ]);
  render(<PresupuestosScreen />);
  await screen.findByText(/P-2026-225-1 · Aguilar Cecilia/);
  assert.ok(screen.getByText(/versión 1/));
  fireEvent.click(screen.getByRole("button", { name: "Enviado (1)" }));
  await waitFor(() => assert.equal(screen.queryByText(/P-2026-225 · Aguilar/), null));
  assert.ok(screen.getByText(/P-2026-225-1 · Aguilar/));
  fireEvent.click(screen.getByRole("button", { name: "Rechazado (0)" }));
  await screen.findByText("No hay presupuestos en ese estado.");
});

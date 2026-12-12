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
  buscarPresupuestos, siguienteVersion, cuentaPorEstado, filtrarPorEstado, numeracionResumen, combinacionesOpciones, CONDICIONES_DEFECTO, SIN_FAMILIA, buscarClientes, datosCliente, fotosDeItem, MAX_FOTOS_ITEM, siguienteCorrelativo, codigoSugerido, validarCodigoNuevo, puedeEliminarPresupuesto,
} from "../app/lib/presupuestos.js";
import { datosResumen, htmlResumen, nombreResumen } from "../app/lib/presupuestoResumen.js";
import { datosComputo, xlsxComputo, htmlComputo, nombreArchivo } from "../app/lib/presupuestoExportar.js";
import { unzipSync, strFromU8 } from "fflate";
import { MODULOS, INCLUIDOS_CON } from "../app/lib/modulos.js";
import { BOTONES_GESTION, seccionesMas } from "../app/lib/menuGestion.js";
import { getItems } from "../app/components/nav/BottomNav.jsx";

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

test("módulo — viene con las OT, se apaga aparte y tiene su botón en la barra (un solo lugar, auditoría 12/12)", () => {
  assert.equal(MODULOS.presupuestos.disponible, true);
  assert.ok(INCLUIDOS_CON.proyectos.includes("presupuestos"));
  assert.deepEqual(BOTONES_GESTION.presupuestos.opciones.map((o) => o.id), ["presupuestar", "com-clientes"]);
  const empresa = { modulos: ["proyectos", "presupuestos"], modulos_apagados: [] };
  assert.ok(!seccionesMas({ empresa, usuario: { rol: "administrativo" } }).some((s) => s.id === "presupuestos"), "ya no se repite en Más");
  assert.equal(getItems("administrativo", 0, empresa.modulos)[1].label, "Comercial", "va segundo en la barra");
  assert.ok(!getItems("gerencial", 0, ["proyectos"]).some((i) => i.id === "presupuestos"), "sin el módulo no hay botón");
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

function mockApi({ area = "diseño", presupuestos = [], falta234 = false, agenda = null, falta235 = false } = {}) {
  const escritos = [];
  const deAgenda = (tabla) => ({
    match: (u) => u.includes(`/rest/v1/${tabla}`),
    respond: (u, o) => {
      const url = decodeURIComponent(u);
      if (o?.method === "POST" || o?.method === "PATCH") {
        const b = JSON.parse(o.body);
        escritos.push({ metodo: o.method, url, body: b });
        return { status: 201, body: [{ id: tabla === "fin_clientes" ? 77 : 88, ...b }] };
      }
      if (url.includes("nombre=ilike.") || url.includes("cliente_id=eq.")) return { status: 200, body: [] };
      return { status: 200, body: agenda?.[tabla] || [] };
    },
  });
  global.fetch = createFetchMock([
    ...(agenda ? ["fin_personas", "fin_clientes", "proveedores"].map(deAgenda) : []),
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
        if (o?.method === "DELETE") { escritos.push({ metodo: "DELETE", url }); return { status: 204 }; }
        if (o?.method === "PATCH") {
          const b = JSON.parse(o.body);
          escritos.push({ metodo: "PATCH", url, body: b });
          if (falta235 && "cliente_id" in b) return { status: 400, body: { code: "PGRST204", message: "Could not find the 'cliente_id' column of 'presupuestos' in the schema cache" } };
          return { status: 200, body: [{ id: 7, codigo: "P-2026-226", ...b }] };
        }
        escritos.push({ metodo: "GET", url });
        if (url.includes("numero=eq.")) return { status: 200, body: presupuestos.filter((p) => url.includes(`numero=eq.${p.numero}&`)) };
        if (url.includes("or=(codigo.eq.")) return { status: 200, body: presupuestos.filter((p) => url.includes(`codigo.eq.${p.codigo},`) || url.includes(`anio.eq.${p.anio},numero.eq.${p.numero},version.eq.${p.version ?? 0})`)) };
        return { status: 200, body: presupuestos };
      },
    },
    { match: (u) => u.includes("/rest/v1/audit_log"), respond: (u, o) => { escritos.push({ metodo: "AUDIT", url: u, body: JSON.parse(o.body) }); return { status: 201 }; } },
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

test("/api/presupuestos — crear con el código P-Año-N°-Versión (editable); repetido = 409; mal escrito = 400", async () => {
  let escritos = mockApi({ presupuestos: [{ id: 1, anio: 2026, numero: 225, version: 0, codigo: "P-2026-225" }] });
  const ok = await pedido("POST", "gerencial", { body: { codigo: "p-2027-225-1", cliente: "Aguilar Cecilia", fecha: "2026-12-10" } });
  assert.equal(ok.status, 200);
  const post = escritos.find((e) => e.metodo === "POST");
  assert.deepEqual([post.body.codigo, post.body.anio, post.body.numero, post.body.version], ["P-2027-225-1", 2027, 225, 1], "el año sale del código");
  assert.equal(post.body.empresa_id, E);
  assert.equal(post.body.creado_nombre, "Arquitecta Uno");
  // Compatibilidad: con solo el número arma la versión 1 con el año de la fecha
  escritos = mockApi({ presupuestos: [] });
  await pedido("POST", "gerencial", { body: { numero: 226, cliente: "", fecha: "2026-12-10" } });
  assert.equal(escritos.find((e) => e.metodo === "POST").body.codigo, "P-2026-226-1");
  escritos = mockApi({ presupuestos: [{ id: 1, anio: 2026, numero: 225, version: 1, codigo: "P-2026-225-1" }] });
  const repetido = await pedido("POST", "gerencial", { body: { codigo: "P-2026-225-1", cliente: "", fecha: "2026-12-10" } });
  assert.equal(repetido.status, 409);
  assert.match((await repetido.json()).error, /P-2026-225-1 ya está usado/);
  assert.ok(!escritos.some((e) => e.metodo === "POST"));
  const malo = await pedido("POST", "gerencial", { body: { codigo: "P-2026-225", cliente: "", fecha: "2026-12-10" } });
  assert.equal(malo.status, 400);
  assert.match((await malo.json()).error, /P-Año-Número-Versión/);
});

test("Código del presupuesto: sugerido P-Año-N°-1, correlativo que no vuelve a 1 al cambiar de año", () => {
  const existentes = [{ anio: 2026, numero: 225 }, { anio: 2026, numero: 227 }, { anio: 2025, numero: 900 }];
  assert.equal(siguienteCorrelativo(existentes), 901);
  assert.equal(siguienteCorrelativo([], 226), 226);
  assert.equal(siguienteCorrelativo([]), 1);
  assert.equal(codigoSugerido({ anio: 2027, numero: 225 }), "P-2027-225-1");
  assert.deepEqual(validarCodigoNuevo(" p-2027-225-1 "), { anio: 2027, numero: 225, version: 1, codigo: "P-2027-225-1" });
  for (const malo of ["P-2027-225", "P-2027-225-0", "2027-225-1", "P-27-225-1", "P-2027-0-1", "P-2027-225-1x", ""]) {
    assert.ok(validarCodigoNuevo(malo).error, malo);
  }
  assert.match(validarCodigoNuevo("P-2027-225-1", [{ codigo: "P-2027-225-1" }]).error, /ya está usado/);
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

const AGENDA = {
  fin_clientes: [{ id: 5, nombre: "Gastaudo Fernando", cuit: "20-11111111-2", telefono: "351 444", activo: true, alias: [] }],
  fin_personas: [{ id: 3, nombre: "Bugliotti Juan", telefono: "351 999", direccion: "Calle 1", activo: true, alias: [] }],
  proveedores: [{ id: 2, nombre: "Maderera Norte", cuit: "30-22222222-3", activo: true }],
};

test("agenda — buscar cliente por nombre, CUIT o teléfono y sus datos en un renglón", () => {
  const lista = [{ clave: "c5", nombre: "Gastaudo Fernando", cuit: "20-11111111-2", telefono: "351 444" }, { clave: "a3", nombre: "Bugliotti Juan", telefono: "351 999" }];
  assert.deepEqual(buscarClientes(lista, "fernando gast").map((c) => c.clave), ["c5"]);
  assert.deepEqual(buscarClientes(lista, "999").map((c) => c.clave), ["a3"], "por teléfono");
  assert.deepEqual(buscarClientes(lista, "2011111").map((c) => c.clave), ["c5"], "por CUIT sin guiones");
  assert.deepEqual(buscarClientes(lista, ""), []);
  assert.equal(datosCliente(lista[0]), "CUIT 20-11111111-2 · Tel 351 444");
});

test("/api/presupuestos — clientes de la agenda: clientes y personas sin rol, no proveedores", async () => {
  mockApi({ agenda: AGENDA });
  const d = await (await pedido("GET", "operativo", { query: "?clientes=1" })).json();
  assert.deepEqual(d.clientes.map((c) => [c.nombre, c.cliente_id]), [["Bugliotti Juan", null], ["Gastaudo Fernando", 5]]);
  assert.equal(d.clientes[1].telefono, "351 444");
});

test("/api/presupuestos — cliente nuevo con sus datos; si ya está o se parece, no se repite", async () => {
  let escritos = mockApi({ agenda: AGENDA });
  const nuevo = await (await pedido("POST", "operativo", { body: { accion: "cliente", datos: { nombre: "Aguilar Cecilia", telefono: "351 555", direccion: "Los Álamos 123", cuit: "27301112223" } } })).json();
  assert.equal(nuevo.nuevo, true);
  assert.deepEqual([nuevo.cliente.cliente_id, nuevo.cliente.clave, nuevo.cliente.direccion], [77, "c77", "Los Álamos 123"]);
  const cliente = escritos.find((e) => e.metodo === "POST" && e.url.includes("fin_clientes"));
  assert.deepEqual([cliente.body.nombre, cliente.body.cuit, cliente.body.telefono, cliente.body.empresa_id], ["Aguilar Cecilia", "27-30111222-3", "351 555", E]);
  const persona = escritos.find((e) => e.metodo === "POST" && e.url.includes("fin_personas"));
  assert.deepEqual([persona.body.cliente_id, persona.body.direccion], [77, "Los Álamos 123"], "la dirección queda en la agenda");

  escritos = mockApi({ agenda: AGENDA });
  const mismo = await (await pedido("POST", "operativo", { body: { accion: "cliente", datos: { nombre: "FERNANDO GASTAUDO" } } })).json();
  assert.deepEqual([mismo.ya_estaba, mismo.cliente.cliente_id], [true, 5], "mismo nombre escrito al revés: es el mismo");
  assert.ok(!escritos.some((e) => e.metodo === "POST" && e.url.includes("fin_clientes")), "no crea otro cliente");

  mockApi({ agenda: AGENDA });
  const parecido = await (await pedido("POST", "operativo", { body: { accion: "cliente", datos: { nombre: "Bugliotti" } } })).json();
  assert.equal(parecido.preguntar, true);
  assert.equal(parecido.parecidos[0].nombre, "Bugliotti Juan");

  escritos = mockApi({ agenda: AGENDA });
  const deAgenda = await (await pedido("POST", "operativo", { body: { accion: "cliente", clave: "a3" } })).json();
  assert.equal(deAgenda.cliente.cliente_id, 77, "una persona de la agenda pasa a ser cliente al elegirla");
  assert.ok(escritos.some((e) => e.metodo === "PATCH" && e.url.includes("fin_personas?id=eq.3") && e.body.cliente_id === 77));

  const malo = await pedido("POST", "operativo", { body: { accion: "cliente", datos: { nombre: "X", email: "no-es-mail" } } });
  assert.equal(malo.status, 400);
});

test("/api/presupuestos — guardar con el cliente de la agenda; sin la 235 guarda el nombre y avisa", async () => {
  let escritos = mockApi();
  const base = { id: 7, cliente: "Gastaudo", cliente_id: 5, fecha: "2026-12-10", items: [] };
  assert.equal((await pedido("PATCH", "gerencial", { body: base })).status, 200);
  assert.equal(escritos.find((e) => e.metodo === "PATCH").body.cliente_id, 5);
  escritos = mockApi({ falta235: true });
  const res = await pedido("PATCH", "gerencial", { body: base });
  assert.equal(res.status, 200);
  assert.match((await res.json()).aviso, /migración 235/);
  const patches = escritos.filter((e) => e.metodo === "PATCH");
  assert.equal(patches.length, 2);
  assert.ok(!("cliente_id" in patches[1].body) && patches[1].body.cliente === "Gastaudo");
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
  const campo = await screen.findByLabelText(/Código \(sugerido/);
  assert.match(campo.value, /^P-\d{4}-226-1$/, "sugiere P-Año-N°-1");
  fireEvent.change(campo, { target: { value: "P-2026-225" } });
  assert.ok(screen.getByText(/P-Año-Número-Versión, por ejemplo/), "avisa si falta la versión");
  fireEvent.change(campo, { target: { value: "p-2027-500-2" } });
  assert.equal(campo.value, "P-2027-500-2");
  assert.ok(screen.getByText(/Ej\.: P-2027-225-1/));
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

// ── 11/12: fotos y detalle por ítem en el resumen al cliente ─────────────────
test("fotosDeItem: solo https del almacenamiento de Gypi, sin repetir y hasta 6", () => {
  const base = "https://abc.supabase.co";
  const ok = (n) => `${base}/storage/v1/object/public/reportes-obra/e/${n}.jpg`;
  const item = { fotos: [ok(1), ok(1), "https://otro.com/x.jpg", "javascript:alert(1)", `${ok(2)}" onerror="x`, 5, ok(3), ok(4), ok(5), ok(6), ok(7), ok(8)] };
  assert.deepEqual(fotosDeItem(item, base), [ok(1), ok(3), ok(4), ok(5), ok(6), ok(7)]);
  assert.equal(MAX_FOTOS_ITEM, 6);
  // Sin base: cualquier https (en el navegador, para mostrar lo guardado)
  assert.deepEqual(fotosDeItem({ fotos: ["https://otro.com/x.jpg", "http://inseguro/x.jpg"] }), ["https://otro.com/x.jpg"]);
  assert.deepEqual(fotosDeItem({}), []);
});

test("Resumen al cliente: el detalle va abajo del ítem en letra chica y después las fotos", () => {
  const foto = "https://abc.supabase.co/storage/v1/object/public/reportes-obra/e/1.jpg";
  const p = { codigo: "P-2027-225-1", cliente: "Cliente", fecha: "2027-01-05", ajustes: {}, items: [
    { id: "a", nombre: "Cocina", descripcion: "Frentes en melamina", cantidad: 1, materiales: [], fotos: [foto] },
    { id: "b", nombre: "Lavadero", descripcion: "", cantidad: 1, materiales: [] },
  ] };
  const d = datosResumen(p);
  assert.deepEqual(d.items[0].fotos, [foto]);
  assert.deepEqual(d.items[1].fotos, []);
  const html = htmlResumen(d);
  assert.match(html, /<div class="desc">Frentes en melamina<\/div>/);
  assert.ok(html.indexOf("Cocina") < html.indexOf("Frentes en melamina") && html.indexOf("Frentes en melamina") < html.indexOf(foto));
  assert.equal((html.match(/<div class="fotos">/g) || []).length, 1);
  assert.match(html, /\.desc \{[^}]*font-size: 10\.5px/);
});

test("PDFs con el color y el logo de la empresa (11/12); colores raros no entran", () => {
  const p = { codigo: "P-2027-225-1", cliente: "Cliente", fecha: "2027-01-05", ajustes: {}, items: [{ id: "a", nombre: "Cocina", descripcion: "", cantidad: 1, materiales: [] }] };
  const logo = "https://abc.supabase.co/storage/v1/object/public/logos/gi.png";
  const html = htmlResumen(datosResumen(p), { nombre: "GI", color_primario: "#c2410c", logo_url: logo });
  assert.ok(html.includes("--marca: #c2410c") && html.includes(logo));
  const raro = htmlResumen(datosResumen(p), { nombre: "GI", color_primario: "red;}body{display:none" });
  assert.ok(!raro.includes("display:none") && raro.includes("#1f2937"));
  const computo = htmlComputo(datosComputo(p), { empresa: "GI", marca: { color_primario: "#0f766e", logo_url: logo } });
  assert.ok(computo.includes("--marca: #0f766e") && computo.includes(logo));
  assert.ok(computo.includes("Uso interno"), "el cómputo avisa que no es para el cliente");
  assert.ok(!htmlComputo(datosComputo(p), { marca: { logo_url: "javascript:alert(1)" } }).includes("javascript:"));
});

// ── 11/12: eliminar presupuestos (solo Dueño y Administración) ───────────────
test("puedeEliminarPresupuesto: Dueño y Administración sí; Diseño y operarios no", () => {
  assert.equal(puedeEliminarPresupuesto({ rol: "gerencial" }), true);
  assert.equal(puedeEliminarPresupuesto({ rol: "administrativo" }), true);
  assert.equal(puedeEliminarPresupuesto({ rol: "operativo", area: "diseño" }), false);
  assert.equal(puedeEliminarPresupuesto(null), false);
});

test("/api/presupuestos — DELETE: borra de su empresa, deja copia en auditoría; Diseño no puede", async () => {
  const p = { id: 7, codigo: "P-2026-226", cliente: "Ejemplo", items: [{ id: "a" }] };
  let escritos = mockApi({ presupuestos: [p] });
  const diseno = await pedido("DELETE", "operativo", { query: "?id=7" });
  assert.equal(diseno.status, 403);
  assert.ok(!escritos.some((e) => e.metodo === "DELETE"));
  const ok = await pedido("DELETE", "administrativo", { query: "?id=7" });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).codigo, "P-2026-226");
  const borrado = escritos.find((e) => e.metodo === "DELETE");
  assert.ok(borrado.url.includes("id=eq.7") && borrado.url.includes(`empresa_id=eq.${E}`));
  await new Promise((r) => setTimeout(r, 10));
  const audit = escritos.find((e) => e.metodo === "AUDIT");
  assert.equal(audit.body.accion, "presupuesto.eliminar");
  assert.deepEqual(audit.body.datos_antes, p, "copia entera para recuperarlo");
  escritos = mockApi({ presupuestos: [] });
  assert.equal((await pedido("DELETE", "gerencial", { query: "?id=9" })).status, 404);
  assert.equal((await pedido("DELETE", "gerencial", { query: "" })).status, 400);
  // El editor sabe si mostrar el botón
  mockApi({ presupuestos: [p] });
  assert.equal((await (await pedido("GET", "gerencial", { query: "?id=7" })).json()).puede_eliminar, true);
  mockApi({ presupuestos: [p] });
  assert.equal((await (await pedido("GET", "operativo", { query: "?id=7" })).json()).puede_eliminar, false);
});

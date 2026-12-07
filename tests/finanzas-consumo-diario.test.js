// tests/finanzas-consumo-diario.test.js — S3 del plan de canales únicos
// (07/12, "Directo a costo cada día"): cada retiro de stock pasa a Costo de
// Mercadería Vendida contra Materias Primas el mismo día, y las OT entregadas
// desde ese día ya no llevan el asiento de consumo al entregar.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planConsumosStock, signoConsumo, desdeConsumoDiario, restarDias, ORIGEN_CONSUMO_STOCK,
} from "../app/lib/finanzasConsumoStock.js";
import { planConsumos, TIPO_CONSUMO } from "../app/lib/finanzasConsumoOt.js";
import { estadoResultados } from "../app/lib/finanzasResultados.js";
import { ORIGENES_NO_GASTO } from "../app/lib/costoReal.js";
import { ORIGENES } from "../app/lib/finanzasOperaciones.js";
import { dondeSeCambia } from "../app/lib/finanzasCorregir.js";

const CUENTAS = { costo: "04.02.01.001.009", materias: "01.01.04.001.002" };
const OT = (id, extra = {}) => ({ id, ot: `M-${id}`, cliente: "Hotel Norte", obra: "Torre", descripcion: "Cocina", division: "MUEBLES", estado: "en_curso", ...extra });
const DESDE = "2026-12-07";
const HOY = "2026-12-09";
const PRECIOS = new Map([
  ["A", [{ sku: "A", fecha: "2026-11-01", precio_ars: 100 }, { sku: "A", fecha: "2026-12-08", precio_ars: 150 }]],
  ["B", [{ sku: "B", fecha: "2026-10-01", precio_ars: 10 }]],
]);
const mov = (id, extra) => ({ id, tipo: "consumo", sku: "A", cantidad: 2, ot: "M-1", proyecto_id: 1, fecha: "2026-12-08", anulado: false, ...extra });
const base = (extra = {}) => ({ precios: PRECIOS, proyectos: [OT(1), OT(2)], entregas: new Map(), operaciones: [], cuentas: CUENTAS, centro: () => "MADERA", desde: DESDE, hoy: HOY, ...extra });

test("ayudas — signo, fecha de arranque y restar días", () => {
  assert.equal(signoConsumo({ tipo: "consumo" }), 1);
  assert.equal(signoConsumo({ tipo: "devolucion" }), -1);
  assert.equal(signoConsumo({ tipo: "ingreso" }), 0);
  assert.equal(signoConsumo({ tipo: "consumo", anulado: true }), 0);
  assert.equal(desdeConsumoDiario({ desde: "2026-12-07" }), "2026-12-07");
  assert.equal(desdeConsumoDiario({}), null);
  assert.equal(restarDias("2026-12-07", 7), "2026-11-30");
});

test("un asiento por día y por OT: retiros menos devoluciones, al último precio hasta ese día", () => {
  const r = planConsumosStock(base({
    movimientos: [
      mov(1),                                   // 2 × 150
      mov(2, { sku: "B", cantidad: 5 }),        // 5 × 10
      mov(3, { tipo: "devolucion", cantidad: 1 }), // −150
      mov(4, { fecha: "2026-12-07" }),          // otro día: 2 × 100
      mov(5, { ot: null, proyecto_id: null, sku: "B", cantidad: 3 }), // sin OT
    ],
  }));
  const por = new Map(r.crear.map((o) => [o.origen_id, o]));
  assert.deepEqual([...por.keys()].sort(), ["2026-12-07:1", "2026-12-08:0", "2026-12-08:1"]);
  const a = por.get("2026-12-08:1");
  assert.deepEqual([a.fecha, a.total, a.cuenta_debe, a.cuenta_haber, a.tipo, a.origen, a.proyecto_id, a.centro_costo, a.estado],
    ["2026-12-08", 200, CUENTAS.costo, CUENTAS.materias, TIPO_CONSUMO, ORIGEN_CONSUMO_STOCK, 1, "MADERA", "confirmada"]);
  assert.match(a.descripcion, /Consumo de materiales del día .*M-1.*\(2 retiros\)/);
  assert.equal(por.get("2026-12-07:1").total, 200);
  const s = por.get("2026-12-08:0");
  assert.deepEqual([s.total, s.proyecto_id, s.referencia], [30, null, "Retiros sin OT"]);
});

test("sin precio no suma (y avisa); una devolución neta da vuelta las cuentas", () => {
  const r = planConsumosStock(base({
    movimientos: [mov(1, { sku: "Z" }), mov(2, { tipo: "devolucion", cantidad: 3, fecha: "2026-12-09" })],
  }));
  assert.deepEqual(r.sinPrecio, ["Z"]);
  assert.equal(r.crear.length, 1);
  assert.deepEqual([r.crear[0].cuenta_debe, r.crear[0].cuenta_haber, r.crear[0].total], [CUENTAS.materias, CUENTAS.costo, 450]);
  assert.match(r.crear[0].descripcion, /^Devolución de materiales/);
});

test("antes del cambio: solo OT que seguían abiertas, anotado el día del cambio", () => {
  const r = planConsumosStock(base({
    proyectos: [OT(1), OT(2, { estado: "cerrado" }), OT(3, { estado: "cerrado" })],
    entregas: new Map([["p2", "2026-12-01"], ["p3", "2026-12-08"]]),
    movimientos: [
      mov(1, { fecha: "2026-11-20" }),                                  // OT abierta → día del cambio
      mov(2, { fecha: "2026-11-20", ot: "M-2", proyecto_id: 2 }),       // entregada antes: ya tuvo su asiento
      mov(3, { fecha: "2026-11-20", ot: "M-3", proyecto_id: null }),    // entregada después del cambio → cuenta
      mov(4, { fecha: "2026-11-20", ot: null, proyecto_id: null }),     // sin OT antes del cambio: no
    ],
  }));
  assert.deepEqual(r.crear.map((o) => [o.origen_id, o.fecha, o.total]).sort(), [
    ["2026-12-07:1", DESDE, 200],
    ["2026-12-07:3", DESDE, 200],
  ]);
});

test("se corrige, se anula y respeta lo anulado a mano", () => {
  const ops = [
    { id: 10, origen_id: "2026-12-08:1", fecha: "2026-12-08", total: 100, cuenta_debe: CUENTAS.costo },
    { id: 11, origen_id: "2026-12-07:2", fecha: "2026-12-07", total: 50, cuenta_debe: CUENTAS.costo },
    { id: 12, origen_id: "2026-12-09:1", fecha: "2026-12-09", total: 50, anulada_at: "x", anulada_por_nombre: "Tadeo" },
  ];
  const r = planConsumosStock(base({ operaciones: ops, movimientos: [mov(1), mov(2, { fecha: "2026-12-09" })] }));
  assert.deepEqual(r.corregir, [{ id: 10, cambios: { neto: 300, total: 300, total_ars: 300, cuenta_debe: CUENTAS.costo, cuenta_haber: CUENTAS.materias } }]);
  assert.deepEqual(r.anular.map((a) => a.id), [11]);
  assert.equal(r.crear.length, 0, "el anulado a mano no vuelve");
});

test("consumo al entregar — desde el cambio ya no se anota (va con los retiros del día)", () => {
  const entregas = new Map([["p1", "2026-12-01"], ["p2", "2026-12-08"]]);
  const r = planConsumos({
    proyectos: [OT(1), OT(2)], entregas, materiales: new Map([["p1", 100], ["p2", 200]]),
    operaciones: [{ id: 5, origen_id: "p2", fecha: "2026-12-08", total: 200 }], cuentas: CUENTAS, hoy: HOY, desdeDiario: DESDE,
  });
  assert.deepEqual(r.crear.map((o) => o.origen_id), ["p1"]);
  assert.deepEqual(r.anular, [{ id: 5, motivo: "Gypi (el material ya pasó a costo con cada retiro)" }]);
});

test("estado de resultados, costo real y textos conocen el origen nuevo", () => {
  assert.ok(ORIGENES_NO_GASTO.has(ORIGEN_CONSUMO_STOCK));
  assert.ok(ORIGENES[ORIGEN_CONSUMO_STOCK]);
  assert.match(dondeSeCambia({ origen: ORIGEN_CONSUMO_STOCK }), /Stock/);
  const cuentas = [
    { codigo: "04.01.01.001.002", nombre: "Entregas Generales", linea_eerr: "ING_ENT" },
    { codigo: "01.01.04.001.002", nombre: "Materias Primas", linea_eerr: "CMV_MAT" },
    { codigo: "04.02.01.001.009", nombre: "Costo De Mercaderia Vendida" },
    { codigo: "01.01.02.001.001", nombre: "Deudores Por Ventas" },
  ];
  const op = (fecha, debe, haber, total, extra = {}) => ({ id: Math.random(), fecha, cuenta_debe: debe, cuenta_haber: haber, neto: total, total, total_ars: total, ...extra });
  const ops = [
    op("2026-11-20", "01.01.02.001.001", "04.01.01.001.002", 1000000, { proyecto_id: 1, origen: "entrega_ot" }),
    op("2026-11-03", "04.02.01.001.009", "01.01.04.001.002", 200000, { proyecto_id: 1, origen: ORIGEN_CONSUMO_STOCK }),
    op("2026-11-10", "04.02.01.001.009", "01.01.04.001.002", 50000, { proyecto_id: null, origen: ORIGEN_CONSUMO_STOCK }),
  ];
  const r = estadoResultados({ ops, cuentas, proyectos: [{ id: 1, division: "MUEBLES" }], hasta: "2026-11", materialesPct: 40 });
  const fila = r.filas.find((f) => /asiento de consumo/.test(f.nombre || ""));
  assert.equal(fila.valores[11], 250000, "los retiros del mes (con y sin OT) son el costo de materiales");
  assert.equal(r.filas.find((f) => /estimado 40/.test(f.nombre || "")), undefined, "la OT con retiros no va al %");
});

test("servidor — la primera vez guarda desde cuándo y pasa a costo los retiros del día", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
  const { createFetchMock } = await import("./helpers/mockFetch.js");
  const { sincronizarVentasOt } = await import("../app/lib/finanzasVentas.js");
  const E = "33333333-3333-3333-3333-333333333333";
  const escrito = [];
  const urls = [];
  global.fetch = createFetchMock([
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ tabla: "config_sistema", body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        return { status: 200, body: u.includes("finanzas_ventas_ot") ? [{ valor: { activo: true, desde: "2026-11-01" } }] : [] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_cuentas"),
      respond: () => ({ status: 200, body: [
        { codigo: "01.01.02.001.001", nombre: "Deudores Por Ventas", activa: true },
        { codigo: "04.01.01.001.001", nombre: "Ventas Generales", activa: true },
        { codigo: "04.01.01.001.002", nombre: "Entregas Generales", activa: true },
        { codigo: CUENTAS.costo, nombre: "Costo De Mercaderia Vendida", activa: true },
        { codigo: CUENTAS.materias, nombre: "Materias Primas", activa: true },
      ] }),
    },
    { match: (u) => u.includes("/rest/v1/fin_centros_costo"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: [OT(1, { created_at: "2026-10-01T12:00:00Z" })] }) },
    { match: (u) => u.includes("/rest/v1/precios_ot"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/movimientos_stock"), respond: (u) => { urls.push(u); return { status: 200, body: [mov(1)] }; } },
    { match: (u) => u.includes("/rest/v1/v_precios_articulos"), respond: () => ({ status: 200, body: PRECIOS.get("A") }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") { const b = JSON.parse(o.body); escrito.push({ tabla: "fin_operaciones", body: b }); return { status: 201, body: (Array.isArray(b) ? b : [b]).map((x, i) => ({ id: 900 + i, ...x })) }; }
        if (o?.method === "PATCH") return { status: 200, body: [] };
        return { status: 200, body: [] };
      },
    },
  ]);
  const r = await sincronizarVentasOt(E, { hoy: "2026-12-08" });
  assert.equal(r.accion, "hecha");
  assert.deepEqual(escrito.find((x) => x.tabla === "config_sistema")?.body, { empresa_id: E, clave: "finanzas_consumo_diario", valor: { desde: "2026-12-08" } });
  assert.match(urls[0], /tipo=in\.\(consumo,devolucion\)&anulado=eq\.false&fecha=gte\.2025-12-08/);
  const filas = escrito.filter((x) => x.tabla === "fin_operaciones").flatMap((x) => (Array.isArray(x.body) ? x.body : [x.body]));
  const diario = filas.find((f) => f.origen === ORIGEN_CONSUMO_STOCK);
  assert.ok(diario, "anota el asiento del día");
  assert.deepEqual([diario.origen_id, diario.total, diario.empresa_id], ["2026-12-08:1", 300, E]);
  assert.equal(diario.cargada_por_nombre, "Gypi (retiros de stock del día)");
  assert.deepEqual([r.consumos_diarios.desde, r.consumos_diarios.creados], ["2026-12-08", 1]);
});

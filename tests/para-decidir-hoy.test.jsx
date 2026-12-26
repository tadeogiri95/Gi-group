// tests/para-decidir-hoy.test.jsx — "Para decidir hoy" en el Inicio de
// gerencia (auditoría 04/12, C3): los pendientes de 6 lugares en una tarjeta.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { otAtrasadas, itemsParaDecidir, contarPorAcomodar } from "../app/lib/paraDecidirHoy.js";

afterEach(() => cleanup());

const { default: ParaDecidirHoy } = await import("../app/components/ParaDecidirHoy.jsx");
const { modulosEfectivos } = await import("../app/lib/modulos.js");

test("otAtrasadas — semana del Plan pasada, sin cerrar, sin terminar y sin el 100 %", () => {
  const hoy = "2026-12-04";
  const ps = [
    { ot: "1", fecha_objetivo: "2026-11-28" },
    { ot: "2", fecha_objetivo: "2026-12-04" },
    { ot: "3", fecha_objetivo: "2026-11-01", estado: "cerrado" },
    { ot: "4", fecha_objetivo: "2026-11-01", terminado_planilla: true },
    { ot: "5", fecha_objetivo: "2026-11-01" },
    { ot: "6" },
  ];
  assert.deepEqual(otAtrasadas(ps, hoy, new Map([["5", 100]])).map((p) => p.ot), ["1"]);
});

test("itemsParaDecidir — sin ceros ni nulos; rojo primero; cada uno con su pantalla", () => {
  const items = itemsParaDecidir({
    permisos: 2, atrasadas: 1, placas: 0, cerrados: null, canto: 3, faltantes: 4,
    finanzas: [{ id: "op_pagar", ir: "fin-pagos", texto: "5 órdenes de pago sin pagar", cantidad: 5, tono: "normal" }],
  });
  assert.deepEqual(items.map((i) => i.id), ["ot_atrasadas", "faltantes", "permisos", "canto", "fin_op_pagar"]);
  assert.deepEqual(items.map((i) => i.ir), ["proyectos:ot", "inventario:stock", "solicitudes", "inventario:canto-usado", "finanzas:fin-pagos"]);
  assert.equal(items[2].texto, "2 permisos del personal para aprobar");
  assert.deepEqual(itemsParaDecidir({}), []);
});

test("contarPorAcomodar — lo que trae cada pantalla; error = null", () => {
  assert.deepEqual(
    contarPorAcomodar({ placas: { placas: [{}, {}] }, cerrados: { cerrados: [{ sinConsumo: 2 }, { sinConsumo: 0 }] }, canto: { ots: [{}] } }),
    { placas: 2, cerrados: 1, canto: 1 },
  );
  assert.deepEqual(contarPorAcomodar({ placas: null, cerrados: { error: "x" } }), { placas: null, cerrados: null, canto: null });
});

function tarjeta({ usuario = { rol: "gerencial" }, modulos = modulosEfectivos({ plan: "planta_15" }) } = {}) {
  const pedidos = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    pedidos.push(u === "/api/data" ? JSON.parse(opts.body).path : u);
    if (u.startsWith("/api/stock/placas")) return Response.json({ placas: [{ sku: "P1" }] });
    if (u.startsWith("/api/stock/cerrados")) return Response.json({ cerrados: [{ sku: "A", sinConsumo: 1 }] });
    if (u.startsWith("/api/stock/canto")) return Response.json({ ots: [] });
    if (u.startsWith("/api/stock/remitos")) return Response.json({ pendientes: [{ id: 1 }, { id: 2 }] });
    if (u.startsWith("/api/finanzas/inicio")) return Response.json({ pendientes: [{ id: "op_pagar", ir: "fin-pagos", texto: "1 orden de pago sin pagar", tono: "normal" }] });
    if (u === "/api/data") return Response.json({ data: [{ sku: "X" }, { sku: "Y" }] });
    return Response.json({});
  };
  const destinos = [];
  render(<ParaDecidirHoy empresa={{ id: "e", modulos }} usuario={usuario} permisos={1} atrasadas={2} goto={(d) => destinos.push(d)} />);
  return { destinos, pedidos };
}

test("tarjeta — junta permisos, OT atrasadas, faltantes, Por acomodar y lo de Finanzas; el toque lleva a la pantalla", async () => {
  const { destinos } = tarjeta();
  const t = await screen.findByRole("region", { name: "Para decidir hoy" });
  await within(t).findByText("2 artículos no alcanzan para las OT (disponible en negativo)");
  assert.ok(within(t).getByText("2 OT pasaron su semana del Plan sin terminar"));
  assert.ok(within(t).getByText("1 permiso del personal para aprobar"));
  assert.ok(within(t).getByText("1 tipo de placa cortado sin OT para asignar"));
  assert.ok(within(t).getByText("1 material de una etapa cerrada sin retirar"));
  await within(t).findByText("1 orden de pago sin pagar");
  assert.equal(within(t).queryByText(/canto usado/), null, "sin canto pendiente no hay renglón");
  fireEvent.click(within(t).getByText("1 tipo de placa cortado sin OT para asignar"));
  assert.deepEqual(destinos, ["inventario:placas-por-asignar"]);
});

test("tarjeta — el supervisor no ve Finanzas; sin pendientes dice que no hay nada", async () => {
  const { pedidos } = tarjeta({ usuario: { rol: "administrativo", solo_su_division: true } });
  await screen.findByText("1 tipo de placa cortado sin OT para asignar");
  assert.equal(pedidos.some((p) => p.startsWith("/api/finanzas")), false);
  cleanup();
  global.fetch = async () => Response.json({});
  render(<ParaDecidirHoy empresa={{ id: "e", modulos: modulosEfectivos({ plan: "planta_15" }) }} usuario={{ rol: "gerencial" }} permisos={0} atrasadas={0} goto={() => {}} />);
  await screen.findByText("✅ Nada esperando una decisión.");
});

test("K2 (07/12) — bandeja única: no conformes, remitos y pedidos, cada uno a su pantalla (26/12: sin etapas por firmar)", () => {
  const items = itemsParaDecidir({ porFirmar: 3, noConformes: 1, remitos: 2, pedidos: 0 });
  assert.deepEqual(items.map((i) => [i.id, i.ir]), [
    ["no_conformes", "proyectos:ot"], ["remitos", "inventario:movimientos"],
  ]);
});

test("K2 — la tarjeta del Dueño suma lo que espera revisión (sin etapas por firmar)", async () => {
  const { pedidos } = tarjeta();
  const t = await screen.findByRole("region", { name: "Para decidir hoy" });
  await within(t).findByText("2 piezas no conformes sin decidir (Tablero)");
  assert.equal(within(t).queryByText(/esperando tu firma/), null);
  assert.ok(within(t).getByText("2 remitos con foto para revisar"));
  assert.ok(within(t).getByText("2 pedidos de material esperando orden de compra"));
  assert.ok(!pedidos.some((p) => String(p).startsWith("avance_etapas?estado=eq.terminada")));
});

// 26/12 (Tadeo): cada renglón abre su pantalla ya filtrada en lo que hay que corregir
const { pedirFiltro, tomarFiltro } = await import("../app/lib/filtroPendiente.js");
const { filtrarArticulos } = await import("../app/lib/stock.js");

test("26/12 — cada renglón lleva el filtro de su pantalla", () => {
  const items = itemsParaDecidir({
    atrasadas: 51, faltantes: 2, noConformes: 1, pedidos: 3, negativos: 4, sinContar: 1, sinOt: 5, ingresosPlanilla: 1,
    finanzas: [{ id: "sin_factura", ir: "inventario:compras", filtro: "compras:sin-factura", texto: "1 orden de compra recibida sin factura", tono: "ambar" }],
  });
  const de = Object.fromEntries(items.map((i) => [i.id, [i.ir, i.filtro]]));
  assert.deepEqual(de.ot_atrasadas, ["proyectos:ot", "ot:atrasadas"]);
  assert.deepEqual(de.faltantes, ["inventario:stock", "stock:faltan"]);
  assert.deepEqual(de.no_conformes, ["proyectos:ot", "ot:calidad"]);
  assert.deepEqual(de.pedidos, ["inventario:compras", "compras:pedidos"]);
  assert.deepEqual(de.negativos, ["inventario:stock-a-revisar", "revisar:negativos"]);
  assert.deepEqual(de["sin-ot"], ["inventario:stock-a-revisar", "revisar:sin-ot"]);
  // Antes iba a "finanzas:inventario:compras" (la portada de Finanzas): ahora a Compras, en las órdenes sin factura
  assert.deepEqual(de.fin_sin_factura, ["inventario:compras", "compras:sin-factura"]);
});

test("26/12 — filtroPendiente: cada pantalla toma solo el suyo y una sola vez", () => {
  pedirFiltro("ot:atrasadas");
  assert.equal(tomarFiltro("stock"), null, "otra pantalla no lo toma");
  assert.equal(tomarFiltro("ot"), "atrasadas");
  assert.equal(tomarFiltro("ot"), null, "se usa una sola vez");
  pedirFiltro(null);
  assert.equal(tomarFiltro("ot"), null);
});

test("26/12 — tocar el renglón de OT atrasadas deja pedido el filtro antes de ir", async () => {
  const { destinos } = tarjeta();
  const t = await screen.findByRole("region", { name: "Para decidir hoy" });
  fireEvent.click(within(t).getByText("2 OT pasaron su semana del Plan sin terminar"));
  assert.deepEqual(destinos, ["proyectos:ot"]);
  assert.equal(tomarFiltro("ot"), "atrasadas");
});

test("26/12 — Stock: el filtro 'no alcanza' es el disponible en negativo", () => {
  const arts = [{ sku: "A", disponible: -2, stock: 5 }, { sku: "B", disponible: 3, stock: -1 }, { sku: "C", disponible: null }];
  assert.deepEqual(filtrarArticulos(arts, { faltan: true }).map((a) => a.sku), ["A"]);
});

// Parte 2 (26/12): los pendientes de Finanzas traen su filtro desde el servidor
const { pendientesFinanzas } = await import("../app/lib/finanzasInicio.js");

test("26/12 parte 2 — cada pendiente de Finanzas lleva el filtro de su pantalla", () => {
  const hoy = "2026-12-26";
  const ps = pendientesFinanzas({
    hoy,
    revisar: [{ id: 1, origen: "mi_caja" }, { id: 2, origen: "entrega_estimada", total: 10 }, { id: 3, origen: "sos" }],
    cheques: [
      { clase: "propio", estado: "pendiente", fecha_pago: "2026-12-28", importe: 5 },
      { clase: "tercero", estado: "en_cartera", fecha_pago: "2026-12-20", importe: 7 },
    ],
    plazosVencidos: 1, paraOrdenar: 2, pagosDirectos: 1, repetidosLibro: 3, costos: 1, costosTotal: 9, sinFactura: 1,
  });
  const f = Object.fromEntries(ps.map((p) => [p.id, p.filtro]));
  assert.deepEqual(f, {
    cheques_propios: "cheques:propios", cheques_terceros: "cheques:cartera", plazos: "plazos:vencidos",
    mi_caja: "tesoreria:mi-caja", estimadas: "tesoreria:revisar", para_ordenar: "deveng:para-ordenar",
    pagos_directos: "deveng:para-ordenar", repetidos_libro: "deveng:repetidos", revisar: "tesoreria:revisar",
    sin_factura: "compras:sin-factura", costos: "tesoreria:costos",
  });
  // Y la tarjeta del Inicio los pasa tal cual
  const items = itemsParaDecidir({ finanzas: ps });
  assert.equal(items.find((i) => i.id === "fin_plazos").filtro, "plazos:vencidos");
  assert.equal(items.find((i) => i.id === "fin_sin_factura").ir, "inventario:compras");
});

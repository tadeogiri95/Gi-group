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

test("K2 (07/12) — bandeja única: etapas por firmar, no conformes, remitos y pedidos, cada uno a su pantalla", () => {
  const items = itemsParaDecidir({ porFirmar: 3, noConformes: 1, remitos: 2, pedidos: 0 });
  assert.deepEqual(items.map((i) => [i.id, i.ir]), [
    ["no_conformes", "proyectos:ot"], ["por_firmar", "proyectos:ot"], ["remitos", "inventario:movimientos"],
  ]);
  assert.equal(items[1].texto, "3 etapas terminadas esperando tu firma (Tablero)");
});

test("K2 — la tarjeta del Dueño suma lo que espera firma o revisión", async () => {
  const { pedidos } = tarjeta();
  const t = await screen.findByRole("region", { name: "Para decidir hoy" });
  await within(t).findByText("2 etapas terminadas esperando tu firma (Tablero)");
  assert.ok(within(t).getByText("2 piezas no conformes sin decidir (Tablero)"));
  assert.ok(within(t).getByText("2 remitos con foto para revisar"));
  assert.ok(within(t).getByText("2 pedidos de material esperando orden de compra"));
  assert.ok(pedidos.some((p) => String(p).startsWith("avance_etapas?estado=eq.terminada")));
});

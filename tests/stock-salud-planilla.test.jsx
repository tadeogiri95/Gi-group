// tests/stock-salud-planilla.test.jsx — 30/11 (B5 del análisis MRP + Gypi):
// tablero corto de si anda bien la conexión con la planilla MRP.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  chequeosVinculo, resumenVinculo, hastaPlanilla, haceCuanto, inicioDelMes, HORAS_SCRIPT_ATRASADO,
} from "../app/lib/saludPlanillaMrp.js";

afterEach(() => cleanup());

const AHORA = Date.parse("2026-11-30T12:00:00Z");
const hace = (min) => new Date(AHORA - min * 60000).toISOString();
const CONECTADA = { hash: "x".repeat(64), ultima_lectura: hace(20), lecturas: [{ at: hace(80), hasta: 10 }, { at: hace(20), hasta: 14 }] };

test("hasta qué movimiento tiene la planilla, hace cuánto y el inicio del mes", () => {
  assert.equal(hastaPlanilla(CONECTADA), 14);
  assert.equal(hastaPlanilla(null), null);
  assert.equal(haceCuanto(hace(5), AHORA), "hace 5 min");
  assert.equal(haceCuanto(hace(180), AHORA), "hace 3 h");
  assert.equal(haceCuanto(hace(60 * 72), AHORA), "hace 3 días");
  assert.equal(inicioDelMes(new Date("2026-11-30T12:00:00Z")), "2026-11-01T03:00:00.000Z");
  assert.equal(inicioDelMes(new Date("2026-12-01T01:00:00Z")), "2026-11-01T03:00:00.000Z", "a las 22 h del 30/11 en Argentina sigue noviembre");
});

test("el script — sin conectar, sin leer nunca, al día y atrasado", () => {
  assert.equal(chequeosVinculo({ planilla: null }, AHORA)[0].estado, "mal");
  assert.equal(chequeosVinculo({ planilla: { hash: "x" } }, AHORA)[0].estado, "aviso");
  const bien = chequeosVinculo({ planilla: CONECTADA, pendientes: 3 }, AHORA);
  assert.equal(bien[0].estado, "ok");
  assert.match(bien[0].texto, /hace 20 min/);
  assert.deepEqual([bien[1].estado, bien[1].texto], ["ok", "3 movimientos esperan la próxima vuelta del script."]);
  const atrasado = chequeosVinculo({ planilla: { ...CONECTADA, ultima_lectura: hace(HORAS_SCRIPT_ATRASADO * 60 + 30) }, pendientes: 1 }, AHORA);
  assert.equal(atrasado[0].estado, "mal");
  assert.match(atrasado[0].detalle, /Ejecuciones/);
  assert.equal(atrasado[1].estado, "aviso");
  assert.match(atrasado[1].texto, /1 movimiento cargado en Gypi todavía no llegó/);
});

test("retiros sin OT, ingresos sin precio y artículos que la planilla ya no tiene", () => {
  const consumosMes = [
    { ot: "M-1" }, { ot: "M-2" }, { ot: null, notas: "Sin OT: Mantenimiento de máquinas" }, { ot: "", notas: null },
  ];
  const c = chequeosVinculo({
    planilla: CONECTADA, consumosMes, ingresosSinPrecio: 2,
    movimientosRecientes: [{ sku: "1.1" }, { sku: "9.9", nombre: "Bisagra vieja" }, { sku: "9.9", nombre: "Bisagra vieja" }],
    skusActivos: new Set(["1.1"]),
  }, AHORA);
  const por = Object.fromEntries(c.map((x) => [x.id, x]));
  assert.equal(por.sin_ot.estado, "aviso");
  assert.equal(por.sin_ot.texto, "De 4 retiros de este mes, 2 sin OT (50 %), 1 sin motivo.");
  assert.equal(por.sin_precio.estado, "aviso");
  assert.match(por.sin_precio.texto, /^2 ingresos/);
  assert.equal(por.sku.estado, "mal");
  assert.match(por.sku.texto, /^2 movimientos .* con 1 artículo que la planilla ya no tiene/);
  assert.match(por.sku.detalle, /Bisagra vieja/);
  assert.deepEqual(resumenVinculo(c), { peor: "mal", revisar: 3 });

  const todoBien = chequeosVinculo({ planilla: CONECTADA, consumosMes: [{ ot: "M-1" }], movimientosRecientes: [{ sku: "1.1" }], skusActivos: new Set(["1.1"]) }, AHORA);
  assert.deepEqual(resumenVinculo(todoBien), { peor: "ok", revisar: 0 });
  assert.equal(todoBien.find((x) => x.id === "sin_ot").texto, "El retiro de este mes tiene su OT.");
  assert.equal(chequeosVinculo({ planilla: CONECTADA, movimientosRecientes: [{ sku: "9" }], skusActivos: null }, AHORA).some((x) => x.id === "sku"), false, "sin el stock cargado no avisa");
});

test("pantalla — fila cerrada con el resumen; abierta, cada chequeo", async () => {
  const { default: SaludPlanillaMrp } = await import("../app/components/SaludPlanillaMrp.jsx");
  global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    const path = body?.path || String(url);
    if (path.includes("config_sistema")) return new Response(JSON.stringify({ data: [{ valor: { hash: "x", ultima_lectura: new Date().toISOString(), lecturas: [{ at: new Date().toISOString(), hasta: 5 }] } }] }), { status: 200 });
    if (path.includes("precio_unitario=is.null")) return new Response(JSON.stringify({ data: [{ id: 1 }] }), { status: 200 });
    if (path.includes("tipo=eq.consumo")) return new Response(JSON.stringify({ data: [{ id: 2, ot: "M-1" }] }), { status: 200 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  render(<SaludPlanillaMrp articulos={[{ sku: "1.1" }]} />);
  const fila = await screen.findByRole("button", { name: /Conexión con la planilla MRP/ });
  await waitFor(() => assert.match(fila.textContent, /1 cosa para revisar/));
  fireEvent.click(fila);
  assert.ok(screen.getByText(/La planilla trajo movimientos hace 0 min/));
  assert.ok(screen.getByText(/1 ingreso de los últimos 60 días sin precio/));
});

// 30/11: la hoja de necesidades por OT (lo que muestra el Tablero de producción)
test("necesidades — lectura buena, lectura fallida y sin datos", async () => {
  const { chequeoNecesidades } = await import("../app/lib/saludPlanillaMrp.js");
  const { estadoNecesidades } = await import("../app/lib/syncStock.js");
  assert.equal(chequeoNecesidades(null, AHORA), null);
  const bien = estadoNecesidades({ necesidades: 6659, avisoNecesidades: null }, null, hace(30));
  assert.deepEqual(bien, { at: hace(30), ok_at: hace(30), renglones: 6659, aviso: null });
  const ok = chequeoNecesidades(bien, AHORA);
  assert.deepEqual([ok.estado, ok.texto], ["ok", "Necesidades por OT leídas hace 30 min (6659 renglones)."]);
  // Falla después: guarda el aviso y la última lectura buena
  const mal = estadoNecesidades({ necesidades: 0, avisoNecesidades: "No encontré las columnas SKU, OT y CANTIDAD." }, bien, hace(5));
  assert.deepEqual(mal, { at: hace(5), ok_at: hace(30), renglones: 6659, aviso: "No encontré las columnas SKU, OT y CANTIDAD." });
  const c = chequeoNecesidades(mal, AHORA);
  assert.equal(c.estado, "mal");
  assert.match(c.detalle, /No encontré las columnas.*última lectura buena, hace 30 min/);
  const todo = chequeosVinculo({ planilla: CONECTADA, necesidades: mal }, AHORA);
  assert.equal(todo.at(-1).id, "necesidades");
  assert.equal(resumenVinculo(todo).peor, "mal");
});

// tests/finanzas-factura-tapada.test.jsx — 23/12 (pedido de Tadeo): la
// factura del S.O.S ya cargada que el ajuste de saldo del 18/12 dejó en 0.
// Al pagarla, Gypi ofrece "La factura ya está cargada" y repone la deuda con
// un ajuste en vez de cargar el gasto otra vez (no se duplica en Resultados).
// El ajuste de varios saldos avisa si el proveedor tiene facturas recientes.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { facturasRecientes, facturasTapadas, importeAReponer, operacionesReponer, origenReposicion } from "../app/lib/finanzasFacturaTapada.js";
import { DESTINO_YA_CARGADA, destinoDe, erroresDevengar, facturasElegidas, pedidoReponer, sinDevengar } from "../app/lib/finanzasSinDevengar.js";
import { esCompensacion } from "../app/lib/finanzasChequesPago.js";

afterEach(() => cleanup());

const PROV = "02.01.02.001.001";
const AJUSTE = "03.03.01.001.002";
const CP = new Set([PROV]);
const op = (x) => ({ anulada_at: null, origen: "sos", proveedor_id: 124, ...x });
// Como CLODOMIRO MARTINEZ: la factura del S.O.S y, una hora después, el ajuste "fin de año" que la deja en 0
const OPS = [
  op({ id: 10029, fecha: "2026-12-16", created_at: "2026-12-18T14:31:19Z", total_ars: 576000, cuenta_debe: "01.01.04.001.002", cuenta_haber: PROV, referencia: "FC A-00001-00001306", descripcion: "Factura A-00001-00001306 (S.O.S)" }),
  op({ id: 10109, fecha: "2026-12-18", created_at: "2026-12-18T16:35:29Z", origen: "ajuste_saldo", origen_id: "p124:mxt7lz5crjr2", total_ars: 576000, cuenta_debe: PROV, cuenta_haber: AJUSTE }),
  // Una factura cargada después del ajuste no está tapada
  op({ id: 10400, fecha: "2026-12-22", created_at: "2026-12-23T12:00:00Z", total_ars: 1000, cuenta_debe: "01.01.04.001.002", cuenta_haber: PROV, referencia: "FC A-00001-00001400" }),
  // Otro proveedor (ARBOL): el ajuste ya se compensó solo con el e-cheq pagado
  op({ id: 1, proveedor_id: 57, fecha: "2026-12-16", created_at: "2026-12-18T14:31:19Z", total_ars: 7283156.5, cuenta_debe: "01.01.04.001.002", cuenta_haber: PROV }),
  op({ id: 2, proveedor_id: 57, fecha: "2026-12-18", created_at: "2026-12-18T16:35:29Z", origen: "ajuste_saldo", origen_id: "p57:x", total_ars: 7283156.5, cuenta_debe: PROV, cuenta_haber: AJUSTE }),
  op({ id: 3, proveedor_id: 57, fecha: "2026-12-18", created_at: "2026-12-22T17:29:44Z", origen: "ajuste_saldo", origen_id: "p57:alta230", total_ars: 7283156.5, cuenta_debe: AJUSTE, cuenta_haber: PROV }),
];

test("facturas tapadas: las cargadas antes del ajuste que bajó el saldo, hasta lo que bajó", () => {
  const t = facturasTapadas(OPS, CP, { hoy: "2026-12-23" });
  assert.deepEqual([...t.keys()], [124], "ARBOL ya se compensó: nada que reponer");
  const c = t.get(124);
  assert.equal(c.reponible, 576000);
  assert.deepEqual(c.facturas.map((f) => [f.op_id, f.referencia, f.total]), [[10029, "FC A-00001-00001306", 576000]]);
  // Muy vieja (fuera de los 90 días) no se ofrece
  assert.equal(facturasTapadas(OPS, CP, { hoy: "2027-04-30" }).size, 0);
});

test("reponer: un ajuste por factura, Ajuste a Proveedores, que no se repite", () => {
  const tapadas = facturasTapadas(OPS, CP, { hoy: "2026-12-23" }).get(124);
  const { ops, total, error } = operacionesReponer({ proveedor_id: 124, nombre: "CLODOMIRO", ids: [10029], fecha: "2026-12-23" }, { tapadas, cuentaProveedores: PROV, cuentaAjuste: AJUSTE });
  assert.equal(error, undefined);
  assert.equal(total, 576000);
  assert.deepEqual([ops[0].cuenta_debe, ops[0].cuenta_haber, ops[0].total_ars, ops[0].origen, ops[0].origen_id, ops[0].proveedor_id], [AJUSTE, PROV, 576000, "ajuste_saldo", origenReposicion(124, 10029), 124]);
  assert.match(ops[0].descripcion, /FC A-00001-00001306 .* ya estaba cargada/);
  assert.ok(esCompensacion(ops[0].origen_id), "la hace Gypi: no cuenta como un ajuste a mano");
  // Ya repuesta: deja de ofrecerse
  const despues = facturasTapadas([...OPS, { ...ops[0], id: 99, created_at: "2026-12-23T13:00:00Z", anulada_at: null }], CP, { hoy: "2026-12-23" });
  assert.equal(despues.size, 0);
  assert.match(operacionesReponer({ proveedor_id: 124, ids: [10400], fecha: "2026-12-23" }, { tapadas, cuentaProveedores: PROV, cuentaAjuste: AJUSTE }).error, /ya no está tapada/);
  assert.match(operacionesReponer({ proveedor_id: 124, ids: [], fecha: "2026-12-23" }, { tapadas, cuentaProveedores: PROV, cuentaAjuste: AJUSTE }).error, /Elegí la factura/);
  assert.equal(importeAReponer({ reponible: 100, facturas: [{ op_id: 1, total: 300 }] }, [1]), 100, "no pasa lo que bajó el ajuste");
});

test("aviso: con facturas tapadas viene elegida 'ya está cargada' y la factura del mismo importe", () => {
  const tapadas = { reponible: 576000, facturas: [{ op_id: 10029, fecha: "2026-12-16", referencia: "FC A-1", total: 576000 }] };
  const [aviso] = sinDevengar([{ proveedor: "124", forma: "transferencia", importe: "576000" }], { proveedores: [{ id: 124, nombre: "CLODOMIRO", deuda: 0, tapadas }] });
  assert.deepEqual(aviso, { deuda: 0, falta: 576000, tapadas });
  const r = { proveedor: "124" };
  assert.equal(destinoDe(r, aviso), DESTINO_YA_CARGADA);
  assert.equal(destinoDe(r, { deuda: 0, falta: 5 }), "gasto", "sin tapadas, como siempre");
  assert.deepEqual(facturasElegidas(r, aviso), [10029]);
  assert.deepEqual(erroresDevengar([r], [aviso], { tipos: [] }), []);
  assert.deepEqual(pedidoReponer(r, aviso, { fecha: "2026-12-23" }), { accion: "reponer_facturas", proveedor_id: 124, ids: [10029], fecha: "2026-12-23" });
  assert.match(erroresDevengar([{ ...r, rep_ids: [] }], [aviso], { tipos: [] })[0], /elegí la factura/);
  const chica = { deuda: 0, falta: 900000, tapadas };
  assert.match(erroresDevengar([{ ...r, rep_ids: [10029] }], [chica], { tipos: [] })[0], /reponen .* sin factura/);
});

test("ajuste de varios saldos: facturas de los últimos 30 días por proveedor", () => {
  const m = facturasRecientes(OPS, CP, { hoy: "2026-12-23" });
  assert.deepEqual(m.get("p124"), { n: 2, total: 577000 }, "los ajustes no cuentan como facturas");
  assert.equal(facturasRecientes(OPS, CP, { hoy: "2027-03-01" }).size, 0);
});

// ─── Pantallas ───
const BANCO = { cuenta: "01.01.01.003.002", nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true };
const LUZ = { codigo: "LUZ", nombre: "Electricidad", cuenta_debe: "04.02.01.001", cuenta_haber: PROV, activo: true };
const TAPADAS = { reponible: 576000, facturas: [{ op_id: 10029, fecha: "2026-12-16", referencia: "FC A-00001-00001306", detalle: "Factura (S.O.S)", total: 576000 }] };
const DATOS = {
  tesoreria: [BANCO], cheques: [], tipos: [LUZ], centros: [],
  proveedores: [{ id: 124, nombre: "CLODOMIRO MARTINEZ", activo: true, deuda: 0, tapadas: TAPADAS }],
  cfo: { nombre: "Laura", telefono: "3515551234" }, empresa: { nombre: "Gi Group" },
};
function mockPost() {
  const pedidos = [];
  let n = 40;
  global.fetch = async (url, o) => {
    if (o?.method !== "POST") return new Response("{}", { status: 200 });
    const b = JSON.parse(o.body);
    pedidos.push({ url: String(url), ...b });
    if (b.accion === "crear") { n += 1; return new Response(JSON.stringify({ orden: { id: n, numero: n, estado: "borrador" } }), { status: 200 }); }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  return pedidos;
}

const { default: PagosVarios } = await import("../app/components/FinanzasPagosVarios.jsx");
const { NuevaOrden } = await import("../app/components/FinanzasPagos.jsx");

test("pago: 'La factura ya está cargada' repone la deuda antes de pagar, sin cargar el gasto", async () => {
  const pedidos = mockPost();
  let hecho = 0;
  render(<PagosVarios datos={DATOS} proveedorId={124} onCerrar={() => {}} onHecho={() => { hecho++; }} />);
  fireEvent.change(screen.getByLabelText("Importe del pago 1"), { target: { value: "576000" } });
  assert.equal(screen.getByRole("radio", { name: "La factura ya está cargada (pago 1)" }).getAttribute("aria-checked"), "true");
  assert.equal(screen.getByLabelText("Pago 1: FC A-00001-00001306 del 16/12/26").checked, true);
  assert.match(screen.getByLabelText("Asiento del pago 1").textContent, /no es un gasto nuevo/);
  fireEvent.click(screen.getByRole("button", { name: "💸 Guardar pagos" }));
  await waitFor(() => assert.equal(hecho, 1));
  assert.deepEqual(pedidos.map((p) => p.accion), ["reponer_facturas", "crear", "pagar"]);
  assert.deepEqual(pedidos[0].ids, [10029]);
});

test("orden de pago: lo mismo; y si elige 'es un gasto' carga el gasto como antes", async () => {
  let pedidos = mockPost();
  let guardada = null;
  render(<NuevaOrden datos={DATOS} proveedorId={124} onCerrar={() => {}} onGuardada={(o) => { guardada = o; }} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Transferencia" }));
  fireEvent.change(screen.getByLabelText("Importe en Transferencia"), { target: { value: "576000" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.ok(guardada));
  assert.deepEqual(pedidos.map((p) => p.accion), ["reponer_facturas", "crear"]);
  cleanup();
  pedidos = mockPost();
  guardada = null;
  render(<NuevaOrden datos={DATOS} proveedorId={124} onCerrar={() => {}} onGuardada={(o) => { guardada = o; }} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Transferencia" }));
  fireEvent.change(screen.getByLabelText("Importe en Transferencia"), { target: { value: "576000" } });
  fireEvent.click(screen.getByRole("radio", { name: "Es un gasto: devengarlo ahora (pago 1)" }));
  fireEvent.change(screen.getByLabelText("Concepto del gasto del pago 1"), { target: { value: "LUZ" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.ok(guardada));
  assert.deepEqual(pedidos.map((p) => p.accion), ["gasto", "crear"]);
});

const { default: AjusteVarios } = await import("../app/components/FinanzasAjusteVarios.jsx");

test("ajuste de varios saldos: avisa si baja el saldo de un proveedor con facturas recientes", () => {
  render(<AjusteVarios lado="proveedor" filas={[{ clave: "p124", nombre: "CLODOMIRO MARTINEZ", saldo: 576000, recientes: { n: 1, total: 576000 } }]} onCerrar={() => {}} onHecho={() => {}} />);
  fireEvent.click(screen.getByText(/Todos \(1\)/));
  assert.match(screen.getByText(/CLODOMIRO MARTINEZ/, { selector: "span.font-semibold" }).parentElement.textContent, /1 factura de los últimos 30 días/);
  fireEvent.click(screen.getByLabelText("Ajustar CLODOMIRO MARTINEZ"));
  fireEvent.change(screen.getByLabelText("Queda en (CLODOMIRO MARTINEZ)"), { target: { value: "0" } });
  assert.match(screen.getByRole("note").textContent, /1 proveedor tiene facturas de los últimos 30 días/);
});

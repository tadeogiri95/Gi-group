// tests/mi-caja-que-paso.test.jsx — U4 (auditoría 22/12): Mi caja pregunta
// "¿Qué pasó?" como ➕ Registrar y muestra de a una pregunta. Sin migración.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { entenderMiCaja, frecuentesMiCaja } from "../app/lib/miCajaTexto.js";
import { CONCEPTOS_GASTO, CONCEPTOS_INGRESO } from "../app/lib/finanzasConceptosCaja.js";

const { default: MiCaja } = await import("../app/components/MiCaja.jsx");
afterEach(() => cleanup());

const c = (x) => ({ codigo: x.id, nombre: x.nombre, grupo: x.grupo, leyenda: x.leyenda, ...(x.pide_proveedor ? { pide_proveedor: true } : {}), ...(x.pide_detalle ? { pide_detalle: true } : {}), ...(x.id === "cobro_cliente" ? { pide_cliente: true } : {}) });
const HOY = "2026-12-23";
const D = {
  gastos: CONCEPTOS_GASTO.map(c), ingresos: CONCEPTOS_INGRESO.map(c), hoy: HOY,
  destinos: [{ cuenta: "m", nombre: "Caja Mayco", persona: "Mayco" }, { cuenta: "f", nombre: "Caja Fuerte", persona: "Tadeo" }],
  origenes: [{ cuenta: "f", nombre: "Caja Fuerte", persona: "Tadeo" }, { cuenta: "p", nombre: "Caja Principal", persona: "Tadeo" }],
  clientes: [{ id: 5, nombre: "Bosques SA" }], proveedores: [{ id: 7, nombre: "Ferretería Centro SRL" }],
};
const e = (t, d = D) => { const r = entenderMiCaja(t, d); return r && [r.que, r.inicial.concepto || r.inicial.otra || null, r.inicial.importe || null]; };

test("gastos dichos de distintas formas", () => {
  assert.deepEqual(e("gasté 5.000 en nafta"), ["gasto", "combustible", "5000"]);
  assert.deepEqual(e("peaje 1.200,50"), ["gasto", "movilidad", "1200,5"]);
  assert.deepEqual(e("Compré tornillos en la ferretería 85 mil"), ["gasto", "insumos", "85000"]);
  assert.deepEqual(e("pagué la luz"), ["gasto", "luz", null]);
  assert.deepEqual(e("adelanto de nafta a Juan 10.000"), ["gasto", "anticipo_combustible", "10000"]);
  assert.deepEqual(e("le di un adelanto a Mayco 30.000"), ["gasto", "adelanto_sueldo", "30000"], "un adelanto no es un pase");
  assert.deepEqual(e("pagué la quincena 200.000"), ["gasto", "pago_sueldos", "200000"]);
  assert.deepEqual(e("gasté 900 en algo raro"), ["gasto", null, "900"], "sin concepto claro no lo inventa");
});

test("plata que entra: cliente, proveedor y lo que no se sabe", () => {
  assert.deepEqual(e("cobré 80 mil de Bosques"), ["ingreso", "cobro_cliente", "80000"]);
  assert.equal(entenderMiCaja("cobré 80 mil de Bosques", D).inicial.cliente_id, "5");
  const dev = entenderMiCaja("Ferretería Centro me devolvió 5.000", D);
  assert.deepEqual([dev.que, dev.inicial.concepto, dev.inicial.proveedor_id], ["ingreso", "devolucion_proveedor", "7"]);
  assert.deepEqual(e("vendí retazos 3.000"), ["ingreso", "retazos", "3000"]);
  assert.deepEqual(e("recibí 4.000"), ["ingreso", null, "4000"], "no cae solo en Otros ingresos");
});

test("entre cajas: la otra caja por nombre o por quien la tiene", () => {
  assert.deepEqual(e("recibí 100.000 de la caja fuerte"), ["recibi", "f", "100000"]);
  assert.deepEqual(e("Tadeo me dio 100.000"), ["recibi", null, "100000"], "tiene dos cajas: se pregunta cuál");
  assert.deepEqual(e("le pasé 20.000 a Mayco"), ["pasar", "m", "20000"]);
  assert.deepEqual(e("recibí 4.000 de la caja fuerte", { ...D, origenes: [] }), ["ingreso", null, "4000"]);
  assert.equal(e("hola que tal"), null);
  assert.equal(e(""), null);
});

test("ayer pone la fecha y el resumen lo dice", () => {
  const r = entenderMiCaja("ayer gasté 500 en café", D);
  assert.equal(r.inicial.fecha, "2026-12-22");
  assert.deepEqual(r.resumen, ["➖ Gasté", "Limpieza y cafetería", "$ 500", "ayer"]);
});

test("lo que más cargás — dos veces o más, de cada lado", () => {
  const m = [{ concepto: "Luz", sale: 1 }, { concepto: "Luz", sale: 1 }, { concepto: "Gas", sale: 1 }, { concepto: "Transferencia entre cajas", entra: 1 }, { concepto: "Transferencia entre cajas", entra: 1 }];
  assert.deepEqual(frecuentesMiCaja(m, D).map((x) => [x.que, x.concepto]), [["gasto", "luz"]]);
});

function abrir(movimientos = []) {
  const enviados = [];
  global.fetch = async (_u, o = {}) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  const datos = { hoy: HOY, conceptos: { gastos: D.gastos, ingresos: D.ingresos }, clientes: D.clientes, proveedores: D.proveedores, cajas: [{ cuenta: "x", nombre: "Mi Caja", moneda: "ARS", saldo: 0, para_revisar: 0, movimientos, destinos: D.destinos, origenes: D.origenes }] };
  render(<MiCaja datos={datos} onClose={() => {}} onCambio={() => {}} />);
  return enviados;
}
const contar = (t) => fireEvent.change(screen.getByLabelText("Qué pasó, con tus palabras"), { target: { value: t } });

test("pantalla — contarlo abre el formulario con todo puesto; nada se graba hasta Guardar", async () => {
  const enviados = abrir();
  contar("gasté 5.000 en nafta");
  assert.match(screen.getByRole("group", { name: "Lo que entendí" }).textContent, /Gasté · Combustible · \$ 5\.000/);
  fireEvent.click(screen.getByRole("button", { name: "Seguir con esto" }));
  assert.equal(screen.getByLabelText("Importe").value, "5000");
  assert.equal(enviados.length, 0);
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual([enviados[0].clase, enviados[0].concepto, enviados[0].importe, enviados[0].fecha, enviados[0].descripcion], ["gasto", "combustible", 5000, HOY, "gasté 5.000 en nafta"]);
});

test("pantalla — un pase contado va al pase, no a un gasto", async () => {
  const enviados = abrir();
  contar("le pasé 20.000 a Mayco");
  fireEvent.click(screen.getByRole("button", { name: "Seguir con esto" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => assert.equal(enviados.length, 1));
  assert.deepEqual([enviados[0].accion, enviados[0].hacia, enviados[0].importe], ["pasar", "m", 20000]);
});

test("pantalla — de a una pregunta: el importe aparece después de en qué, y se puede cambiar", () => {
  abrir();
  contar("xyz");
  assert.ok(screen.getByText(/No lo entendí/));
  fireEvent.click(screen.getByText("➖ Gasté"));
  assert.ok(!screen.queryByLabelText("Importe"));
  assert.ok(!screen.queryByRole("button", { name: "Guardar" }));
  fireEvent.click(screen.getByRole("button", { name: "Combustible" }));
  assert.ok(screen.getByLabelText("Importe"));
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "700" } });
  fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
  fireEvent.click(screen.getByRole("button", { name: "Fletes y envíos" }));
  assert.equal(screen.getByLabelText("Importe").value, "700", "no pierde lo escrito");
});

test("pantalla — lo que más cargás abre con el concepto puesto; el siguiente arranca limpio", () => {
  abrir([{ id: 1, fecha: HOY, concepto: "Luz", sale: 5 }, { id: 2, fecha: HOY, concepto: "Luz", sale: 5 }]);
  fireEvent.click(screen.getByRole("button", { name: "− Luz" }));
  assert.ok(screen.getByLabelText("Importe"));
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  fireEvent.click(screen.getByText("➖ Gasté"));
  assert.ok(!screen.queryByLabelText("Importe"));
});

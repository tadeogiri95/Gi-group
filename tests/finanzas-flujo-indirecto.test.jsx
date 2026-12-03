// tests/finanzas-flujo-indirecto.test.jsx — Flujo de caja, parte 2 del
// pedido del 3/12: "Del resultado a la caja" (método indirecto).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { flujoIndirecto, controlIndirecto, lineaIndirecto, puenteResultados, claseGestion } from "../app/lib/finanzasFlujoIndirecto.js";
import { flujoReal } from "../app/lib/finanzasFlujo.js";
import { informeFlujo } from "../app/lib/finanzasInformesSueltos.js";
import DelResultadoALaCaja, { rangoDeMeses } from "../app/components/FinanzasFlujoIndirecto.jsx";

afterEach(() => cleanup());

const BANCO = "01.01.01.003.002";
const USD = "01.01.01.002.001";
const PF = "01.01.01.004.001";
const CLIENTES = "01.01.02.001.001";
const IVA_CF = "01.01.03.001.001";
const STOCK = "01.01.04.001.001";
const MAQUINA = "01.02.02.001.001";
const AMORT_ACUM = "01.02.02.009.001";
const PROVEEDORES = "02.01.02.001.001";
const PRESTAMO = "02.01.01.001.001";
const DIVIDENDOS = "03.03.01.001";
const VENTAS = "04.01.01.001";
const AMORTIZACION = "05.04.01.001";
const SUELDOS = "05.01.01.001";
const TES = [{ cuenta: BANCO, moneda: "ARS", tipo: "banco" }, { cuenta: USD, moneda: "USD", tipo: "caja" }, { cuenta: PF, moneda: "ARS", tipo: "plazo_fijo" }];
const CUENTAS = [
  { codigo: IVA_CF, nombre: "IVA Credito Fiscal" }, { codigo: PROVEEDORES, nombre: "Proveedores" }, { codigo: VENTAS, nombre: "Ventas" },
  { codigo: CLIENTES, nombre: "Clientes" }, { codigo: MAQUINA, nombre: "Maquinarias" },
];
const op = (fecha, tipo, debe, haber, total, extra = {}) => ({ fecha, tipo, cuenta_debe: debe, cuenta_haber: haber, total, total_ars: total, ...extra });
const OPS = [
  op("2026-10-01", "APERTURA", BANCO, "03.01.01.001", 50000),
  // Noviembre
  op("2026-11-02", "VENTA", CLIENTES, VENTAS, 30000), // vendido, sin cobrar
  op("2026-11-05", "COBRO", BANCO, CLIENTES, 20000), // cobró una parte
  op("2026-11-06", "COMPRA MP", STOCK, PROVEEDORES, 12100, { neto: 10000, iva: 2100 }), // compra con IVA, sin pagar
  op("2026-11-07", "PAGO PROVEEDOR", PROVEEDORES, BANCO, 5000),
  op("2026-11-08", "PAGO SUELDO", SUELDOS, BANCO, 4000),
  op("2026-11-10", "COMPRA MAQUINA", MAQUINA, BANCO, 8000),
  op("2026-11-30", "AMORTIZACION", AMORTIZACION, AMORT_ACUM, 500), // no mueve plata
  op("2026-11-15", "PLAZO FIJO", PF, BANCO, 10000),
  op("2026-11-16", "PRESTAMO", BANCO, PRESTAMO, 15000),
  op("2026-11-20", "DIVIDENDOS", DIVIDENDOS, BANCO, 1000),
  op("2026-11-21", "COMPRA DOLARES", USD, BANCO, 2000, { moneda: "USD", total: 2, total_ars: 2000 }),
  op("2026-11-22", "PAGO SUELDO", SUELDOS, BANCO, 999, { estado: "para_revisar" }),
];
const MESES = ["2026-11"];
const TIPOS = [{ codigo: "COMPRA MP", grupo: "Compras" }];

test("cada cuenta a su renglón", () => {
  const inv = new Map([[PF, "INV_PLAZOS_FIJOS"]]);
  assert.equal(lineaIndirecto(PF, inv), "INV_FIN");
  assert.equal(lineaIndirecto("01.01.05.001", inv), "INV_FIN");
  assert.equal(lineaIndirecto(MAQUINA, inv), "INV_BIENES");
  assert.equal(lineaIndirecto(PRESTAMO, inv), "FIN_DEUDAS");
  assert.equal(lineaIndirecto(DIVIDENDOS, inv), "FIN_PN");
  assert.equal(lineaIndirecto(CLIENTES, inv), "CT|01.01.02");
  assert.deepEqual(rangoDeMeses(["2026-01", "2026-02"]), { desde: "2026-01-01", hasta: "2026-02-28" });
});

test("del resultado a la caja — resultado, no erogables, capital de trabajo, inversión y financiación", () => {
  const ind = flujoIndirecto({ ops: OPS, tesoreria: TES, cuentas: CUENTAS, tipos: TIPOS, meses: MESES });
  const fila = (id) => ind.filas.find((f) => f.id === id);
  // Resultado: ventas 30000 − sueldos 4000 − amortización 500
  assert.deepEqual(fila("OPE|RES").valores, [25500]);
  assert.deepEqual(fila("OPE|NOEROG").valores, [500], "la amortización se suma: no movió plata");
  assert.deepEqual(fila("OPE|CT|01.01.02").valores, [-10000], "clientes subió: vendiste más de lo que cobraste");
  assert.match(fila("OPE|CT|01.01.02").nombre, /Créditos por ventas: subió/);
  assert.deepEqual(fila("OPE|CT|01.01.04").valores, [-10000], "el stock subió");
  assert.deepEqual(fila("OPE|CT|01.01.03").valores, [-2100], "el IVA crédito, a su cuenta");
  assert.deepEqual(fila("OPE|CT|02.01.02").valores, [7100], "proveedores subió: compraste sin pagar todo");
  assert.match(fila("OPE|CT|02.01.02").nombre, /Deudas comerciales.*: subió/);
  assert.deepEqual(fila("OPE").valores, [11000]);
  assert.deepEqual(fila("INV|INV_FIN").valores, [-10000], "el plazo fijo es una inversión");
  assert.deepEqual(fila("INV|INV_BIENES").valores, [-8000], "la máquina, sin la amortización");
  assert.deepEqual(fila("FIN|FIN_DEUDAS").valores, [15000]);
  assert.deepEqual(fila("FIN|FIN_PN").valores, [-1000]);
  // El detalle por cuenta, para abrir el Mayor
  assert.equal(fila(`OPE|RES|${VENTAS}`).nombre, `${VENTAS} · Ventas`);
  assert.equal(fila(`OPE|RES|${VENTAS}`).cuenta, VENTAS);
  // Comprar dólares es entre cajas propias: no aparece
  assert.equal(ind.filas.some((f) => f.nombre.includes("USD")), false);
  // 11000 − 18000 + 14000 = 7000
  assert.deepEqual(ind.variacion, [7000]);
  const real = flujoReal({ ops: OPS, tesoreria: TES, cuentas: CUENTAS, meses: MESES });
  const c = controlIndirecto(ind, real.monedas.TOTAL);
  assert.deepEqual(c.explicado, [7000]);
  assert.equal(c.cuadra, true, "cierra con el flujo (todo en pesos)");
  assert.equal(c.apertura, 50000);
  assert.deepEqual(c.cierre, [57000]);
  // Si el flujo dice otra cosa, se ve la diferencia
  assert.equal(controlIndirecto(ind, { apertura: 0, neto: [7100], cierre: [7100] }).cuadra, false);
});

test("pantalla — del resultado a la caja, con el Mayor de cada cuenta", async () => {
  const ind = flujoIndirecto({ ops: OPS, tesoreria: TES, cuentas: CUENTAS, tipos: TIPOS, meses: MESES });
  const real = flujoReal({ ops: OPS, tesoreria: TES, cuentas: CUENTAS, meses: MESES });
  const indirecto = { ...ind, control: controlIndirecto(ind, real.monedas.TOTAL) };
  let pedido = "";
  global.fetch = async (u) => { pedido = String(u); return new Response(JSON.stringify({ mayor: { renglones: [{ op: { fecha: "2026-11-02", tipo: "VENTA", descripcion: "Hotel" }, debe: 0, haber: 30000 }], recortado: false } }), { status: 200 }); };
  render(<DelResultadoALaCaja ind={indirecto} conDetalle />);
  assert.ok(screen.getByText(/Del resultado a la caja/));
  assert.ok(screen.getByText(/Más: lo que no movió plata/));
  assert.ok(screen.getByText(/✓ Cierra/));
  fireEvent.click(screen.getByRole("button", { name: `${VENTAS} · Ventas` }));
  assert.ok(await screen.findByText("VENTA · Hotel"));
  assert.match(pedido, /cuenta=04\.01\.01\.001&desde=2026-11-01&hasta=2026-11-30/);
  // PDF y Excel: en su propia hoja, con su signo
  const inf = informeFlujo({ ...real, indirecto }, "ARS", { conDetalle: false });
  const html = inf.html();
  assert.match(html, /Del resultado a la caja \(todo en pesos\)/);
  assert.match(html, /Cierra: el resultado/);
  assert.doesNotMatch(html, /04\.01\.01\.001 · Ventas/, "sin el detalle, como en la pantalla");
  const hojas = inf.hojas();
  const hoja = hojas.find((h) => h.nombre === "Del resultado a la caja");
  assert.ok(hoja);
  const fila = hoja.filas.find((f) => String(f[0]?.v ?? f[0]).includes("Plazos fijos, FCI y títulos"));
  assert.equal(fila[1].v, -10000, "con su signo");
});

test("del resultado de gestión al del libro (parte 3)", () => {
  const cuentas = [...CUENTAS.filter((c) => c.codigo !== VENTAS), { codigo: VENTAS, nombre: "Ventas", linea_eerr: "ING_ENT" }, { codigo: SUELDOS, nombre: "Sueldos", linea_eerr: "GO_ADM_SUE" }, { codigo: AMORTIZACION, nombre: "Amortizaciones", linea_eerr: "GO_ADM_AMO" }];
  assert.equal(claseGestion({ codigo: VENTAS, nombre: "Ventas", linea_eerr: "ING_ENT" }), "ENT");
  assert.equal(claseGestion({ codigo: "05.02", nombre: "Materias primas consumidas", linea_eerr: "CMV_MAT" }), "MAT");
  assert.equal(claseGestion({ codigo: "04.09", nombre: "Ventas sin entregar", linea_eerr: "ING_VTA" }), "FUERA");
  assert.equal(claseGestion({ codigo: "05.09", nombre: "Sin renglón" }), "FUERA");
  assert.equal(claseGestion({ codigo: SUELDOS, nombre: "Sueldos", linea_eerr: "GO_ADM_SUE" }), "IGUAL");
  const ind = flujoIndirecto({ ops: OPS, tesoreria: TES, cuentas, tipos: TIPOS, meses: MESES });
  assert.equal(ind.filas.find((f) => f.cuenta === VENTAS).gestion, "ENT");
  // Gestión: entregas del Plan 40000 (una OT terminada no está en el libro), materiales 30 %, sueldos y amortización iguales
  const gestion = {
    meses: MESES,
    filas: [
      { tipo: "linea", seccion: "ING", grupo: "ENT", valores: [40000] },
      { tipo: "linea", seccion: "CMV", grupo: "MAT", valores: [12000] },
      { tipo: "linea", seccion: "ADM", grupo: "ADM", valores: [4500] },
      { tipo: "resultado", id: "RDO_NETO", valores: [23500] },
    ],
  };
  const p = puenteResultados({ gestion, indirecto: ind });
  const v = (id) => p.filas.find((f) => f.id === id)?.total;
  assert.equal(v("GESTION"), 23500);
  assert.equal(v("ENT"), -10000, "la OT del Plan que el libro no tiene");
  assert.equal(v("MAT"), 12000, "gestión estima materiales; el libro no tiene costo de materiales");
  assert.equal(p.filas.some((f) => f.id === "OTRAS"), false, "sin otras diferencias");
  assert.equal(v("LIBRO"), 25500);
  assert.equal(puenteResultados({ gestion: { ...gestion, meses: ["2026-10"] }, indirecto: ind }), null, "otros meses: sin puente");
  // En la pantalla, arriba del cuadro
  const real = flujoReal({ ops: OPS, tesoreria: TES, cuentas, meses: MESES });
  const indirecto = { ...ind, control: controlIndirecto(ind, real.monedas.TOTAL) };
  render(<DelResultadoALaCaja ind={indirecto} puente={p} conDetalle />);
  assert.ok(screen.getByText("Del resultado de gestión al del libro"));
  assert.ok(screen.getByText(/Costo de materiales: lo que estima gestión/));
  const html = informeFlujo({ ...real, indirecto, puente: p }, "ARS").html();
  assert.match(html, /Del resultado de gestión al del libro/);
  assert.ok(informeFlujo({ ...real, indirecto, puente: p }, "ARS").hojas().some((h) => h.nombre === "Gestión vs libro"));
});

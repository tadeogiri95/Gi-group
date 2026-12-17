// tests/finanzas-cargar.test.jsx — etapa 3 de la auditoría de Finanzas
// integrada (14/11): el botón ➕ Cargar abre siempre el mismo formulario de
// cada documento, completado con lo que se sabe (la caja, la persona).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import BotonCargar, { DOCUMENTOS } from "../app/components/FinanzasCargar.jsx";
import FinanzasInicio from "../app/components/FinanzasInicio.jsx";

afterEach(() => cleanup());

const CAJA = { cuenta: "01.01.01.001.001.01", nombre: "Caja Principal", tipo: "caja", moneda: "ARS", activa: true };
const BANCO = { cuenta: "01.01.01.003.002", nombre: "Banco Credicoop", tipo: "banco", moneda: "ARS", activa: true };
const LISTAS = {
  tipos: [{ codigo: "SERVICIOS", nombre: "Servicios", grupo: "GASTOS", cuenta_debe: "05.02.01", cuenta_haber: "01.01.01.001.001", activo: true }],
  cuentas: [{ codigo: "05.02.01", nombre: "Servicios", activa: true }], tesoreria: [CAJA, BANCO], proveedores: [{ id: 5, nombre: "ACERCO S A", activo: true }],
  proyectos: [], centros: [], operaciones: [],
};
const CLIENTES = { tesoreria: [CAJA, BANCO], proyectos: [], clientes: [{ id: 7, nombre: "HOTEL NORTE", activo: true }, { id: 8, nombre: "VIEJO", activo: true, unido_a: 7 }], operaciones: [], cuentas: [] };

const posts = [];
function mock() {
  const pedidos = [];
  posts.length = 0;
  global.fetch = async (url, o) => {
    const u = String(url);
    pedidos.push(u);
    if (u.includes("/api/finanzas/cheques")) {
      if (o?.method === "POST") { posts.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
      return new Response(JSON.stringify({ cheques: [], tesoreria: [CAJA, BANCO], proveedores: LISTAS.proveedores, clientes: CLIENTES.clientes }), { status: 200 });
    }
    if (u.includes("/api/finanzas/clientes")) return new Response(JSON.stringify(CLIENTES), { status: 200 });
    if (u.includes("/api/finanzas/inicio")) return new Response(JSON.stringify({ saldo: { ARS: 0, USD: 0 }, mes: { entro: 0, salio: 0 }, pendientes: [] }), { status: 200 });
    return new Response(JSON.stringify(LISTAS), { status: 200 });
  };
  return pedidos;
}

test("A4 ➕ Registrar — seis preguntas grandes; cada una abre sus respuestas y están todos los documentos", async () => {
  mock();
  render(<BotonCargar />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  await screen.findByRole("dialog", { name: "➕ Registrar: ¿qué pasó?" });
  const preguntas = ["Pagué algo", "Cobré algo", "Llegó una factura", "Moví plata", "Cheque", "Ajuste contable"];
  for (const p of preguntas) assert.ok(screen.getByRole("button", { name: p }), p);
  const vistos = new Set();
  for (const p of preguntas) {
    fireEvent.click(screen.getByRole("button", { name: p }));
    for (const d of DOCUMENTOS) if (screen.queryByText(`${d.icono} ${d.nombre}`)) vistos.add(d.id);
    fireEvent.click(screen.getByRole("button", { name: "← Otra pregunta" }));
  }
  assert.deepEqual([...vistos].sort(), DOCUMENTOS.map((d) => d.id).sort(), "todo lo de antes sigue estando");
});

test("➕ Cargar — cobro: primero el cliente (sin los unidos), después el mismo Cobrar de la ficha, con la caja puesta", async () => {
  mock();
  render(<BotonCargar contexto={{ caja: CAJA.cuenta }} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cobré algo" }));
  fireEvent.click(screen.getByText("💵 Cobro de un cliente"));
  const sel = await screen.findByLabelText("Cliente que pagó");
  assert.equal([...sel.querySelectorAll("option")].some((o) => o.textContent === "VIEJO"), false, "el unido no aparece");
  fireEvent.change(sel, { target: { value: "HOTEL NORTE" } });
  fireEvent.click(screen.getByRole("button", { name: "Seguir" }));
  await screen.findByRole("dialog", { name: "Cobrar a HOTEL NORTE" });
  assert.equal(screen.getByLabelText("Dónde entró 1").value, "Caja Principal", "desde una caja, entra en esa caja");
  assert.equal(screen.getByRole("button", { name: "Efectivo" }).getAttribute("aria-pressed"), "true");
});

test("➕ Cargar — con un solo documento abre su formulario directo, con el proveedor puesto", async () => {
  mock();
  render(<BotonCargar documentos={["gasto"]} contexto={{ proveedorId: 5 }}>🧾 Factura o gasto</BotonCargar>);
  fireEvent.click(screen.getByRole("button", { name: "🧾 Factura o gasto" }));
  await waitFor(() => assert.equal(screen.getByLabelText("Proveedor del gasto").value, "ACERCO S A"));
});

test("➕ Cargar — en la ficha del proveedor el pago abre el suyo (con sus facturas pendientes)", async () => {
  const pedidos = mock();
  let pago = 0;
  render(<BotonCargar contexto={{ proveedorId: 5 }} onPago={() => { pago++; }} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Pagué algo" }));
  fireEvent.click(screen.getByText("💸 Pagos"));
  assert.equal(pago, 1);
  assert.equal(pedidos.length, 0, "no lee nada: lo abre la ficha");
});

test("➕ Cargar — entre cajas es el mismo Pasar plata, saliendo de la caja elegida", async () => {
  mock();
  render(<BotonCargar contexto={{ caja: BANCO.cuenta }} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Moví plata" }));
  fireEvent.click(screen.getByText("⇄ Entre cajas y bancos"));
  await waitFor(() => assert.equal(screen.getByLabelText("Sale de").value, "Banco Credicoop"));
});

test("Inicio de Finanzas — ➕ Cargar arriba de todo", async () => {
  mock();
  render(<FinanzasInicio opciones={[]} onIr={() => {}} />);
  assert.ok(screen.getByRole("button", { name: "➕ Registrar" }));
  assert.ok(screen.getByText(/siempre desde acá/));
});

test("C1 ➕ Cargar — cheque propio desde un banco: el mismo formulario de Cheques, con el banco y el proveedor puestos", async () => {
  mock();
  render(<BotonCargar contexto={{ caja: BANCO.cuenta, proveedorId: 5 }} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cheque" }));
  fireEvent.click(screen.getByText("🏦 Cheque propio a un proveedor"));
  await screen.findByRole("dialog", { name: "Cheque propio a un proveedor" });
  assert.equal(screen.getByLabelText("Banco que lo debita").value, "Banco Credicoop");
  assert.equal(screen.getByLabelText("Proveedor").value, "ACERCO S A");
});

test("C1 ➕ Cargar — cheque recibido: se guarda por Cheques con número de operación", async () => {
  mock();
  let hechos = 0;
  render(<BotonCargar documentos={["cheque_tercero"]} contexto={{ cliente: { id: 7, nombre: "HOTEL NORTE" } }} onHecho={() => { hechos++; }}>🏦 Cheque</BotonCargar>);
  fireEvent.click(screen.getByRole("button", { name: "🏦 Cheque" }));
  await screen.findByRole("dialog", { name: "Cheque recibido" });
  assert.equal(screen.getByLabelText("Cliente que lo dio").value, "HOTEL NORTE");
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "1500" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cheque" }));
  await waitFor(() => assert.equal(hechos, 1));
  assert.equal(posts[0].accion, "crear");
  assert.equal(posts[0].cheque.clase, "tercero");
  assert.equal(posts[0].cheque.cliente_id, 7);
  assert.ok(posts[0].op_id, "lleva número de operación");
});

test("C3 ➕ Cargar — el asiento del Mayor está en el mismo Cargar y desde una cuenta la pone en el debe", async () => {
  mock();
  render(<BotonCargar contexto={{ cuenta: "05.02.01" }} />);
  fireEvent.click(screen.getByRole("button", { name: "➕ Registrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Ajuste contable" }));
  fireEvent.click(screen.getByRole("button", { name: /Asiento de registro o de ajuste/ }));
  await screen.findByRole("dialog", { name: "＋ Asiento de registro o de ajuste" });
  assert.equal(screen.getByLabelText("Cuenta del debe").value, "05.02.01 · Servicios");
});

test("C4 ➕ Cargar — en la ficha del proveedor, 🏦 Cheque abre el cheque propio con el proveedor puesto", async () => {
  mock();
  render(<BotonCargar documentos={["cheque_propio"]} contexto={{ proveedorId: 5 }}>🏦 Cheque</BotonCargar>);
  fireEvent.click(screen.getByRole("button", { name: "🏦 Cheque" }));
  await screen.findByRole("dialog", { name: "Cheque propio a un proveedor" });
  assert.equal(screen.getByLabelText("Proveedor").value, "ACERCO S A");
});

test("C5 ➕ Cargar — con solo «otra» (Sueldos: cargas sociales) abre directo el formulario general", async () => {
  mock();
  render(<BotonCargar documentos={["otra"]}>＋ Cargas sociales u otro pago</BotonCargar>);
  fireEvent.click(screen.getByRole("button", { name: "＋ Cargas sociales u otro pago" }));
  assert.ok(await screen.findByRole("dialog", { name: "Nueva operación" }));
});

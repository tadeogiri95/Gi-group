// tests/comercial-clientes.test.jsx — 🤝 Comercial (N2, auditoría 12/12):
// Presupuestos y Clientes en un botón, el primero de la cadena de valor.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { resumirClientes, buscarClientes, detallePresupuestos } from "../app/lib/clientesComercial.js";
import { opcionesBoton, BOTONES_GESTION } from "../app/lib/menuGestion.js";
import { getItems } from "../app/components/nav/BottomNav.jsx";

const { default: ClientesComercial } = await import("../app/components/ClientesComercial.jsx");
const { default: BotonGestionScreen } = await import("../app/components/screens/BotonGestionScreen.jsx");
const { AuthContext } = await import("../app/context/AuthContext.jsx");

afterEach(() => cleanup());

const CLIENTES = [
  { clave: "c-1", cliente_id: 1, nombre: "Aguilar Cecilia", cuit: "27-11111111-1", telefono: "11 5555-1234", email: "ceci@ejemplo.com" },
  { clave: "c-2", cliente_id: 2, nombre: "Gastaudo" },
  { clave: "p-3", cliente_id: null, nombre: "Pérez Obras" },
];
const PRESUPUESTOS = [
  { id: 1, codigo: "P-2026-225-1", cliente: "Aguilar Cecilia", fecha: "2026-11-27", estado: "aprobado", total: 1000 },
  { id: 2, codigo: "P-2026-226-1", cliente: "aguilar cecilia", fecha: "2026-12-05", estado: "enviado", total: 500 },
  { id: 3, codigo: "P-2026-227-1", cliente: "Ramírez", fecha: "2026-12-01", estado: "borrador", total: 10 },
];

test("resumen — cada cliente con sus presupuestos, abiertos, aprobados y el último; primero el más reciente", () => {
  const r = resumirClientes(CLIENTES, PRESUPUESTOS);
  assert.deepEqual(r.map((c) => c.nombre), ["Aguilar Cecilia", "Ramírez", "Gastaudo", "Pérez Obras"]);
  const ceci = r[0];
  assert.equal(ceci.cantidad, 2, "se une por nombre sin mayúsculas");
  assert.equal(ceci.abiertos, 1);
  assert.equal(ceci.aprobados, 1);
  assert.equal(ceci.totalAprobado, 1000);
  assert.deepEqual(ceci.ultimo, { codigo: "P-2026-226-1", fecha: "2026-12-05", estado: "enviado" });
  assert.equal(r[1].soloPresupuesto, true, "el que solo figura en un presupuesto también aparece");
  assert.equal(detallePresupuestos(ceci), "2 presupuestos · 1 abierto · 1 aprobado");
  assert.equal(detallePresupuestos(r[2]), "Sin presupuestos todavía");
  assert.deepEqual(buscarClientes(r, "perez").map((c) => c.nombre), ["Pérez Obras"], "sin tildes");
  assert.deepEqual(buscarClientes(r, "5555").map((c) => c.nombre), ["Aguilar Cecilia"], "por teléfono");
});

test("menú — Comercial junta Presupuestos y Clientes y va segundo en la barra", () => {
  assert.equal(BOTONES_GESTION.presupuestos.label, "Comercial");
  const empresa = { modulos: ["proyectos", "presupuestos"] };
  assert.deepEqual(opcionesBoton("presupuestos", empresa, { rol: "administrativo" }).map((o) => o.label), ["Presupuestos", "Clientes"]);
  assert.deepEqual(getItems("administrativo", 0, empresa.modulos).map((i) => i.label).slice(0, 2), ["Inicio", "Comercial"]);
});

function mockApi() {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/api/presupuestos?clientes=1"), respond: () => ({ status: 200, body: { ok: true, clientes: CLIENTES } }) },
    { match: (u) => u.includes("/api/presupuestos"), respond: () => ({ status: 200, body: { ok: true, presupuestos: PRESUPUESTOS, siguiente: { anio: 2026, numero: 228 } } }) },
  ]);
}

test("Clientes — tarjetas con contacto y presupuestos; sin cuenta corriente para quien no es el Dueño", async () => {
  mockApi();
  const vistos = [];
  render(<ClientesComercial onVerPresupuestos={(n) => vistos.push(n)} />);
  const lista = await screen.findByRole("list", { name: "Clientes" });
  const ceci = within(lista).getByText("Aguilar Cecilia").closest("li");
  assert.ok(within(ceci).getByText("2 presupuestos · 1 abierto · 1 aprobado"));
  assert.equal(within(ceci).getByRole("link", { name: /11 5555-1234/ }).getAttribute("href"), "tel:1155551234");
  assert.ok(within(ceci).getByText(/Último: P-2026-226-1 · 05\/12\/2026/));
  assert.equal(within(ceci).queryByRole("button", { name: /Cuenta corriente/ }), null);
  fireEvent.click(within(ceci).getByRole("button", { name: /Ver sus presupuestos/ }));
  assert.deepEqual(vistos, ["Aguilar Cecilia"]);
  fireEvent.change(screen.getByLabelText("Buscar cliente"), { target: { value: "gast" } });
  assert.deepEqual(within(lista).getAllByRole("listitem").length, 1);
});

test("Comercial — 'Ver sus presupuestos' abre la pestaña Presupuestos buscando ese cliente; el Dueño abre la cuenta corriente", async () => {
  mockApi();
  const ir = [];
  const empresa = { modulos: ["proyectos", "presupuestos", "finanzas"] };
  const dueno = { rol: "gerencial" };
  render(
    <AuthContext.Provider value={{ divisiones: [], usuario: dueno, empresa }}>
      <BotonGestionScreen boton="presupuestos" empresa={empresa} usuario={dueno} seccion="com-clientes" onIr={(d) => ir.push(d)} onVerPlanes={() => {}} />
    </AuthContext.Provider>
  );
  const lista = await screen.findByRole("list", { name: "Clientes" });
  const ceci = within(lista).getByText("Aguilar Cecilia").closest("li");
  fireEvent.click(within(ceci).getByRole("button", { name: /Cuenta corriente/ }));
  assert.deepEqual(ir, ["finanzas:fin-cuentas"]);
  fireEvent.click(within(ceci).getByRole("button", { name: /Ver sus presupuestos/ }));
  const buscar = await screen.findByLabelText("Buscar presupuesto");
  assert.equal(buscar.value, "Aguilar Cecilia");
  assert.ok(await screen.findByText(/P-2026-226-1 · aguilar cecilia/));
  assert.equal(screen.queryByText(/P-2026-227-1/), null);
});

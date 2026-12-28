// tests/clientes-cuit.test.jsx — 28/12, cambio 8 del plan de integración: el
// CUIT del cliente se completa solo, con lo que ya traen las facturas de venta
// del S.O.S y el texto del banco de los cobros.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { conGuiones, cuitValido, cuitsParaCompletar, facturasConCuit } from "../app/lib/clientesCuit.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/clientes/route.js");
const { default: ClientesNombres } = await import("../app/components/ClientesNombres.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const DEU = "01.01.02.001.001";
const COOP = { id: 1, nombre: "Cooperativa de Electricidad de Venado Tuerto Ltda.", alias: [], activo: true, cuit: null, telefono: "3462-1", notas: "" };
const BAU = { id: 3, nombre: "DISTRIBUIDORA BAUDRACCO S.A.", alias: ["BAUDRACCO"], activo: true, cuit: "" };
const CON = { id: 4, nombre: "Maderas Sur", alias: [], activo: true, cuit: "30-11111111-8" };
const MUNI = { id: 5, nombre: "Municipalidad de Venado Tuerto", alias: [], activo: true };
const VIEJO = { id: 6, nombre: "Coop. Venado", alias: [], activo: false, unido_a: 1 };
const CLIENTES = [COOP, BAU, CON, MUNI, VIEJO];
const cobro = (id, cliente_id, descripcion, extra = {}) => ({ id, fecha: "2026-12-01", cliente_id, descripcion, total_ars: 1000, cuenta_debe: "BANCO", cuenta_haber: DEU, ...extra });

test("cuitValido: 11 números con el dígito verificador bien", () => {
  assert.ok(cuitValido("30-54563425-9"));
  assert.ok(cuitValido("30717953866"));
  assert.equal(cuitValido("30545634250"), false, "dígito verificador mal");
  assert.equal(cuitValido("12345678901"), false, "no empieza como un CUIT");
  assert.equal(cuitValido("3054563425"), false);
  assert.equal(conGuiones("30545634259"), "30-54563425-9");
});

test("cuitsParaCompletar: de las facturas del S.O.S y del banco, solo si es de un único cliente sin CUIT", () => {
  const facturas = [
    { cuit: "30545634259", nombre: "COOPERATIVA DE ELECTRICIDAD DE VENADO TUERTO LTDA" },
    { cuit: "30545634259", nombre: "Cooperativa de Electricidad de Venado Tuerto Ltda." },
    { cuit: "30111111118", nombre: "Municipalidad de Venado Tuerto" }, // ya es de Maderas Sur
    { cuit: "30545634250", nombre: "Municipalidad de Venado Tuerto" }, // mal escrito
  ];
  const operaciones = [
    cobro(1, 3, "TRANSF 30717953866-FAC-DISTRIBUIDORA BAUDRACCO SA CBU 0110"),
    cobro(2, null, "TRANSF 30717953866-FAC-DISTRIBUIDORA BAUDRACCO SA", { entidad: "Baudracco" }),
    cobro(3, 6, "TRANSF 30999999995-VAR-GI GROUP"), // por el unido llega a la cooperativa
    cobro(4, 5, "TRANSF 30999999995-VAR-GI GROUP"), // … y también a la municipalidad: no se sabe de quién es
    cobro(5, 5, "TRANSF 30717953866-FAC-X", { anulada_at: "2026-12-02" }),
  ];
  const items = cuitsParaCompletar({ clientes: CLIENTES, operaciones, facturas });
  assert.deepEqual(items.map((x) => [x.cliente.id, x.cuit, x.facturas, x.banco, x.tipo]), [
    [1, "30545634259", 2, 0, "cuit"],
    [3, "30717953866", 0, 2, "cuit"],
  ]);
  // "No es" guardado
  assert.deepEqual(cuitsParaCompletar({ clientes: CLIENTES, operaciones, facturas, noEs: ["c1|e30545634259"] }).map((x) => x.cliente.id), [3]);
  // Dos CUIT distintos para el mismo cliente: no se propone ninguno
  const dos = cuitsParaCompletar({ clientes: CLIENTES, operaciones: [cobro(1, 3, "30717953866-FAC-A"), cobro(2, 3, "20123456786-FAC-B")] });
  assert.deepEqual(dos, []);
  // Si el cliente ya tiene CUIT, nada
  assert.deepEqual(cuitsParaCompletar({ clientes: [{ ...BAU, cuit: "30-71795386-6" }], operaciones: [cobro(1, 3, "30717953866-FAC-A")] }), []);
});

test("facturasConCuit: solo CUIT y nombre, sin repetir", () => {
  const valor = { facturas: [{ cuit: "30545634259", nombre: "COOP", total: 5 }, { cuit: "30545634259", nombre: "COOP" }, { cuit: "", nombre: "SIN" }, { cuit: "30111111118", nombre: "" }] };
  assert.deepEqual(facturasConCuit(valor), [{ cuit: "30545634259", nombre: "COOP" }]);
  assert.deepEqual(facturasConCuit(null), []);
});

// ─── Servidor ───

test("/api/finanzas/clientes GET — trae los CUIT de las facturas de venta del S.O.S", async () => {
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u) => ({ status: 200, body: u.includes("finanzas_sos_ventas") ? [{ valor: { facturas: [{ cuit: "30-54563425-9", nombre: "COOPERATIVA", total: 1 }] } }] : [] }),
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: [{ codigo: DEU, nombre: "Deudores Por Ventas", activa: true }] }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: [COOP] }) },
    { match: (u) => u.includes("/rest/v1/"), respond: () => ({ status: 200, body: [] }) },
  ]);
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol: "gerencial" });
  const res = await api.GET(new Request("http://localhost/api/finanzas/clientes", { headers: { Authorization: `Bearer ${token}` } }));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).cuits_facturas, [{ cuit: "30545634259", nombre: "COOPERATIVA" }]);
});

// ─── Pantalla ───

test("Clientes — 🔎 la bandeja propone el CUIT que falta: Guardar lo pone con guiones y 'No es' se guarda", async () => {
  const datos = { clientes: [COOP, BAU], operaciones: [cobro(1, 3, "30717953866-FAC-BAUDRACCO")], cuits_facturas: [{ cuit: "30545634259", nombre: COOP.nombre }], no_es: [] };
  const enviados = [];
  global.fetch = async (url, o = {}) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  let cambios = 0;
  render(<ClientesNombres datos={datos} saldos={[]} onCambio={() => { cambios += 1; }} />);
  fireEvent.click(screen.getByRole("button", { name: /¿Quién es este nombre\? \(2\)/ }));
  const lista = screen.getByRole("list", { name: "Nombres para revisar" });
  assert.ok(within(lista).getByText("30-54563425-9"));
  assert.ok(within(lista).getByText(/1 factura del S\.O\.S/));
  assert.ok(within(lista).getByText(/1 cobro del banco/));
  fireEvent.click(within(lista).getByRole("button", { name: `Guardar CUIT de ${COOP.nombre}` }));
  await waitFor(() => assert.equal(cambios, 1));
  assert.deepEqual(enviados[0], {
    accion: "editar", id: 1,
    cliente: { nombre: COOP.nombre, cuit: "30-54563425-9", telefono: "3462-1", email: "", notas: "", alias: [] },
  });
  fireEvent.click(within(lista).getAllByRole("button", { name: "No es" })[1]);
  await waitFor(() => assert.equal(cambios, 2));
  assert.deepEqual(enviados[1], { accion: "no_es", a: "c3", b: "e30717953866" });
});

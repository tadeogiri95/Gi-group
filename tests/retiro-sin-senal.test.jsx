// tests/retiro-sin-senal.test.jsx — E3 (auditoría 04/12): Retirar material y
// Placas cortadas sin señal quedan guardados en el celular y se mandan solos
// cuando vuelve la conexión, con el día en que se hicieron y el mismo número
// de operación (B3: si llega dos veces, se graba una).
import "./helpers/domSetup.js";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const cola = await import("../app/lib/colaOffline.js");
const { movimientoStockBody } = await import("../app/lib/schemas.ts");
const { hoyMovimiento } = await import("../app/lib/movimientosStock.js");
const { default: RetirarMaterial } = await import("../app/components/RetirarMaterial.jsx");
const { default: EstadoConexion } = await import("../app/components/EstadoConexion.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const OPERARIO = { id: EMP, rol: "operativo", empresa_id: E };
const TABLILLA = { sku: "3.3.1.6.109.2", nombre: "Tablilla 0277 negra", unidad: "MT", division: "ALUMINIO", activo: true };

function enLinea(si) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => si });
}
beforeEach(() => { localStorage.clear(); enLinea(true); });
afterEach(() => cleanup());

function mockPantalla({ movimientos = [] } = {}) {
  global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (String(url).includes("/api/stock/movimientos")) {
      movimientos.push(body);
      return new Response(JSON.stringify({ ok: true, movimiento: { id: 9, ...body, nombre: TABLILLA.nombre, unidad: "MT" } }), { status: 200 });
    }
    if (body?.path?.startsWith("articulos_stock")) return new Response(JSON.stringify({ data: [TABLILLA] }), { status: 200 });
    if (body?.path?.startsWith("proyectos")) return new Response(JSON.stringify({ data: [{ id: 1, ot: "M-7495", cliente: "Pérez" }] }), { status: 200 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  return movimientos;
}

async function retirar() {
  render(<RetirarMaterial empresaId={E} usuario={OPERARIO} onClose={() => {}} />);
  const buscar = screen.getByLabelText("Buscar artículo");
  fireEvent.focus(buscar);
  fireEvent.change(buscar, { target: { value: "tablilla" } });
  fireEvent.click(await screen.findByText("Tablilla 0277 negra"));
  fireEvent.click(await screen.findByLabelText("Retirar para la OT M-7495"));
  fireEvent.change(await screen.findByLabelText("Cantidad (MT)"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Registrar retiro"));
}

test("retiro sin señal — queda guardado con su número y el día, y avisa", async () => {
  const enviados = mockPantalla();
  enLinea(false);
  await retirar();
  await waitFor(() => assert.ok(screen.getByText(/Guardado sin señal/)));
  assert.ok(screen.getByText(/Se manda solo cuando vuelva la conexión/));
  assert.equal(enviados.length, 0, "no intentó mandarlo");
  const [op] = cola.pendientes(EMP);
  assert.equal(op.tipo, "retiro");
  assert.equal(op.url, "/api/stock/movimientos");
  assert.equal(op.body.op_id, op.op_id, "el número de operación del pedido es el de la cola");
  assert.equal(op.body.fecha, hoyMovimiento());
  assert.equal(op.body.sku, TABLILLA.sku);
  assert.equal(movimientoStockBody.safeParse(op.body).success, true, "el servidor lo acepta como viene de la cola");
});

test("retiro sin señal — al volver la conexión se manda solo, con el mismo número", async () => {
  const enviados = mockPantalla();
  enLinea(false);
  await retirar();
  await waitFor(() => assert.equal(cola.pendientes(EMP).length, 1));
  const opId = cola.pendientes(EMP)[0].op_id;
  enLinea(true);
  const r = await cola.sincronizar(EMP);
  assert.deepEqual(r, { enviadas: 1, rechazadas: 0, quedan: 0 });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].op_id, opId);
});

test("retiro con señal — va derecho y no queda nada en la cola", async () => {
  const enviados = mockPantalla();
  await retirar();
  await waitFor(() => assert.ok(screen.getByText(/✅ Registrado/)));
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].op_id, /^[0-9a-f-]{36}$/);
  assert.equal(cola.pendientes(EMP).length, 0);
});

test("aviso de conexión — nombra retiros y placas cortadas", () => {
  const ahora = new Date().toISOString();
  render(<EstadoConexion cola={{
    enLinea: false, sincronizando: false, fallidas: [], enviarAhora: () => {}, descartarFallida: () => {},
    pendientes: [
      { op_id: "a", tipo: "retiro", creado_en: ahora, body: { tipo: "consumo" } },
      { op_id: "b", tipo: "placas", creado_en: ahora, body: {} },
    ],
  }} />);
  assert.ok(screen.getByText(/Retiro .*Placas cortadas/));
});

// tests/compras-pedir-aca.test.jsx — 🛒 Pedir desde donde se ve el faltante
// (auditoría 04/12, D2): ficha del artículo (también al escanear el rótulo),
// lista de Stock y Resumen de materiales del Tablero.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { armarParaPedir, cantidadParaPedir } from "../app/lib/carritoCompras.js";

afterEach(() => cleanup());

const { PedirLista } = await import("../app/components/PedirVarios.jsx");
const { default: FichaArticulo } = await import("../app/components/FichaArticulo.jsx");

const sinOpId = (b) => { const { op_id: opId, ...resto } = b; if (/^(pedido_crear|pedidos_crear|oc_crear)$/.test(b.accion)) assert.match(String(opId), /^[0-9a-f-]{36}$/, "D2 (12/12): va con su número de operación"); return resto; };

function mockCompras(datos = {}) {
  const enviados = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u === "/api/compras") {
      const b = JSON.parse(opts.body);
      enviados.push(sinOpId(b));
      return Response.json({ ok: true, creados: b.items.length });
    }
    const path = String(JSON.parse(opts?.body || "{}").path || "");
    const tabla = path.split("?")[0];
    return Response.json({ data: datos[tabla] || [] });
  };
  return { enviados };
}

test("cantidadParaPedir — lo que sugiere la planilla; si no, lo que no alcanza; si no falta, 0", () => {
  assert.equal(cantidadParaPedir({ sugerido: 12, disponible: -3 }), 12);
  assert.equal(cantidadParaPedir({ sugerido: 0, disponible: -3.5 }), 3.5);
  assert.equal(cantidadParaPedir({ sugerido: null, disponible: 4 }), 0);
  assert.equal(cantidadParaPedir(null), 0);
});

test("armarParaPedir — descuenta lo ya pedido (pendiente o en OC) y tilda lo que hace falta", () => {
  const r = armarParaPedir(
    [{ sku: "A", nombre: "A", falta: 10 }, { sku: "B", nombre: "B", falta: 4 }, { sku: "C", nombre: "C", falta: 2 }],
    [{ sku: "A", cantidad: 3, estado: "pendiente" }, { sku: "A", cantidad: 1, estado: "en_oc" }, { sku: "B", cantidad: 5, estado: "en_oc" }, { sku: "C", cantidad: 9, estado: "anulado" }],
  );
  const por = Object.fromEntries(r.map((x) => [x.sku, x]));
  assert.deepEqual([por.A.pedido, por.A.sugerido, por.A.tildado, por.A.texto], [4, 6, true, "6"]);
  assert.deepEqual([por.B.sugerido, por.B.tildado, por.B.texto], [0, false, ""]);
  assert.equal(por.C.sugerido, 2, "el anulado no cuenta");
  const uno = armarParaPedir([{ sku: "A", falta: 1 }], [{ sku: "A", cantidad: 5 }]);
  assert.equal(uno[0].tildado, true, "un solo artículo va tildado igual: lo eligió la persona");
});

test("PedirLista — avisa lo ya pedido, pone lo que falta y manda un pedido", async () => {
  const { enviados } = mockCompras({ pedidos_compra: [{ sku: "PL18", cantidad: 2, estado: "pendiente" }] });
  render(<PedirLista renglones={[{ sku: "PL18", nombre: "Placa 18", unidad: "UN", falta: 5 }]} onCancelar={() => {}} />);
  const cant = await screen.findByLabelText("Cantidad de Placa 18");
  assert.equal(cant.value, "3");
  assert.match(screen.getByText(/ya hay 2 pedido sin llegar/).textContent, /Pedí solo si hace falta más/);
  fireEvent.click(screen.getByText("Pedir 1 material"));
  await screen.findByText(/Cargué 1 pedido/);
  assert.deepEqual(enviados, [{ accion: "pedidos_crear", items: [{ sku: "PL18", cantidad: 3 }], ot: null, para_fecha: null, notas: null }]);
});

test("PedirLista — varios: se destilda lo ya pedido y se piden los demás juntos", async () => {
  const { enviados } = mockCompras({ pedidos_compra: [{ sku: "BIS", cantidad: 50, estado: "en_oc" }] });
  render(<PedirLista renglones={[{ sku: "PL18", nombre: "Placa 18", falta: 4 }, { sku: "BIS", nombre: "Bisagra", falta: 20 }, { sku: "TOR", nombre: "Tornillo", falta: 100 }]} onCancelar={() => {}} />);
  await screen.findByLabelText("Pedir Bisagra");
  assert.equal(screen.getByLabelText("Pedir Bisagra").checked, false);
  fireEvent.click(screen.getByText("Pedir 2 materiales"));
  await screen.findByText(/Cargué 2 pedidos/);
  assert.deepEqual(enviados[0].items, [{ sku: "PL18", cantidad: 4 }, { sku: "TOR", cantidad: 100 }]);
});

const ART = { sku: "PL18", nombre: "Placa 18", unidad: "UN", stock: 2, disponible: -6, sugerido: 0, activo: true };

test("ficha — Dueño y Administración ven 🛒 Pedir con lo que falta; el operario no", async () => {
  mockCompras();
  render(<FichaArticulo sku="PL18" articulo={ART} usuario={{ rol: "operario" }} onClose={() => {}} />);
  assert.equal(screen.queryByText(/🛒 Pedir/), null);
  cleanup();
  render(<FichaArticulo sku="PL18" articulo={ART} usuario={{ rol: "administrativo" }} onClose={() => {}} />);
  fireEvent.click(screen.getByText("🛒 Pedir (faltan 6 UN)"));
  const cant = await screen.findByLabelText("Cantidad de Placa 18");
  await waitFor(() => assert.equal(cant.value, "6"));
});

test("ficha — abierta desde el botón 🛒 de Stock, ya viene pidiendo", async () => {
  mockCompras();
  render(<FichaArticulo sku="PL18" articulo={ART} usuario={{ rol: "gerencial" }} onClose={() => {}} pedirAlAbrir />);
  assert.ok(await screen.findByText("🛒 Pedir Placa 18"));
});

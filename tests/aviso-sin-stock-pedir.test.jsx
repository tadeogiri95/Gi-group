// tests/aviso-sin-stock-pedir.test.jsx — B2 (auditoría 17/12): desde el aviso
// sin stock, quien puede pedir (jefes y oficina) carga el pedido de lo que
// falta sin salir de la pantalla, con la OT puesta y sin repetir lo ya pedido.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { paraPedir, textoPedir } from "../app/lib/avisoSinStock.js";

afterEach(() => cleanup());

const { default: AvisoSinStock } = await import("../app/components/AvisoSinStock.jsx");

const BISAGRA = { sku: "1.3.2.16.155", nombre: "BISAGRA POMELA 80X62", unidad: "PZ", hay: 4, pide: 6, falta: true, ultimo_ingreso: null };
const TORNILLO = { sku: "9.9", nombre: "TORNILLO", unidad: null, hay: -2, pide: 3, falta: true, ultimo_ingreso: null };

function mockCompras(pedidos = []) {
  const enviados = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u === "/api/compras") {
      const b = JSON.parse(opts.body);
      const { op_id: _op, ...resto } = b;
      enviados.push(resto);
      return Response.json({ ok: true, creados: b.items.length });
    }
    const path = String(JSON.parse(opts?.body || "{}").path || "");
    if (path.startsWith("pedidos_compra")) return Response.json({ data: pedidos });
    return Response.json({ data: [] });
  };
  return { enviados };
}

test("paraPedir — lo que falta de cada uno (sin contar lo que hay, ni el negativo)", () => {
  assert.deepEqual(paraPedir([BISAGRA, TORNILLO]).map((r) => [r.sku, r.falta]), [["1.3.2.16.155", 2], ["9.9", 3]]);
  assert.deepEqual(paraPedir([{ ...BISAGRA, hay: 9 }]), []);
  assert.equal(textoPedir(paraPedir([BISAGRA])), "Pedir 2 PZ que faltan");
  assert.equal(textoPedir(paraPedir([{ ...BISAGRA, pide: 5 }])), "Pedir 1 PZ que falta");
  assert.equal(textoPedir(paraPedir([BISAGRA, TORNILLO])), "Pedir lo que falta de 2 artículos");
});

test("sin permiso de pedir (operario), no aparece 🛒", () => {
  render(<AvisoSinStock faltan={[BISAGRA]} onSeguir={() => {}} onVolver={() => {}} />);
  assert.equal(screen.queryByText(/Pedir 2 PZ/), null);
  assert.ok(screen.getByText(/Los tengo en la mano/));
});

test("🛒 pide lo que falta con la OT puesta; después vuelve a las opciones del retiro", async () => {
  const { enviados } = mockCompras();
  let siguio = 0;
  render(<AvisoSinStock faltan={[BISAGRA]} onSeguir={() => { siguio += 1; }} onVolver={() => {}} pedir={{ ot: "M-7495" }} />);
  fireEvent.click(screen.getByText("Pedir 2 PZ que faltan"));
  const cant = await screen.findByLabelText("Cantidad de BISAGRA POMELA 80X62");
  assert.equal(cant.value, "2");
  assert.equal(screen.getByLabelText("OT (opcional)").value, "M-7495");
  fireEvent.click(screen.getByText("Pedir 1 material"));
  await screen.findByText(/Cargué 1 pedido/);
  assert.deepEqual(enviados, [{ accion: "pedidos_crear", items: [{ sku: "1.3.2.16.155", cantidad: 2 }], ot: "M-7495", para_fecha: null, notas: null }]);
  fireEvent.click(screen.getByText("Listo"));
  await waitFor(() => assert.ok(screen.getByText(/Pedido cargado/)));
  assert.equal(screen.queryByText("Pedir 2 PZ que faltan"), null, "no se ofrece pedir de nuevo");
  fireEvent.click(screen.getByText(/Los tengo en la mano/));
  assert.equal(siguio, 1, "el retiro se sigue eligiendo aparte");
});

test("🛒 descuenta lo que ya está pedido sin llegar y lo avisa", async () => {
  mockCompras([{ sku: "1.3.2.16.155", cantidad: 2, estado: "pendiente" }]);
  render(<AvisoSinStock faltan={[BISAGRA]} onSeguir={() => {}} onVolver={() => {}} pedir={{ ot: "" }} />);
  fireEvent.click(screen.getByText("Pedir 2 PZ que faltan"));
  await screen.findByText(/ya pedido 2/);
  fireEvent.click(screen.getByText("Cancelar"));
  assert.ok(screen.getByText("Pedir 2 PZ que faltan"), "Cancelar vuelve a las opciones");
});

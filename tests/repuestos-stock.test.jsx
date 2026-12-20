// tests/repuestos-stock.test.jsx — P6 del manual de gerencia (20/12): los
// repuestos de un arreglo de máquina o de vehículo se eligen del stock y se
// retiran solos (retiro sin OT, motivo de mantenimiento, a nombre de la
// máquina o el vehículo).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { sumarRepuesto, textoRepuestos, repuestosValidos, retiroRepuestos, MAX_REPUESTOS } from "../app/lib/repuestosStock.js";
import { MOTIVOS_SIN_OT } from "../app/lib/movimientosStock.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
afterEach(() => cleanup());

const { default: RepuestosDelStock } = await import("../app/components/RepuestosDelStock.jsx");
const { FormMantenimiento } = await import("../app/components/ArreglosVehiculo.jsx");

const CORREA = { sku: "R-042", nombre: "Correa A-42", unidad: "u" };
const ACEITE = { sku: "R-100", nombre: "Aceite 15W40", unidad: "L" };

test("lista — suma sin repetir, tope y texto que queda en el arreglo", () => {
  let l = sumarRepuesto([], CORREA);
  l = sumarRepuesto(l, CORREA);
  l = sumarRepuesto(l, ACEITE, 1.5);
  assert.deepEqual(l.map((r) => [r.sku, r.cantidad]), [["R-042", 2], ["R-100", 1.5]]);
  assert.equal(textoRepuestos(l, "  tornillos  "), "2 u × Correa A-42, 1,5 L × Aceite 15W40, tornillos");
  assert.equal(textoRepuestos([], ""), null);
  const lleno = Array.from({ length: MAX_REPUESTOS }, (_, i) => ({ sku: `S${i}`, nombre: "x", cantidad: 1 }));
  assert.equal(sumarRepuesto(lleno, CORREA).length, MAX_REPUESTOS);
  assert.equal(repuestosValidos(l), true);
  assert.equal(repuestosValidos([{ ...CORREA, cantidad: "" }]), false);
  assert.equal(repuestosValidos([{ ...CORREA, cantidad: 0 }]), false);
});

test("retiro — sin OT, con el motivo de mantenimiento y la máquina o el vehículo en las notas", () => {
  const l = [{ ...CORREA, cantidad: 2 }];
  const m = retiroRepuestos(l, { tipo: "maquina", nombre: "SC01 Seccionadora", detalle: "Falla: no corta" });
  assert.deepEqual(m, { accion: "registrar_varios", tipo: "consumo", renglones: [{ sku: "R-042", cantidad: 2 }], motivo_sin_ot: "Mantenimiento de máquinas", notas: "Máquina SC01 Seccionadora · Falla: no corta" });
  const v = retiroRepuestos(l, { tipo: "vehiculo", nombre: "AB123CD" });
  assert.equal(v.motivo_sin_ot, "Mantenimiento de vehículos");
  assert.equal(v.notas, "Vehículo AB123CD");
  for (const x of [m, v]) assert.ok(MOTIVOS_SIN_OT.includes(x.motivo_sin_ot), "el servidor acepta el motivo");
});

function fetchFalso(pedidos) {
  return async (url, opts = {}) => {
    const u = String(url);
    pedidos.push({ u, metodo: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
    if (u.includes("/api/data") && String(opts.body || "").includes("articulos_stock")) return Response.json({ data: [CORREA, ACEITE].map((a) => ({ ...a, activo: true, stock: 5 })) });
    return Response.json({ ok: true });
  };
}

test("componente — se abre, busca, elige, cambia la cantidad y quita", async () => {
  const pedidos = [];
  global.fetch = fetchFalso(pedidos);
  let lista = [];
  const Envoltorio = () => {
    const [l, setL] = React.useState([]);
    lista = l;
    return <RepuestosDelStock lista={l} onCambio={setL} />;
  };
  render(<Envoltorio />);
  fireEvent.click(screen.getByRole("button", { name: "📦 Sacar repuestos del stock" }));
  const buscar = await screen.findByLabelText("Buscar repuesto en el stock");
  fireEvent.change(buscar, { target: { value: "correa" } });
  fireEvent.click(await screen.findByRole("button", { name: /Correa A-42/ }));
  assert.deepEqual(lista.map((r) => [r.sku, r.cantidad]), [["R-042", 1]]);
  fireEvent.change(screen.getByLabelText("Cantidad de Correa A-42"), { target: { value: "3" } });
  assert.equal(lista[0].cantidad, 3);
  fireEvent.click(screen.getByRole("button", { name: "Quitar Correa A-42" }));
  assert.equal(lista.length, 0);
});

test("arreglo de vehículo — primero retira del stock y después guarda con el texto de los repuestos", async () => {
  const pedidos = [];
  global.fetch = fetchFalso(pedidos);
  let guardado = false;
  render(<FormMantenimiento vehiculo={{ id: 7, patente: "AB123CD", km: 1000 }} onCancelar={() => {}} onGuardado={async () => { guardado = true; }} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Qué se hizo" }), { target: { value: "Cambio de aceite" } });
  fireEvent.click(screen.getByRole("button", { name: "📦 Sacar repuestos del stock" }));
  fireEvent.change(await screen.findByLabelText("Buscar repuesto en el stock"), { target: { value: "aceite" } });
  fireEvent.click(await screen.findByRole("button", { name: /Aceite 15W40/ }));
  fireEvent.change(screen.getByLabelText("Cantidad de Aceite 15W40"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
  await waitFor(() => assert.ok(guardado));
  const posts = pedidos.filter((p) => p.metodo === "POST" && !p.u.includes("/api/data"));
  assert.equal(posts[0].u.includes("/api/stock/movimientos"), true);
  assert.equal(posts[0].body.motivo_sin_ot, "Mantenimiento de vehículos");
  assert.deepEqual(posts[0].body.renglones, [{ sku: "R-100", cantidad: 4 }]);
  assert.ok(posts[0].body.op_id, "con número de operación");
  assert.equal(posts[1].u.includes("/api/flota"), true);
  assert.equal(posts[1].body.repuestos, "4 L × Aceite 15W40");
});

test("arreglo de vehículo — si el stock no deja retirar, no se guarda el arreglo", async () => {
  const pedidos = [];
  const base = fetchFalso(pedidos);
  global.fetch = async (url, opts = {}) => (String(url).includes("/api/stock/movimientos") ? Response.json({ error: "No hay stock" }, { status: 400 }) : base(url, opts));
  render(<FormMantenimiento vehiculo={{ id: 7, patente: "AB123CD" }} onCancelar={() => {}} onGuardado={async () => {}} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Qué se hizo" }), { target: { value: "Cambio de correa" } });
  fireEvent.click(screen.getByRole("button", { name: "📦 Sacar repuestos del stock" }));
  fireEvent.change(await screen.findByLabelText("Buscar repuesto en el stock"), { target: { value: "correa" } });
  fireEvent.click(await screen.findByRole("button", { name: /Correa A-42/ }));
  fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
  assert.match((await screen.findByText(/No se pudieron sacar los repuestos del stock/)).textContent, /No hay stock/);
  assert.equal(pedidos.some((p) => p.u.includes("/api/flota")), false);
});

test("falla de máquina — el arreglo también saca los repuestos del stock", () => {
  const src = readFileSync(new URL("../app/components/FallasMaquina.jsx", import.meta.url), "utf8");
  assert.match(src, /<RepuestosDelStock id="fa-rep-stock"/);
  assert.match(src, /retirarRepuestos\(delStock, \{ tipo: "maquina"/);
  assert.match(src, /repuestos: textoRepuestos\(delStock, repuestos\)/);
});

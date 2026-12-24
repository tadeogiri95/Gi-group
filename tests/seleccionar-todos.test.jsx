// tests/seleccionar-todos.test.jsx — K2 de la auditoría del 28/11 (pedido de
// Tadeo): en toda lista con casillas, "Seleccionar todo" y "Deseleccionar
// todo", iguales en toda la app, y cada casilla se sigue tocando de a una.
// Esta parte: el botón común y Materiales y Compras.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const { default: SeleccionarTodos, TEXTO_TODO, TEXTO_NADA } = await import("../app/components/ui/SeleccionarTodos.jsx");
const { default: ConsumoOt } = await import("../app/components/ConsumoOt.jsx");

afterEach(() => cleanup());

function Lista({ items }) {
  const [elegidos, setElegidos] = useState(new Set());
  const alternar = (x) => setElegidos((s) => { const n = new Set(s); if (n.has(x)) n.delete(x); else n.add(x); return n; });
  return (
    <div>
      <SeleccionarTodos total={items.length} elegidos={elegidos.size} onTodos={() => setElegidos(new Set(items))} onNinguno={() => setElegidos(new Set())} />
      {items.map((x) => <input key={x} type="checkbox" aria-label={x} checked={elegidos.has(x)} onChange={() => alternar(x)} />)}
    </div>
  );
}

test("botón común — tilda y destilda todo, y se sigue eligiendo de a uno", () => {
  render(<Lista items={["A", "B", "C"]} />);
  const todo = screen.getByText(`☑ ${TEXTO_TODO} (3)`);
  const nada = screen.getByText(`☐ ${TEXTO_NADA}`);
  assert.equal(nada.disabled, true, "sin nada tildado no hay qué destildar");
  fireEvent.click(todo);
  assert.deepEqual(["A", "B", "C"].map((x) => screen.getByLabelText(x).checked), [true, true, true]);
  assert.equal(todo.disabled, true, "con todo tildado no hay qué tildar");
  fireEvent.click(screen.getByLabelText("B"));
  assert.ok(screen.getByText("2 de 3"));
  assert.equal(todo.disabled, false);
  fireEvent.click(nada);
  assert.deepEqual(["A", "B", "C"].map((x) => screen.getByLabelText(x).checked), [false, false, false]);
  fireEvent.click(screen.getByLabelText("C"));
  assert.ok(screen.getByText("1 de 3"));
});

test("botón común — sin renglones no aparece", () => {
  const { container } = render(<SeleccionarTodos total={0} elegidos={0} onTodos={() => {}} onNinguno={() => {}} />);
  assert.equal(container.innerHTML, "");
});

test("Consumir lo de una OT — Deseleccionar todo y después Seleccionar todo", async () => {
  const ARTS = [
    { sku: "4.1.1", nombre: "BISAGRA CAZOLETA 35", familia: "Herrajes y Accesorios", unidad: "UN", activo: true },
    { sku: "4.1.2", nombre: "CORREDERA TELESCOPICA 45", familia: "Herrajes y Accesorios", unidad: "PAR", activo: true },
  ];
  global.fetch = async (url, opts = {}) => {
    const ruta = String(JSON.parse(opts.body || "{}").path || "");
    const filas = ruta.includes("necesidades_stock") ? ARTS.map((a) => ({ ot: "M-1", sku: a.sku, nombre: a.nombre, cantidad: 4 }))
      : ruta.includes("articulos_stock") ? ARTS : [];
    return new Response(JSON.stringify({ data: filas }), { status: 200 });
  };
  render(<ConsumoOt empresaId="e" usuario={{ id: "u", rol: "empleado", nombre: "Ana" }} otInicial="M-1" onClose={() => {}} />);
  await waitFor(() => assert.ok(screen.getByLabelText("Consumir BISAGRA CAZOLETA 35")));
  const marcados = () => ARTS.map((a) => screen.getByLabelText(`Consumir ${a.nombre}`).checked);
  assert.deepEqual(marcados(), [true, true]);
  fireEvent.click(screen.getByText(`☐ ${TEXTO_NADA}`));
  assert.deepEqual(marcados(), [false, false]);
  fireEvent.click(screen.getByText(`☑ ${TEXTO_TODO} (2)`));
  assert.deepEqual(marcados(), [true, true]);
});

test("Materiales y Compras usan el mismo botón (y no quedan los nombres viejos)", () => {
  const leer = (f) => readFileSync(new URL(`../app/components/${f}`, import.meta.url), "utf8");
  // PlacasCortadas ya no elige OT (03/12): no tiene lista para marcar
  for (const f of ["AComprar.jsx", "ConsumoOt.jsx", "OrdenesCompra.jsx", "StockScreen.jsx"]) {
    assert.match(leer(f), /<SeleccionarTodos /, `${f} tiene Seleccionar todo`);
  }
  assert.doesNotMatch(leer("AComprar.jsx"), /Seleccionar todos|Destildar todos/);
  assert.doesNotMatch(leer("StockScreen.jsx"), />Ninguno</);
});

test("K3 — Producción usa el mismo botón (y no quedan los nombres viejos)", () => {
  const leer = (f) => readFileSync(new URL(`../app/components/${f}`, import.meta.url), "utf8");
  for (const f of ["CargaOt.jsx", "ActaOt.jsx", "DestinosOt.jsx", "AvanceManualOt.jsx", "TableroOt.jsx", "screens/InstalacionesScreen.jsx", "minuta/Ventanas.jsx", "planificacion/CargaPlan.jsx", "CerrarOtViejas.jsx"]) {
    assert.match(leer(f), /<SeleccionarTodos /, `${f} tiene Seleccionar todo`);
  }
  for (const f of ["PlanificacionScreen.jsx", "planificacion/CargaPlan.jsx", "planificacion/PrioridadTildadas.jsx"]) assert.doesNotMatch(leer(f), /Tildar todas|Destildar todas/);
  assert.doesNotMatch(leer("CerrarOtViejas.jsx"), />Todas<|>Ninguna</);
  assert.equal((leer("screens/InstalacionesScreen.jsx").match(/<SeleccionarTodos /g) || []).length, 2, "módulos y piezas que faltan");
});

test("K4 — Finanzas usa el mismo botón (y no quedan los nombres viejos)", () => {
  const leer = (f) => readFileSync(new URL(`../app/components/${f}`, import.meta.url), "utf8");
  for (const f of ["FinanzasExtracto.jsx", "FinanzasCuadrar.jsx", "FinanzasEcheqListado.jsx", "FinanzasLibroManual.jsx", "FinanzasLibroScript.jsx", "FinanzasPlazosFijos.jsx", "FinanzasSos.jsx", "FinanzasSueldos.jsx", "FinanzasConfig.jsx", "FinanzasTesoreria.jsx", "FinanzasPagosDetalle.jsx", "FinanzasImputar.jsx"]) {
    assert.match(leer(f), /<SeleccionarTodos /, `${f} tiene Seleccionar todo`);
  }
  assert.doesNotMatch(leer("FinanzasExtracto.jsx"), /Tildar las que sobran/);
  for (const f of ["FinanzasPagos.jsx", "FinanzasPagosNueva.jsx", "FinanzasPagosDetalle.jsx"]) assert.doesNotMatch(leer(f), /Tildar todas/);
  assert.doesNotMatch(leer("FinanzasImputar.jsx"), /Tildar las \$\{/);
  assert.doesNotMatch(leer("FinanzasLibroManual.jsx"), /Elegir todos/);
});

test("botón común — apagado mientras guarda (checklist de carga y acta)", () => {
  render(<SeleccionarTodos total={3} elegidos={1} disabled onTodos={() => {}} onNinguno={() => {}} />);
  assert.equal(screen.getByText(`☑ ${TEXTO_TODO} (3)`).disabled, true);
  assert.equal(screen.getByText(`☐ ${TEXTO_NADA}`).disabled, true);
});

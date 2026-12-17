// tests/stock-mover-stock.test.jsx — 📦 Mover stock (plan de canales únicos,
// etapa Stock, S2; 07/12): un solo catálogo de movimientos de stock en todas
// las pantallas, con lo que ya se sabe (artículo, OT), y cada movimiento con
// un solo formulario.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { DOCUMENTOS_STOCK, ORDEN_STOCK, TIPO_TANDA, documentosStock } from "../app/lib/moverStock.js";
import { CatalogoStock, AtajosStock, BotonMoverStock } from "../app/components/MoverStock.jsx";

afterEach(cleanup);
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), "utf8");

test("mover stock — el operario ve retiro, devolución, placas y material de una OT", () => {
  assert.deepEqual(documentosStock("empleado"), ["retiro", "devolucion", "placas", "consumo_ot", "conteo"]);
});

test("mover stock — la oficina ve todo, en orden", () => {
  assert.deepEqual(documentosStock("gerencial"), ORDEN_STOCK);
  assert.deepEqual(documentosStock("administrativo", ["ajuste", "retiro"]), ["retiro", "ajuste"]);
  assert.deepEqual(documentosStock("empleado", ["ingreso", "ajuste"]), []);
});

test("mover stock — cada movimiento tiene nombre, ícono y detalle; la tanda abre su tipo", () => {
  for (const id of ORDEN_STOCK) {
    assert.ok(DOCUMENTOS_STOCK[id].nombre && DOCUMENTOS_STOCK[id].icono && DOCUMENTOS_STOCK[id].detalle, id);
  }
  assert.deepEqual(TIPO_TANDA, { tanda: "consumo", ingreso: "ingreso", ajuste: "ajuste", remito: null });
});

test("mover stock — el catálogo elige un movimiento", () => {
  const elegidos = [];
  render(<CatalogoStock documentos={["retiro", "placas"]} onElegir={(id) => elegidos.push(id)} />);
  fireEvent.click(screen.getByText("Placas cortadas"));
  assert.deepEqual(elegidos, ["placas"]);
  assert.equal(screen.queryByText("Ingreso"), null);
});

test("mover stock — los atajos de la oficina piden la tanda y el resto abre el catálogo", () => {
  const pedidos = [];
  let mas = 0;
  render(<AtajosStock onTanda={(t) => pedidos.push(t)} onMas={() => { mas++; }} />);
  fireEvent.click(screen.getByText("📥 Cargar ingreso"));
  fireEvent.click(screen.getByText("📤 Cargar consumo"));
  fireEvent.click(screen.getByText("⚖️ Ajuste de inventario"));
  fireEvent.click(screen.getByText(/Más movimientos/));
  assert.deepEqual(pedidos, ["ingreso", "consumo", "ajuste"]);
  assert.equal(mas, 1);
});

test("mover stock — el botón abre el catálogo y un movimiento de tanda va a la pantalla de Movimientos", () => {
  const pedidos = [];
  render(<BotonMoverStock usuario={{ rol: "gerencial", empresa_id: "e" }} onTanda={(t) => pedidos.push(t)} />);
  fireEvent.click(screen.getByText("📦 Mover stock"));
  fireEvent.click(screen.getByText("Remito con foto"));
  fireEvent.click(screen.getByText("📦 Mover stock"));
  fireEvent.click(screen.getByText("Ingreso"));
  assert.deepEqual(pedidos, [null, "ingreso"]);
});

test("mover stock — sin usuario o sin movimientos posibles no se dibuja", () => {
  const { container } = render(<BotonMoverStock usuario={{ rol: "empleado" }} documentos={["ingreso"]} />);
  assert.equal(container.textContent, "");
});

test("mover stock — está en Stock, Inventario, Movimientos, la ficha, el material de la OT y el inicio del operario", () => {
  // B3 (17/12): Stock lo tiene adentro de su tablero
  assert.match(leer("app/components/StockScreen.jsx"), /<TableroMateriales /);
  for (const r of ["app/components/TableroMateriales.jsx", "app/components/InventarioScreen.jsx", "app/components/MovimientosStock.jsx", "app/components/FichaArticulo.jsx", "app/components/MaterialOt.jsx", "app/components/screens/HomeEmp.jsx"]) {
    assert.match(leer(r), /<BotonMoverStock /, r);
  }
  assert.match(leer("app/components/FichaArticulo.jsx"), /contexto=\{\{ sku, articulo: a \}\}/);
  assert.match(leer("app/components/MaterialOt.jsx"), /contexto=\{\{ ot \}\}/);
  // Nadie más abre Retirar material ni Placas cortadas por su cuenta
  for (const r of ["app/components/FichaArticulo.jsx", "app/components/screens/HomeEmp.jsx"]) {
    assert.doesNotMatch(leer(r), /<RetirarMaterial|<PlacasCortadas/, r);
  }
});

test("mover stock — directo abre ese movimiento sin la lista (Placas cortadas del operario)", () => {
  const home = leer("app/components/screens/HomeEmp.jsx");
  assert.match(home, /directo="placas"/);
  // Retirar material del operario: directo al formulario (un toque, como antes; adentro elige retiro o devolución)
  assert.match(home, /directo="retiro"/);
  assert.match(leer("app/components/MoverStock.jsx"), /setDoc\(directo && lista\.includes\(directo\) \? directo : null\)/);
});

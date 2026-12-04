// tests/buscador-general.test.jsx — Buscador general (auditoría 04/12, C2):
// un campo para llegar a una OT, un artículo, un proveedor, una persona o una
// pantalla del menú; Ctrl+K lo abre en la PC.
import "./helpers/domSetup.js";
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { normalizar, puntaje, resultadosBusqueda, pantallasDelMenu, esAtajoBuscar } from "../app/lib/buscadorGeneral.js";

afterEach(() => cleanup());

const { default: BuscadorGeneral, olvidarBuscador } = await import("../app/components/BuscadorGeneral.jsx");
const { olvidarOts } = await import("../app/hooks/useOts.js");

const DATOS = {
  ots: [
    { ot: "M-7408", cliente: "Malmö", obra: "Torre Norte", estado: "en_curso" },
    { ot: "M-7408-234", cliente: "Malmö", obra: "Torre Norte" },
    { ot: "M-7961", cliente: "Pérez", obra: "Casa Pilar" },
  ],
  articulos: [{ sku: "TAPA25", nombre: "Tapa 25 mm melamina", unidad: "UN" }, { sku: "BIS35", nombre: "Bisagra cazoleta 35" }],
  proveedores: [{ id: 1, nombre: "Grupo Euro", cuit: "30-1" }],
  empleados: [{ legajo: 12, nombre: "Juan Gómez", division: "Corte" }],
  pantallas: [{ label: "Compras", icono: "🛒", destino: "inventario:compras", grupo: "Materiales" }],
};

test("normalizar — sin acentos, minúsculas y espacios de más", () => {
  assert.equal(normalizar("  MALMÖ   Pérez "), "malmo perez");
  assert.equal(puntaje("Bisagra cazoleta", "caz"), 2);
  assert.equal(puntaje("Bisagra cazoleta", "bis"), 3);
  assert.equal(puntaje("Bisagra cazoleta", "zzz"), 0);
});

test("resultados — OT por número con o sin letra, la exacta primero", () => {
  const g = resultadosBusqueda("7408", DATOS);
  const ots = g.find((x) => x.titulo === "Órdenes de trabajo").items;
  assert.deepEqual(ots.map((o) => o.titulo), ["OT M-7408", "OT M-7408-234"]);
  assert.deepEqual(ots[0].accion, { param: "qr", valor: "M-7408" });
  assert.equal(resultadosBusqueda("m-7961", DATOS)[0].items[0].titulo, "OT M-7961");
});

test("resultados — cliente sin acento, artículo, proveedor, persona y pantalla", () => {
  const titulos = (q) => resultadosBusqueda(q, DATOS).flatMap((g) => g.items.map((i) => i.titulo));
  assert.deepEqual(titulos("malmo"), ["OT M-7408", "OT M-7408-234"]);
  assert.deepEqual(resultadosBusqueda("tapa", DATOS)[0].items[0].accion, { param: "articulo", valor: "TAPA25" });
  assert.deepEqual(resultadosBusqueda("euro", DATOS)[0].items[0].accion, { ir: "inventario:compras" });
  const persona = resultadosBusqueda("gomez", DATOS)[0].items[0];
  assert.deepEqual(persona.accion, { ir: "historial-fichajes", legajo: 12 });
  assert.equal(resultadosBusqueda("compr", DATOS)[0].titulo, "Pantallas");
  // Una letra sola no busca (todo coincidiría)
  assert.deepEqual(resultadosBusqueda("a", DATOS), []);
});

test("pantallas del menú — sin lo bloqueado ni repetidos; Más va con su sección", () => {
  const p = pantallasDelMenu(
    [{ titulo: "Materiales", items: [{ label: "Stock", icono: "📦", destino: "inventario:stock" }, { label: "X", destino: "x", bloqueado: true }] }],
    [{ id: "ubicaciones", label: "Ubicaciones", icono: "📍" }, { id: "equipo", pantalla: "equipo", label: "Equipo" }],
  );
  assert.deepEqual(p.map((x) => x.destino), ["inventario:stock", "config:ubicaciones", "equipo"]);
});

test("atajo — Ctrl+K y Cmd+K; '/' solo fuera de un campo", () => {
  assert.equal(esAtajoBuscar({ key: "k", ctrlKey: true }), true);
  assert.equal(esAtajoBuscar({ key: "K", metaKey: true }), true);
  assert.equal(esAtajoBuscar({ key: "/", target: { tagName: "DIV" } }), true);
  assert.equal(esAtajoBuscar({ key: "/", target: { tagName: "INPUT" } }), false);
  assert.equal(esAtajoBuscar({ key: "k" }), false);
});

// ─── La ventana ───

beforeEach(() => {
  olvidarOts(); olvidarBuscador();
  global.fetch = async (_url, opts) => {
    const u = String(JSON.parse(opts?.body || "{}").path || "");
    const json = u.includes("proyectos") ? DATOS.ots : u.includes("articulos_stock") ? DATOS.articulos : u.includes("proveedores") ? DATOS.proveedores : [];
    return new Response(JSON.stringify({ data: json }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
});

test("ventana — escribir y Enter abre el primero; las flechas eligen otro", async () => {
  const elegidos = [];
  render(<BuscadorGeneral open onClose={() => {}} onElegir={(r) => elegidos.push(r.id)} empresa={{}} usuario={{ rol: "gerencial" }} empleados={DATOS.empleados} />);
  const input = screen.getByLabelText(/Buscar OT, artículo/);
  fireEvent.change(input, { target: { value: "7408" } });
  await waitFor(() => screen.getByText("OT M-7408-234"));
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  assert.deepEqual(elegidos, ["ot:M-7408-234"]);
});

test("ventana — artículo y persona; sin resultados lo dice", async () => {
  const elegidos = [];
  render(<BuscadorGeneral open onClose={() => {}} onElegir={(r) => elegidos.push(r.accion)} empresa={{}} usuario={{ rol: "gerencial" }} empleados={DATOS.empleados} />);
  const input = screen.getByLabelText(/Buscar OT, artículo/);
  fireEvent.change(input, { target: { value: "bisagra" } });
  fireEvent.click(await screen.findByText("Bisagra cazoleta 35"));
  assert.deepEqual(elegidos[0], { param: "articulo", valor: "BIS35" });
  fireEvent.change(input, { target: { value: "juan" } });
  fireEvent.click(screen.getByText("Juan Gómez"));
  assert.deepEqual(elegidos[1], { ir: "historial-fichajes", legajo: 12 });
  fireEvent.change(input, { target: { value: "qwerty" } });
  assert.ok(screen.getByText(/No encontré nada/));
});

test("Inicio, menú y pantallas tienen la 🔍; Ctrl+K está en la app", () => {
  const home = readFileSync("app/[slug]/HomeContent.jsx", "utf8");
  assert.match(home, /esAtajoBuscar/);
  assert.match(home, /<BuscadorGeneral/);
  assert.match(readFileSync("app/components/nav/MenuLateral.jsx", "utf8"), /onBuscar/);
  assert.match(readFileSync("app/dashboard_gerencia.jsx", "utf8"), /aria-label="Buscar en Gypi"/);
});

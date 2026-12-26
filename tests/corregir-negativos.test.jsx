// tests/corregir-negativos.test.jsx — I3 (auditoría 25/12): corregir juntos los
// artículos en negativo desde Stock a revisar. Datos de mentira.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { conteosAnotados, enTandas, guardarAnotado, htmlHojaConteo, leerAnotado, porFamilia } from "../app/lib/corregirNegativos.js";
import { leerContado } from "../app/lib/conteoStock.js";
import { conteoStockBody } from "../app/lib/schemas.ts";

const { default: CorregirNegativos } = await import("../app/components/CorregirNegativos.jsx");
const { default: StockARevisar } = await import("../app/components/StockARevisar.jsx");
const { default: Confirmador } = await import("../app/components/ui/Confirmador.jsx");
const { olvidarUnidadesCompra } = await import("../app/hooks/useUnidadesCompra.js");
const { olvidarOp } = await import("../app/lib/operacionUnica.js");

afterEach(() => { cleanup(); olvidarUnidadesCompra(); olvidarOp("corregir-negativos"); window.localStorage.clear(); });

const CANTO = { sku: "C1", nombre: "CANTO ROBLE", unidad: "MT", familia: "Herrajes", hay: -473, causa: "canto" };
const PERFIL = { sku: "P1", nombre: "6205 PREMARCO Aluar 6MT", unidad: "MT", familia: "Perfiles", hay: -27, causa: "unidad", metros: 6 };
const ESCUADRA = { sku: "E1", nombre: "ESCUADRA", unidad: "PZ", familia: "Herrajes", hay: -220, causa: "sin_ingreso" };
const LISTA = [PERFIL, ESCUADRA, CANTO];

test("lo anotado — 0 cuenta, en blanco no, letras avisa; las tiras pasan a metros", () => {
  assert.deepEqual(["0", "0,0", "12,5", "1.200", "", "abc", "-3"].map(leerContado), [0, 0, 12.5, 1.2, null, null, null]);
  const eq = (r) => (r.sku === "P1" ? { unidad: "tira", factor: 6 } : null);
  assert.deepEqual(conteosAnotados(LISTA, { P1: "3", E1: "0", C1: " " }, eq), { renglones: [{ sku: "P1", contado: 18 }, { sku: "E1", contado: 0 }], malos: [] });
  assert.deepEqual(conteosAnotados(LISTA, { C1: "x", OTRO: "4" }), { renglones: [], malos: ["C1"] });
  assert.deepEqual(enTandas(Array.from({ length: 23 }, (_, i) => i)).map((t) => t.length), [10, 10, 3]);
  assert.deepEqual(porFamilia(LISTA).map((g) => [g.familia, g.articulos.map((a) => a.sku)]), [["Herrajes", ["C1", "E1"]], ["Perfiles", ["P1"]]]);
});

test("borrador — se recuerda en el equipo por unas horas, con la unidad", () => {
  guardarAnotado({ anotado: { P1: "3", E1: "" }, enBase: { P1: true } }, 1000);
  assert.deepEqual(leerAnotado(2000), { anotado: { P1: "3" }, enBase: { P1: true } });
  assert.deepEqual(leerAnotado(1000 + 13 * 3600000).anotado, {});
  guardarAnotado({ anotado: {}, enBase: {} });
  assert.equal(window.localStorage.length, 0);
});

test("hoja impresa — sin el número de Gypi y con los nombres escapados", () => {
  const h = htmlHojaConteo([{ ...ESCUADRA, nombre: "ESCUADRA <b>" }]);
  assert.ok(h.includes("ESCUADRA &lt;b&gt;") && !h.includes("220"));
});

const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
function mock({ responder = () => json({ ok: true, resultados: [] }), negativos = () => LISTA } = {}) {
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.includes("/api/stock/conteo")) { const b = JSON.parse(o.body); enviados.push(b); return responder(b, enviados.length); }
    if (u.includes("/api/stock/a-revisar")) return json({ ok: true, negativos: negativos(), causas: { repetido: 0, unidad: 1, canto: 1, sin_ingreso: 1, consumo: 0 } });
    if (u.includes("/api/stock/unidades")) return json({ unidades: [] });
    return json({ data: [] });
  };
  return enviados;
}
const poner = (nombre, v) => fireEvent.change(screen.getByLabelText(`Cuántos hay de ${nombre}`), { target: { value: v } });
const corregir = async () => {
  fireEvent.click(screen.getByRole("button", { name: /^Corregir \d+ artículo/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Corregir" }));
};

test("pantalla — desde Stock a revisar: se anotan varios, se guardan juntos y salen de la lista", async () => {
  let quedan = LISTA;
  const enviados = mock({ negativos: () => quedan, responder: () => { quedan = [CANTO]; return json({ ok: true, resultados: [] }); } });
  render(<><StockARevisar usuario={{ rol: "gerencial" }} /><Confirmador /></>);
  fireEvent.click(await screen.findByRole("button", { name: /Corregir varios juntos \(3\)/ }));
  await screen.findByLabelText("Cuántos hay de ESCUADRA");
  poner("ESCUADRA", "0");
  poner(PERFIL.nombre, "3");
  assert.ok(screen.getByText("= 18 MT al stock"));
  await corregir();
  await screen.findByText(/Se corrigieron 2 artículos/);
  assert.equal(enviados.length, 1);
  assert.equal(conteoStockBody.safeParse(enviados[0]).success, true);
  assert.deepEqual(enviados[0].renglones, [{ sku: "P1", contado: 18 }, { sku: "E1", contado: 0 }]);
  await waitFor(() => assert.equal(screen.queryByText("ESCUADRA"), null));
  assert.ok(screen.getByText("CANTO ROBLE"));
});

test("pantalla — cambiar a metros borra lo escrito; un texto que no es número no se manda", async () => {
  const enviados = mock();
  render(<><CorregirNegativos lista={LISTA} onGuardado={async () => {}} onVolver={() => {}} /><Confirmador /></>);
  poner(PERFIL.nombre, "3");
  fireEvent.click(screen.getByRole("button", { name: `Contar ${PERFIL.nombre} en MT` }));
  assert.equal(screen.getByLabelText(`Cuántos hay de ${PERFIL.nombre}`).value, "");
  poner(PERFIL.nombre, "x");
  fireEvent.click(screen.getByRole("button", { name: "Corregir" }));
  assert.match(screen.getByRole("alert").textContent, /Revisá la cantidad de 6205/);
  poner(PERFIL.nombre, "17");
  await corregir();
  await waitFor(() => assert.deepEqual(enviados.map((e) => e.renglones), [[{ sku: "P1", contado: 17 }]]));
});

test("pantalla — si se corta en el medio, lo guardado sale y lo demás sigue anotado con el mismo número de operación", async () => {
  const lista = Array.from({ length: 12 }, (_, i) => ({ ...ESCUADRA, sku: `X${i}`, nombre: `PIEZA ${i}` }));
  const enviados = mock({ responder: (b, n) => (n === 2 ? json({ error: "Sin señal" }, 500) : json({ ok: true, resultados: [] })) });
  render(<><CorregirNegativos lista={lista} onGuardado={async () => {}} onVolver={() => {}} /><Confirmador /></>);
  for (const r of lista) poner(r.nombre, "1");
  await corregir();
  await waitFor(() => assert.match(screen.getByRole("alert").textContent, /Se corrigieron 10 de 12/));
  assert.equal(screen.getByLabelText("Cuántos hay de PIEZA 0").value, "");
  assert.equal(screen.getByLabelText("Cuántos hay de PIEZA 11").value, "1");
  await corregir();
  await waitFor(() => assert.equal(enviados.length, 3));
  assert.deepEqual(enviados[2], enviados[1]);
  assert.notEqual(enviados[0].op_id, enviados[1].op_id);
});

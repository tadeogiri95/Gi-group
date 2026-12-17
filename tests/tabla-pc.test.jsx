// tests/tabla-pc.test.jsx — N9 (auditoría 17/12): tablas de Finanzas para la
// computadora (columna y títulos fijos, total a la vista, 📊 Excel).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup } from "@testing-library/react";
import { numeroDeTexto, filasExcel, celdasDeTabla, informeTabla } from "../app/lib/tablaPc.js";

afterEach(() => cleanup());
const { default: TablaPc } = await import("../app/components/TablaPc.jsx");
const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("números con formato argentino → número; lo demás, texto", () => {
  assert.equal(numeroDeTexto("$ 1.234,56"), 1234.56);
  assert.equal(numeroDeTexto("-1.234"), -1234);
  assert.equal(numeroDeTexto("$ -50"), -50);
  assert.equal(numeroDeTexto("(1.234,5)"), -1234.5);
  assert.equal(numeroDeTexto("US$ 20"), 20);
  assert.equal(numeroDeTexto("USD 1.000"), 1000);
  assert.equal(numeroDeTexto("0"), 0);
  for (const t of ["12,5 %", "Sueldos", "", "–", "OT 7480", "01/12/2026", "(12"]) assert.equal(numeroDeTexto(t), null, t);
});

test("filas de Excel — títulos y total en negrita, números como números, colspan con celdas vacías", () => {
  const f = filasExcel([
    { seccion: "thead", celdas: [{ texto: "Concepto" }, { texto: "Enero" }] },
    { seccion: "tbody", celdas: [{ texto: " Ventas " }, { texto: "$ 1.000,50" }] },
    { seccion: "tbody", total: true, celdas: [{ texto: "Saldo" }, { texto: "-200" }] },
    { seccion: "tfoot", celdas: [{ texto: "Total", colspan: 2 }, { texto: "800,5" }] },
  ]);
  assert.equal(f[0][0].v, "Concepto");
  assert.equal(f[1][0], "Ventas");
  assert.equal(f[1][1].v, 1000.5);
  assert.equal(f[2][1].v, -200);
  assert.equal(f[3].length, 3);
  assert.equal(f[3][1], "");
  assert.equal(f[3][2].v, 800.5);
  assert.notEqual(f[1][1].estilo, f[2][1].estilo, "el total va en negrita");
  const inf = informeTabla("Flujo de caja", [{ seccion: "tbody", celdas: [{ texto: "x" }] }]);
  assert.equal(inf.hojas()[0].nombre, "Flujo de caja");
});

test("tabla de la pantalla — lee thead, tbody (con data-total) y tfoot", () => {
  render(<TablaPc titulo="Mayor de la cuenta"><table><thead><tr><th>Fecha</th><th>Importe</th></tr></thead>
    <tbody><tr><td>01/12</td><td>$ 10</td></tr><tr data-total><td>Saldo</td><td>$ 10</td></tr></tbody>
    <tfoot><tr><td colSpan={2}>Total</td></tr></tfoot></table></TablaPc>);
  const filas = celdasDeTabla(document.querySelector("[data-tabla-pc] table"));
  assert.deepEqual(filas.map((f) => [f.seccion, f.total, f.celdas.map((c) => c.texto)]), [
    ["thead", false, ["Fecha", "Importe"]], ["tbody", false, ["01/12", "$ 10"]], ["tbody", true, ["Saldo", "$ 10"]], ["tfoot", false, ["Total"]],
  ]);
  assert.equal(filas[3].celdas[0].colspan, 2);
  assert.ok(screen.getByRole("button", { name: "Bajar Mayor de la cuenta en Excel" }));
  assert.match(document.querySelector("[data-tabla-pc]").className, /tabla-pc overflow-auto lg:max-h-\[72vh\]/);
});

test("sin exportar (la pantalla ya tiene su PDF/Excel) no suma botón", () => {
  render(<TablaPc titulo="Flujo de caja" exportar={false} data-pdf-bloque=""><table><tbody><tr><td>x</td></tr></tbody></table></TablaPc>);
  assert.equal(screen.queryByRole("button"), null);
  assert.ok(document.querySelector(".tabla-pc-caja[data-pdf-bloque]"), "pasa los data-* al envoltorio");
});

test("las tablas grandes de Finanzas usan TablaPc; el CSS fija columna, títulos y total; el PDF va entero", () => {
  const usos = {
    "app/components/FinanzasMayor.jsx": 'titulo="Mayor de la cuenta"',
    "app/components/FinanzasResultados.jsx": 'titulo="Estado de resultados" exportar={false}',
    "app/components/FinanzasFlujo.jsx": 'titulo="Flujo de caja" exportar={false}',
    "app/components/FinanzasFlujoIndirecto.jsx": 'titulo="Del resultado a la caja"',
    "app/components/FinanzasEquilibrio.jsx": 'titulo="Equilibrio mes por mes"',
    "app/components/FinanzasCuentasPagarCobrar.jsx": "titulo={L.titulo} exportar={false}",
    "app/components/FinanzasInformeTesoreria.jsx": 'titulo="Reporte de Tesoreria" exportar={false}',
  };
  for (const [f, t] of Object.entries(usos)) assert.ok(leer(f).includes(`<TablaPc ${t}`), f);
  const css = leer("app/globals.css");
  assert.match(css, /\.tabla-pc thead th \{ position: sticky; top: 0;/);
  assert.match(css, /\.tabla-pc :where\(tbody, tfoot\) > tr > :first-child \{ position: sticky; left: 0;/);
  assert.match(css, /\.tabla-pc tbody > tr\[data-total\] > \* \{ position: sticky; bottom: 0;/);
  assert.match(leer("app/lib/informePantalla.js"), /\[data-tabla-pc\]"\)\.forEach\(\(e\) => e\.classList\.remove\("lg:max-h-\[72vh\]", "overflow-auto"\)\)/);
});

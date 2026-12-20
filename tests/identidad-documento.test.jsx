// tests/identidad-documento.test.jsx — D3 del manual de gerencia (20/12): la
// misma cabecera, paleta y pie en presupuesto, estado de cuenta, remito y acta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { empresaDocumento, cabeceraDocumento, pieDocumento, cssIdentidad, COLOR_DOCUMENTO } from "../app/lib/identidadDocumento.js";
import { datosResumen, htmlResumen } from "../app/lib/presupuestoResumen.js";
import { htmlEstadoCuenta, estadoCliente } from "../app/lib/finanzasEstadoCuenta.js";
import { htmlRemito } from "../app/lib/logisticaRemito.js";
import { htmlActa } from "../app/lib/acta.js";

const LOGO = "https://abc.supabase.co/storage/v1/object/public/logos/gi.png";

test("empresa — junta los nombres de cada pantalla; colores y logos raros no entran", () => {
  assert.deepEqual(empresaDocumento({ razon_social: "GI SRL", cuit: "30714467073", logo_url: LOGO, color_primario: "#c2410c", domicilio_fiscal: "Ruta 8" }),
    { nombre: "GI SRL", logo: LOGO, color: "#c2410c", cuit: "30-71446707-3", domicilio: "Ruta 8" });
  assert.deepEqual(empresaDocumento({ nombre: "GI", logo: "javascript:alert(1)", color: "red;}" }), { nombre: "GI", logo: null, color: COLOR_DOCUMENTO, cuit: "", domicilio: "" });
  assert.equal(empresaDocumento("Solo nombre").nombre, "Solo nombre");
  assert.equal(empresaDocumento(null).nombre, "");
});

test("cabecera y pie — franja, logo, nombre y datos; título y número a la derecha", () => {
  const emp = empresaDocumento({ nombre: "GI <SRL>", cuit: "30-1", domicilio: "Ruta 8", logo: LOGO });
  const c = cabeceraDocumento(emp, { titulo: "Remito", numero: "N° 12", lineas: ["Fecha: hoy", ""], etiqueta: "section" });
  assert.match(c, /<div class="doc-franja"><\/div>/);
  assert.match(c, /<section class="cabecera doc-cab">/);
  assert.match(c, /<b>GI &lt;SRL&gt;<\/b><div class="doc-gris">CUIT 30-1 · Ruta 8<\/div>/);
  assert.match(c, /<h1>Remito<\/h1><div class="doc-num">N° 12<\/div><div class="doc-gris">Fecha: hoy<\/div>/);
  assert.ok(c.includes(LOGO));
  assert.match(pieDocumento(emp, "Remito N° 12"), /<b>GI &lt;SRL&gt;<\/b> · CUIT 30-1 · Ruta 8<\/span><span>Remito N° 12/);
  assert.equal(pieDocumento(empresaDocumento(null)), "");
  assert.match(cssIdentidad(emp), /--marca: rgb\(31 41 55\)/);
});

test("los 4 documentos del cliente salen con la misma cabecera, color y pie", () => {
  const empresa = { nombre: "GI", cuit: "30714467073", logo_url: LOGO, color_primario: "#0f766e" };
  const presupuesto = htmlResumen(datosResumen({ codigo: "P-2027-1", cliente: "Ana", fecha: "2027-01-05", ajustes: {}, items: [] }), empresa);
  const estado = htmlEstadoCuenta({ empresa: { nombre: "GI", cuit: "30714467073", logo: LOGO, color: "#0f766e" }, nombre: "Ana",
    cliente: estadoCliente({ nombre: "Ana", ots: [], movimientos: [] }, { hoy: "2026-12-20" }), hoy: "2026-12-20" });
  const remito = htmlRemito({ empresa: { nombre: "GI", logo: LOGO, color: "#0f766e", cuit: "30714467073" }, viaje: {}, parada: { remito_numero: 3, renglones: [] } });
  const acta = htmlActa({ empresa, proyecto: { ot: "7450" }, acta: null });
  const docs = { presupuesto, estado, remito, acta };
  for (const [nombre, html] of Object.entries(docs)) {
    assert.match(html, /class="doc-franja"/, `${nombre}: franja`);
    assert.match(html, /class="cabecera doc-cab"/, `${nombre}: cabecera común`);
    assert.match(html, /--marca: #0f766e/, `${nombre}: color de la empresa`);
    assert.ok(html.includes(LOGO), `${nombre}: logo`);
    assert.match(html, /class="doc-pie"><span><b>GI<\/b> · CUIT 30-71446707-3/, `${nombre}: pie común`);
    assert.match(html, /font-family: "Helvetica Neue", Arial, Helvetica, sans-serif/, `${nombre}: misma letra`);
  }
  assert.match(presupuesto, /<h1>Presupuesto<\/h1><div class="doc-num">P-2027-1<\/div>/);
  assert.match(estado, /<h1>Estado de cuenta<\/h1>/);
  assert.match(remito, /<h1>Remito<\/h1><div class="doc-num">N° 000003<\/div>/);
  assert.match(acta, /<h1>Acta de conformidad de instalación<\/h1><div class="doc-num">OT 7450<\/div>/);
});

test("el remito público trae color, CUIT y domicilio; el acta recibe la empresa entera", () => {
  const srv = readFileSync(new URL("../app/lib/logisticaRemitoServidor.js", import.meta.url), "utf8");
  assert.match(srv, /select=nombre,logo_url,color_primario,cuit,domicilio_fiscal/);
  const acta = readFileSync(new URL("../app/components/ActaOt.jsx", import.meta.url), "utf8");
  assert.match(acta, /imprimirActa\(\{ empresa: empresa \|\| "",/);
});

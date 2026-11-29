// tests/entradas-stock-compras.test.jsx — C4 de la auditoría del 28/11: todo
// lo que llega a las rutas de Stock y Compras pasa por una revisión de forma
// (zod) antes de tocar la base. Frena lo mal armado y deja pasar lo que la app
// manda hoy; los avisos en castellano siguen saliendo de validarRemito y
// validarFactura.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { remitosStockBody, facturasSueltasBody, planillaConfirmarBody } from "../app/lib/schemas.ts";
import { cuerpoRemito } from "../app/components/RemitosFoto.jsx";

const RAIZ = new URL("..", import.meta.url).pathname;
const pasa = (schema, body) => schema.safeParse(body).success;

test("remitos — pasa lo que manda la app (formulario, IA y ticket de Mi caja)", () => {
  const ed = {
    proveedor: "Maderera Sur", numero: "0001-00012345", fecha: "2026-11-28", notas: "", foto_url: "https://x.supabase.co/storage/v1/object/public/a/e/r.jpg",
    renglones: [
      { descripcion: "Melamina blanca 18", codigo: "MB18", cantidad: "10", sku: "1.10", como: "mano", opciones: [{ sku: "1.10" }], texto: "" },
      { descripcion: "Algo que no es del stock", codigo: "", cantidad: 2, sku: null, como: null },
    ],
  };
  assert.ok(pasa(remitosStockBody, { accion: "guardar", ...cuerpoRemito(ed) }));
  assert.ok(pasa(remitosStockBody, { accion: "guardar", ...cuerpoRemito(ed), confirmar: true, forzar: true }));
  assert.ok(pasa(remitosStockBody, { accion: "confirmar", id: 12, ...cuerpoRemito(ed), proveedor_id: 3 }));
  assert.ok(pasa(remitosStockBody, { accion: "leer", foto_url: ed.foto_url }));
  assert.ok(pasa(remitosStockBody, { accion: "ticket", foto_url: ed.foto_url, proveedor: null, numero: "3-45", fecha: null }));
  assert.ok(pasa(remitosStockBody, { accion: "descartar", id: 4 }));
  // Sin la foto o sin renglones también pasa: el aviso lo da la ruta, en castellano
  assert.ok(pasa(remitosStockBody, { accion: "leer" }));
  assert.ok(pasa(remitosStockBody, { accion: "guardar", proveedor: "X" }));
});

test("remitos — frena lo mal armado", () => {
  assert.ok(!pasa(remitosStockBody, { accion: "borrar_todo" }), "acción que no existe");
  assert.ok(!pasa(remitosStockBody, {}), "sin acción");
  assert.ok(!pasa(remitosStockBody, { accion: "guardar", proveedor: { $ne: 1 } }), "un objeto donde va un texto");
  assert.ok(!pasa(remitosStockBody, { accion: "guardar", renglones: "todos" }), "renglones que no son lista");
  assert.ok(!pasa(remitosStockBody, { accion: "guardar", renglones: [{ cantidad: [1, 2] }] }), "cantidad que es una lista");
  assert.ok(!pasa(remitosStockBody, { accion: "guardar", renglones: Array.from({ length: 1001 }, () => ({ descripcion: "x", cantidad: 1 })) }), "miles de renglones");
  assert.ok(!pasa(remitosStockBody, { accion: "guardar", notas: "x".repeat(5000) }), "texto enorme");
  assert.ok(!pasa(remitosStockBody, { accion: "confirmar", id: "1 or 1=1" }), "id que no es número");
  assert.ok(!pasa(remitosStockBody, { accion: "descartar" }), "sin id");
  assert.ok(!pasa(remitosStockBody, { accion: "guardar", confirmar: "sí" }), "confirmar que no es sí/no");
});

test("facturas sueltas — pasa la factura del formulario, la de la IA y una lista de precios de 5000 renglones", () => {
  const factura = {
    accion: "guardar", tipo: "factura", proveedor: "Herrajes Norte", numero: "A-0003-00001234", fecha: "2026-11-27", moneda: "ARS", tipo_cambio: "",
    iva: "21000", otros_impuestos: "", observacion: "", carga: "manual",
    renglones: [{ descripcion: "Bisagra cazoleta", codigo: 4512, detalle: "", cantidad: "100", precio: "1.234,5", sku: "3.30", manual: true, nombre_articulo: "BISAGRA" }],
  };
  assert.ok(pasa(facturasSueltasBody, factura));
  assert.ok(pasa(facturasSueltasBody, { ...factura, carga: "ia", renglones: [{ descripcion: "Bisagra", cantidad: 100, precio: 1234.5, sku: null }], forzar: true }));
  const lista = { accion: "guardar", tipo: "lista", proveedor: "Placas SA", fecha: "2026-11-01", carga: "planilla", renglones: Array.from({ length: 5000 }, (_, i) => ({ descripcion: `Art ${i}`, codigo: i, cantidad: "", precio: i + 0.5 })) };
  assert.ok(pasa(facturasSueltasBody, lista));
  for (const b of [
    { accion: "leer", archivo: "JVBERi0xLjQK", tipo: "pdf" },
    { accion: "asociar", renglon_id: 5, sku: "3.30" },
    { accion: "descartar", renglon_ids: [1, 2, 3] },
    { accion: "descartar", factura_id: 9 },
    { accion: "restaurar", renglon_id: 5 },
    { accion: "anular", id: 9 },
    { accion: "stock", id: 9, forzar: true },
  ]) assert.ok(pasa(facturasSueltasBody, b), b.accion);
});

test("facturas sueltas — frena lo mal armado", () => {
  assert.ok(!pasa(facturasSueltasBody, null), "sin cuerpo");
  assert.ok(!pasa(facturasSueltasBody, { accion: "borrar" }), "acción que no existe");
  assert.ok(!pasa(facturasSueltasBody, { accion: "guardar", proveedor: ["a"] }), "una lista donde va un texto");
  assert.ok(!pasa(facturasSueltasBody, { accion: "guardar", renglones: [{ precio: { valor: 1 } }] }), "precio que es un objeto");
  assert.ok(!pasa(facturasSueltasBody, { accion: "guardar", renglones: Array.from({ length: 10001 }, () => ({})) }), "más renglones que cualquier lista");
  assert.ok(!pasa(facturasSueltasBody, { accion: "descartar", renglon_ids: Array.from({ length: 501 }, (_, i) => i + 1) }), "más de 500 renglones");
  assert.ok(!pasa(facturasSueltasBody, { accion: "anular", id: -3 }), "id negativo");
  assert.ok(!pasa(facturasSueltasBody, { accion: "leer", archivo: 123 }), "archivo que no es texto");
});

test("planilla MRP — pasa lo que manda el script y frena lo mal armado", () => {
  assert.ok(pasa(planillaConfirmarBody, { articulos: [{ alta: 12, sku: "3.31" }, { alta: "13", sku: "" }] }));
  assert.ok(pasa(planillaConfirmarBody, {}), "sin artículos: la ruta da su aviso de siempre");
  assert.ok(!pasa(planillaConfirmarBody, { articulos: "todos" }));
  assert.ok(!pasa(planillaConfirmarBody, { articulos: [{ alta: { x: 1 } }] }));
});

function rutas(dir) {
  return readdirSync(join(RAIZ, dir)).flatMap((n) => {
    const p = join(dir, n);
    return statSync(join(RAIZ, p)).isDirectory() ? rutas(p) : /^route\.(js|ts)$/.test(n) ? [p] : [];
  });
}

test("Toda ruta de Stock y Compras que recibe datos los revisa con validateBody", () => {
  const archivos = [...rutas("app/api/stock"), "app/api/compras/route.js", "app/api/facturas-sueltas/route.js"];
  for (const f of archivos) {
    const src = readFileSync(join(RAIZ, f), "utf8");
    const lee = (src.match(/request\.json\(\)/g) || []).length;
    const revisa = (src.match(/validateBody\(/g) || []).length;
    assert.ok(revisa >= lee, `${f}: lee el cuerpo ${lee} veces y lo revisa ${revisa}`);
  }
});

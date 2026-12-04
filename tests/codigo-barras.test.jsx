// tests/codigo-barras.test.jsx — Código de barras de las piezas (06/11, Tadeo):
// la máquina de etiquetas imprime código de barras, no QR. El código es
// OT-Módulo-Pieza, "M7819-GB2P-11", y se lee con la cámara de Gypi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { modulosCode128, svgBarras, entraEnBarras, textoBarrasPieza, leerBarrasPieza, leerBarrasPiezaNumero, otParaBarras, variantesOt, filtroOt, claveOt } = await import("../app/lib/codigoBarras.js");
const { leerQrPieza, htmlEtiquetasPiezas, otsDelCodigo, esDeOtraOt } = await import("../app/lib/piezas.js");
const { leerQr, cotejarQr, otDelQr } = await import("../app/lib/escaneoCarga.js");
const { otDeQr, numeroDeOt, numeroDePdf } = await import("../app/lib/pdfOt.js");

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("Code 128 — inicio B, control y fin; mismo resultado que el estándar", () => {
  // "M7819-GB2P-11" armado a mano: inicio B (104), letras, control, fin
  const bits = modulosCode128("M7819-GB2P-11");
  assert.ok(bits.startsWith("11010010000"), "empieza con el inicio B");
  assert.ok(bits.endsWith("1100011101011"), "termina con el fin");
  assert.equal(bits.length, (13 + 2) * 11 + 13);
  // Ejemplo conocido: "A" = inicio B (104) + 33 + control (104+33)%103=34 + fin
  assert.equal(modulosCode128("A"), "11010010000" + "10100011000" + "10001011000" + "1100011101011");
});

test("Code 128 — solo letras sin tilde, números y signos; si no, null", () => {
  assert.ok(entraEnBarras("M7819-GB2P-11"));
  assert.ok(entraEnBarras("M7819-2.AL1P-11"));
  assert.equal(entraEnBarras("Puño"), false);
  assert.equal(entraEnBarras(""), false);
  assert.equal(entraEnBarras("x".repeat(61)), false);
  assert.equal(svgBarras("Puño"), null);
  const svg = svgBarras("M7819-GB2P-11");
  assert.match(svg, /^<svg [^>]*viewBox="0 0 198 1"/, "178 módulos + 10 de margen a cada lado");
  assert.match(svg, /preserveAspectRatio="none"/);
});

test("código de la pieza — OT con la hija unida por _ + Panel de la planilla (03/12)", () => {
  assert.equal(otParaBarras("M-7819"), "M-7819");
  assert.equal(otParaBarras("m7819"), "M-7819");
  assert.equal(otParaBarras("m-7498-36"), "M-7498_36");
  assert.equal(otParaBarras("M-7932_232"), "M-7932_232");
  assert.equal(otParaBarras("7961"), "7961");
  assert.equal(textoBarrasPieza("M-7819", "GB2P-11"), "M-7819-GB2P-11");
  assert.equal(textoBarrasPieza("M-7932-232", "GB2P-31"), "M-7932_232-GB2P-31");
});

test("código nuevo M-7932_232-GB2P-31 — OT madre_hija, módulo y pieza sin dudas", () => {
  assert.deepEqual(leerBarrasPieza("M-7932_232-GB2P-31"), [{ ot: "M-7932_232", nombre: "GB2P-31" }]);
  assert.deepEqual(leerBarrasPieza("m7932_232-GB2P-31"), [{ ot: "M-7932_232", nombre: "GB2P-31" }]);
  // Sin hija, igual que siempre
  assert.deepEqual(leerBarrasPieza("M-7932-GB2P-31"), [{ ot: "M-7932", nombre: "GB2P-31" }]);
  // Con "_" la pieza puede ser solo un número: no se confunde con la OT
  assert.deepEqual(leerBarrasPieza("M-7932_232-31"), [{ ot: "M-7932_232", nombre: "31" }]);
  // El código de la OT sola no es una pieza
  assert.equal(leerBarrasPieza("M-7932_232"), null);
  assert.deepEqual(leerQrPieza("M-7932_232-GB2P-31"), { ot: "M-7932_232", nombre: "GB2P-31" });
  assert.deepEqual(leerQr("M-7932_232-GB2P-31"), { ot: "M-7932_232", piezaNombre: "GB2P-31" });
  assert.deepEqual(leerQr("M-7932_232"), { ot: "M-7932_232" });
});

test("M-7932_232 y M-7932-232 son la misma OT (planillas viejas con guion)", () => {
  assert.deepEqual(variantesOt("M-7932_232"), ["M-7932_232", "M-7932-232"]);
  assert.deepEqual(variantesOt("M-7932-232"), ["M-7932-232", "M-7932_232"]);
  assert.deepEqual(variantesOt("M-7932"), ["M-7932"]);
  assert.equal(filtroOt("M-7495"), "eq.M-7495");
  assert.equal(filtroOt("M-7932_232"), "in.(%22M-7932_232%22,%22M-7932-232%22)");
  assert.equal(claveOt("m7932_232"), claveOt("M-7932-232"));
  assert.notEqual(claveOt("M-7932_232"), claveOt("M-7932"));
  // La pantalla de Carga y Ver PDF encuentran la OT escrita de la otra forma
  assert.equal(otDelQr("M-7932_232-GB2P-31", [{ ot: "M-7932-232" }]), "M-7932-232");
  assert.equal(otDelQr("M7932-232-GB2P-31", [{ ot: "M-7932_232" }]), "M-7932_232");
  // El aviso de "otra OT" no salta por escribir la hija con _ o con -
  assert.equal(esDeOtraOt(otsDelCodigo("M-7932_232-GB2P-31"), "M-7932-232"), false);
  assert.equal(esDeOtraOt(otsDelCodigo("M-7932_232-GB2P-31"), "M-7932"), false);
  assert.equal(esDeOtraOt(otsDelCodigo("M-7932_232-GB2P-31"), "M-7819"), true);
  // El PDF de la OT hija
  assert.equal(numeroDeOt("M-7932_232"), "7932-232");
  assert.equal(numeroDePdf("7932_232-CLIENTE.pdf"), "7932-232");
});

test("leer el código — con o sin guion en la OT; la OT sola sigue siendo la OT", () => {
  assert.deepEqual(leerBarrasPieza("M7819-GB2P-11"), [{ ot: "M-7819", nombre: "GB2P-11" }]);
  assert.deepEqual(leerBarrasPieza(" m-7819-GB2P-11 "), [{ ot: "M-7819", nombre: "GB2P-11" }]);
  assert.deepEqual(leerBarrasPieza("M7819-2.AL1P-11"), [{ ot: "M-7819", nombre: "2.AL1P-11" }]);
  assert.deepEqual(leerBarrasPieza("7961-GB2P-11"), [{ ot: "7961", nombre: "GB2P-11" }]);
  // Sub-OT: dos lecturas, primero la sub-OT
  assert.deepEqual(leerBarrasPieza("M7498-36-GB2P-11"), [
    { ot: "M-7498-36", nombre: "GB2P-11" },
    { ot: "M-7498", nombre: "36-GB2P-11" },
  ]);
  for (const t of ["M-7498-36", "M-7495", "M7495", "OT M-7495 - PIEZA - X", "7790001234567", ""]) {
    assert.equal(leerBarrasPieza(t), null, t);
  }
});

test("leer el código — planilla vieja con OT hija y pieza que es solo un número (7408-234-32)", () => {
  // Primero la OT hija con la pieza "32"; si no existe, la madre con "234-32"
  assert.deepEqual(leerBarrasPieza("7408-234-32"), [
    { ot: "7408-234", nombre: "32" },
    { ot: "7408", nombre: "234-32" },
  ]);
  assert.deepEqual(leerBarrasPieza("M7408-234-32"), [
    { ot: "M-7408-234", nombre: "32" },
    { ot: "M-7408", nombre: "234-32" },
  ]);
  assert.deepEqual(leerQrPieza("M7408-234-32"), {
    ot: "M-7408-234", nombre: "32", otras: [{ ot: "M-7408", nombre: "234-32" }],
  });
  // La OT hija sola y la pieza solo número sin hija siguen como antes
  assert.equal(leerBarrasPieza("M-7408-234"), null);
  assert.equal(leerBarrasPieza("M7541-32"), null);
});

test("Escanear piezas — el código de barras es el renglón (cada lectura suma una)", () => {
  assert.deepEqual(leerQrPieza("M7819-GB2P-11"), { ot: "M-7819", nombre: "GB2P-11" });
  assert.deepEqual(leerQrPieza("M7498-36-GB2P-11"), { ot: "M-7498-36", nombre: "GB2P-11", otras: [{ ot: "M-7498", nombre: "36-GB2P-11" }] });
  // Los QR de siempre siguen igual
  assert.deepEqual(leerQrPieza("OT M-7495 - PIEZA - 1234"), { ot: "M-7495", id: 1234 });
  assert.deepEqual(leerQrPieza("OT M-7495 - PIEZA - M.izq-11"), { ot: "M-7495", nombre: "M.izq-11" });
  const ruta = leer("app/api/piezas/paso/route.js");
  assert.match(ruta, /lectura\.otras \|\| \[\]/, "con sub-OT prueba la otra lectura");
});

test("Carga y Ver PDF — el código de barras trae la OT y la pieza", () => {
  assert.deepEqual(leerQr("M7819-GB2P-11"), { ot: "M-7819", piezaNombre: "GB2P-11" });
  assert.deepEqual(leerQr("M-7495"), { ot: "M-7495" }, "la OT sola no cambia");
  assert.equal(otDeQr("M7819-GB2P-11"), "M-7819");
  assert.equal(otDelQr("M7498-36-GB2P-11", [{ ot: "M-7498" }]), "M-7498");
  assert.equal(otDelQr("M7498-36-GB2P-11", [{ ot: "M-7498-36" }, { ot: "M-7498" }]), "M-7498-36");
  const sueltos = [{ id: 1, codigo: "GB2P-11", descripcion: "Estante", carga: null }];
  const r = cotejarQr("M7819-GB2P-11", { ot: "M-7819", bultos: [], sueltos });
  assert.equal(r.tipo, "suelto");
  assert.equal(r.item.id, 1);
  const sub = cotejarQr("M7498-36-GB2P-11", { ot: "M-7498-36", bultos: [], sueltos });
  assert.equal(sub.tipo, "suelto", "vale la lectura de la OT abierta");
  assert.match(cotejarQr("M7820-GB2P-11", { ot: "M-7819", bultos: [], sueltos }).error, /OT M-7820/);
});

test("pieza que se llama solo con un número (M7541-32) — Escanear piezas y Carga la encuentran", () => {
  assert.deepEqual(leerBarrasPiezaNumero("M7541-32"), { ot: "M-7541", nombre: "32" });
  assert.deepEqual(leerBarrasPiezaNumero(" m-7541-32 "), { ot: "M-7541", nombre: "32" });
  assert.deepEqual(leerBarrasPiezaNumero("7541-32"), { ot: "7541", nombre: "32" });
  for (const t of ["M7819-GB2P-11", "M-7495", "M7495", "7790001234567", ""]) {
    assert.equal(leerBarrasPiezaNumero(t), null, t);
  }
  // leerBarrasPieza sigue sin tomarlo (puede ser una sub-OT)
  assert.equal(leerBarrasPieza("M7541-32"), null);
  // Escanear piezas: si la OT tiene la pieza "32", se anota esa
  const ruta = leer("app/api/piezas/paso/route.js");
  assert.match(ruta, /leerBarrasPiezaNumero\(datos\.codigo\)/);
  assert.match(ruta, /unidadesDelRenglon\(sesion, numero\.ot, numero\.nombre, opts\)/);
  // Carga: vale la lectura de la OT abierta
  assert.deepEqual(leerQr("M7541-32"), { ot: "M7541-32", otras: [{ ot: "M-7541", piezaNombre: "32" }] });
  const sueltos = [{ id: 7, codigo: "32", descripcion: "Lateral", carga: null }];
  const r = cotejarQr("M7541-32", { ot: "M-7541", bultos: [], sueltos });
  assert.equal(r.tipo, "suelto");
  assert.equal(r.item.id, 7);
  assert.equal(cotejarQr("M-7498-36", { ot: "M-7498-36", bultos: [], sueltos }).tipo, "ot", "el código de la sub-OT sigue siendo la OT");
  assert.equal(otDelQr("M-7498-36", [{ ot: "M-7498" }, { ot: "M-7498-36" }]), "M-7498-36");
  assert.equal(otDelQr("M7541-32", [{ ot: "M-7541" }]), "M-7541");
  assert.equal(otDeQr("M-7498-36"), "M-7498-36", "Ver PDF no cambia");
});

test("cámara — por defecto lee QR y código de barras", () => {
  const escaner = leer("app/components/EscanerCodigo.jsx");
  assert.match(escaner, /FORMATOS = \["qr_code", "code_128", "code_39"\]/);
  assert.match(escaner, /formatos = FORMATOS/);
});

test("etiquetas de 🧩 Piezas — código de barras abajo con el texto legible", async () => {
  const html = await htmlEtiquetasPiezas({ ot: "M-7819", piezas: [{ id: 5, nombre: "GB2P-11", modulo: "GB2P", unidad: 1, de: 3 }], tamano: { ancho: 50, alto: 30 } });
  assert.match(html, /class="etiqueta con-barras"/);
  assert.match(html, /data-barras="M-7819-GB2P-11"/);
  assert.match(html, /<div class="codigo">M-7819-GB2P-11<\/div>/);
  assert.match(html, /Cant\. 3/);
  // Con ñ o tildes no entra en barras: va el QR de siempre
  const conEnie = await htmlEtiquetasPiezas({ ot: "M-7819", piezas: [{ id: 6, nombre: "Puño", unidad: 1, de: 1 }], tamano: { ancho: 50, alto: 30 } });
  assert.doesNotMatch(conEnie, /class="etiqueta con-barras"/);
  assert.match(conEnie, /class="qr"/);
});

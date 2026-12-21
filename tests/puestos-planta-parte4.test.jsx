// tests/puestos-planta-parte4.test.jsx — Puestos del catálogo en la planta,
// parte 4 (Tadeo, 21/12): el nombre del puesto en avisos y listas, la matriz
// sugiere el 2° y 3°, el organigrama cuenta a los que tienen el puesto de 2° o
// 3° (en la oficina lo ocupan, en la planta lo cubren) y sale como árbol
// clásico en hoja apaisada.
import "./helpers/domSetup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fueraDelCalculo } from "../app/lib/cargaPlanta.js";
import { normalizarParametros } from "../app/lib/planificacion.js";
import { lugarLibre, nombreEnPuesto, organigrama, sugeridosPorMatriz, textoCubren, textoPuestos } from "../app/lib/puestosTrabajo.js";
import { htmlManualPuestos, htmlOrganigrama } from "../app/lib/puestoDocumento.js";

const CAT = {
  areas: [{ id: "a1", nombre: "Dirección", orden: 1 }, { id: "a2", nombre: "Producción", orden: 2 }],
  niveles: [{ id: "n6", nombre: "Dirección", orden: 6 }, { id: "n5", nombre: "Gerente", orden: 5 }, { id: "n2", nombre: "Operativo", orden: 2 }],
  puestos: [
    { id: "asam", nombre: "Asamblea de Socios", area_id: "a1", nivel_id: "n6", dotacion: 3 },
    { id: "gop", nombre: "Gerente de Operaciones", area_id: "a1", nivel_id: "n5", reporta_a: "asam", dotacion: 1 },
    { id: "arm", nombre: "Armador", area_id: "a2", nivel_id: "n2", reporta_a: "gop", etapa_codigo: 4, dotacion: 4 },
    { id: "gar", nombre: "Operario de garlopa", area_id: "a2", nivel_id: "n2", reporta_a: "gop", etapa_codigo: 30 },
    { id: "cho", nombre: "Chofer", nivel_id: "n2", reporta_a: "gop" },
  ],
};
const GENTE = [
  { id: 1, nombre: "Zacarías", puesto_id: "gop", puesto_2_id: "asam" },
  { id: 2, nombre: "Tadeo", puesto_id: "asam" },
  { id: 3, nombre: "Beto", puesto_id: "arm", puesto_2_id: "cho" },
  { id: 4, nombre: "Ciro", puesto_id: "gar", puesto_2_id: "arm" },
];

test("organigrama: en un puesto de oficina el 2° lo ocupa; en uno de la planta lo cubre", () => {
  const [asam] = organigrama(CAT, GENTE);
  assert.deepEqual(asam.personas.map((e) => e.nombre), ["Tadeo", "Zacarías"]);
  assert.equal(asam.faltan, 1);
  const gop = asam.hijos[0];
  assert.deepEqual(gop.personas.map((e) => e.nombre), ["Zacarías"]);
  const arm = gop.hijos.find((n) => n.puesto.id === "arm");
  assert.deepEqual(arm.personas.map((e) => e.nombre), ["Beto"]);
  assert.deepEqual(arm.cubren.map((e) => e.nombre), ["Ciro"]);
  assert.equal(arm.faltan, 3, "el que cubre no suma a la dotación");
  assert.equal(textoCubren(arm), "lo cubre 1");
  const cho = gop.hijos.find((n) => n.puesto.id === "cho");
  assert.deepEqual(cho.personas.map((e) => e.nombre), ["Beto"], "Chofer no tiene etapa: de 2° lo ocupa");
  assert.equal(nombreEnPuesto(GENTE[0], "asam"), "Zacarías (2°)");
  assert.equal(nombreEnPuesto(GENTE[0], "gop"), "Zacarías");
  // Sin 2°/3° cargados (antes de la 252) queda como antes
  const [viejo] = organigrama(CAT, GENTE.map(({ puesto_2_id, ...e }) => e));
  assert.deepEqual(viejo.personas.map((e) => e.nombre), ["Tadeo"]);
});

test("organigrama en PDF: cajas por nivel, hoja apaisada A4 o A3, colores por área y leyenda", () => {
  const html = htmlOrganigrama({ cat: CAT, empleados: GENTE });
  assert.match(html, /@page \{ size: A4 landscape/);
  assert.match(htmlOrganigrama({ cat: CAT, empleados: GENTE, hoja: "A3" }), /@page \{ size: A3 landscape/);
  assert.match(html, /class="hoja" data-org="A4"/);
  assert.match(html, /<span class="niv">Dirección<\/span><span class="pie"><span>2 de 3<\/span><span class="falta">falta 1<\/span><\/span><\/div><b>Asamblea de Socios<\/b><div class="gente">Tadeo, Zacarías \(2°\)<\/div>/);
  assert.match(html, /class="nodo c0" style="left:\d+px;top:0px"/);
  assert.match(html, /Lo cubren: Ciro \(2°\)/);
  assert.match(html, /faltan 3/);
  assert.match(html, /class="leyenda">.*Dirección.*Producción.*Sin área/s);
  assert.match(html, /class="nodo c1" style="[^"]+"><div class="cab"><span class="niv">Operativo<\/span>.*<b>Armador/);
  assert.match(html, /\.c1 \{ --c: #059669; \}/);
  assert.match(html, /<svg [^>]+><path d="M /, "las líneas van en un dibujo");
  // El manual: la portada con el organigrama apaisada, las fichas verticales
  const manual = htmlManualPuestos({ cat: CAT, empleados: GENTE });
  assert.match(manual, /@page \{ size: A4 portrait; margin: 12mm; \} @page apaisada \{ size: A4 landscape/);
  assert.match(manual, /\.hoja\[data-org\] \{ page: apaisada; \}/);
  assert.equal((manual.match(/class="hoja" data-org="A4"/g) || []).length, 1, "solo la portada");
  assert.match(manual, /class="lienzo"/);
  assert.match(manual, /Lo cubren si hace falta<\/span>Ciro \(2°\)/);
  assert.match(manual, /Lo ocupan<\/span>Tadeo, Zacarías \(2°\)/);
  assert.match(htmlOrganigrama({ cat: { areas: [], puestos: [] } }), /Todavía no hay puestos/);
});

test("la matriz sugiere el 2° y 3°: grado 2 o 3, que no tenga, primero el más alto", () => {
  const grados = new Map([["arm", 3], ["gar", 2], ["cho", 1], ["gop", 3]]);
  const emp = { puesto_id: "gop", puesto_2_id: null, puesto_3_id: null };
  assert.deepEqual(sugeridosPorMatriz(emp, grados, CAT.puestos).map((s) => [s.puesto.id, s.grado]), [["arm", 3], ["gar", 2]]);
  assert.deepEqual(sugeridosPorMatriz({ ...emp, puesto_2_id: "arm" }, grados, CAT.puestos).map((s) => s.puesto.id), ["gar"]);
  assert.deepEqual(sugeridosPorMatriz(emp, grados, CAT.puestos.map((p) => (p.id === "arm" ? { ...p, activo: false } : p))).map((s) => s.puesto.id), ["gar"]);
  assert.deepEqual(sugeridosPorMatriz(emp, null, CAT.puestos), []);
  assert.equal(lugarLibre(emp), "puesto_2_id");
  assert.equal(lugarLibre({ ...emp, puesto_2_id: "arm" }), "puesto_3_id");
  assert.equal(lugarLibre({ ...emp, puesto_2_id: "arm", puesto_3_id: "gar" }), null);
  assert.equal(lugarLibre({ puesto_id: null }), null);
});

test("listas: el nombre del puesto con 2° y 3°", () => {
  assert.equal(textoPuestos(GENTE[2], CAT.puestos), "Armador · 2° Chofer");
  assert.equal(textoPuestos({ puesto_id: "gop", puesto_2_id: "asam", puesto_3_id: "cho" }, CAT.puestos), "Gerente de Operaciones · 2° Asamblea de Socios · 3° Chofer");
  assert.equal(textoPuestos({ puesto_id: null }, CAT.puestos), "");
  assert.equal(textoPuestos({ puesto_id: "borrado" }, CAT.puestos), "");
});

test("avisos de Planificación: nombran el puesto del catálogo; sin catálogo, como antes", () => {
  const DIVS = [{ id: "d1", clave: "muebles", label: "Muebles" }, { id: "d2", clave: "aluminio", label: "Aluminio" }];
  const diagrama = { lun: { in: "08:00", out: "17:00" } };
  const b = { rol: "operativo", activo: true, division: "muebles", diagrama };
  const gente = [
    { ...b, id: 1, nombre: "Chofer", puesto_planta: "sin_etapa", puesto_id: "cho" },
    { ...b, id: 2, nombre: "Garlopa", puesto_planta: "e30", puesto_id: "gar" },
    { ...b, id: 3, nombre: "Alu", division: "aluminio", puesto_planta: "sin_etapa", puesto_planta_2: "armado", puesto_id: "cho", puesto_2_id: "arm" },
  ];
  const params = normalizarParametros({});
  const etapas = [{ codigo: 30, nombre: "Garlopa", activa: true }];
  const con = fueraDelCalculo(gente, DIVS, DIVS[0], params, etapas, CAT.puestos);
  const motivo = (n, f) => f.lista.find((x) => x.nombre === n)?.motivo;
  assert.match(motivo("Chofer", con), /^su puesto \(Chofer\) no tiene etapa/);
  assert.match(motivo("Garlopa", con), /^su puesto \(Operario de garlopa\) es de una etapa que no se planifica/);
  assert.deepEqual(con.refuerzos.map((r) => r.puestos), [["Armador"]]);
  const sin = fueraDelCalculo(gente, DIVS, DIVS[0], params, etapas);
  assert.match(motivo("Chofer", sin), /^su puesto no tiene etapa/);
  assert.match(motivo("Garlopa", sin), /es una etapa que no se planifica/);
  assert.deepEqual(sin.refuerzos.map((r) => r.puestos), [["Armado"]]);
});

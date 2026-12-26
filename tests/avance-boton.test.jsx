// tests/avance-boton.test.jsx — 📈 Avance (plan de canales únicos, P2; 07/12):
// un solo catálogo para anotar el avance de producción en el detalle de la
// OT, el Tablero de producción y el Inicio de planta, y cada forma con un
// solo formulario que termina en /api/avance (el registro único de avance).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import {
  DOCUMENTOS_AVANCE, ORDEN_AVANCE, documentosAvance, etapasParaAvance, cuerpoAvance, textoHecho,
} from "../app/lib/registrarAvance.js";
import { CatalogoAvance, EtapaAvance, BotonAvance } from "../app/components/BotonAvance.jsx";

afterEach(cleanup);
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), "utf8");
const ETAPAS = [
  { codigo: 1, nombre: "Corte", icono: "🪚" },
  { codigo: 2, nombre: "Armado" },
  { codigo: 9, nombre: "Control de calidad" },
];

test("avance — el operario escanea o avisa que terminó; gestión además marca \"no aplica\" (26/12: sin firma)", () => {
  assert.deepEqual(documentosAvance("empleado"), ["escanear", "terminar"]);
  assert.deepEqual(documentosAvance("gerencial"), ORDEN_AVANCE);
  assert.deepEqual(documentosAvance("administrativo", ["no_aplica"]), ["no_aplica"]);
  assert.ok(!ORDEN_AVANCE.includes("firmar"));
  for (const id of ORDEN_AVANCE) assert.ok(DOCUMENTOS_AVANCE[id].nombre && DOCUMENTOS_AVANCE[id].icono && DOCUMENTOS_AVANCE[id].detalle, id);
});

test("avance — las etapas de la OT, sin Control; el cuerpo y el aviso", () => {
  assert.deepEqual(etapasParaAvance({ ot: "M-1" }, ETAPAS).map((e) => e.codigo), [1, 2]);
  assert.deepEqual(cuerpoAvance("terminar", { ot: 7408, etapa: "2" }), { accion: "terminar", ot: "7408", etapa: 2 });
  assert.deepEqual(cuerpoAvance("no_aplica", { ot: "M-1", etapa: 1 }), { accion: "no_aplica", ot: "M-1", etapa: 1 });
  assert.equal(textoHecho("terminar", "Corte", "M-1"), "Listo: Corte de la OT M-1 quedó terminada");
  assert.doesNotMatch(textoHecho("terminar", "Corte", "M-1"), /firma/);
});

test("avance — el catálogo elige una forma", () => {
  const elegidos = [];
  render(<CatalogoAvance documentos={["escanear", "terminar"]} onElegir={(id) => elegidos.push(id)} />);
  fireEvent.click(screen.getByText("Terminé una etapa"));
  assert.deepEqual(elegidos, ["terminar"]);
  assert.equal(screen.queryByText("Firmar una etapa"), null);
});

test("avance — terminar una etapa manda al registro único", async () => {
  const llamadas = [];
  global.fetch = async (url, o) => { llamadas.push({ url, body: JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true, avance: { etapa: 2 } }), { status: 200 }); };
  let listo = null;
  render(<EtapaAvance doc="terminar" ot="M-1" etapas={ETAPAS} onListo={(d) => { listo = d; }} onClose={() => {}} />);
  assert.equal(screen.queryByText("Control de calidad"), null);
  fireEvent.click(screen.getByRole("radio", { name: /Armado/ }));
  fireEvent.click(screen.getByText("✅ Terminé esta etapa"));
  await waitFor(() => assert.ok(listo));
  assert.deepEqual(llamadas, [{ url: "/api/avance", body: { accion: "terminar", ot: "M-1", etapa: 2 } }]);
});

test("avance — gestión marca que una etapa no aplica", async () => {
  const llamadas = [];
  global.fetch = async (url, o) => { llamadas.push(JSON.parse(o.body)); return new Response("{}", { status: 200 }); };
  let listo = false;
  render(<EtapaAvance doc="no_aplica" ot="M-1" etapas={ETAPAS} onListo={() => { listo = true; }} onClose={() => {}} />);
  fireEvent.click(screen.getByRole("radio", { name: /Corte/ }));
  fireEvent.click(screen.getByText("Marcar que no aplica"));
  await waitFor(() => assert.ok(listo));
  assert.deepEqual(llamadas, [{ accion: "no_aplica", ot: "M-1", etapa: 1 }]);
});

test("avance — con la OT ya sabida, terminar va directo a elegir la etapa", () => {
  render(<BotonAvance usuario={{ rol: "empleado", empresa_id: "e" }} etapas={ETAPAS} contexto={{ ot: "M-5" }} />);
  fireEvent.click(screen.getByText("📈 Avance"));
  assert.ok(screen.getByText("📈 Avance · OT M-5"));
  fireEvent.click(screen.getByText("Terminé una etapa"));
  assert.ok(screen.getByRole("radio", { name: /Corte/ }));
});

test("avance — el mismo botón en el detalle de la OT, el Tablero y el Inicio de planta", () => {
  assert.match(leer("app/components/DetalleOp.jsx"), /<BotonAvance [^>]*contexto=\{\{ proyecto \}\}/);
  assert.match(leer("app/components/TableroOt.jsx"), /<BotonAvance /);
  const home = leer("app/components/screens/HomeEmp.jsx");
  assert.match(home, /<BotonAvance [^>]*directo="escanear"/);
  assert.match(home, /<BotonAvance [^>]*directo="terminar"/);
  assert.doesNotMatch(home, /import EscanearPiezas/, "el Inicio ya no abre Escanear piezas por su cuenta");
});

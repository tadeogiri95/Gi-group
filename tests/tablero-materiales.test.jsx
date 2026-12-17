// tests/tablero-materiales.test.jsx — B3 (auditoría 17/12): el inicio de
// Materiales como tablero (botones grandes, salud, números de colores y
// "Para arreglar primero").
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { contadoresMateriales, paraArreglarPrimero, porLlegar, textoSinContar } from "../app/lib/tableroMateriales.js";

afterEach(() => cleanup());

const { default: TableroMateriales } = await import("../app/components/TableroMateriales.jsx");

const ARTS = [
  { sku: "A", nombre: "CANTO PVC 22", unidad: "MT", stock: -473, disponible: -473, activo: true },
  { sku: "B", nombre: "PERFIL 6MT", unidad: "MT", stock: -38.5, disponible: -38.5, activo: true },
  { sku: "C", nombre: "CORREDERA 300", unidad: "PZ", stock: 8, disponible: 8, sugerido: 32, semaforo: "🔴 URGENTE", activo: true },
  { sku: "D", nombre: "BISAGRA", unidad: "PZ", stock: 40, disponible: 40, semaforo: "✅ OK", activo: true },
  { sku: "E", nombre: "VIEJO", stock: -5, activo: false },
];

test("contadores — negativos y urgentes (un negativo no es urgente; los inactivos no cuentan)", () => {
  assert.deepEqual(contadoresMateriales(ARTS), { negativos: 2, urgentes: 1 });
});

test("para arreglar primero — el más negativo primero, después los urgentes con su barra", () => {
  const l = paraArreglarPrimero(ARTS);
  assert.deepEqual(l.map((f) => [f.sku, f.tipo, f.texto]), [["A", "negativo", "-473 MT"], ["B", "negativo", "-38,5 MT"], ["C", "urgente", "8 / 40 PZ"]]);
  assert.equal(l[2].verde, 20);
  assert.equal(paraArreglarPrimero(ARTS, 1).length, 1);
  // Muchos negativos no tapan a los urgentes: quedan 2 lugares para ellos
  const muchos = [...Array.from({ length: 10 }, (_, i) => ({ sku: `n${i}`, stock: -1 - i, activo: true })), ...ARTS];
  assert.deepEqual(paraArreglarPrimero(muchos).map((f) => f.tipo), ["negativo", "negativo", "negativo", "negativo", "urgente"]);
});

test("por llegar — enviadas o en parte hasta 7 días (las atrasadas también)", () => {
  const r = porLlegar([
    { estado: "enviada", fecha_prometida: "2026-12-20" },
    { estado: "recibida_parcial", fecha_prometida: "2026-12-10" },
    { estado: "enviada", fecha_prometida: "2026-12-30" },
    { estado: "borrador", fecha_prometida: "2026-12-18" },
    { estado: "enviada", fecha_prometida: null },
  ], "2026-12-17");
  assert.deepEqual(r, { total: 2, atrasadas: 1 });
  assert.equal(textoSinContar(null), "nunca se contó");
  assert.equal(textoSinContar(1), "día sin contar");
});

function mockOficina() {
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/api/stock/salud")) {
      return Response.json({ ok: true, semanas: [{ desde: "2026-12-14", hasta: "2026-12-20", exactitud: 72, conteos: 3, con_ot: 61, movimientos: 10, negativos: 60 }], actual: { dias_sin_contar: 9 } });
    }
    const path = String(JSON.parse(opts?.body || "{}").path || "");
    if (path.startsWith("ordenes_compra")) return Response.json({ data: [{ estado: "enviada", fecha_prometida: "2000-01-01" }] });
    return Response.json({ data: [] });
  };
}

test("oficina — botones, salud, números que llevan a cada lugar y lo que hay que arreglar", async () => {
  mockOficina();
  const filtros = [];
  const abiertas = [];
  const fichas = [];
  render(<TableroMateriales usuario={{ id: "u", rol: "administrativo", empresa_id: "e" }} empresaId="e" articulos={ARTS}
    onTanda={(t) => filtros.push(`tanda:${t}`)} onFiltro={(f) => filtros.push(f)} onFicha={(a) => fichas.push(a.sku)}
    onAbrir={(p) => { abiertas.push(p); return true; }} />);
  for (const n of ["Retirar", "Ingresar", "Contar", "Pedir"]) assert.ok(screen.getByText(n));
  await screen.findByText("🩺 Salud del inventario");
  assert.ok(screen.getByRole("img", { name: "72% de los conteos coinciden" }));
  assert.ok(screen.getByText(/3 conteos · 61% de retiros con OT/));
  await screen.findByText(/por llegar esta semana \(1 atrasadas\)/);
  assert.ok(screen.getByText("días sin contar"));

  fireEvent.click(screen.getByText("Ingresar"));
  fireEvent.click(screen.getByText("Pedir"));
  fireEvent.click(screen.getByText("en negativo · arreglar"));
  fireEvent.click(screen.getByText("urgentes · pedir"));
  assert.deepEqual(filtros, ["tanda:ingreso", "urgentes"]);
  assert.deepEqual(abiertas, ["compras", "stock-a-revisar"]);

  const lista = screen.getByRole("list", { name: "Para arreglar primero" });
  assert.match(lista.textContent, /CANTO PVC 22.*PERFIL 6MT.*CORREDERA 300/);
  fireEvent.click(screen.getByText("CANTO PVC 22"));
  assert.deepEqual(fichas, ["A"]);
});

test("operario — sin salud ni Compras: Devolver y Más; el número de negativos filtra la lista", async () => {
  let pidioSalud = false;
  global.fetch = async (url) => { if (String(url).includes("/api/stock/salud")) pidioSalud = true; return Response.json({ data: [] }); };
  const filtros = [];
  render(<TableroMateriales usuario={{ id: "u", rol: "operativo", empresa_id: "e" }} empresaId="e" articulos={ARTS}
    onFiltro={(f) => filtros.push(f)} onFicha={() => {}} onAbrir={() => true} />);
  assert.ok(screen.getByText("Devolver"));
  assert.ok(screen.getByText("Más"));
  assert.equal(screen.queryByText("Pedir"), null);
  assert.equal(screen.queryByText("Ingresar"), null);
  fireEvent.click(screen.getByText("en negativo · arreglar"));
  assert.deepEqual(filtros, ["negativos"]);
  await waitFor(() => assert.equal(pidioSalud, false));
  assert.equal(screen.queryByText("🩺 Salud del inventario"), null);
});

test("B4 — cómo está cada artículo de la lista: negativo, para pedir, alcanza o no hay", async () => {
  const { estadoArticulo } = await import("../app/lib/tableroMateriales.js");
  assert.equal(estadoArticulo(ARTS[0]).tono, "rojo");
  const c = estadoArticulo(ARTS[2]);
  assert.deepEqual([c.tono, c.verde, c.texto], ["ambar", 20, "Hay 8, faltan 32 para pedir"]);
  assert.deepEqual(estadoArticulo(ARTS[3]), { tono: "verde", verde: 100, texto: "Hay 40, alcanza" });
  assert.equal(estadoArticulo({ stock: 0, disponible: 0 }).tono, "gris");
  assert.equal(estadoArticulo({ stock: 3, disponible: 3, semaforo: "🟡 PEDIR" }).texto, "Hay 3, está bajo");
});

test("B4 — la lista de Stock muestra foto (o 📦) y la barra de cada artículo", async () => {
  const { default: StockScreen } = await import("../app/components/StockScreen.jsx");
  global.fetch = async (url, opts = {}) => {
    const path = String(JSON.parse(opts?.body || "{}").path || "");
    if (path.startsWith("articulos_stock")) return Response.json({ data: [ARTS[0], ARTS[2], { ...ARTS[3], foto_url: "https://x/b.jpg" }] });
    return Response.json({ data: [] });
  };
  render(<StockScreen empresa={{ slug: "gi" }} empresaId="e" usuario={{ id: "u", rol: "operativo", empresa_id: "e" }} />);
  await screen.findByRole("img", { name: "Hay 8, faltan 32 para pedir" });
  assert.ok(screen.getAllByRole("img", { name: "En negativo: hay que contarlo o cargar el ingreso" }).length >= 1);
  assert.ok(screen.getByRole("img", { name: "Hay 40, alcanza" }));
  assert.ok(screen.getByAltText("Foto de BISAGRA"));
});

// ─── B5: recordatorio de conteo ───

test("B5 — recordatorio: faltan hasta la meta; nada si se llegó, es fin de semana o no hay qué contar", async () => {
  const { recordatorioConteo, esFinDeSemana } = await import("../app/lib/conteoStock.js");
  const lista = [{ sku: "A", nombre: "CANTO" }, { sku: "B", nombre: "PERFIL" }, { sku: "C", nombre: "BISAGRA" }, { sku: "D", nombre: "TORNILLO" }, { sku: "E", nombre: "MANIJA" }, { sku: "F", nombre: "COLA" }];
  const r = recordatorioConteo({ contadosHoy: 0, paraContar: lista, hoy: "2026-12-17" });
  assert.deepEqual([r.faltan, r.texto, r.primeros], [5, "Contá 5 artículos hoy (unos 5 minutos)", ["CANTO", "PERFIL", "BISAGRA"]]);
  assert.equal(recordatorioConteo({ contadosHoy: 4, paraContar: lista, hoy: "2026-12-17" }).texto, "Hoy van 4 de 5: faltan 1 artículo");
  assert.equal(recordatorioConteo({ contadosHoy: 2, paraContar: lista.slice(0, 1), hoy: "2026-12-17" }).faltan, 1, "no pide más de lo que hay para contar");
  assert.equal(recordatorioConteo({ contadosHoy: 5, paraContar: lista, hoy: "2026-12-17" }), null);
  assert.equal(recordatorioConteo({ contadosHoy: 0, paraContar: lista, hoy: "2026-12-19" }), null, "sábado");
  assert.equal(recordatorioConteo({ contadosHoy: 0, paraContar: [], hoy: "2026-12-17" }), null);
  assert.equal(esFinDeSemana("2026-12-20"), true);
  assert.equal(esFinDeSemana("2026-12-21"), false);
});

test("B5 — la tarjeta: cuántos faltan, Contar ahora y Hoy no (hasta mañana)", async () => {
  const { default: RecordatorioConteo, CLAVE_HOY_NO } = await import("../app/components/RecordatorioConteo.jsx");
  localStorage.removeItem(CLAVE_HOY_NO);
  global.fetch = async (url) => {
    if (String(url).includes("/api/stock/conteo")) {
      return Response.json({ ok: true, para_contar: [{ sku: "A", nombre: "CANTO PVC 22", motivo: "En negativo", prioridad: 1 }, { sku: "B", nombre: "PERFIL", motivo: "En negativo", prioridad: 1 }], ultimos: [], hoy: { fecha: "2026-12-17", contados: 1, meta: 5 } });
    }
    return Response.json({ data: [] });
  };
  render(<RecordatorioConteo usuario={{ id: "u", rol: "operativo", empresa_id: "e" }} empresaId="e" />);
  await screen.findByText("Hoy van 1 de 5: faltan 2 artículos");
  assert.ok(screen.getByText("Empezá por: CANTO PVC 22, PERFIL"));
  assert.ok(screen.getByRole("img", { name: "Hoy se contaron 1 de 5" }));
  assert.ok(screen.getByText("🔢 Contar ahora"));
  fireEvent.click(screen.getByText("Hoy no"));
  assert.equal(screen.queryByText(/Hoy van 1 de 5/), null);
  assert.equal(localStorage.getItem(CLAVE_HOY_NO), "2026-12-17");
  cleanup();
  render(<RecordatorioConteo usuario={{ id: "u", rol: "operativo", empresa_id: "e" }} empresaId="e" />);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(screen.queryByText(/Hoy van/), null, "no vuelve a aparecer hoy");
  localStorage.removeItem(CLAVE_HOY_NO);
});

test("B5 — está en el Inicio del operario y en el tablero de Materiales; la ruta manda los de hoy", async () => {
  const { readFileSync } = await import("node:fs");
  const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(leer("app/components/screens/HomeEmp.jsx"), /<RecordatorioConteo [^>]*ancha/);
  assert.match(leer("app/components/TableroMateriales.jsx"), /<RecordatorioConteo /);
  assert.match(leer("app/api/stock/conteo/route.js"), /hoy: \{ fecha: hoyMovimiento\(\), contados:/);
});

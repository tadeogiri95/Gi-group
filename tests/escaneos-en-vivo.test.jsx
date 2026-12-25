// tests/escaneos-en-vivo.test.jsx — Pedido de Tadeo (25/12): ver en tiempo real
// en el Inicio de gerencia los escaneos por puesto, con pieza, OT, obra,
// descripción y cliente.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";

const { default: EscaneosEnVivo } = await import("../app/components/EscaneosEnVivo.jsx");
const { escaneosDelDia, escaneosPorOt, escaneosPorPuesto } = await import("../app/lib/inicioGerencia.js");
const { avisarCambio, alCambiar, recargaInicio } = await import("../app/lib/avisosEnVivo.js");
const { consultasInicio } = await import("../app/lib/cargaInicio.js");

afterEach(() => cleanup());

const ETAPAS = [
  { codigo: 10, nombre: "Canto", orden: 2, activa: true, por_pieza: true },
  { codigo: 1, nombre: "Corte", orden: 1, activa: true, por_pieza: true },
  { codigo: 9, nombre: "CNC", orden: 3, activa: true, por_pieza: true },
  { codigo: 20, nombre: "Diseño", orden: 0, activa: true, por_pieza: false },
];
const paso = (id, hora, x = {}) => ({ id, pieza_id: id, ot: "7495", etapa: 1, created_at: `2026-12-25T${hora}+00:00`, piezas_ot: { nombre: `Pieza ${id}`, modulo: null }, empleados: { nombre: "Ana" }, ...x });
const PROYECTOS = {
  7495: { ot: "7495", cliente: "Riofrio", obra: "Edificio Maipú", descripcion: "Cocina" },
  7600: { ot: "7600", cliente: "Otro", obra: "Casa Lago", descripcion: "Placard" },
};

/** Servidor simulado: `base` se puede cambiar para simular escaneos nuevos. */
function servidor(base) {
  const pedidos = [];
  global.fetch = async (_url, opts) => {
    const path = decodeURIComponent(JSON.parse(opts?.body || "{}").path || "");
    pedidos.push(path);
    const tabla = path.split("?")[0];
    if (base.falla) return Response.json({ error: "sin señal" }, { status: 500 });
    if (tabla === "proyectos") return Response.json({ ok: true, data: Object.values(PROYECTOS).filter((p) => path.includes(`"${p.ot}"`)) });
    return Response.json({ ok: true, data: base[tabla] || [] });
  };
  return pedidos;
}

test("cada escaneo trae pieza, OT, cliente, obra y descripción, en su puesto; el puesto quieto se nombra abajo", async () => {
  servidor({ pasos_pieza: [paso(1, "11:05:00"), paso(2, "12:30:00", { etapa: 10, ot: "7600", empleados: { nombre: "Juan" } })] });
  render(<EscaneosEnVivo empresaId="e-1" etapas={ETAPAS} />);
  await screen.findByText("Casa Lago", { exact: false });
  assert.deepEqual(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label")), ["Corte", "Canto"], "en el orden de la planta");
  const corte = within(screen.getByRole("group", { name: "Corte" })).getByRole("listitem").textContent;
  assert.equal(corte, "08:05Pieza 1OT 7495 · Riofrio · Edificio Maipú · CocinaAna");
  assert.ok(screen.getByText("Sin escaneos hoy: CNC."));
});

test("en vivo: con el aviso del canal el escaneo nuevo aparece solo y marcado; otra tabla no hace nada", async () => {
  const base = { pasos_pieza: [paso(1, "11:05:00")] };
  const pedidos = servidor(base);
  render(<EscaneosEnVivo empresaId="e-1" etapas={ETAPAS} />);
  await screen.findByText("Cocina", { exact: false });
  assert.equal(screen.queryByText("Nuevo"), null, "al abrir nada es nuevo");
  const antes = pedidos.length;
  avisarCambio("fin_operaciones");
  await new Promise((r) => setTimeout(r, 1700));
  assert.equal(pedidos.length, antes);
  base.pasos_pieza = [paso(2, "11:06:00", { ot: "7600" }), ...base.pasos_pieza];
  avisarCambio("pasos_pieza");
  await screen.findByText("Pieza 2", { exact: false }, { timeout: 4000 });
  assert.equal(screen.getAllByText("Nuevo").length, 1);
  await screen.findByText("Placard", { exact: false });
  assert.equal(pedidos.filter((p) => p.startsWith("proyectos?")).length, 2, "solo pide la OT que no conocía");

  // Un corte de señal no borra lo que se ve
  base.falla = true;
  const n = pedidos.length;
  avisarCambio("lados_pieza");
  await waitFor(() => assert.ok(pedidos.length > n), { timeout: 4000 });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(screen.getByText("Pieza 2", { exact: false }));
});

test("muestra los últimos 5 de cada puesto y el resto con un toque", async () => {
  servidor({ pasos_pieza: Array.from({ length: 7 }, (_, i) => paso(i + 1, `11:0${i}:00`)) });
  render(<EscaneosEnVivo empresaId="e-1" etapas={ETAPAS} />);
  const ver = await screen.findByRole("button", { name: "Ver todos los de hoy" });
  assert.equal(screen.getAllByRole("listitem").length, 5);
  fireEvent.click(ver);
  assert.equal(screen.getAllByRole("listitem").length, 7);
});

test("sin escaneos (planta parada) lo dice", async () => {
  servidor({});
  render(<EscaneosEnVivo empresaId="e-1" etapas={ETAPAS} />);
  assert.ok(await screen.findByText("Todavía no se escaneó ninguna pieza hoy."));
});

test("un módulo entero es un renglón; una pieza de canto a medias va en curso y no suma", () => {
  const mod = { piezas_ot: { nombre: "Lateral", modulo: "Bajo 1" } };
  const filas = [paso(1, "11:00:00", mod), paso(2, "11:00:00", mod), paso(3, "11:01:00", { etapa: 10 })];
  const lado = (id, pieza_id, hora) => paso(id, hora, { pieza_id, etapa: 10 });
  const e = escaneosDelDia(filas, ETAPAS, { lados: [lado(1, 3, "11:00:30"), lado(2, 8, "11:02:00"), lado(3, 8, "11:03:00")] });
  assert.deepEqual(e.map((x) => [x.hora.slice(11, 16), x.piezas, x.lados]), [["11:03", 0, 2], ["11:01", 1, 0], ["11:00", 2, 0]]);
  assert.deepEqual(escaneosPorPuesto(e, ETAPAS).map((p) => [p.nombre, p.piezas]), [["Corte", 2], ["Canto", 1], ["CNC", 0]]);
  assert.deepEqual(escaneosPorOt(e), [{ ot: "7495", cantidad: 3 }]);
});

test("un escaneo no recarga todo el Inicio; lo que el Inicio lee, sí", () => {
  assert.equal(recargaInicio("pasos_pieza"), false);
  assert.equal(recargaInicio(undefined), true);
  for (const usuario of [{ rol: "gerencial" }, { rol: "operativo", legajo: 1 }]) {
    for (const { path } of Object.values(consultasInicio({ usuario, hoy: "2026-12-25", lunes: "2026-12-21", ayer: "2026-12-24" }))) {
      assert.equal(recargaInicio(path.split("?")[0]), true, path);
    }
  }
  const src = readFileSync(new URL("../app/[slug]/HomeContent.jsx", import.meta.url), "utf8");
  assert.match(src, /avisarCambio\(tabla\);\s*if \(recargaInicio\(tabla\)\) pedirRecarga\(\);/);
});

test("alCambiar deja de escuchar", () => {
  const oido = [];
  const cortar = alCambiar(["pasos_pieza"], (t) => oido.push(t));
  avisarCambio("pasos_pieza"); cortar(); avisarCambio("pasos_pieza");
  assert.deepEqual(oido, ["pasos_pieza"]);
});

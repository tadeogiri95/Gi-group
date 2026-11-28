// tests/estado-crons.test.jsx — F1 de la auditoría del 28/11: /api/health
// decía "crons atrasados" sin decir cuál. Superadmin → Tareas automáticas
// muestra cuál, desde cuándo y con qué error.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const { estadoCrons, CRONS_ESPERADOS, CRONS_DESCRIPCION } = await import("../app/lib/cronMonitor.js");
const { default: EstadoCrons, textoAtraso } = await import("../app/superadmin/EstadoCrons.jsx");

afterEach(() => cleanup());

const AHORA = Date.parse("2026-11-28T19:00:00Z");
const hace = (h) => new Date(AHORA - h * 3600_000).toISOString();
const todasBien = () => Object.keys(CRONS_ESPERADOS).map((nombre) => ({ nombre, ultima_ok: hace(1), ultima_corrida: hace(1), ultimo_error: null }));

test("estadoCrons — marca atrasada la que no terminó bien, con su error, y la pone primero", () => {
  const filas = todasBien().map((f) => (f.nombre === "reporte-diario" ? { ...f, ultima_ok: hace(80), ultima_corrida: hace(2), ultimo_error: "reporte-diario: fallaron las 2 empresas" } : f));
  const e = estadoCrons(filas, AHORA);
  assert.equal(e.length, Object.keys(CRONS_ESPERADOS).length);
  assert.equal(e[0].nombre, "reporte-diario");
  assert.equal(e[0].atrasado, true);
  assert.equal(e[0].horas_sin_ok, 80);
  assert.equal(e[0].ultimo_error, "reporte-diario: fallaron las 2 empresas");
  assert.equal(e.filter((c) => c.atrasado).length, 1);
  assert.equal(textoAtraso(e[0]), "hace 3 días sin terminar bien");
});

test("estadoCrons — la que no figura en el registro cuenta como que nunca corrió", () => {
  const e = estadoCrons(todasBien().filter((f) => f.nombre !== "costos-ot"), AHORA);
  const c = e.find((x) => x.nombre === "costos-ot");
  assert.deepEqual([c.atrasado, c.nunca, c.horas_sin_ok], [true, true, null]);
  assert.equal(textoAtraso(c), "nunca corrió");
  assert.equal(textoAtraso({ ...c, ultima_corrida: hace(3) }), "nunca terminó bien");
});

test("cada tarea de vercel.json se vigila y tiene su explicación", () => {
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const enVercel = vercel.crons.map((c) => c.path.replace("/api/cron/", "")).sort();
  assert.deepEqual(Object.keys(CRONS_ESPERADOS).sort(), enVercel);
  for (const n of enVercel) assert.ok(CRONS_DESCRIPCION[n], `${n} tiene explicación`);
});

test("panel de superadmin — muestra solo las atrasadas y con un toque todas", async () => {
  const filas = estadoCrons(todasBien().map((f) => (f.nombre === "sync-ot" ? { ...f, ultima_ok: hace(30), ultimo_error: "HTTP 500" } : f)), AHORA);
  global.fetch = async (u) => {
    assert.equal(String(u), "/api/superadmin/crons");
    return new Response(JSON.stringify({ crons: filas }), { status: 200 });
  };
  render(<EstadoCrons />);
  await waitFor(() => assert.ok(screen.getByText("⚠ 1 tarea automática atrasada")));
  assert.ok(screen.getByText(/Trae las OT/));
  assert.ok(screen.getByText("Error: HTTP 500"));
  assert.equal(screen.getAllByRole("listitem").length, 1);
  fireEvent.click(screen.getByRole("button", { name: "Ver todas" }));
  assert.equal(screen.getAllByRole("listitem").length, Object.keys(CRONS_ESPERADOS).length);
});

test("panel de superadmin — todas al día", async () => {
  global.fetch = async () => new Response(JSON.stringify({ crons: estadoCrons(todasBien(), AHORA) }), { status: 200 });
  render(<EstadoCrons />);
  await waitFor(() => assert.ok(screen.getByText(`✓ Las ${Object.keys(CRONS_ESPERADOS).length} tareas automáticas al día`)));
});

test("la ruta pide la sesión de superadmin", () => {
  const src = readFileSync(new URL("../app/api/superadmin/crons/route.ts", import.meta.url), "utf8");
  assert.match(src, /verifyAdminToken/);
  assert.match(src, /cron_ejecuciones/);
});

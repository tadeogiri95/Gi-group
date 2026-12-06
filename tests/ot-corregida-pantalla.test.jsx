// tests/ot-corregida-pantalla.test.jsx — Editar OT: lo corregido se guarda por
// /api/proyectos/corregir, se marca "Corregido en Gypi" y se puede volver a
// la planilla (Tadeo, 06/12; migración 228)
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";

const { default: ProyectosScreen } = await import("../app/proyectos_screen.jsx");
const { AuthContext } = await import("../app/context/AuthContext.jsx");

afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const OT = { id: 1, ot: "7495", cliente: "ACME SA", obra: "Planta", division: "muebles", estado: "activo", fecha_entrega: "2026-11-20", cantidad: 4, terminado_planilla: false,
  correcciones_app: { cliente: { valor: "ACME SA", planilla: "Acme", at: "2026-12-06T20:00:00Z" } } };

function mock(pedidos) {
  return async (url, opts = {}) => {
    if (String(url).includes("/api/proyectos/corregir")) {
      const b = JSON.parse(opts.body);
      pedidos.push(b);
      return new Response(JSON.stringify({ proyecto: { ...OT, ...(b.volver ? { cliente: "Acme", correcciones_app: null } : b.cambios) } }), { status: 200 });
    }
    const { path = "" } = JSON.parse(opts.body || "{}");
    const tabla = path.split("?")[0];
    return new Response(JSON.stringify({ ok: true, data: tabla === "proyectos" ? [OT] : [] }), { status: 200 });
  };
}

const conAuth = (ui) => (
  <AuthContext.Provider value={{ divisiones: [{ id: "muebles", label: "Muebles" }], empresa: { id: E, nombre: "Acme", slug: "acme" }, usuario: { rol: "gerencial", empresa_id: E }, updateEmpresa: () => {} }}>
    {ui}
  </AuthContext.Provider>
);

async function abrirEditar() {
  fireEvent.click(await screen.findByRole("button", { name: /OT 7495 · ACME SA/ }));
  const ventana = screen.getByRole("dialog", { name: "OT 7495" });
  assert.match(ventana.textContent, /Corregido en Gypi: Cliente/);
  fireEvent.click(within(ventana).getByRole("button", { name: "✏️ Editar" }));
}

test("Editar OT — muestra lo corregido y manda solo lo que cambió", async () => {
  const pedidos = [];
  global.fetch = mock(pedidos);
  render(conAuth(<ProyectosScreen empresaId={E} />));
  await abrirEditar();
  assert.ok(screen.getByText("La planilla dice: Acme"));
  fireEvent.change(screen.getByLabelText("Fecha de entrega"), { target: { value: "2026-12-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual(pedidos[0], { id: 1, cambios: { fecha_entrega: "2026-12-20" } });
});

test("Editar OT — Volver a la planilla", async () => {
  const pedidos = [];
  global.fetch = mock(pedidos);
  render(conAuth(<ProyectosScreen empresaId={E} />));
  await abrirEditar();
  fireEvent.click(screen.getByRole("button", { name: "Volver a la planilla" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.deepEqual(pedidos[0], { id: 1, volver: "cliente" });
  await waitFor(() => assert.equal(screen.queryByText("La planilla dice: Acme"), null));
});

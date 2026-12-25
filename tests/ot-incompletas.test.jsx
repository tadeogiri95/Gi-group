// tests/ot-incompletas.test.jsx — D2 (auditoría 25/12): las OT activas sin
// semana o sin cliente, en la Lista de OT, para completarlas de a una o varias.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";

const { otIncompletas, agruparPorObra, sinNumero } = await import("../app/lib/otIncompletas.js");
const { default: ProyectosScreen } = await import("../app/proyectos_screen.jsx");
const { AuthContext } = await import("../app/context/AuthContext.jsx");

afterEach(() => cleanup());

const E = "11111111-1111-1111-1111-111111111111";
const SYNC = "2026-12-25T09:00:41Z";
const HOY = "2026-12-25T09:00:37Z";
const OTS = [
  { id: 1, ot: "M-8001", cliente: "Hotel Norte", cliente_id: 5, obra: "Torre", descripcion: "Cocina", estado: "activo", updated_at: HOY },
  { id: 2, ot: "M-8002", cliente: "Hotel Norte", cliente_id: 5, obra: "Torre", descripcion: "Placard", estado: "activo", updated_at: HOY },
  { id: 3, ot: "H-805", cliente: "Neri", cliente_id: null, obra: "Casa", descripcion: "Portón", estado: "activo", fecha_objetivo: "2027-01-31", semana_objetivo: 57, semana_planilla: 57, updated_at: HOY },
  { id: 4, ot: "M-", cliente: null, cliente_id: null, estado: "activo", updated_at: "2026-10-12T10:00:00Z" },
  { id: 5, ot: "M-7000", cliente: "Hotel Norte", cliente_id: 5, estado: "activo", fecha_objetivo: "2027-01-31", updated_at: "2026-12-01T10:00:00Z" },
  { id: 6, ot: "M-6000", cliente: null, cliente_id: null, estado: "cerrado", updated_at: HOY },
];

test("reglas — qué le falta a cada OT activa; la completa que no está en la planilla no se lista", () => {
  const r = otIncompletas(OTS, { modo: "semana_lunes", ultimaSync: SYNC });
  assert.deepEqual(r.map((x) => [x.p.id, x.faltan]), [[1, ["fecha"]], [2, ["fecha"]], [3, ["cliente"]], [4, ["fecha", "cliente", "planilla"]]]);
  assert.deepEqual(agruparPorObra(r).map((g) => [g.nombre, g.ots.length]), [["Hotel Norte · Torre", 2], ["Neri · Casa", 1], ["Sin cliente ni obra", 1]]);
  assert.equal(sinNumero({ ot: "M-" }), true);
  assert.equal(sinNumero({ ot: "M-7000" }), false);
  // Sin planilla conectada no se sabe cuáles faltan ahí
  assert.deepEqual(otIncompletas(OTS, {}).at(-1).faltan, ["fecha", "cliente"]);
  // Sin Finanzas (ninguna unida a la agenda) alcanza con el nombre; con fecha de entrega se mira esa
  const sueltas = [{ id: 1, ot: "1", cliente: "A", cliente_id: null, estado: "activo", fecha_entrega: "2027-01-01" }, { id: 2, ot: "2", cliente: "", estado: "activo", fecha_objetivo: "2027-01-01" }];
  assert.deepEqual(otIncompletas(sueltas, { modo: "entrega" }).map((x) => [x.p.id, x.faltan]), [[2, ["fecha", "cliente"]]]);
});

function pantalla() {
  const pedidos = [];
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const b = opts.body ? JSON.parse(opts.body) : {};
    const ok = (x) => new Response(JSON.stringify(x), { status: 200 });
    if (u.includes("/api/presupuestos")) return ok({ clientes: [{ clave: "c7", cliente_id: 7, nombre: "Neri David" }] });
    if (u.includes("/api/proyectos/corregir")) { pedidos.push(["corregir", b]); return ok({ proyecto: { ...OTS[2], cliente_id: 7 } }); }
    if (u.includes("/api/proyectos/cerrar") && opts.method === "POST") { pedidos.push(["cerrar", b]); return ok({ cerradas: b.ids.length, rechazadas: [] }); }
    const { path = "", method } = b;
    if (method === "PATCH") { pedidos.push(["semana", path, b.data ?? b.body]); return ok({ ok: true, data: [] }); }
    if (path.startsWith("proyectos?")) return ok({ ok: true, data: OTS });
    if (path.includes("proyectos_csv_url")) return ok({ ok: true, data: [{ valor: { url: "https://x.test/a.csv", ultima_sync: SYNC } }] });
    if (path.includes("ot_fecha_objetivo")) return ok({ ok: true, data: [{ valor: { modo: "semana_lunes" } }] });
    return ok({ ok: true, data: [] });
  };
  render(
    <AuthContext.Provider value={{ divisiones: [], empresa: { id: E, nombre: "Acme", slug: "acme" }, usuario: { rol: "gerencial", empresa_id: E }, updateEmpresa: () => {} }}>
      <ProyectosScreen empresaId={E} />
    </AuthContext.Provider>
  );
  return pedidos;
}
const abrir = async () => fireEvent.click(await screen.findByRole("button", { name: "📝 4 incompletas" }));

test("varias juntas — tildar la obra y poner la semana a todas; salen de la lista", async () => {
  const pedidos = pantalla();
  await abrir();
  fireEvent.click(await screen.findByLabelText("Tildar las 2 OT de Hotel Norte · Torre"));
  const elegir = screen.getByLabelText("Semana para las tildadas");
  const opcion = [...elegir.options].at(-1).value;
  fireEvent.change(elegir, { target: { value: opcion } });
  fireEvent.click(screen.getByRole("button", { name: "Poner semana" }));
  await waitFor(() => assert.equal(pedidos.length, 1));
  assert.equal(pedidos[0][1].startsWith("proyectos?id=in.(1,2)"), true, pedidos[0][1]);
  assert.equal(pedidos[0][2].semana_objetivo, Number(opcion));
  assert.equal(pedidos[0][2].semana_app, Number(opcion), "queda pendiente para la planilla");
  assert.ok(await screen.findByRole("button", { name: "📝 2 incompletas" }));
  assert.equal(screen.queryByLabelText("Tildar la OT M-8001"), null);
});

test("de a una — la semana en el renglón y el cliente de la agenda", async () => {
  const pedidos = pantalla();
  await abrir();
  const semana = await screen.findByLabelText("Semana de la OT M-8001");
  fireEvent.change(semana, { target: { value: [...semana.options].at(-1).value } });
  await waitFor(() => assert.equal(pedidos[0]?.[0], "semana"));
  assert.ok(await screen.findByRole("button", { name: "📝 3 incompletas" }));

  fireEvent.click(screen.getByRole("button", { name: "Sin cliente (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Elegir el cliente de la OT H-805" }));
  const ventana = await screen.findByRole("dialog");
  assert.match(ventana.textContent, /En la planilla dice Neri/);
  fireEvent.click(await within(ventana).findByRole("button", { name: "Neri David" }));
  await waitFor(() => assert.deepEqual(pedidos.at(-1), ["corregir", { id: 3, cliente_id: 7 }]));
  assert.ok(await screen.findByRole("button", { name: "📝 2 incompletas" }));
});

test("las que no están en la planilla se cierran juntas, con confirmación", async () => {
  const pedidos = pantalla();
  await abrir();
  fireEvent.click(await screen.findByRole("button", { name: "No están en la planilla (1)" }));
  assert.ok(screen.getByText("Renglón sin número de OT"));
  assert.ok(screen.getByText("No está en la planilla desde el 12/10/2026"));
  fireEvent.click(screen.getByLabelText("Tildar la OT M-"));
  fireEvent.click(screen.getByRole("button", { name: "🔒 Cerrar OT" }));
  assert.equal(pedidos.length, 0, "primero pregunta");
  fireEvent.click(await screen.findByRole("button", { name: "Sí, cerrar 1 OT" }));
  await waitFor(() => assert.equal(pedidos[0]?.[0], "cerrar"));
  assert.deepEqual(pedidos[0][1].ids.map(String), ["4"]);
});

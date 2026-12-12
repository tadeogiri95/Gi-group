// tests/vacaciones-cargadas.test.jsx — Gerencia carga las vacaciones de una
// persona (Tadeo, 12/12): quedan aprobadas y las lee la capacidad de la planta.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { armarVacaciones, vacacionesVigentes, seSuperpone, rangoCorto, MARCA_CARGADA } from "../app/lib/vacacionesCargadas.js";
import { ausenciasDe } from "../app/lib/capacidadReal.js";

const { default: CargarVacaciones } = await import("../app/components/CargarVacaciones.jsx");

afterEach(() => cleanup());

const JUAN = { id: "emp-7", legajo: 7, nombre: "Juan Pérez", activo: true, division: "muebles" };
const ANA = { id: "emp-8", legajo: 8, nombre: "Ana Gómez", activo: true, division: "puertas" };
const LUIS = { id: "emp-9", legajo: 9, nombre: "Luis Díaz", activo: true, division: "muebles" };
const GERENTE = { id: "g-1", legajo: 1, apodo: "Laura", rol: "gerencial", empresa_id: "e-1" };

test("armarVacaciones — solicitud aprobada de tipo vacaciones con el rango", () => {
  const r = armarVacaciones({ empleado: JUAN, desde: "2027-01-04", hasta: "2027-01-15", motivo: "  verano  ", quien: "Laura" });
  assert.equal(r.ok, true);
  assert.equal(r.dias, 12);
  assert.deepEqual(
    { tipo: r.body.tipo, estado: r.body.estado, fecha: r.body.fecha, fecha_hasta: r.body.fecha_hasta, empleado_id: r.body.empleado_id, legajo: r.body.legajo },
    { tipo: "vacaciones", estado: "aprobado", fecha: "2027-01-04", fecha_hasta: "2027-01-15", empleado_id: "emp-7", legajo: 7 },
  );
  assert.equal(r.body.motivo, `${MARCA_CARGADA} Laura · verano`);
});

test("armarVacaciones — un solo día si no hay fecha hasta", () => {
  const r = armarVacaciones({ empleado: JUAN, desde: "2027-01-04" });
  assert.equal(r.ok, true);
  assert.equal(r.dias, 1);
  assert.equal(r.body.fecha_hasta, "2027-01-04");
});

test("armarVacaciones — errores claros", () => {
  assert.equal(armarVacaciones({ empleado: null, desde: "2027-01-04" }).error, "Elegí la persona");
  assert.equal(armarVacaciones({ empleado: JUAN, desde: "" }).error, "Elegí la fecha desde");
  assert.match(armarVacaciones({ empleado: JUAN, desde: "2027-01-10", hasta: "2027-01-04" }).error, /anterior/);
  assert.match(armarVacaciones({ empleado: JUAN, desde: "2027-01-01", hasta: "2027-06-30" }).error, /Como mucho 90/);
});

test("las vacaciones cargadas sacan a la persona de la capacidad esos días", () => {
  const { body } = armarVacaciones({ empleado: JUAN, desde: "2027-01-04", hasta: "2027-01-06" });
  const aus = ausenciasDe([body], [JUAN, ANA]);
  assert.deepEqual([...aus.get("emp-7")], ["2027-01-04", "2027-01-05", "2027-01-06"]);
  assert.equal(aus.has("emp-8"), false);
});

test("vacacionesVigentes — solo aprobadas que no terminaron, ordenadas", () => {
  const sols = [
    { id: 1, empleado_id: "emp-7", tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-01", fecha_hasta: "2026-12-05" },
    { id: 2, empleado_id: "emp-7", tipo: "vacaciones", estado: "aprobado", fecha: "2027-01-04", fecha_hasta: "2027-01-08", motivo: `${MARCA_CARGADA} Laura` },
    { id: 3, empleado_id: "emp-8", tipo: "vacaciones", estado: "aprobado", fecha: "2026-12-20", fecha_hasta: null },
    { id: 4, empleado_id: "emp-8", tipo: "vacaciones", estado: "rechazado", fecha: "2027-01-04" },
    { id: 5, empleado_id: "emp-8", tipo: "permiso", estado: "aprobado", fecha: "2027-01-04" },
  ];
  const v = vacacionesVigentes(sols, { hoy: "2026-12-12" });
  assert.deepEqual(v.map((x) => x.id), [3, 2]);
  assert.equal(v[1].cargada, true);
  assert.equal(v[1].dias, 5);
  assert.equal(v[0].hasta, "2026-12-20");
  assert.deepEqual(vacacionesVigentes(sols, { hoy: "2026-12-12", empleadoId: "emp-7" }).map((x) => x.id), [2]);
  assert.equal(seSuperpone(v, { empleadoId: "emp-7", desde: "2027-01-08", hasta: "2027-01-10" })?.id, 2);
  assert.equal(seSuperpone(v, { empleadoId: "emp-7", desde: "2027-01-09", hasta: "2027-01-10" }), null);
});

test("rangoCorto", () => {
  assert.equal(rangoCorto("2027-01-04", "2027-01-15"), "4/1 al 15/1");
  assert.equal(rangoCorto("2027-01-04", "2027-01-04"), "4/1");
});

function servidor(vigentes = []) {
  const llamadas = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    llamadas.push({ url: u, body });
    if (u.includes("/api/data")) {
      if (body.method === "GET") return Response.json({ data: vigentes });
      return Response.json({ data: [{ id: 99 }] });
    }
    throw new Error("fetch inesperado " + u);
  };
  return llamadas;
}

test("CargarVacaciones — elige la persona, guarda aprobado y avisa", async () => {
  const llamadas = servidor([]);
  let guardado = 0;
  render(<CargarVacaciones empleados={[ANA, JUAN, { id: "x", legajo: 9, nombre: "Baja", activo: false }]} usuario={GERENTE} onCerrar={() => {}} onGuardado={() => { guardado++; }} />);
  await screen.findByText(/No hay vacaciones cargadas/);
  // La persona dada de baja no aparece
  assert.equal(screen.queryByRole("checkbox", { name: /Baja/ }), null);
  fireEvent.click(screen.getByRole("checkbox", { name: /Juan Pérez/ }));
  fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2027-01-04" } });
  fireEvent.change(screen.getByLabelText("Hasta (inclusive)"), { target: { value: "2027-01-08" } });
  screen.getByText("5 días corridos");
  fireEvent.click(screen.getByRole("button", { name: "Guardar vacaciones" }));
  await screen.findByText(/Listo: Juan Pérez de vacaciones 4\/1 al 8\/1 \(5 días\)/);
  const post = llamadas.find((l) => l.body?.method === "POST");
  assert.equal(post.body.path, "solicitudes");
  assert.equal(post.body.body.estado, "aprobado");
  assert.equal(post.body.body.tipo, "vacaciones");
  assert.equal(post.body.body.fecha_hasta, "2027-01-08");
  assert.equal(guardado, 1);
});

test("CargarVacaciones — desde la ficha: lista las suyas, avisa si se pisan y anula", async () => {
  const llamadas = servidor([
    { id: 5, empleado_id: "emp-7", nombre_empleado: "Juan Pérez", tipo: "vacaciones", estado: "aprobado", fecha: "2099-01-04", fecha_hasta: "2099-01-08", motivo: `${MARCA_CARGADA} Laura` },
  ]);
  render(<CargarVacaciones empleadoFijo={JUAN} usuario={GERENTE} onCerrar={() => {}} />);
  screen.getByText("🏖️ Cargar vacaciones de Juan Pérez");
  assert.equal(screen.queryByRole("checkbox"), null);
  await screen.findByText(/cargadas por gerencia/);
  const get = llamadas.find((l) => l.body?.method === "GET");
  assert.match(get.body.path, /empleado_id=eq\.emp-7/);
  fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2099-01-07" } });
  screen.getByText(/Ya tiene vacaciones cargadas del 4\/1 al 8\/1/);
  fireEvent.click(screen.getByRole("button", { name: /Anular vacaciones de Juan Pérez/ }));
  await waitFor(() => assert.ok(llamadas.some((l) => l.body?.method === "PATCH")));
  const patch = llamadas.find((l) => l.body?.method === "PATCH");
  assert.equal(patch.body.path, "solicitudes?id=eq.5");
  assert.equal(patch.body.body.estado, "rechazado");
});

test("CargarVacaciones — varias personas a la vez: un sector entero con las mismas fechas", async () => {
  const llamadas = servidor([
    { id: 5, empleado_id: "emp-9", nombre_empleado: "Luis Díaz", tipo: "vacaciones", estado: "aprobado", fecha: "2099-01-04", fecha_hasta: "2099-01-08" },
  ]);
  render(<CargarVacaciones empleados={[ANA, JUAN, LUIS]} usuario={GERENTE} onCerrar={() => {}} />);
  await screen.findByText(/pedidas por la persona/);
  fireEvent.click(screen.getByRole("button", { name: "Todos de muebles" }));
  screen.getByText("Personas · 2 elegidas");
  assert.equal(screen.getByRole("checkbox", { name: /Juan Pérez/ }).checked, true);
  assert.equal(screen.getByRole("checkbox", { name: /Ana Gómez/ }).checked, false);
  fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2099-01-04" } });
  fireEvent.change(screen.getByLabelText("Hasta (inclusive)"), { target: { value: "2099-01-15" } });
  screen.getByText(/Ya tienen vacaciones que se pisan con estas fechas: Luis Díaz \(4\/1 al 8\/1\)/);
  // El buscador filtra la lista sin perder lo tildado
  fireEvent.change(screen.getByLabelText("Buscar persona"), { target: { value: "ana" } });
  assert.equal(screen.queryByRole("checkbox", { name: /Juan Pérez/ }), null);
  fireEvent.click(screen.getByRole("checkbox", { name: /Ana Gómez/ }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar vacaciones de 3 personas" }));
  await screen.findByText(/Listo: 3 personas de vacaciones 4\/1 al 15\/1 \(12 días\)/);
  const posts = llamadas.filter((l) => l.body?.method === "POST");
  assert.deepEqual(posts.map((p) => p.body.body.empleado_id).sort(), ["emp-7", "emp-8", "emp-9"]);
  assert.ok(posts.every((p) => p.body.body.estado === "aprobado" && p.body.body.fecha_hasta === "2099-01-15"));
  // "Todos" tilda a todos
  fireEvent.change(screen.getByLabelText("Buscar persona"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Todos" }));
  screen.getByText("Personas · 3 elegidas");
});

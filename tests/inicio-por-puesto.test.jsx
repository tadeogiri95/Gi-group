// Cambio 15 (28/12): el Inicio del personal muestra primero lo de su puesto
// (app/lib/inicioPorPuesto.js, /api/puestos/mio).
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const { botonesDelPuesto, grupoDePuesto } = await import("../app/lib/inicioPorPuesto.js");
const { default: HomeEmp } = await import("../app/components/screens/HomeEmp.jsx");
const { modulosEfectivos } = await import("../app/lib/modulos.js");

afterEach(() => cleanup());

test("reglas — por área; sin puesto o área rara, todo", () => {
  assert.equal(botonesDelPuesto(null), null);
  assert.equal(botonesDelPuesto({ puesto: "Asistente", area: "Dirección" }), null);
  assert.equal(grupoDePuesto({ area: "Producción" }), "planta");
  assert.equal(grupoDePuesto({ area: "Logística" }), "logistica");
  assert.equal(grupoDePuesto({ area: "Diseño y Técnica" }), "diseno");
  assert.equal(grupoDePuesto({ area: "Producción", puesto: "Instalador" }), "instalacion");
  const corte = botonesDelPuesto({ puesto: "Operario de corte", area: "Producción", etapa_codigo: "corte" });
  assert.ok(corte.has("escanear") && corte.has("placas") && !corte.has("carga"));
  const armado = botonesDelPuesto({ puesto: "Armador", area: "Producción", etapa_codigo: "armado" });
  assert.ok(armado.has("escanear") && !armado.has("placas"));
  const chofer = botonesDelPuesto({ puesto: "Chofer", area: "Logística" });
  assert.ok(chofer.has("carga") && !chofer.has("escanear"));
  const inst = botonesDelPuesto(null, { es_instalador: true });
  assert.ok(inst.has("retirar") && !inst.has("escanear"));
});

const USUARIO = { id: "emp-1", empresa_id: "e-1", apodo: "Ana", nombre: "Ana Gómez", legajo: 7, rol: "operativo", diagrama: {} };

test("pantalla — un chofer ve lo suyo y puede abrir todo", async () => {
  global.fetch = async (url) => (String(url).includes("/api/puestos/mio")
    ? Response.json({ puesto: "Chofer", area: "Logística", etapa_codigo: null })
    : Response.json({ ok: true, data: [] }));
  render(
    <HomeEmp usuario={USUARIO} onAbrirCarga={() => {}} empresa={{ modulos: modulosEfectivos({ plan: "planta_15" }) }}
      ctx={{ fichadaHoy: { ingreso: "08:00:00" }, misSolicitudes: [], fichadasSemana: [], notificaciones: [] }}
      etapas={[{ id: 2, codigo: 2, nombre: "Armado" }]} />
  );
  await waitFor(() => assert.ok(screen.getByText(/Ves lo que usa tu puesto: Chofer/)));
  assert.equal(screen.queryByRole("button", { name: /Escanear piezas/ }), null);
  assert.ok(screen.getByRole("button", { name: /Carga de una OT/ }));
  fireEvent.click(screen.getByRole("button", { name: /Ver todas las opciones/ }));
  assert.ok(screen.getByRole("button", { name: /Escanear piezas/ }));
});

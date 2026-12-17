// tests/operario-inicio-secciones.test.jsx — Parte 2 de la mejora del
// operario en el celular (03/12): el Inicio agrupa el trabajo por tema en
// tarjetas de a dos, lo urgente va arriba en "Para hoy", Placas cortadas tiene
// botón propio y cada cosa tiene su propio ícono.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";

const { default: HomeEmp } = await import("../app/components/screens/HomeEmp.jsx");
const { modulosEfectivos } = await import("../app/lib/modulos.js");
const { hoyArg } = await import("../app/lib/dates.js");

afterEach(() => cleanup());

const USUARIO = { id: "emp-1", empresa_id: "e-1", apodo: "Ana", nombre: "Ana Gómez", legajo: 7, rol: "operativo" };

function inicio({ viajes = [] } = {}) {
  global.fetch = async (_u, o) => {
    const { path = "" } = o?.body ? JSON.parse(o.body) : {};
    return Response.json({ ok: true, data: path.startsWith("logistica_viajes") ? viajes : [] });
  };
  render(
    <HomeEmp usuario={USUARIO} onAbrirCarga={() => {}} empresa={{ modulos: modulosEfectivos({ plan: "planta_15" }) }}
      ctx={{ fichadaHoy: { ingreso: "08:00:00" }, misSolicitudes: [], fichadasSemana: [], notificaciones: [] }}
      etapas={[]} />
  );
}

test("inicio — el trabajo agrupado por tema, en ese orden", () => {
  inicio();
  const titulos = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  assert.deepEqual(titulos.filter((t) => ["Producción", "Materiales", "Logística"].includes(t)), ["Producción", "Materiales", "Logística"]);
  const materiales = screen.getByRole("region", { name: "Materiales" });
  assert.ok(within(materiales).getByRole("button", { name: /Retirar material/ }));
  assert.ok(within(materiales).getByRole("button", { name: /Placas cortadas/ }));
  assert.ok(within(screen.getByRole("region", { name: "Logística" })).getByRole("button", { name: /Carga de una OT/ }));
  assert.equal(screen.queryByRole("region", { name: "Qué me toca hoy" }), null, "sin plan ni nada urgente no hay Qué me toca hoy (N8)");
});

test("inicio — Placas cortadas abre la carga de placas directo", async () => {
  inicio();
  fireEvent.click(screen.getByRole("button", { name: /Placas cortadas/ }));
  assert.ok(await screen.findByRole("dialog", { name: "🪚 Placas cortadas" }));
});

test("inicio — el viaje de hoy va arriba, en Qué me toca hoy (N8) y a lo ancho", async () => {
  inicio({ viajes: [{ id: 1, numero: 12, tipo: "distribucion", fecha: hoyArg(), hora: "09:00", estado: "planificado", chofer_id: USUARIO.id }] });
  const paraHoy = await screen.findByRole("region", { name: "Qué me toca hoy" });
  const boton = within(paraHoy).getByRole("button", { name: /Mis viajes/ });
  assert.match(boton.className, /col-span-2/);
  assert.equal(within(screen.getByRole("region", { name: "Logística" })).queryByRole("button", { name: /Mis viajes/ }), null);
});

test("inicio — cada botón con su ícono (antes 🚚 era viajes, carga y vehículo)", () => {
  const src = readFileSync(new URL("../app/components/screens/HomeEmp.jsx", import.meta.url), "utf8");
  const iconos = [...src.matchAll(/<BotonAccion icono="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(iconos).size, iconos.length, iconos.join(" "));
});

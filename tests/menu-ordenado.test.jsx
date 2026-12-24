// tests/menu-ordenado.test.jsx — Menú ordenado (auditoría 12/11, parte 13):
// Personal e Instalaciones con lugar propio, Finanzas por tema en vez de 14
// renglones, Flota con una sola pestaña de revisiones y el botón principal
// igual en todos lados.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, within } from "@testing-library/react";
import MenuLateral, { gruposMenu } from "../app/components/nav/MenuLateral.jsx";
import { pestanasCelular } from "../app/components/screens/BotonGestionScreen.jsx";
import { opcionesBoton, partirDestino } from "../app/lib/menuGestion.js";

afterEach(() => cleanup());
const leer = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8");
const empresa = { nombre: "Acme", modulos: ["proyectos", "actividad", "finanzas"] };
const dueno = { rol: "gerencial" };

test("Finanzas: fuera de Finanzas un solo renglón; adentro, todo por tema", () => {
  const fuera = gruposMenu(empresa, dueno, 0, "home").find((g) => g.id === "finanzas").items;
  assert.deepEqual(fuera.map((i) => i.label), ["Inicio y todo Finanzas"]);
  const adentro = gruposMenu(empresa, dueno, 0, "finanzas").find((g) => g.id === "finanzas").items;
  // N6 (auditoría 17/12): 6 renglones (antes 12, y 20 antes de N1). Cada
  // grupo junta sus pantallas, que adentro son pestañas
  assert.deepEqual(adentro.map((i) => i.label), ["Inicio", "Pagar y cobrar", "Tesorería", "Cuentas corrientes", "Informes", "Cierre y ajustes"]);
  assert.ok(!adentro.some((i) => ["fin-cuenta-ot", "fin-unificados"].includes(i.opcion)));
  const por = (l) => adentro.find((i) => i.label === l);
  assert.deepEqual(por("Pagar y cobrar").hijos, ["fin-pagos", "fin-sueldos"], "N10 (24/12): Cheques está en Banco");
  assert.deepEqual(por("Tesorería").hijos, ["fin-tesoreria", "fin-banco", "fin-inversiones"]);
  assert.deepEqual(por("Cuentas corrientes").hijos, ["fin-cuentas", "fin-personas"]);
  assert.deepEqual(por("Informes").hijos, ["fin-resultados", "fin-patrimonio", "fin-flujo", "fin-cxp", "fin-reporte", "fin-informe-tesoreria", "fin-mayor"]);
  assert.equal(por("Informes").destino, "finanzas:fin-resultados", "abre la primera de sus pantallas");
  assert.deepEqual(por("Cierre y ajustes").hijos, ["fin-cierre", "fin-devengamiento", "fin-libro", "fin-sos", "fin-config"]);
  assert.equal(adentro[0].tema, undefined, "Inicio va sin tema");
  // El renglón se llama como su tema: no hace falta subtítulo
  for (const it of adentro.slice(1)) assert.equal(it.tema, it.label, it.label);
});

test("Finanzas en la computadora: un renglón por grupo, sin subtítulos repetidos (N6)", () => {
  render(<MenuLateral empresa={empresa} usuario={dueno} screen="finanzas" seccion="fin-flujo" onIr={() => {}} />);
  const menu = screen.getByRole("complementary", { name: "Menú" });
  for (const t of ["Pagar y cobrar", "Tesorería", "Cuentas corrientes", "Cierre y ajustes"]) assert.equal(within(menu).getAllByText(t).length, 1, t);
  assert.equal(within(menu).queryByText("Saldos"), null);
  // Flujo de caja está dentro de Informes: el renglón Informes queda marcado
  assert.equal(within(menu).getByRole("button", { name: /^Informes/ }).getAttribute("aria-current"), "page");
  assert.equal(within(menu).queryByRole("button", { name: /Flujo de caja/ }), null);
});

test("Finanzas en el celular: sin pestañas en su Inicio; afuera, Inicio y las del mismo tema", () => {
  const ops = opcionesBoton("finanzas", empresa, dueno);
  assert.deepEqual(pestanasCelular("finanzas", ops, "fin-inicio"), []);
  assert.deepEqual(pestanasCelular("finanzas", ops, "fin-flujo").map((o) => o.label), ["Inicio", "Estado de Resultados", "Situación patrimonial", "Flujo de caja", "Cuentas a cobrar y pagar", "Informe Financiero Consolidado", "Reporte de Tesorería", "Mayor de cuentas"]);
  // Las que no están en el menú muestran las pestañas de la pantalla de donde se abren
  assert.equal(pestanasCelular("finanzas", ops, "fin-cuenta-ot").find((o) => o.id === "fin-cuenta-ot")?.label, "Cuenta por OT");
  const prod = opcionesBoton("proyectos", empresa, dueno);
  // N3 (auditoría 12/12): Producción con 5 pestañas; Balanceo adentro de Planificación
  assert.deepEqual(pestanasCelular("proyectos", prod, "ot").map((o) => o.label), ["Órdenes de trabajo", "Panel de control", "Planificación", "Reportes"]);
  assert.equal(pestanasCelular("proyectos", prod, "balanceo").find((o) => o.label === "Planificación").id, "balanceo", "queda marcada con Balanceo abierto");
  assert.ok(pestanasCelular("proyectos", prod, "minuta").some((o) => o.id === "minuta"), "la Minuta se ve como pestaña solo mientras está abierta");
});

test("Personal con grupo propio; Producción sin la pestaña Instalaciones (23/11)", () => {
  const g = gruposMenu(empresa, dueno, 4, "home");
  const personal = g.find((x) => x.id === "personal");
  assert.deepEqual(personal.items.map((i) => [i.label, i.destino]), [["Equipo y horarios", "equipo"], ["Permisos", "solicitudes"]]);
  assert.equal(personal.items[1].badge, 4);
  assert.equal(opcionesBoton("proyectos", empresa, { rol: "administrativo" }).some((o) => o.id === "instalaciones"), false);
  assert.deepEqual(partirDestino("planta:instalaciones"), { pantalla: "proyectos", seccion: "instalaciones" });
  const boton = leer("components/screens/BotonGestionScreen.jsx");
  // Los enlaces viejos a la pestaña abren OT; el Gantt de instalación sigue en OT → 📅 Gantt
  assert.match(boton, /const ALIAS = \{ instalaciones: "ot",/);
  assert.doesNotMatch(boton, /actual\.id === "instalaciones"/);
  assert.match(leer("components/GanttOt.jsx"), /onClick=\{\(\) => cambiar\("instalacion"\)\}>🔧 Instalación/);
  assert.match(leer("components/GanttOt.jsx"), /if \(props\.tipoInicial\) return props\.tipoInicial;/);
});

test("Flota: una pestaña de revisiones con el ⚙ adentro, y el botón principal igual en todos lados", () => {
  const flota = leer("components/FlotaScreen.jsx");
  assert.ok(flota.includes("📋 Revisiones hechas"));
  assert.ok(!flota.includes("⚙ Checklist</Chip>"), "ya no hay una segunda pestaña casi igual");
  assert.ok(flota.includes("⚙ Editar los puntos a revisar"));
  assert.match(flota, /className="g-btn g-btn-primary mb-3">＋ Agregar vehículo/);
  assert.match(leer("proyectos_screen.jsx"), /className="g-btn g-btn-primary flex-1 min-h-\[48px\] text-\[15px\]">\+ Nueva OT/);
  assert.match(leer("components/StockScreen.jsx"), /className="g-btn g-btn-primary shrink-0">＋ Nuevo</);
});

test("N1 — en la computadora, las pantallas de un renglón junto son pestañas arriba", async () => {
  const { pestanasJuntas } = await import("../app/components/screens/BotonGestionScreen.jsx");
  const ops = opcionesBoton("finanzas", empresa, dueno);
  // N6 (17/12): todas las de Finanzas van en un grupo
  assert.deepEqual(pestanasJuntas(ops, "fin-sos").map((o) => o.label), ["Cierre de mes", "Devengamiento", "Libro de Google", "Importar S.O.S", "Configuración"]);
  assert.deepEqual(pestanasJuntas(ops, "fin-sueldos").map((o) => o.label), ["Órdenes de pago", "Sueldos"]);
  assert.deepEqual(pestanasJuntas(ops, "fin-inversiones").map((o) => o.label), ["Cajas y bancos", "Banco", "Inversiones"]);
  assert.deepEqual(pestanasJuntas(ops, "fin-personas").map((o) => o.label), ["Cuentas corrientes", "Agenda"]);
  assert.equal(pestanasJuntas(ops, "fin-flujo").length, 7);
  assert.deepEqual(pestanasJuntas(ops, "fin-inicio"), [], "el Inicio, sin pestañas");
  const boton = leer("components/screens/BotonGestionScreen.jsx");
  assert.match(boton, /boton === "finanzas" \? "solo-pc " : ""\}shrink-0 pt-3/);
  // Ninguna pantalla se pierde: todas siguen en el Inicio de Finanzas y con su id
  assert.equal(ops.filter((o) => o.enMenu !== false).length, 20, "T7 (22/12) sumó Banco; N10 (24/12) sacó Cheques, que está en Banco");
});

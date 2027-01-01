// tests/modo-esencial.test.jsx — Modo "Lo esencial" (29/12): con el modo
// prendido, la oficina ve solo las pantallas de todos los días (la lista de la
// hoja "Tu semana con Gypi"); lo demás sigue detrás de "Ver todo".
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";

const { seccionesMas, opcionesBoton, conBoton } = await import("../app/lib/menuGestion.js");
const { getItems } = await import("../app/components/nav/BottomNav.jsx");
const { modulosEfectivos } = await import("../app/lib/modulos.js");
const { opcionesConPedida } = await import("../app/components/screens/BotonGestionScreen.jsx");
const { areasReportes } = await import("../app/components/ReportesGerencia.jsx");
const { soloEsencial, puedeModoEsencial, claveModoEsencial } = await import("../app/lib/modoEsencial.js");
const { default: ModoEsencial } = await import("../app/components/ModoEsencial.jsx");
const { AuthContext } = await import("../app/context/AuthContext.jsx");

afterEach(() => cleanup());

const EMPRESA = { modulos: modulosEfectivos({ plan: "planta_15" }), plan_activo: "planta_15" };
const DUENO = { rol: "gerencial" };
const ESENCIAL = { rol: "gerencial", esencial: true };
const ids = (lista) => lista.map((o) => o.id);

test("apagado (por defecto) no cambia nada", () => {
  assert.deepEqual(ids(opcionesBoton("proyectos", EMPRESA, DUENO)), ids(opcionesBoton("proyectos", EMPRESA, { ...DUENO, esencial: false })));
  assert.ok(ids(opcionesBoton("proyectos", EMPRESA, DUENO)).includes("balanceo"));
});

test("Producción: OT, Panel, Planificación y Reportes; sin Balanceo ni En vivo", () => {
  const ops = ids(opcionesBoton("proyectos", EMPRESA, ESENCIAL));
  for (const id of ["ot", "panel", "planificacion", "reportes"]) assert.ok(ops.includes(id), id);
  assert.ok(!ops.includes("balanceo"));
  assert.ok(!ops.includes("vivo"));
});

test("Materiales: solo Stock y Compras; Logística: Reparto del día y Viajes", () => {
  assert.deepEqual(ids(opcionesBoton("inventario", EMPRESA, ESENCIAL)), ["stock", "compras"]);
  assert.deepEqual(ids(opcionesBoton("logistica", EMPRESA, ESENCIAL)), ["log-reparto", "log-viajes"]);
});

test("Comercial y Finanzas desaparecen de la barra y del menú", () => {
  assert.equal(conBoton("finanzas", EMPRESA, ESENCIAL), false);
  assert.equal(conBoton("presupuestos", EMPRESA, ESENCIAL), false);
  const conModo = getItems("gerencial", 0, EMPRESA.modulos, { esencial: true }).map((i) => i.id);
  const sinModo = getItems("gerencial", 0, EMPRESA.modulos).map((i) => i.id);
  assert.ok(sinModo.includes("finanzas") && sinModo.includes("presupuestos"));
  assert.deepEqual(conModo.filter((x) => x === "finanzas" || x === "presupuestos"), []);
  assert.ok(conModo.includes("proyectos") && conModo.includes("config"));
});

test("Más: Equipo, Permisos, Mantenimiento, Minuta y Mi cuenta; sin Configuración", () => {
  const conModo = ids(seccionesMas({ empresa: EMPRESA, usuario: ESENCIAL }));
  for (const id of conModo) assert.ok(["equipo", "permisos", "mantenimiento", "minuta", "privacidad"].includes(id), id);
  assert.ok(conModo.includes("equipo") && conModo.includes("privacidad"));
  assert.ok(!conModo.includes("produccion") && !conModo.includes("modulos"));
});

test("un enlace a una pantalla escondida la muestra igual (y un botón escondido entero, todas)", () => {
  const conPlata = ids(opcionesConPedida("proyectos", EMPRESA, ESENCIAL, "balanceo"));
  assert.ok(conPlata.includes("balanceo") && conPlata.includes("ot"));
  assert.ok(!ids(opcionesConPedida("proyectos", EMPRESA, ESENCIAL, "ot")).includes("balanceo"));
  assert.deepEqual(ids(opcionesConPedida("finanzas", EMPRESA, ESENCIAL, "fin-pagos")), ids(opcionesBoton("finanzas", EMPRESA, DUENO)));
});

test("¿Cómo vamos?: Hoy, Semana y Producción", () => {
  assert.deepEqual(ids(areasReportes(EMPRESA, ESENCIAL)), ["hoy", "semana", "produccion"]);
  assert.ok(areasReportes(EMPRESA, DUENO).length > 1);
});

test("soloEsencial deja lo que se está mirando", () => {
  const lista = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(ids(soloEsencial(lista, new Set(["a"]), { actual: "c" })), ["a", "c"]);
  assert.deepEqual(ids(soloEsencial(lista, new Set(["a"]), { activo: false })), ["a", "b", "c"]);
});

test("solo la oficina; una clave por persona", () => {
  assert.equal(puedeModoEsencial({ rol: "empleado" }), false);
  assert.equal(puedeModoEsencial({ rol: "administrativo" }), true);
  assert.equal(claveModoEsencial("e1"), "modo_esencial_e1");
});

test("tarjeta en Más: prender y Ver todo", () => {
  const llamadas = [];
  const ctx = (extra) => ({ usuario: DUENO, modoEsencial: false, verTodo: false, elegirModoEsencial: async (v) => { llamadas.push(v); return null; }, elegirVerTodo: (v) => llamadas.push(`ver:${v}`), ...extra });
  render(<AuthContext.Provider value={ctx()}><ModoEsencial /></AuthContext.Provider>);
  const sw = screen.getByRole("switch");
  assert.equal(sw.getAttribute("aria-checked"), "false");
  assert.equal(screen.queryByText("👁 Ver todo"), null);
  sw.click();
  assert.deepEqual(llamadas, [true]);
  cleanup();
  render(<AuthContext.Provider value={ctx({ modoEsencial: true })}><ModoEsencial compacto /></AuthContext.Provider>);
  screen.getByText("👁 Ver todo").click();
  assert.deepEqual(llamadas, [true, "ver:true"]);
  cleanup();
  // El operario no la ve
  const { container } = render(<AuthContext.Provider value={ctx({ usuario: { rol: "empleado" } })}><ModoEsencial /></AuthContext.Provider>);
  assert.equal(container.innerHTML, "");
});

// tests/modulos-partes.test.jsx — N15 (auditoría 25/12): esconder las órdenes
// de compra y los no conformes desde Más → Módulos sin apagar el módulo entero.
import "./helpers/domSetup.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_KEY = "test-service-key";
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";

const { MODULOS, PARTES_MODULO, partesApagadas, modulosEfectivos, moduloApagado } = await import("../app/lib/modulos.js");
const { getModulosEmpresa, invalidarCachePlan } = await import("../app/lib/planEnforcement.js");
const { signAccessToken } = await import("../app/lib/jwt.ts");
const { PATCH } = await import("../app/api/modulos/route.js");
const { caminosFactura } = await import("../app/lib/cargarFactura.js");
const { itemsParaDecidir } = await import("../app/lib/paraDecidirHoy.js");
const { areasReportes } = await import("../app/components/ReportesGerencia.jsx");
const { default: ModulosScreen } = await import("../app/components/screens/ModulosScreen.jsx");
const { default: ComprasScreen } = await import("../app/components/ComprasScreen.jsx");
const { default: PanelProduccion } = await import("../app/components/PanelProduccion.jsx");
const { AuthContext } = await import("../app/context/AuthContext.jsx");
const { default: ActaOt } = await import("../app/components/ActaOt.jsx");

afterEach(() => cleanup());
const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const SIN_AMBAS = { nombre: "Acme", modulos: ["proyectos", "compras", "actividad", "stock"], modulos_apagados: ["ordenes_compra", "no_conformes"] };

/** Pantallas: responde /api/compras y las lecturas de /api/data (van en body.path). */
function pantalla(datos = {}) {
  const leidos = [];
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes("/api/compras")) return Response.json({ comprador: true, puede_pedir: true });
    const path = (opts.body ? JSON.parse(opts.body).path : null) || "";
    leidos.push(path);
    return Response.json({ data: datos[path.split("?")[0]] || [] });
  };
  return leidos;
}

/** Base simulada con una fila de empresa_modulos que se puede leer y guardar. */
function base(filas, { leerFalla = false } = {}) {
  invalidarCachePlan(E);
  const guardados = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u, o) => u.includes("empresa_modulos?on_conflict") && o.method === "POST", respond: (u, o) => {
      const f = JSON.parse(o.body); guardados.push(f);
      const vieja = filas.find((x) => x.modulo === f.modulo);
      if (vieja) Object.assign(vieja, f); else filas.push({ activo: null, apagado: false, config: {}, ...f });
      return { status: 201 };
    } },
    { match: (u) => u.includes("empresa_modulos") && u.includes("&modulo=eq."), respond: (u) => (leerFalla ? { status: 500, body: {} } : { status: 200, body: filas.filter((f) => u.includes(`modulo=eq.${f.modulo}&`)) }) },
    { match: (u) => u.includes("select=plan_activo,plan_vence"), respond: () => ({ status: 200, body: [{ plan_activo: "planta_40" }] }) },
    { match: (u) => u.includes("select=addons"), respond: () => ({ status: 200, body: [{ addons: [] }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: filas }) },
  ]);
  return guardados;
}
async function pedir(body, rol = "gerencial") {
  const { token } = await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 1, rol });
  return PATCH(new Request("http://localhost/api/modulos", { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
}

test("partes — cada una es de un módulo que existe y ninguna se llama como un módulo", () => {
  for (const p of Object.values(PARTES_MODULO)) {
    assert.ok(MODULOS[p.modulo]?.disponible, p.id);
    assert.ok(!MODULOS[p.id], p.id);
  }
});

test("partesApagadas — sale de la config de su módulo; el módulo sigue prendido", () => {
  const ajustes = [{ modulo: "compras", activo: null, apagado: false, config: { partes_apagadas: ["ordenes_compra", "no_conformes", "x"] } }, { modulo: "actividad", config: null }];
  assert.deepEqual(partesApagadas(ajustes), ["ordenes_compra"], "no_conformes es de actividad");
  assert.ok(modulosEfectivos({ plan: "planta_40", ajustes }).includes("compras"));
  assert.deepEqual(partesApagadas(null), []);
});

test("/api/modulos — esconder una parte no apaga el módulo ni pisa su config; se vuelve a mostrar", async () => {
  const filas = [{ modulo: "compras", activo: null, apagado: false, config: { otro: 1 } }];
  const guardados = base(filas);
  let res = await pedir({ parte: "ordenes_compra", prendido: false });
  assert.equal(res.status, 200);
  assert.deepEqual(guardados[0].config, { otro: 1, partes_apagadas: ["ordenes_compra"] });
  assert.ok(!("apagado" in guardados[0]) && !("activo" in guardados[0]));
  let json = await res.json();
  assert.deepEqual(json.modulos_apagados, ["ordenes_compra"]);
  assert.ok(json.modulos.includes("compras"));
  assert.equal(json.lista.find((m) => m.id === "compras").partes[0].prendido, false);
  assert.deepEqual((await getModulosEmpresa(E)).apagados, ["ordenes_compra"]);

  json = await (await pedir({ parte: "ordenes_compra", prendido: true })).json();
  assert.deepEqual(json.modulos_apagados, []);
  assert.deepEqual(filas[0].config, { otro: 1, partes_apagadas: [] });

  // Sin fila todavía (no conformes, de Avance de producción)
  json = await (await pedir({ parte: "no_conformes", prendido: false })).json();
  assert.deepEqual(json.modulos_apagados, ["no_conformes"]);
});

test("/api/modulos — parte inventada 400, operario 403, y si no se pudo leer la config no se guarda", async () => {
  const guardados = base([], { leerFalla: true });
  assert.equal((await pedir({ parte: "constructor", prendido: false })).status, 400);
  assert.equal((await pedir({ parte: "ordenes_compra", prendido: false }, "operativo")).status, 403);
  assert.equal((await pedir({ parte: "ordenes_compra", prendido: false })).status, 500);
  assert.equal(guardados.length, 0);
});

test("reglas — sin órdenes: la factura no ofrece ese camino, no hay reporte de Compras y el pedido no habla de órdenes", () => {
  const ids = (p) => caminosFactura({ comprador: true, oficina: true, finanzas: true, ...p }).map((c) => c.id);
  assert.deepEqual(ids({}), ["oc", "suelta", "gasto"]);
  assert.deepEqual(ids({ ordenes: false }), ["suelta", "gasto"]);
  const reportes = (apagados) => areasReportes({ modulos: ["proyectos", "compras"], modulos_apagados: apagados }, { rol: "gerencial" }).map((a) => a.id);
  assert.ok(reportes([]).includes("compras"));
  assert.ok(!reportes(["ordenes_compra"]).includes("compras"));
  assert.match(itemsParaDecidir({ pedidos: 2 })[0].texto, /orden de compra/);
  assert.equal(itemsParaDecidir({ pedidos: 2, conOrdenes: false })[0].texto, "2 pedidos de material sin comprar");
  assert.equal(moduloApagado(SIN_AMBAS, "ordenes_compra"), true);
});

test("Módulos — la parte se ve dentro de su módulo y el botón manda 'parte'", async () => {
  const lista = (prendido) => [{ id: "compras", nombre: "Compras", descripcion: "", contratado: true, prendido: true, partes: [{ id: "ordenes_compra", nombre: "Órdenes de compra", descripcion: "", prendido }] }];
  let mandado = null;
  global.fetch = createFetchMock([
    { match: (u, o) => u.includes("/api/modulos") && o?.method === "PATCH", respond: (u, o) => { mandado = JSON.parse(o.body); return { status: 200, body: { lista: lista(false), modulos: ["compras"], modulos_apagados: ["ordenes_compra"] } }; } },
    { match: (u) => u.includes("/api/modulos"), respond: () => ({ status: 200, body: { lista: lista(true) } }) },
  ]);
  let empresa = null;
  render(<ModulosScreen onUpdateEmpresa={(e) => { empresa = e; }} />);
  fireEvent.click(await screen.findByRole("switch", { name: "Órdenes de compra" }));
  await waitFor(() => assert.equal(screen.getByRole("switch", { name: "Órdenes de compra" }).getAttribute("aria-checked"), "false"));
  assert.deepEqual(mandado, { parte: "ordenes_compra", prendido: false });
  assert.deepEqual(empresa.modulos_apagados, ["ordenes_compra"]);
  assert.equal(screen.getByRole("switch", { name: "Compras" }).getAttribute("aria-checked"), "true");
});

test("Compras — sin órdenes quedan Pedidos, Proveedores y Facturas, y no se leen las órdenes", async () => {
  const leidos = pantalla();
  const usuario = { id: EMP, rol: "gerencial" };
  const pestanas = async () => { await screen.findByRole("tab", { name: "🛒 Pedidos" }); return screen.getAllByRole("tab").map((t) => t.textContent); };
  render(<ComprasScreen empresaId={E} empresa={SIN_AMBAS} usuario={usuario} />);
  assert.deepEqual(await pestanas(), ["🛒 Pedidos", "🏭 Proveedores", "🧾 Facturas y listas"]);
  assert.ok(!leidos.some((p) => p.startsWith("ordenes_compra")));
  cleanup();
  render(<ComprasScreen empresaId={E} empresa={{ ...SIN_AMBAS, modulos_apagados: [] }} usuario={usuario} />);
  assert.equal((await pestanas()).length, 7);
  await waitFor(() => assert.ok(leidos.some((p) => p.startsWith("ordenes_compra"))));
});

test("Acta — sin no conformes no se ofrece registrarlos, pero los que ya había se ven", async () => {
  const con = (ncs) => pantalla({ no_conformidades: ncs, proyectos: [{ ot: "10", cliente: "Pérez" }] });
  const boton = { name: /Registrar pieza dañada/ };
  con([]);
  render(<ActaOt ot="10" empresaId={E} empresa={SIN_AMBAS} onClose={() => {}} />);
  await screen.findByRole("region", { name: "Observaciones" });
  assert.equal(screen.queryByRole("region", { name: "Problemas de obra" }), null);
  cleanup();
  con([{ id: 1, defecto: "GOLPE", pieza: "Tapa", cantidad: 1, etapa_detecta: "instalacion" }]);
  render(<ActaOt ot="11" empresaId={E} empresa={SIN_AMBAS} onClose={() => {}} />);
  await screen.findByText("GOLPE");
  assert.equal(screen.queryByRole("button", boton), null);
  cleanup();
  render(<ActaOt ot="10" empresaId={E} empresa={{ ...SIN_AMBAS, modulos_apagados: [] }} onClose={() => {}} />);
  await screen.findByRole("button", boton);
});

test("Panel de control — lee la empresa de la sesión: sin no conformes ni máquinas si están apagados", async () => {
  const vacia = { cantidad: 0, conFecha: 0, aTiempo: 0, pct: null, tarde: [], sinFecha: 0 };
  const semana = {
    desde: "2026-11-16", hasta: "2026-11-20", futura: false,
    entregas: { entregadas: 0, leadTime: null, produccion: vacia, instaladas: vacia },
    plan: { cumplimiento: null, procesosPlanificados: 0, procesosCumplidos: 0, carga: { horas: 0, disponibles: 0, pct: null, cuello: null, gente: { horas: 0, disponibles: 0, pct: null, personas: 0 }, porEtapa: [] } },
    produccion: { ots: 0, piezas: 0, valor: 0, otsLista: [], leadTime: null },
    calidad: { horasRetrabajo: 0, otsConRetrabajo: 0, motivos: [], producidas: 0, sinRetrabajo: null, noConformidades: 0, defectos: [], pendientesNuevos: 0 },
    maquinas: { horasParada: 0, fallas: 0, porMaquina: [] },
  };
  const panel = {
    fecha: "2026-11-20", hoy: "2026-11-20", conPrecios: true, semanas: [semana], maquinasMes: null,
    ahora: { enProceso: { etapas: [], ots: 0, esperando: 0, valor: 0, cuello: null }, atrasadas: { cantidad: 0, abiertas: 0, diasPromedio: null, ots: [], horasFalta: 0, masHoras: null }, pausadas: { cantidad: 0, ots: [], motivos: [] }, pendientesAbiertos: 0 },
  };
  global.fetch = async () => Response.json({ ok: true, panel });
  const ver = async (modulos_apagados) => {
    render(<AuthContext.Provider value={{ empresa: { modulos_apagados } }}><PanelProduccion /></AuthContext.Provider>);
    await screen.findByText("Pendientes de obra");
    return document.body.textContent;
  };
  const con = await ver([]);
  assert.match(con, /No conformidades esta semana/);
  assert.match(con, /5\. Máquinas/);
  cleanup();
  const sin = await ver(["no_conformes", "maquinaria"]);
  assert.doesNotMatch(sin, /No conformidades|Máquinas paradas|5\. Máquinas/);
});

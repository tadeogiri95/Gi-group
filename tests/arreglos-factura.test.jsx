// tests/arreglos-factura.test.jsx — 27/12, cambio 5 del plan de integración:
// la factura del taller reemplaza al costo previsto que Flota o Maquinaria
// crean solos (sin migración). Un service, un solo gasto.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { cercania, esPrevisto, gruposPagados, mismoTaller, parejasRepetidas, previstoDeFactura, vinculoDePrevisto } from "../app/lib/arreglosConFactura.js";
import { CARGADA_POR, cambiarQuitados, grupoDeVinculo, leerQuitados } from "../app/lib/finanzasIntegracion.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/arreglos-factura/route.js");
const sos = await import("../app/api/finanzas/sos/route.js");
const { default: ArreglosRepetidos } = await import("../app/components/ArreglosRepetidos.jsx");
const { default: FinanzasSos } = await import("../app/components/FinanzasSos.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PROV = "02.01.02.001.001";
const MANT = "04.02.03.001.010";
const BANCO = "01.01.01.003.002";
const G12 = grupoDeVinculo({ modulo: "vehiculo", id: 12 });
const G7 = grupoDeVinculo({ modulo: "maquina", id: 7 });
const PROVEEDORES = [{ id: 7, nombre: "TALLER EL GRINGO SRL", cuit: "30111111118" }, { id: 8, nombre: "Gomería Sur" }];
const previsto = (extra = {}) => ({
  id: 50, fecha: "2026-10-01", origen: "gasto", origen_id: G12, cargada_por_nombre: CARGADA_POR, proveedor_id: 7, entidad: null,
  descripcion: "Service · AB123CD", total: 1000, total_ars: 1000, cuenta_debe: MANT, cuenta_haber: PROV, estado: "para_revisar", ...extra,
});
const factura = (extra = {}) => ({ id: 60, fecha: "2026-10-05", origen: "sos", origen_id: "c1", proveedor_id: 7, total_ars: 1210, referencia: "FC A-00006-00039368", ...extra });

// ─── Reglas ───

test("previsto: solo el que creó Gypi desde Flota o Maquinaria, vivo y sin pagar", () => {
  assert.ok(esPrevisto(previsto()));
  assert.equal(esPrevisto(previsto({ cargada_por_nombre: "Tadeo" })), false, "el que cargó una persona");
  assert.equal(esPrevisto(previsto({ anulada_at: "x" })), false);
  assert.equal(esPrevisto(previsto({ origen_id: `${G12}-p` })), false, "el pago no");
  const pagados = gruposPagados([{ origen_id: `${G12}-p` }, { origen_id: `${G7}-p`, anulada_at: "x" }]);
  assert.deepEqual([...pagados], [G12]);
  assert.equal(esPrevisto(previsto(), pagados), false, "ya pagado: se revisa a mano");
  assert.equal(vinculoDePrevisto(previsto()), "v:12");
  assert.equal(vinculoDePrevisto(previsto({ origen_id: G7 })), "m:7");
});

test("misma factura: mismo taller, importe parecido (con IVA) y fecha cerca", () => {
  assert.ok(mismoTaller({ entidad: "Taller El Gringo" }, { proveedor_id: 7 }, PROVEEDORES), "las palabras del nombre corto están en el largo");
  assert.equal(mismoTaller({ proveedor_id: 8 }, { proveedor_id: 7 }, PROVEEDORES), false);
  assert.ok(cercania(factura(), previsto(), PROVEEDORES) != null, "$ 1.210 con IVA contra $ 1.000 previsto");
  assert.equal(cercania(factura({ total_ars: 1400 }), previsto(), PROVEEDORES), null, "40 % más: no");
  assert.equal(cercania(factura({ fecha: "2026-12-15" }), previsto(), PROVEEDORES), null, "más de 60 días después: no");
  assert.equal(cercania(factura({ fecha: "2026-09-15" }), previsto(), PROVEEDORES), null, "mucho antes del service: no");
  assert.equal(cercania(factura({ proveedor_id: 8 }), previsto(), PROVEEDORES), null, "otro taller: no");
  // Sin taller en el arreglo: solo el importe justo
  const sinTaller = previsto({ proveedor_id: null, entidad: null });
  assert.equal(cercania(factura(), sinTaller, PROVEEDORES), null);
  assert.ok(cercania(factura({ total_ars: 1000 }), sinTaller, PROVEEDORES) != null);
  // De dos previstos, el más parecido
  const otro = previsto({ id: 51, origen_id: G7, total_ars: 1200, total: 1200 });
  assert.equal(previstoDeFactura(factura(), [previsto(), otro], PROVEEDORES).id, 51);
});

test("parejas ya cargadas las dos: cada una una sola vez, sin mirar lo que salió de Flota", () => {
  const p1 = previsto();
  const p2 = previsto({ id: 51, origen_id: G7, fecha: "2026-10-02" });
  const parejas = parejasRepetidas({
    previstos: [p1, p2],
    facturas: [factura(), factura({ id: 61, origen: "mi_caja", total_ars: 1000 }), factura({ id: 62, origen: "gasto", cargada_por_nombre: CARGADA_POR }), factura({ id: 63, origen: "libro" })],
    proveedores: PROVEEDORES,
  });
  assert.deepEqual(parejas.map((x) => [x.previsto.id, x.factura.id]), [[51, 61], [50, 60]], "la más cercana primero; la de Flota y la del libro no cuentan");
});

test("la lista de quitados guarda qué factura reemplazó al previsto", () => {
  const v = cambiarQuitados(null, "v:12", true, { at: "2026-12-27", por: "Tadeo", factura_op: 60 });
  assert.deepEqual(leerQuitados(v), { "v:12": { at: "2026-12-27", por: "Tadeo", factura_op: 60 } });
  assert.deepEqual(leerQuitados({ "v:12": { at: "x", factura_op: "basura" } }), { "v:12": { at: "x", por: null } });
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const auth = async (rol = "gerencial") => ({ "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` });

function mockApi({ ops = [], quitados = null } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/empleados"), respond: () => ({ status: 200, body: [{ nombre: "Tadeo" }] }) },
    {
      match: (u) => u.includes("/rest/v1/config_sistema"),
      respond: (u, o) => {
        if (o?.method === "PATCH" || o?.method === "POST") { escrito.push({ tabla: "config_sistema", metodo: o.method, body: JSON.parse(o.body) }); return { status: 200, body: [] }; }
        if (u.includes("finanzas_costos_quitados")) return { status: 200, body: quitados ? [{ valor: quitados }] : [] };
        return { status: 200, body: [] };
      },
    },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: [{ codigo: MANT, nombre: "Mantenimiento Rodados" }, { codigo: BANCO, nombre: "Banco" }, { codigo: PROV, nombre: "Proveedores" }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: [{ codigo: "COMPRAS", cuenta_debe: MANT }] }) },
    { match: (u) => u.includes("/rest/v1/proveedores"), respond: () => ({ status: 200, body: PROVEEDORES }) },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        const url = decodeURIComponent(u);
        if (o?.method === "POST") {
          const b = [].concat(JSON.parse(o.body));
          escrito.push({ tabla: "fin_operaciones", metodo: "POST", body: b });
          return { status: 201, body: b.map((x, i) => ({ ...x, id: 900 + i })) };
        }
        if (o?.method === "PATCH") { escrito.push({ tabla: "fin_operaciones", metodo: "PATCH", url, body: JSON.parse(o.body) }); return { status: 200, body: [{ id: 1 }] }; }
        const ids = url.match(/id=in\.\(([\d,]+)\)/);
        if (ids) return { status: 200, body: ops.filter((x) => ids[1].split(",").includes(String(x.id))) };
        const pago = url.match(/origen_id=eq\.(g[ab][0-9a-f]{11}-p)/);
        if (pago) return { status: 200, body: ops.filter((x) => x.origen_id === pago[1] && !x.anulada_at) };
        if (url.includes("origen_id.like.ga*")) return { status: 200, body: ops.filter((x) => /^g[ab]/.test(String(x.origen_id))) };
        if (url.includes("origen=in.(sos,")) return { status: 200, body: ops.filter((x) => ["sos", "gasto", "mi_caja"].includes(x.origen)) };
        return { status: 200, body: [] };
      },
    },
  ]);
  return escrito;
}

test("/api/finanzas/arreglos-factura — GET trae la pareja y POST deja solo la factura", async () => {
  mockApi({ ops: [previsto(), factura()] });
  assert.equal((await api.GET(new Request("http://localhost/api/finanzas/arreglos-factura", { headers: await auth("administrativo") }))).status, 403, "solo el Dueño");
  const d = await (await api.GET(new Request("http://localhost/api/finanzas/arreglos-factura", { headers: await auth() }))).json();
  assert.deepEqual(d.parejas.map((p) => [p.previsto.id, p.factura.id, p.previsto.taller, p.factura.total]), [[50, 60, "TALLER EL GRINGO SRL", 1210]]);

  const escrito = mockApi({ ops: [previsto(), factura()], quitados: { "m:3": { at: "x" } } });
  const r = await api.POST(new Request("http://localhost/api/finanzas/arreglos-factura", { method: "POST", headers: await auth(), body: JSON.stringify({ accion: "reemplazar", previsto_id: 50, factura_id: 60 }) }));
  assert.equal(r.status, 200);
  const anula = escrito.find((x) => x.tabla === "fin_operaciones");
  assert.match(anula.url, new RegExp(`id=eq\\.50&empresa_id=eq\\.${E}&anulada_at=is\\.null&origen_id=eq\\.${G12}`));
  assert.match(anula.body.anulada_por_nombre, /factura del taller/);
  const q = escrito.find((x) => x.tabla === "config_sistema");
  assert.equal(q.metodo, "PATCH");
  assert.deepEqual([Object.keys(q.body.valor), q.body.valor["v:12"].factura_op, q.body.valor["v:12"].por], [["m:3", "v:12"], 60, "Tadeo"]);
});

test("/api/finanzas/arreglos-factura — no reemplaza un previsto ya pagado ni uno que cargó una persona", async () => {
  let escrito = mockApi({ ops: [previsto(), factura(), { id: 70, origen: "gasto", origen_id: `${G12}-p` }] });
  const post = async (body) => api.POST(new Request("http://localhost/api/finanzas/arreglos-factura", { method: "POST", headers: await auth(), body: JSON.stringify(body) }));
  assert.equal((await post({ accion: "reemplazar", previsto_id: 50, factura_id: 60 })).status, 409);
  assert.equal(escrito.length, 0);
  escrito = mockApi({ ops: [previsto({ cargada_por_nombre: "Tadeo" }), factura()] });
  assert.equal((await post({ accion: "reemplazar", previsto_id: 50, factura_id: 60 })).status, 404);
  assert.equal((await post({ accion: "otra" })).status, 400);
  assert.equal(escrito.length, 0);
});

const TITULOS = "Fecha Comprobante;Fecha IVA;Fecha Vencimiento;CUIT;Proveedor;Email;Condicion IVA;Lista de precios;Vendedor;Comprobante;Neto;IVA COMPUTABLE;IVA NO COMPUTABLE;IVA;No Gravado;Exento;Percepciones IVA;Percepciones IIBB;Percepciones ITC;Otros impuestos;Total;CAE;Jurisdiccion;Rubro;Cuenta;Centro Costo;Observaciones;Pedido CAE;Letra;Sucursal;Numero;Moneda;Tipo Cambio;";
const CSV = [TITULOS, "05/10/2026;05/10/2026;;30111111118;TALLER EL GRINGO SRL;;1;;;A-00006-00039368;1000,00;210,00;0,00;210,00;0,00;0,00;0,00;0,00;0,00;0,00;1210,00;123;Cordoba;Rodados;Mantenimiento Rodados;General;CAE;;A;6;1;ARS;1.00;"].join("\n");
const pedirSos = async (body) => sos.POST(new Request("http://localhost/api/finanzas/sos", { method: "POST", headers: await auth(), body: JSON.stringify(body) }));

test("/api/finanzas/sos — la factura del taller avisa que es la del service y al cargarla reemplaza al previsto", async () => {
  mockApi({ ops: [previsto()] });
  const d = await (await pedirSos({ accion: "ver", texto: CSV })).json();
  const [f] = d.filas;
  assert.equal(f.estado, "nueva");
  assert.deepEqual([f.reemplaza.op_id, f.reemplaza.total, f.reemplaza.descripcion], [50, 1000, "Service · AB123CD"]);

  let escrito = mockApi({ ops: [previsto()] });
  const sin = await (await pedirSos({ accion: "importar", texto: CSV, claves: [f.clave] })).json();
  assert.equal(sin.previstos_reemplazados, undefined, "destildado: el previsto queda");
  assert.equal(escrito.filter((x) => x.metodo === "PATCH").length, 0);

  escrito = mockApi({ ops: [previsto()] });
  const con = await (await pedirSos({ accion: "importar", texto: CSV, claves: [f.clave], reemplazar: [f.clave] })).json();
  assert.equal(con.previstos_reemplazados, 1);
  const anula = escrito.find((x) => x.tabla === "fin_operaciones" && x.metodo === "PATCH");
  assert.match(anula.url, /id=eq\.50&/);
  assert.equal(escrito.find((x) => x.tabla === "config_sistema").body.valor["v:12"].factura_op, 900, "la factura recién cargada");
});

// ─── Pantalla ───

test("Movimientos — 🔧 bandeja: muestra la pareja, 'No es' la oculta y 'Es la misma' la manda", async () => {
  const parejas = [
    { previsto: { id: 50, fecha: "2026-10-01", total: 1000, descripcion: "Service · AB123CD", taller: "TALLER EL GRINGO SRL", origen: "gasto" }, factura: { id: 60, fecha: "2026-10-05", total: 1210, referencia: "FC A-6-39368", taller: "TALLER EL GRINGO SRL", origen: "sos" } },
    { previsto: { id: 51, fecha: "2026-10-02", total: 500, descripcion: "Arreglo · Sierra", taller: null, origen: "gasto" }, factura: { id: 61, fecha: "2026-10-03", total: 500, taller: "Gomería Sur", origen: "mi_caja" } },
  ];
  const enviados = [];
  global.fetch = async (url, o = {}) => {
    if (!o.method || o.method === "GET") return new Response(JSON.stringify({ parejas: enviados.length ? parejas.slice(1) : parejas }), { status: 200 });
    enviados.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  let cambios = 0;
  render(<ArreglosRepetidos onCambio={() => { cambios += 1; }} />);
  fireEvent.click(await screen.findByRole("button", { name: /Services con la factura cargada aparte \(2\)/ }));
  const lista = screen.getByRole("list", { name: "Services con la factura aparte" });
  assert.ok(within(lista).getByText(/TALLER EL GRINGO SRL · FC A-6-39368 · S\.O\.S/));
  assert.ok(within(lista).getByText(/Gomería Sur · Mi caja/));
  fireEvent.click(within(lista).getAllByRole("button", { name: "No es" })[1]);
  assert.ok(await screen.findByRole("button", { name: /\(1\)/ }));
  fireEvent.click(screen.getByRole("button", { name: "Es la misma: dejar la factura de TALLER EL GRINGO SRL" }));
  await waitFor(() => assert.equal(cambios, 1));
  assert.deepEqual(enviados, [{ accion: "reemplazar", previsto_id: 50, factura_id: 60 }]);
  await waitFor(() => assert.equal(screen.queryByTestId("arreglos-repetidos"), null), "la que quedaba estaba oculta: no hay más");
});

test("Importar S.O.S — la factura del taller viene tildada para reemplazar al previsto y se puede destildar", async () => {
  const fila = (clave, comp) => ({
    clave, estado: "nueva", nombre: "TALLER EL GRINGO SRL", proveedor_id: 7, fecha: "2026-10-05", clase: "FC", comprobante: comp, total: 1210, iva: 210, a_cuenta: 1000,
    separa_iva: true, signo: 1, moneda: "ARS", cuenta: MANT, cuenta_nombre: "Mantenimiento Rodados", de_proveedor: true,
    reemplaza: { op_id: clave === "k1" ? 50 : 51, fecha: "2026-10-01", total: 1000, descripcion: "Service · AB123CD" },
  });
  const enviados = [];
  global.fetch = async (u, o) => {
    const b = JSON.parse(o.body);
    enviados.push(b);
    if (b.accion === "ver") return new Response(JSON.stringify({ filas: [fila("k1", "A-00006-00000001"), fila("k2", "A-00006-00000002")], errores: [], opciones: [{ codigo: MANT, nombre: "Mantenimiento Rodados" }] }), { status: 200 });
    if (b.accion === "importar") return new Response(JSON.stringify({ ok: true, cargadas: 2, previstos_reemplazados: 1 }), { status: 200 });
    return new Response(JSON.stringify({ facturas: [] }), { status: 200 });
  };
  let listo = false;
  render(<FinanzasSos onCerrar={() => {}} onImportado={() => { listo = true; }} />);
  fireEvent.change(screen.getByLabelText("CSV del S.O.S"), { target: { files: [new File(["x"], "compras.csv", { type: "text/csv" })] } });
  const caja = await screen.findByRole("checkbox", { name: "Reemplaza el costo previsto (A-00006-00000002)" });
  assert.ok(screen.getAllByText(/Es la factura de: Service · AB123CD/).length === 2);
  fireEvent.click(caja);
  fireEvent.click(screen.getByRole("button", { name: "Cargar 2" }));
  await waitFor(() => assert.ok(listo));
  const imp = enviados.find((b) => b.accion === "importar");
  assert.deepEqual(imp.reemplazar, ["k1"]);
});

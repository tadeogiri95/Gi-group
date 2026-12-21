// tests/finanzas-sos-ventas.test.jsx — A2 del manual de gerencia (20/12): las
// facturas de venta del S.O.S ligadas a su OT (sin migración, sin asientos).
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import {
  CLAVE_SOS_VENTAS, MAX_GUARDADAS, juntarGuardadas, leerCsvVentas, resumenFacturacion, sugerirOts, ventasDeOts, nombreVenta,
  otsDelPlan, otEnTexto, clientesAprendidos,
} from "../app/lib/finanzasSosVentas.js";
import { leerCsvSos } from "../app/lib/finanzasSos.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/sos-ventas/route.js");
const { default: FinanzasSosVentas } = await import("../app/components/FinanzasSosVentas.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";

const CSV = [
  "Fecha Comprobante;CUIT;Razón Social;Comprobante;Neto;IVA;Total",
  "05/11/2026;30711111119;ESTUDIO NORTE SA;A-00002-00000101;1000000,00;210000,00;1210000,00",
  "10/11/2026;;Juan Pérez;B-00002-00000050;500000,00;105000,00;605000,00",
  "12/11/2026;30711111119;ESTUDIO NORTE SA;NC A-00002-00000003;100000,00;21000,00;121000,00",
  "15/11/2026;30799999990;Otro Cliente SRL;A-00002-00000102;80000,00;16800,00;96800,00",
].join("\n");

const CLIENTES = [{ id: 1, nombre: "Estudio Norte", cuit: "30-71111111-9", activo: true }, { id: 2, nombre: "Juan Perez", activo: true }];
const PROYECTOS = [{ id: 11, ot: "1201", cliente: "Estudio Norte" }, { id: 12, ot: "1202", cliente: "Estudio Norte" }, { id: 13, ot: "1203", cliente: "Juan Perez" }];
const OPS = [
  { id: 1, origen: "venta_ot", origen_id: "11", proyecto_id: 11, fecha: "2026-10-20", neto: 1000000, total: 1210000, cliente_id: 1 },
  { id: 2, origen: "venta_ot", origen_id: "12", proyecto_id: 12, fecha: "2026-10-25", neto: 300000, total: 363000, cliente_id: 1 },
  { id: 3, origen: "venta_ot", origen_id: "13", proyecto_id: 13, fecha: "2026-10-01", neto: 1000000, total: 1000000, cliente_id: 2 },
  { id: 4, origen: "entrega_ot", origen_id: "12", proyecto_id: 12, fecha: "2026-11-20", neto: 300000, total: 300000 },
  { id: 5, origen: "venta_ot", origen_id: "14", proyecto_id: 14, fecha: "2026-10-01", neto: 1, total: 1, anulada_at: "2026-10-02" },
];

test("CSV de ventas — con Razón Social, el neto y el IVA como vienen (también en la B)", () => {
  const { facturas, errores } = leerCsvVentas(CSV);
  assert.deepEqual(errores, []);
  assert.equal(facturas.length, 4);
  const b = facturas[1];
  assert.deepEqual([b.nombre, b.comprobante, b.neto, b.iva, b.total, b.signo], ["Juan Pérez", "B-00002-00000050", 500000, 105000, 605000, 1]);
  assert.equal(facturas[2].signo, -1, "la nota de crédito resta");
  assert.ok(facturas.every((f) => f.clave.startsWith("vsos")));
  assert.match(leerCsvVentas("a;b\n1;2").errores[0], /CSV de ventas/);
  // El de compras sigue igual
  assert.match(leerCsvSos(CSV).errores[0], /CSV de compras/);
});

test("sugerencia — mismo cliente e importe; si el cliente tiene una sola OT, esa; si no, ninguna", () => {
  const ventas = ventasDeOts(OPS, PROYECTOS);
  assert.deepEqual(ventas.map((v) => v.proyecto_id), [11, 12, 13], "sin las anuladas");
  assert.equal(ventas[1].entregada, "2026-11-20");
  const { facturas } = leerCsvVentas(CSV);
  const s = sugerirOts(facturas, { ventas, clientes: CLIENTES });
  assert.deepEqual(s.map((f) => [f.proyecto_id, f.como]), [[11, "importe"], [13, "unica"], [null, null], [null, null]]);
  assert.equal(s[0].cliente_id, 1, "por CUIT");
  assert.equal(s[1].cliente_id, 2, "por nombre");
  const g = sugerirOts(facturas, { ventas, clientes: CLIENTES, ligas: { [facturas[2].clave]: 11, [facturas[0].clave]: null } });
  assert.deepEqual([g[0].proyecto_id, g[0].como, g[2].proyecto_id, g[2].como], [null, "guardada", 11, "guardada"]);
  assert.equal(nombreVenta(ventas[0]), "OT 1201 · Estudio Norte");
});

test("resumen — facturado contra vendido, sin OT, entregadas sin factura e IVA", () => {
  const ventas = ventasDeOts(OPS, PROYECTOS);
  const { facturas } = leerCsvVentas(CSV);
  const s = sugerirOts(facturas, { ventas, clientes: CLIENTES, ligas: { [facturas[2].clave]: 11 } });
  const r = resumenFacturacion(s, ventas, { desde: "2026-11-01", hasta: "2026-11-30" });
  assert.equal(r.neto, 1000000 + 500000 - 100000 + 80000);
  assert.equal(r.iva, 210000 + 105000 - 21000 + 16800);
  assert.deepEqual(r.sin_ot.map((f) => f.comprobante), ["A-00002-00000102"]);
  const por = Object.fromEntries(r.ots.map((o) => [o.proyecto_id, o]));
  assert.deepEqual([por[11].facturado, por[11].falta, por[11].estado], [900000, 100000, "falta"]);
  assert.deepEqual([por[13].facturado, por[13].estado], [500000, "falta"]);
  assert.deepEqual(r.entregadas_sin_factura.map((v) => v.proyecto_id), [12]);
});

test("guardar — lo nuevo manda, con tope y sin ligas sueltas", () => {
  const prev = { facturas: [{ clave: "a", fecha: "2026-10-01" }, { clave: "b", fecha: "2026-10-02" }], ligas: { a: 11, b: 12, z: 1 } };
  const j = juntarGuardadas(prev, [{ clave: "b", fecha: "2026-10-03" }, { clave: "c", fecha: "2026-11-01" }], { b: null, c: "13" });
  assert.deepEqual(j.facturas.map((f) => f.clave), ["c", "b", "a"]);
  assert.deepEqual(j.ligas, { a: 11, b: null, c: 13 });
  const muchas = Array.from({ length: MAX_GUARDADAS + 5 }, (_, i) => ({ clave: `k${i}`, fecha: "2026-01-01" }));
  assert.equal(juntarGuardadas(null, muchas, {}).facturas.length, MAX_GUARDADAS);
});

// 21/12: el CSV real de diciembre (títulos del S.O.S, CRLF, comprobante con espacio adelante)
const CSV_REAL = [
  "Fecha Comprobante;Fecha IVA;Fecha Vencimiento;CUIT;Cliente;Email;Condicion IVA;Lista de precios;Vendedor;Comprobante;Neto;IVA;No Gravado;Exento;Percepciones IVA;Percepciones IIBB;Percepciones ITC;Otros impuestos;Total;CAE;Jurisdiccion;Rubro;Cuenta;Centro Costo;Observaciones;Pedido CAE;Letra;Sucursal;Numero;",
  "01/12/2026;01/12/2026;15/01/2027;33500000009;COOPERATIVA DE PRUEBA;;1;1;99; A-00003-00000109;172140000,00;36149400,00;0,00;0,00;0,00;0,00;0,00;0,00;208289400,00;1;Santa Fe;Ventas;Ventas Generales;CC-ALU;CORRESPONDE CUOTA 1 OBRA M-9001;01/12/2026 09:12;A;3;109;",
  "02/12/2026;02/12/2026;16/01/2027;30500000007;FEDERACION DE PRUEBA;;4;1;99; B-00003-00000140;20856991,74;4379968,26;0,00;0,00;0,00;0,00;0,00;0,00;25236960,00;2;Cordoba;Ventas;Ventas Generales;CC-AMO;EQUIPAMIENTO   PISO 3;02/12/2026 15:23;B;3;140;",
  "",
].join("\r\n");

test("CSV real del S.O.S — lee las facturas con su observación", () => {
  const { facturas, errores } = leerCsvVentas(CSV_REAL);
  assert.deepEqual(errores, []);
  assert.deepEqual(facturas.map((f) => [f.comprobante, f.neto, f.iva, f.total]), [["A-00003-00000109", 172140000, 36149400, 208289400], ["B-00003-00000140", 20856991.74, 4379968.26, 25236960]]);
  assert.equal(facturas[1].observaciones, "EQUIPAMIENTO PISO 3");
});

test("cualquier OT del Plan — sin venta en Gypi, por la observación y por el cliente aprendido", () => {
  const proyectos = [...PROYECTOS, { id: 21, ot: "M-9001", cliente: "COOPE", obra: "EDIFICIO" }, { id: 22, ot: "M-9002", cliente: "FEDE", obra: "PISO 3" }, { id: 23, ot: "M-9003", cliente: "FEDE", obra: "PISO 4" }, { id: 24, ot: "" }];
  const ventas = ventasDeOts(OPS, proyectos);
  const ots = otsDelPlan(proyectos, ventas);
  assert.deepEqual(ots.map((o) => o.proyecto_id), [11, 12, 13, 21, 22, 23], "las de venta primero, sin las que no tienen número");
  assert.equal(ots[3].sin_venta, true);
  assert.equal(nombreVenta(ots[3]), "OT M-9001 · COOPE · EDIFICIO");
  assert.equal(otEnTexto("CUOTA 1 OBRA M-9001", ots)?.proyecto_id, 21);
  assert.equal(otEnTexto("SEGUN PRESUPUESTO 1201", ots), null, "un número suelto no es la OT");
  assert.equal(otEnTexto("ANTICIPO OT 1201", ots)?.proyecto_id, 11);

  const { facturas } = leerCsvVentas(CSV_REAL);
  let s = sugerirOts(facturas, { ventas, ots, clientes: [] });
  assert.deepEqual(s.map((f) => [f.proyecto_id, f.como]), [[21, "texto"], [null, null]]);
  // Elegida una vez a mano para ese CUIT, la próxima vez sus OT van primero
  const aprendidos = clientesAprendidos([{ ...facturas[1], clave: "vieja" }], { vieja: 22 }, ots);
  s = sugerirOts(facturas, { ventas, ots, clientes: [], aprendidos });
  assert.deepEqual(s[1].del_cliente, [22, 23]);
  assert.equal(s[1].proyecto_id, null, "dos OT del cliente: se elige a mano");

  const r = resumenFacturacion([{ ...s[0] }, { ...s[1], proyecto_id: 22 }], ventas, {}, ots);
  assert.deepEqual(r.ots.map((o) => [o.proyecto_id, o.estado, o.facturado]), [[21, "sin_venta", 172140000], [22, "sin_venta", 20856991.74]]);
});

test("entregadas — la entrega con origen_id \"p123\" (como en la base) cuenta", () => {
  const ops = OPS.map((o) => ({ ...o, origen_id: `p${o.proyecto_id}` }));
  const ventas = ventasDeOts(ops, PROYECTOS);
  assert.deepEqual(ventas.map((v) => v.proyecto_id), [11, 12, 13]);
  assert.equal(ventas[1].entregada, "2026-11-20");
  assert.deepEqual(resumenFacturacion([], ventas, { desde: "2026-11-01", hasta: "2026-11-30" }).entregadas_sin_factura.map((v) => v.proyecto_id), [12]);
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const req = async (metodo, body, rol = "gerencial", q = "") => new Request(`http://localhost/api/finanzas/sos-ventas${q}`, {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, ...(body ? { body: JSON.stringify(body) } : {}),
});

function mockApi(guardado = null) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: (u, o) => {
      if (o?.method === "POST" || o?.method === "PATCH") { escrito.push({ metodo: o.method, body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
      return { status: 200, body: guardado ? [{ valor: guardado }] : [] };
    } },
    { match: (u) => u.includes("/rest/v1/fin_operaciones"), respond: (u, o) => {
      if (o?.method && o.method !== "GET") throw new Error("no escribe asientos");
      return { status: 200, body: OPS };
    } },
    { match: (u) => u.includes("/rest/v1/proyectos"), respond: () => ({ status: 200, body: PROYECTOS }) },
    { match: (u) => u.includes("/rest/v1/fin_clientes"), respond: () => ({ status: 200, body: CLIENTES }) },
  ]);
  return escrito;
}

test("/api/finanzas/sos-ventas — solo el Dueño; ver sugiere, guardar guarda en la config", async () => {
  let escrito = mockApi();
  assert.equal((await api.POST(await req("POST", { accion: "ver", texto: CSV }, "administrativo"))).status, 403);
  const ver = await api.POST(await req("POST", { accion: "ver", texto: CSV }));
  assert.equal(ver.status, 200);
  const d = await ver.json();
  assert.deepEqual(d.filas.map((f) => f.proyecto_id), [11, 13, null, null]);
  assert.equal(d.ventas.length, 3);
  assert.equal(escrito.length, 0);

  escrito = mockApi();
  const clave = d.filas[3].clave;
  const res = await api.POST(await req("POST", { accion: "guardar", texto: CSV, ligas: { [clave]: 12, [d.filas[1].clave]: 999 } }));
  assert.deepEqual(await res.json(), { ok: true, guardadas: 4, ligadas: 2 });
  assert.equal(escrito[0].metodo, "POST");
  assert.equal(escrito[0].body.clave, CLAVE_SOS_VENTAS);
  assert.equal(escrito[0].body.valor.ligas[clave], 12);
  assert.equal(escrito[0].body.valor.ligas[d.filas[1].clave], null, "una OT que no está en el Plan no se liga");
  assert.equal((await api.POST(await req("POST", { accion: "ver", texto: "" }))).status, 400);
  assert.equal((await api.POST(await req("POST", { accion: "borrar" }))).status, 400);
});

test("/api/finanzas/sos-ventas — GET el último mes; ligar una guardada", async () => {
  const { facturas } = leerCsvVentas(CSV);
  const escrito = mockApi({ facturas, ligas: { [facturas[0].clave]: 11 } });
  const res = await api.GET(await req("GET"));
  const d = await res.json();
  assert.equal(res.status, 200, JSON.stringify(d));
  assert.deepEqual([d.mes, d.meses], ["2026-11", ["2026-11"]]);
  assert.equal(d.resumen.cantidad, 4);
  assert.deepEqual(d.resumen.entregadas_sin_factura.map((v) => v.proyecto_id), [12]);
  assert.equal((await api.GET(await req("GET", null, "gerencial", "?mes=nov"))).status, 400);
  const l = await api.POST(await req("POST", { accion: "ligar", clave: facturas[3].clave, proyecto_id: 12 }));
  assert.equal(l.status, 200);
  assert.equal(escrito[0].metodo, "PATCH");
  assert.equal(escrito[0].body.valor.ligas[facturas[3].clave], 12);
  assert.equal((await api.POST(await req("POST", { accion: "ligar", clave: "nada", proyecto_id: 12 }))).status, 404);
  assert.equal((await api.POST(await req("POST", { accion: "ligar", clave: facturas[3].clave, proyecto_id: 999 }))).status, 400);
});

test("pantalla — el mes, lo facturado, las facturas sin OT y las entregadas sin factura", async () => {
  const ventas = ventasDeOts(OPS, PROYECTOS);
  const { facturas } = leerCsvVentas(CSV);
  const s = sugerirOts(facturas, { ventas, clientes: CLIENTES });
  const resumen = resumenFacturacion(s, ventas, { desde: "2026-11-01", hasta: "2026-11-30" });
  global.fetch = async () => Response.json({ ok: true, meses: ["2026-11"], mes: "2026-11", facturas: s, resumen, ventas });
  render(<FinanzasSosVentas onCerrar={() => {}} />);
  const facturado = await screen.findByRole("region", { name: "Lo facturado" });
  assert.match(facturado.textContent, /Comprobantes4/);
  assert.ok(screen.getByRole("button", { name: /noviembre de 2026/ }));
  assert.match(screen.getByRole("region", { name: "Facturas sin OT" }).textContent, /2 facturas sin OT/);
  assert.match(screen.getByRole("region", { name: "Entregadas sin factura" }).textContent, /OT 1202/);
  assert.match(screen.getByRole("region", { name: "Facturado contra vendido" }).textContent, /OT 1201/);
  fireEvent.click(screen.getByRole("button", { name: "📄 Subir el CSV de ventas" }));
  assert.ok(screen.getByLabelText("CSV de ventas del S.O.S"));
});

test("Clientes — el botón 📄 Facturas del S.O.S abre la pantalla", () => {
  const src = readFileSync(new URL("../app/components/FinanzasClientes.jsx", import.meta.url), "utf8");
  assert.match(src, /setModal\("sos_ventas"\)}>📄 Facturas del S.O.S/);
  assert.match(src, /modal === "sos_ventas" && <FinanzasSosVentas/);
});

// tests/finanzas-sos.test.jsx — Finanzas, parte 4: importar el CSV de compras
// del S.O.S Contador sin duplicar (sin migración). Datos de mentira.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { comprobanteSos, compararSos, leerCsvSos, mismoNombre, numeroSos, operacionSos } from "../app/lib/finanzasSos.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const api = await import("../app/api/finanzas/sos/route.js");
const { default: FinanzasSos } = await import("../app/components/FinanzasSos.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PROV = "02.01.02.001.001";
const MP = "01.01.04.001.002";
const FLETES = "04.02.03.001.004";
const TEL = "04.02.01.001.045";
const BANCO = "01.01.01.003.002";
const CUENTAS = [
  { codigo: MP, nombre: "Materias Primas" }, { codigo: FLETES, nombre: "Fletes Y Acarreos" },
  { codigo: TEL, nombre: "Telefonía Móvil" }, { codigo: BANCO, nombre: "Banco Uno" }, { codigo: PROV, nombre: "Proveedores" },
];
const CP = new Set([PROV]);

const TITULOS = "Fecha Comprobante;Fecha IVA;Fecha Vencimiento;CUIT;Proveedor;Email;Condicion IVA;Lista de precios;Vendedor;Comprobante;Neto;IVA COMPUTABLE;IVA NO COMPUTABLE;IVA;No Gravado;Exento;Percepciones IVA;Percepciones IIBB;Percepciones ITC;Otros impuestos;Total;CAE;Jurisdiccion;Rubro;Cuenta;Centro Costo;Observaciones;Pedido CAE;Letra;Sucursal;Numero;Moneda;Tipo Cambio;";
const renglon = ({ fecha = "01/10/2026", cuit = "30111111118", nombre = "Maderas Uno S.A.", comp = " A-00006-00039368", neto = "1000,00", iva = "210,00", otros = "0,00", total = "1210,00", cuenta = "Materias Primas" } = {}) =>
  `${fecha};${fecha};;${cuit};${nombre};;1;;;${comp};${neto};${iva};0,00;${iva};0,00;0,00;0,00;${otros};0,00;0,00;${total};123;Cordoba;01.01.04 Bienes;${cuenta};General;CAE;;A;6;1;ARS;1.00;`;
const CSV = [
  TITULOS,
  renglon(),
  renglon({ comp: "NC A-00006-00000012", neto: "-100,00", iva: "-21,00", total: "-121,00" }),
  renglon({ cuit: "30222222229", nombre: "AMX ARGENTINA SOCIEDAD ANONIMA", comp: " A-01340-00746569", neto: "149250,00", iva: "36870,00", otros: "4477,50", total: "190597,50", cuenta: "Telefon&#237;a M&#243;vil" }),
  renglon({ cuit: "20333333334", nombre: "GUZMAN FELIPE OMAR", comp: " C-00001-00000003", neto: "0,00", iva: "0,00", total: "1.000.000,00", cuenta: "Trabajos De Terceros" }),
  renglon({ cuit: "30444444440", nombre: "Fletes Raros SRL", comp: " A-00002-00000099", neto: "500,00", iva: "105,00", total: "605,00", cuenta: "Fletes Y Acarreos" }),
  renglon({ comp: " A-00031-00305668", neto: "0,00", iva: "0,00", total: "0,00" }),
  renglon(), // repetido en el mismo archivo
].join("\n");

// ─── Reglas ───

test("CSV — lee los comprobantes; las letras con &#…; no corren las columnas", () => {
  assert.equal(numeroSos("1.000.000,00"), 1000000);
  assert.equal(numeroSos("-127685,95"), -127685.95);
  assert.deepEqual(comprobanteSos("NC A-00003-00000312"), { clase: "NC", letra: "A", pv: 3, numero: 312 });
  assert.deepEqual(comprobanteSos(" C-00001-00000011"), { clase: "FC", letra: "C", pv: 1, numero: 11 });
  assert.equal(comprobanteSos("cualquiera"), null);
  const { filas, errores } = leerCsvSos(`﻿${CSV}`);
  assert.equal(filas.length, 5, "el repetido y el de total cero no cuentan");
  assert.equal(errores.length, 1);
  assert.match(errores[0], /total es cero/);
  const [fc, nc, amx, c] = filas;
  assert.deepEqual([fc.clave, fc.fecha, fc.neto, fc.iva, fc.otros, fc.total, fc.signo], ["sos30111111118FCA0000600039368", "2026-10-01", 1000, 210, 0, 1210, 1]);
  assert.deepEqual([nc.clase, nc.total, nc.neto, nc.iva, nc.signo], ["NC", 121, 100, 21, -1]);
  assert.equal(amx.cuenta_sos, "Telefonía Móvil");
  assert.equal(amx.otros, 4477.5, "percepciones aparte");
  assert.deepEqual([c.neto, c.iva, c.otros, c.total, c.a_cuenta, c.separa_iva], [1000000, 0, 0, 1000000, 1000000, false], "la C va por el total");
  assert.deepEqual([fc.a_cuenta, fc.separa_iva], [1000, true], "la A va sin IVA");
  assert.equal(amx.a_cuenta, 149250 + 4477.5, "la A con percepciones: neto más percepciones");
  assert.match(leerCsvSos("a;b\n1;2").errores[0], /No es el CSV/);
});

test("nombres — mismo proveedor escrito distinto", () => {
  assert.ok(mismoNombre("GUZMAN FELIPE OMAR", "FELIPE OMAR GUZMAN"));
  assert.ok(mismoNombre("Acristalamientos Brocanelli S.", "ACRISTALAMIENTOS BROCANELLI SA"));
  assert.ok(!mismoNombre("ECENTRO SA", "EXA ALUMINIO SA"));
});

test("comparar — ya importado, ya está (libro, NC al revés, otro orden del nombre), ¿ya está? y nuevo", () => {
  const { filas } = leerCsvSos(CSV);
  const ops = [
    { id: 1, fecha: "2026-10-02", proveedor_id: 7, total_ars: 1210, cuenta_debe: MP, cuenta_haber: PROV, origen: "libro" },
    { id: 2, fecha: "2026-10-01", entidad: "Maderas Uno S.A.", total_ars: 121, cuenta_debe: PROV, cuenta_haber: MP, origen: "libro" },
    { id: 3, fecha: "2026-10-01", entidad: "Maderas Uno", total_ars: 121, cuenta_debe: PROV, cuenta_haber: BANCO, origen: "orden_pago" },
    { id: 4, fecha: "2026-10-03", entidad: "FELIPE OMAR GUZMAN", total_ars: 1000000, cuenta_debe: FLETES, cuenta_haber: PROV, origen: "libro" },
    { id: 5, fecha: "2026-10-05", entidad: "Otro Nombre", total_ars: 605, cuenta_debe: FLETES, cuenta_haber: PROV, origen: "libro" },
    { id: 6, fecha: "2026-10-01", entidad: "AMX", total_ars: 190597.5, cuenta_debe: TEL, cuenta_haber: PROV, origen: "sos", origen_id: "sos30222222229FCA0134000746569" },
    { id: 7, fecha: "2026-12-30", proveedor_id: 7, total_ars: 1210, cuenta_debe: MP, cuenta_haber: PROV, origen: "libro" },
  ];
  const proveedores = [{ id: 7, nombre: "MADERAS UNO SA", cuit: "30-11111111-8" }];
  const r = compararSos(filas, { operaciones: ops, proveedores, cuentasProv: CP, cajas: new Set([BANCO]) });
  const est = Object.fromEntries(r.map((f) => [f.comprobante, [f.estado, f.op_id ?? null]]));
  assert.deepEqual(est, {
    "A-00006-00039368": ["ya_esta", 1],
    "A-00006-00000012": ["ya_esta", 2],
    "A-01340-00746569": ["importada", 6],
    "C-00001-00000003": ["ya_esta", 4],
    "A-00002-00000099": ["dudosa", 5],
  });
  assert.equal(r[0].proveedor_id, 7, "por CUIT");
  // Sin el libro: todo nuevo, menos lo importado
  const solo = compararSos(filas, { operaciones: [ops[5]], proveedores, cuentasProv: CP });
  assert.equal(solo.filter((f) => f.estado === "nueva").length, 4);
  // 06/12: anulada o corregida en Gypi (aunque ya no toque Proveedores), el mismo CSV no la vuelve a cargar
  const anulada = compararSos(filas, { operaciones: [{ ...ops[5], anulada_at: "2026-12-06T10:00:00Z" }], proveedores, cuentasProv: CP });
  assert.deepEqual(anulada.find((f) => f.comprobante === "A-01340-00746569").estado, "importada");
  const corregida = compararSos(filas, { operaciones: [{ ...ops[5], cuenta_haber: BANCO }], proveedores, cuentasProv: CP });
  assert.deepEqual(corregida.find((f) => f.comprobante === "A-01340-00746569").estado, "importada");
  // Si quedó anulada una y viva otra con la misma clave, vale la viva
  const dos = compararSos(filas, { operaciones: [{ ...ops[5], id: 60 }, { ...ops[5], id: 61, anulada_at: "2026-12-06T10:00:00Z" }], proveedores, cuentasProv: CP });
  assert.equal(dos.find((f) => f.comprobante === "A-01340-00746569").op_id, 60);
});

test("operación — factura al haber de Proveedores, nota de crédito al revés; sin cuenta del proveedor queda para revisar", () => {
  const [fc, nc] = compararSos(leerCsvSos(CSV).filas, { proveedores: [{ id: 7, nombre: "Maderas Uno", cuit: "30111111118" }], cuentasProv: CP });
  const a = operacionSos(fc, { cuentaProveedores: PROV, cuenta: MP, deProveedor: true });
  assert.deepEqual([a.cuenta_debe, a.cuenta_haber, a.total, a.iva, a.origen, a.origen_id, a.estado, a.proveedor_id, a.tipo], [MP, PROV, 1210, 210, "sos", fc.clave, "confirmada", 7, "COMPRAS"]);
  assert.equal(a.descripcion, "Factura A-00006-00039368 (S.O.S)");
  const b = operacionSos(nc, { cuentaProveedores: PROV, cuenta: MP, deProveedor: false });
  assert.deepEqual([b.cuenta_debe, b.cuenta_haber, b.total, b.estado], [PROV, MP, 121, "para_revisar"]);
  assert.match(b.descripcion, /^Nota de crédito A-00006-00000012 \(S\.O\.S\) · Cuenta del S\.O\.S: Materias Primas/);
});

test("letra — la B va por el total aunque el CSV traiga IVA; la M separa como la A", () => {
  const csv = [TITULOS,
    renglon({ comp: " B-00005-00010289", neto: "1000,00", iva: "210,00", total: "1210,00" }),
    renglon({ comp: " M-00001-00000001", neto: "1000,00", iva: "210,00", total: "1210,00" }),
  ].join("\n");
  const [b, m] = leerCsvSos(csv).filas;
  assert.deepEqual([b.neto, b.iva, b.otros, b.a_cuenta, b.separa_iva], [1210, 0, 0, 1210, false]);
  assert.deepEqual([m.neto, m.iva, m.a_cuenta, m.separa_iva], [1000, 210, 1000, true]);
  const op = operacionSos({ ...b, proveedor_id: 7 }, { cuentaProveedores: PROV, cuenta: MP, deProveedor: true });
  assert.deepEqual([op.neto, op.iva, op.total], [1210, 0, 1210]);
});

// ─── Servidor ───

const token = async (rol) => (await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token;
const pedir = async (body, rol = "gerencial") => api.POST(new Request("http://localhost/api/finanzas/sos", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token(rol)}` }, body: JSON.stringify(body),
}));

function mockApi({ delSos = [] } = {}) {
  const escrito = [];
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    { match: (u) => u.includes("/rest/v1/empresa?id=eq."), respond: () => ({ status: 200, body: [{ plan_activo: "pro", plan_vence: "2099-01-01" }] }) },
    { match: (u) => u.includes("/rest/v1/empresa_modulos"), respond: () => ({ status: 200, body: [] }) },
    { match: (u) => u.includes("/rest/v1/config_sistema"), respond: () => ({ status: 200, body: [{ valor: { cuentas: { p7: MP } } }] }) },
    { match: (u) => u.includes("/rest/v1/fin_cuentas"), respond: () => ({ status: 200, body: CUENTAS }) },
    { match: (u) => u.includes("/rest/v1/fin_tesoreria"), respond: () => ({ status: 200, body: [{ cuenta: BANCO }] }) },
    { match: (u) => u.includes("/rest/v1/fin_tipos_operacion"), respond: () => ({ status: 200, body: [{ codigo: "COMPRAS", cuenta_debe: MP }] }) },
    {
      match: (u) => u.includes("/rest/v1/proveedores"),
      respond: (u, o) => {
        if (o?.method === "POST") {
          const b = JSON.parse(o.body);
          escrito.push({ tabla: "proveedores", body: b });
          return { status: 201, body: b.map((x, i) => ({ ...x, id: 100 + i })) };
        }
        return { status: 200, body: [{ id: 7, nombre: "MADERAS UNO SA", cuit: "30111111118" }] };
      },
    },
    {
      match: (u) => u.includes("/rest/v1/fin_operaciones"),
      respond: (u, o) => {
        if (o?.method === "POST") { escrito.push({ tabla: "fin_operaciones", body: JSON.parse(o.body) }); return { status: 201, body: [] }; }
        if (u.includes("origen=eq.sos")) return { status: 200, body: delSos };
        return { status: 200, body: [{ id: 1, fecha: "2026-10-01", proveedor_id: 7, total_ars: 1210, cuenta_debe: MP, cuenta_haber: PROV, origen: "libro" }] };
      },
    },
  ]);
  return escrito;
}

test("/api/finanzas/sos — solo el Dueño; ver y cargar los elegidos, con los proveedores nuevos", async () => {
  let escrito = mockApi();
  assert.equal((await pedir({ accion: "ver", texto: CSV }, "administrativo")).status, 403);
  const ver = await pedir({ accion: "ver", texto: CSV });
  assert.equal(ver.status, 200);
  const d = await ver.json();
  const por = Object.fromEntries(d.filas.map((f) => [f.comprobante, f]));
  assert.equal(por["A-00006-00039368"].estado, "ya_esta");
  assert.equal(por["A-00006-00000012"].estado, "nueva");
  assert.deepEqual([por["A-00006-00000012"].cuenta, por["A-00006-00000012"].de_proveedor], [MP, true], "la cuenta del proveedor");
  assert.deepEqual([por["A-01340-00746569"].cuenta, por["A-01340-00746569"].de_proveedor], [TEL, false], "la del S.O.S, por nombre");
  assert.equal(por["C-00001-00000003"].cuenta, MP, "si no, la del tipo COMPRAS");
  assert.equal(escrito.length, 0);

  escrito = mockApi();
  const claves = d.filas.map((f) => f.clave);
  const res = await pedir({ accion: "importar", texto: CSV, claves });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, cargadas: 4, proveedores_nuevos: 3, para_revisar: 3 });
  assert.deepEqual(escrito[0].body.map((p) => [p.nombre, p.cuit]), [
    ["AMX ARGENTINA SOCIEDAD ANONIMA", "30222222229"], ["GUZMAN FELIPE OMAR", "20333333334"], ["Fletes Raros SRL", "30444444440"],
  ]);
  const ops = escrito[1].body;
  assert.equal(ops.length, 4, "la que ya está no se carga aunque venga elegida");
  assert.deepEqual(ops.map((o) => o.proveedor_id), [7, 100, 101, 102]);
  assert.ok(ops.every((o) => o.empresa_id === E && o.origen === "sos"));
  assert.equal((await pedir({ accion: "importar", texto: CSV, claves: [] })).status, 400);
  assert.ok(d.opciones.some((c) => c.codigo === FLETES));
  assert.ok(!d.opciones.some((c) => c.codigo === PROV || c.codigo === BANCO), "ni Proveedores ni bancos");
});

test("/api/finanzas/sos — lo importado y después anulado en Gypi no se vuelve a cargar (06/12)", async () => {
  const leida = leerCsvSos(CSV).filas.find((f) => f.comprobante === "A-01340-00746569");
  mockApi({ delSos: [{ id: 9, fecha: "2026-10-01", entidad: "AMX", total_ars: 1, cuenta_debe: TEL, cuenta_haber: PROV, origen: "sos", origen_id: leida.clave, anulada_at: "2026-12-06T10:00:00Z" }] });
  const d = await (await pedir({ accion: "ver", texto: CSV })).json();
  const amx = d.filas.find((f) => f.comprobante === "A-01340-00746569");
  assert.deepEqual([amx.estado, amx.op_id], ["importada", 9]);
});

test("/api/finanzas/sos — la cuenta corregida a mano entra confirmada y se puede recordar", async () => {
  const d = await (await (mockApi(), pedir({ accion: "ver", texto: CSV }))).json();
  const amx = d.filas.find((f) => f.comprobante === "A-01340-00746569");
  const escrito = mockApi();
  const res = await pedir({ accion: "importar", texto: CSV, claves: [amx.clave], cuentas: { [amx.clave]: FLETES }, recordar: [amx.clave] });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, cargadas: 1, proveedores_nuevos: 1, para_revisar: 0, cuentas_recordadas: 1 });
  const op = escrito.find((x) => x.tabla === "fin_operaciones").body[0];
  assert.deepEqual([op.cuenta_debe, op.estado, op.neto, op.iva], [FLETES, "confirmada", 149250, 36870]);
  mockApi();
  assert.equal((await pedir({ accion: "importar", texto: CSV, claves: [amx.clave], cuentas: { [amx.clave]: BANCO } })).status, 400, "un banco no");
  mockApi();
  assert.equal((await pedir({ accion: "importar", texto: CSV, claves: [amx.clave], cuentas: { [amx.clave]: PROV } })).status, 400, "Proveedores no");
  assert.equal((await pedir({ accion: "borrar", texto: CSV })).status, 400);
});

// ─── Pantalla ───

test("Importar CSV del S.O.S — muestra nuevos y ya cargados, y carga los tildados", async () => {
  const filas = [
    { clave: "k1", estado: "nueva", nombre: "Fletes Raros SRL", proveedor_id: null, fecha: "2026-10-01", clase: "FC", comprobante: "A-00002-00000099", total: 605, iva: 105, a_cuenta: 500, separa_iva: true, signo: 1, moneda: "ARS", cuenta: FLETES, cuenta_nombre: "Fletes Y Acarreos", de_proveedor: false },
    { clave: "k2", estado: "ya_esta", nombre: "Maderas Uno", proveedor_id: 7, fecha: "2026-10-01", clase: "FC", comprobante: "A-00006-00039368", total: 1210, signo: 1, moneda: "ARS", op_nombre: "MADERAS UNO SA", op_fecha: "2026-10-02" },
  ];
  const enviados = [];
  global.fetch = async (u, o) => {
    const b = JSON.parse(o.body);
    enviados.push(b);
    return new Response(JSON.stringify(b.accion === "ver" ? { filas, errores: [], opciones: [{ codigo: FLETES, nombre: "Fletes Y Acarreos" }, { codigo: MP, nombre: "Materias Primas" }] } : { ok: true, cargadas: 1, proveedores_nuevos: 1 }), { status: 200 });
  };
  let listo = false;
  render(<FinanzasSos onCerrar={() => {}} onImportado={() => { listo = true; }} />);
  const file = new File([CSV], "compras.csv", { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("CSV del S.O.S"), { target: { files: [file] } });
  await waitFor(() => assert.ok(screen.getByText("Fletes Raros SRL")));
  assert.ok(screen.getAllByText(/para revisar/i).length >= 1);
  assert.ok(screen.getAllByText(/sin IVA \(/).length >= 1);
  assert.ok(screen.getByRole("checkbox", { name: "Cargar A-00002-00000099" }).checked);
  fireEvent.click(screen.getByRole("button", { name: /Ya están \(1\)/ }));
  assert.ok(screen.getByText("MADERAS UNO SA"));
  fireEvent.click(screen.getByRole("button", { name: "Cargar 1" }));
  await waitFor(() => assert.ok(listo));
  assert.deepEqual(enviados[1].claves, ["k1"]);
  assert.match(enviados[0].texto, /Fletes Raros/);
});

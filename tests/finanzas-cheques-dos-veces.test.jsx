// tests/finanzas-cheques-dos-veces.test.jsx — 22/12 (T4 de la auditoría): el
// mismo cheque no entra dos veces por caminos distintos (a mano, listado del
// banco, libro, orden de pago), y los que ya están repetidos se unen sin
// correr el saldo de un proveedor que ya se ajustó.
import "./helpers/domSetup.js";
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { createFetchMock, authPassHandlers } from "./helpers/mockFetch.js";
import { chequeDelListadoPara, chequeYaCargado, compensarAjustes, faltaElPago, gruposRepetidos, unionesDeCheques } from "../app/lib/finanzasChequesUnir.js";
import { planListado } from "../app/lib/finanzasEcheqListado.js";

before(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = "test_secret_de_al_menos_32_caracteres_ok";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-service-key";
});
afterEach(() => cleanup());

const { signAccessToken } = await import("../app/lib/jwt.ts");
const apiCheques = await import("../app/api/finanzas/cheques/route.js");
const apiPagos = await import("../app/api/finanzas/pagos/route.js");
const { default: FinanzasCheques, NuevoCheque } = await import("../app/components/FinanzasCheques.jsx");

const E = "11111111-1111-1111-1111-111111111111";
const EMP = "22222222-2222-2222-2222-222222222222";
const PROV = "02.01.02.001.001";
const CARTERA = "01.01.01.022.001";
const DIFERIDOS = "02.01.01.001.005";
const BANCO = "01.01.01.003.002";
const AJUSTE = "03.03.01.001.002";
const CUENTAS = [
  { codigo: BANCO, nombre: "Banco Credicoop CTA CTE", activa: true },
  { codigo: "01.01.01.002.001", nombre: "Valores A Depositar", activa: true },
  { codigo: CARTERA, nombre: "Valores A Depositar - E-Cheq", activa: true },
  { codigo: "01.01.02.001.001", nombre: "Deudores Por Ventas", activa: true },
  { codigo: DIFERIDOS, nombre: "E-cheq diferidos a pagar- Bco Credicoop", activa: true },
  { codigo: PROV, nombre: "Proveedores", activa: true },
];
const TESORERIA = [{ cuenta: BANCO, nombre: "Banco Credicoop CTA CTE", tipo: "banco", moneda: "ARS", activa: true }];
const PROVEEDORES = [{ id: 2, nombre: "MADERAS SA", activo: true }, { id: 3, nombre: "HERRAJES SRL", activo: true }];

// Un cheque de terceros copiado del libro y otra vez por el listado: cada copia bajó la deuda
const LIBRO = { id: 10, clase: "tercero", tipo: "echeq_diferido", estado: "entregado", numero: "1981", importe: 1500, fecha_pago: "2026-10-20", origen: "libro", op_alta_id: null, op_cierre_id: 100, proveedor_id: 2, id_banco: null };
const LISTADO = { ...LIBRO, id: 195, origen: "listado", numero: "0001981", banco: "BANCO GALICIA", op_cierre_id: 101, id_banco: "XJE27" };
const entrega = (id, cheque) => ({ id, fecha: "2026-11-20", tipo: "PAGO A PROVEEDORES", total: 1500, total_ars: 1500, cuenta_debe: PROV, cuenta_haber: CARTERA, proveedor_id: 2, origen: "cheque", origen_id: `${cheque}:entregado`, referencia: "1981", anulada_at: null, created_at: "2026-11-20T18:00:00Z" });
const OPS = [entrega(100, 10), entrega(101, 195)];
// Un e-cheq propio: a mano con su pago, y el del listado con el débito del banco
const A_MANO = { id: 227, clase: "propio", tipo: "echeq_diferido", estado: "debitado", numero: "41204863", importe: 900, fecha_pago: "2026-12-04", origen: "manual", op_alta_id: 200, op_cierre_id: 201, proveedor_id: 3, id_banco: null };
const PROPIO_LISTADO = { ...A_MANO, id: 218, origen: "listado", op_alta_id: null, op_cierre_id: 202, id_banco: "V8794" };
const OPS_PROPIO = [
  { id: 200, fecha: "2026-12-03", total: 900, origen: "cheque", origen_id: "227:alta", cuenta_debe: PROV, cuenta_haber: DIFERIDOS, proveedor_id: 3 },
  { id: 201, fecha: "2026-11-20", total: 900, origen: "orden_pago", origen_id: "15:0", cuenta_debe: PROV, cuenta_haber: BANCO, proveedor_id: 3 },
  { id: 202, fecha: "2026-12-09", total: 900, origen: "banco", origen_id: "x", cuenta_debe: DIFERIDOS, cuenta_haber: BANCO },
];
const AJUSTADO = { id: 300, fecha: "2026-12-18", tipo: "AJUSTE DE SALDO", total: 50, cuenta_debe: PROV, cuenta_haber: AJUSTE, proveedor_id: 2, entidad: "MADERAS SA", origen: "ajuste_saldo", origen_id: "p2", anulada_at: null, created_at: "2026-12-18T14:00:00Z" };

// ─── Reglas ───

test("uniones — cada copia movió plata: queda una y se anula el movimiento de la otra", () => {
  const [u] = unionesDeCheques([LIBRO, LISTADO], OPS);
  assert.deepEqual([u.queda.id, u.sobra.id, u.cierre, u.anular.map((o) => o.id), u.motivo], [10, 195, 100, [101], undefined]);
});

test("uniones — propio: queda el que tiene el pago, con el débito del extracto; la orden de pago no se toca", () => {
  const [u] = unionesDeCheques([PROPIO_LISTADO, A_MANO], OPS_PROPIO);
  assert.deepEqual([u.queda.id, u.sobra.id, u.cierre, u.anular], [227, 218, 202, []]);
});

test("uniones — lo que no es seguro va a mano o no es el mismo cheque", () => {
  const motivo = (a, b, ops = OPS, ordenes = []) => unionesDeCheques([a, b], ops, ordenes)[0]?.motivo;
  assert.match(motivo(LIBRO, { ...LISTADO, estado: "en_cartera" }), /distinto estado/);
  assert.match(motivo(LIBRO, { ...LISTADO, proveedor_id: 3 }), /distinto proveedor/);
  assert.match(motivo(LIBRO, LISTADO, OPS, [{ generado: { cheques_entregados: [10] } }, { generado: { cheques_entregados: [195] } }]), /orden de pago/);
  assert.match(motivo(LIBRO, LISTADO, [OPS[1]].map((o) => ({ ...o, origen_id: "195:depositado" }))), /movimientos distintos/);
  const dosBancos = OPS_PROPIO.map((o) => (o.id === 201 ? { ...o, origen: "banco" } : o));
  assert.match(motivo(A_MANO, PROPIO_LISTADO, dosBancos), /movimiento distinto/);
  // Si uno de los dos salió de una orden de pago, queda ese
  assert.equal(unionesDeCheques([LIBRO, LISTADO], OPS, [{ generado: { cheques_entregados: [195] } }])[0].queda.id, 195);
  assert.equal(gruposRepetidos([LIBRO, { ...LISTADO, estado: "anulado" }]).length, 0);
  assert.equal(gruposRepetidos([{ ...LIBRO, id_banco: "OTRO" }, LISTADO]).length, 0, "dos Id. del banco son dos cheques");
  assert.equal(gruposRepetidos([LIBRO, { ...LISTADO, fecha_pago: "2026-11-20" }]).length, 0);
  assert.equal(gruposRepetidos([{ ...LIBRO, numero: "-" }, { ...LISTADO, numero: "-" }]).length, 0);
});

test("compensar — si el saldo del proveedor ya se ajustó después, anular la copia no lo cambia", () => {
  const { ops, proveedores } = compensarAjustes([OPS[1]], [AJUSTADO]);
  assert.deepEqual(proveedores, [2]);
  assert.deepEqual(ops.map((o) => [o.cuenta_debe, o.cuenta_haber, o.total, o.fecha, o.origen_id]), [[PROV, AJUSTE, 1500, "2026-12-18", "p2:dup101"]], "la misma pata contra Proveedores que la copia");
  // Aunque el ajuste haya sido para el otro lado, el que se suma compensa a la copia
  assert.deepEqual(compensarAjustes([OPS[1]], [{ ...AJUSTADO, cuenta_debe: AJUSTE, cuenta_haber: PROV }]).ops.map((o) => [o.cuenta_debe, o.cuenta_haber]), [[PROV, AJUSTE]]);
  assert.equal(compensarAjustes([OPS[1]], [{ ...AJUSTADO, created_at: "2026-11-01T00:00:00Z" }]).ops.length, 0, "un ajuste anterior no la contó");
  assert.equal(compensarAjustes([OPS[1]], [{ ...AJUSTADO, proveedor_id: 3 }]).ops.length, 0);
  assert.equal(compensarAjustes([OPS[1]], [AJUSTADO, { ...AJUSTADO, id: 301, origen_id: "p2:dup101" }]).ops.length, 0, "ya se había compensado");
});

test("reconocer — por número e importe; el del listado sin pago; el de la orden sin número por importe y fecha", () => {
  assert.equal(chequeYaCargado({ clase: "tercero", numero: "1981", importe: 1500 }, [LISTADO])?.id, 195);
  assert.equal(chequeYaCargado({ clase: "propio", numero: "1981", importe: 1500 }, [LISTADO]), null);
  assert.equal(chequeYaCargado({ clase: "tercero", numero: "", importe: 1500 }, [{ ...LISTADO, numero: "" }]), null);
  assert.equal(faltaElPago(PROPIO_LISTADO, 3), true);
  assert.equal(faltaElPago(PROPIO_LISTADO, 2), false, "es de otro proveedor");
  assert.equal(faltaElPago(A_MANO, 3), false);
  const orden = { clase: "propio", numero: null, importe: 900, fecha_pago: "2026-12-04", proveedor_id: 3 };
  assert.equal(chequeDelListadoPara(orden, [PROPIO_LISTADO])?.id, 218);
  assert.equal(chequeDelListadoPara({ ...orden, fecha_pago: "2027-01-04" }, [PROPIO_LISTADO]), null);
  assert.equal(chequeDelListadoPara({ ...orden, numero: "999" }, [PROPIO_LISTADO]), null, "con otro número es otro");
});

test("listado — el e-cheq de una orden de pago, sin número, se une al del banco en vez de sumarse otra vez", () => {
  const c = { id_banco: "NUEVO1", numero: "41181395", fecha_pago: "2027-02-17", monto: 3500, cuenta_emisor: "P", beneficiario: "MADERAS SA", estado_banco: "ACTIVO" };
  const deOrden = { id: 204, clase: "propio", estado: "pendiente", numero: null, importe: 3500, fecha_pago: "2027-02-17", proveedor_id: 2, origen: "pago", id_banco: null };
  const plan = (gypi) => planListado([c], gypi, { cuentaPropia: "P", proveedores: PROVEEDORES }).filas[0];
  assert.deepEqual([plan([deOrden]).que, plan([deOrden]).cheque?.id], ["cambia", 204]);
  assert.equal(plan([{ ...deOrden, fecha_pago: "2027-01-17" }]).que, "nuevo");
  assert.equal(plan([{ ...deOrden, proveedor_id: 3 }]).que, "nuevo");
  assert.equal(plan([{ ...deOrden, estado: "anulado" }]).que, "nuevo");
});

// ─── Servidor ───

function mockBase({ cheques = [], ops = [], ordenes = [] } = {}) {
  const db = { fin_cheques: cheques.map((x) => ({ ...x })), fin_operaciones: ops.map((x) => ({ anulada_at: null, ...x })), fin_ordenes_pago: ordenes.map((x) => ({ ...x })), fin_cuentas: CUENTAS, fin_tesoreria: TESORERIA, proveedores: PROVEEDORES, empleados: [{ id: EMP, nombre: "Tadeo" }], empresa: [{ id: E, plan_activo: "pro", plan_vence: "2099-01-01" }] };
  let id = 900;
  const cumple = (fila, [k, v]) => {
    if (["select", "order", "limit", "offset", "or"].includes(k)) return true;
    const val = fila[k] ?? null;
    if (v.startsWith("eq.")) return String(val) === v.slice(3);
    if (v.startsWith("neq.")) return String(val) !== v.slice(4);
    if (v === "is.null") return val === null;
    if (v === "not.is.null") return val !== null;
    if (v.startsWith("in.(")) return v.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")).includes(String(val));
    return true;
  };
  global.fetch = createFetchMock([
    ...authPassHandlers(),
    {
      match: (u) => u.includes("/rest/v1/"),
      respond: (u, o) => {
        const url = new URL(u);
        const tabla = url.pathname.split("/rest/v1/")[1];
        const filtros = [...url.searchParams].filter(([k]) => k !== "empresa_id");
        const filas = db[tabla] || [];
        if (o?.method === "POST") {
          const nuevas = [JSON.parse(o.body)].flat().map((x) => ({ id: id++, anulada_at: null, ...x }));
          db[tabla] = [...filas, ...nuevas];
          return { status: 201, body: nuevas };
        }
        const van = filas.filter((x) => filtros.every((f) => cumple(x, f)));
        if (o?.method === "PATCH") {
          const c = JSON.parse(o.body);
          if (c.id_banco && filas.some((x) => x.id_banco === c.id_banco && !van.includes(x))) return { status: 409, body: { code: "23505", message: "duplicate key fin_cheques_id_banco" } };
          van.forEach((x) => Object.assign(x, c));
        }
        return { status: 200, body: van.map((x) => ({ ...x })) };
      },
    },
  ]);
  return db;
}
const pedir = async (api, metodo, body, rol = "gerencial") => api[metodo](new Request("http://localhost/api/finanzas/x", {
  method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${(await signAccessToken({ empleadoId: EMP, empresaId: E, legajo: 7, rol })).token}` }, ...(body ? { body: JSON.stringify(body) } : {}),
}));
const saldo = (db, cuenta) => db.fin_operaciones.filter((o) => !o.anulada_at)
  .reduce((s, o) => s + (o.cuenta_debe === cuenta ? o.total : 0) - (o.cuenta_haber === cuenta ? o.total : 0), 0);

test("/api/finanzas/cheques — unir_duplicados: anula la copia, conserva el Id. del banco y no mueve el saldo ajustado", async () => {
  const db = mockBase({ cheques: [LIBRO, LISTADO, A_MANO, PROPIO_LISTADO], ops: [...OPS, ...OPS_PROPIO, AJUSTADO] });
  const ver = await (await pedir(apiCheques, "GET")).json();
  assert.deepEqual(ver.duplicados.map((x) => [x.numero, x.motivo, x.anula.map((o) => o.id), x.saldo_ajustado]), [["1981", null, [101], true], ["41204863", null, [], false]]);
  const antes = [saldo(db, PROV), saldo(db, CARTERA), saldo(db, BANCO)];
  assert.equal((await pedir(apiCheques, "POST", { accion: "unir_duplicados" }, "administrativo")).status, 403);
  const r = await (await pedir(apiCheques, "POST", { accion: "unir_duplicados" })).json();
  assert.deepEqual([r.ok, r.unidos, r.anuladas, r.errores], [true, 2, 1, []]);
  const ch = (id) => db.fin_cheques.find((c) => c.id === id);
  assert.deepEqual([ch(10).estado, ch(10).id_banco, ch(10).banco, ch(10).op_cierre_id], ["entregado", "XJE27", "BANCO GALICIA", 100]);
  assert.deepEqual([ch(195).estado, ch(195).id_banco, ch(195).op_cierre_id], ["anulado", null, null]);
  assert.deepEqual([ch(227).id_banco, ch(227).op_alta_id, ch(227).op_cierre_id, ch(218).estado], ["V8794", 200, 202, "anulado"]);
  assert.deepEqual([saldo(db, PROV), saldo(db, CARTERA), saldo(db, BANCO)], [antes[0], antes[1] + 1500, antes[2]], "la deuda y el banco quedan igual; la cartera recupera la salida de más");
  const n = db.fin_operaciones.length;
  assert.equal((await (await pedir(apiCheques, "POST", { accion: "unir_duplicados" })).json()).unidos, 0, "la segunda vez no hace nada");
  assert.equal(db.fin_operaciones.length, n);
});

test("/api/finanzas/cheques — unir sin ajuste de saldo: la deuda vuelve a contar lo que la copia bajó de más", async () => {
  const db = mockBase({ cheques: [LIBRO, LISTADO], ops: OPS });
  await pedir(apiCheques, "POST", { accion: "unir_duplicados" });
  assert.equal(saldo(db, PROV), 1500);
  assert.equal(db.fin_operaciones.length, 2, "no agrega ajustes");
});

const NUEVO = { clase: "propio", tipo: "echeq_diferido", banco: "Credicoop", numero: "41204863", importe: 900, fecha_emision: "2026-12-03", fecha_pago: "2026-12-04", proveedor_id: 3, cuenta_banco: BANCO };

test("/api/finanzas/cheques — crear uno que ya entró por el listado: frena, y el pago va en ese", async () => {
  const db = mockBase({ cheques: [{ ...PROPIO_LISTADO, estado: "pendiente", op_cierre_id: null }] });
  const freno = await pedir(apiCheques, "POST", { accion: "crear", cheque: NUEVO });
  assert.equal(freno.status, 409);
  const d = await freno.json();
  assert.deepEqual([d.cheque_repetido.id, d.cheque_repetido.falta_pago], [218, true]);
  assert.equal(db.fin_operaciones.length, 0);
  assert.equal((await pedir(apiCheques, "POST", { accion: "crear", cheque: NUEVO, usar_cheque: 5 })).status, 409);
  const ok = await pedir(apiCheques, "POST", { accion: "crear", cheque: NUEVO, usar_cheque: 218 });
  assert.equal(ok.status, 200);
  assert.equal(db.fin_cheques.length, 1, "no se cargó otro cheque");
  assert.deepEqual(db.fin_operaciones.map((o) => [o.origen_id, o.cuenta_debe, o.cuenta_haber, o.total]), [["218:alta", PROV, DIFERIDOS, 900]]);
  assert.equal(db.fin_cheques[0].op_alta_id, db.fin_operaciones[0].id);
  // Ahora ya tiene su pago: solo frena, salvo que sea otro
  assert.equal((await (await pedir(apiCheques, "POST", { accion: "crear", cheque: NUEVO })).json()).cheque_repetido.falta_pago, false);
  assert.equal((await pedir(apiCheques, "POST", { accion: "crear", cheque: NUEVO, confirmar_cheque: true })).status, 200);
  assert.equal(db.fin_cheques.length, 2);
});

test("/api/finanzas/cheques — copiar del libro no repite el que entró por el listado", async () => {
  const db = mockBase({ cheques: [LISTADO] });
  const fila = { referencia: "235", clase: "tercero", tipo: "echeq_diferido", estado: "entregado", numero: "1981", importe: 1500, fecha_pago: "2026-10-20" };
  const r = await (await pedir(apiCheques, "POST", { accion: "copiar_libro", filas: [fila, { ...fila, referencia: "236", numero: "1982" }] })).json();
  assert.deepEqual([r.copiados, r.repetidos], [1, 1]);
  assert.equal(db.fin_cheques.length, 2);
});

test("/api/finanzas/pagos — el e-cheq de la orden que ya entró por el listado lleva el pago; anular la orden solo le saca el pago", async () => {
  const orden = { id: 15, numero: 15, proveedor_id: 3, proveedor_nombre: "HERRAJES SRL", fecha: "2026-11-19", estado: "borrador", facturas: [], total: 900, formas: [{ forma: "echeq", importe: 900, fecha_pago: "2026-12-04", numero: null, cuenta: BANCO }] };
  const db = mockBase({ cheques: [{ ...PROPIO_LISTADO, estado: "pendiente", op_cierre_id: null }], ordenes: [orden] });
  assert.equal((await pedir(apiPagos, "POST", { accion: "pagar", id: 15, fecha: "2026-11-20" })).status, 200);
  assert.equal(db.fin_cheques.length, 1);
  assert.deepEqual(db.fin_operaciones.map((o) => o.origen_id), ["218:alta"]);
  assert.deepEqual(db.fin_ordenes_pago[0].generado.cheques_emitidos, [218]);
  assert.equal((await pedir(apiPagos, "POST", { accion: "anular", id: 15 })).status, 200);
  assert.deepEqual([db.fin_cheques[0].estado, db.fin_cheques[0].op_alta_id], ["pendiente", null], "el e-cheq existe en el banco");
  assert.ok(db.fin_operaciones[0].anulada_at);
});

// ─── Pantalla ───

test("Cheques — el cartel de cheques dos veces, qué se anula y el botón que los une", async () => {
  const enviados = [];
  let duplicados = [
    { id: 10, numero: "1981", importe: 1500, fecha_pago: "2026-10-20", estado: "entregado", clase: "tercero", quien: "MADERAS SA", origenes: ["libro", "listado"], motivo: null, anula: [{ id: 101, fecha: "2026-11-20", importe: 1500, descripcion: "" }], saldo_ajustado: true },
    { id: 20, numero: "77", importe: 10, fecha_pago: "2026-10-20", estado: "entregado", clase: "tercero", quien: "", origenes: ["manual", "listado"], motivo: "están en distinto estado", anula: [], saldo_ajustado: false },
  ];
  global.fetch = async (_u, o = {}) => {
    if (o.method === "POST") { enviados.push(JSON.parse(o.body)); duplicados = []; return new Response(JSON.stringify({ ok: true, unidos: 1, anuladas: 1, errores: [] }), { status: 200 }); }
    return new Response(JSON.stringify({ cuentas: CUENTAS, tesoreria: TESORERIA, proveedores: PROVEEDORES, clientes: [], cheques: [], feriados: [], repetidos: [], duplicados }), { status: 200 });
  };
  render(<FinanzasCheques />);
  fireEvent.click(await screen.findByRole("button", { name: /2 cheques están cargados dos veces/ }));
  assert.match(screen.getByRole("list", { name: "Cheques para unir" }).textContent, /1981.*20\/11.*saldo del proveedor no cambia/);
  assert.match(screen.getByRole("list", { name: "Cheques para revisar a mano" }).textContent, /77.*distinto estado/);
  fireEvent.click(screen.getByRole("button", { name: "Unir el repetido" }));
  await waitFor(() => assert.deepEqual(enviados, [{ accion: "unir_duplicados" }]));
  await waitFor(() => assert.equal(screen.queryByRole("button", { name: /dos veces/ }), null));
});

test("Cheque nuevo — si ya entró por el listado, ofrece registrar el pago en ese", async () => {
  const enviados = [];
  let guardado = false;
  global.fetch = async (_u, o = {}) => {
    const b = JSON.parse(o.body);
    enviados.push(b);
    if (b.usar_cheque) return new Response(JSON.stringify({ ok: true }), { status: 200 });
    return new Response(JSON.stringify({ error: "ya está", cheque_repetido: { id: 218, numero: "41204863", estado: "Por debitar", fecha_pago: "2026-12-04", como: "entró por el listado del banco", falta_pago: true } }), { status: 409 });
  };
  render(<NuevoCheque clase="propio" datos={{ tesoreria: TESORERIA, proveedores: PROVEEDORES }} inicial={{ proveedor_id: 3 }} onCerrar={() => {}} onGuardado={() => { guardado = true; }} />);
  fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "900" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cheque" }));
  fireEvent.click(await screen.findByRole("button", { name: "Es el mismo: registrar el pago" }));
  await waitFor(() => assert.equal(guardado, true));
  assert.equal(enviados[1].usar_cheque, 218);
});

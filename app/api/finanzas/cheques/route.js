// /api/finanzas/cheques — Finanzas, parte F2b (1): cheques (migración 174;
// reglas en app/lib/finanzasCheques.js).
//
//   GET → los cheques (sin los anulados, salvo ?anulados=1), las cajas y
//       bancos, el plan de cuentas y los proveedores.
//   POST { accion: "crear", cheque } → alta de un cheque propio (a un
//       proveedor) o recibido (de un cliente), con su operación.
//   POST { accion: "cambiar", id, a, fecha, cuenta_banco?, proveedor_id? } →
//       debitado, depositado, entregado, rechazado o anular; cada uno con su
//       operación (anular anula la del alta). Si el banco ya tiene un
//       movimiento igual (13/11), 409 con los repetidos: usar_operacion = id
//       une el cheque a ese movimiento sin cargar otro; confirmar_repetido
//       carga uno nuevo igual.
//   POST { accion: "cliente", id, cliente_id } → el cliente que dio un
//       cheque de terceros (migración 192); sus movimientos pasan a su
//       cuenta corriente. cliente_id null lo suelta.
//   POST { accion: "copiar_libro", filas } → los vivos de R-CHEQUES, sin
//       operación (ya están en el libro). Los ya copiados no se repiten.
//   POST { accion: "deshacer", id, probar? } → 19/11: el cheque vuelve a
//       como estaba antes del último cambio (deshacerCambio); el movimiento
//       que había cargado Gypi queda anulado. probar = solo dice qué pasaría.
//   POST { accion: "a_terceros", id } → 19/11: un cheque por debitar que en
//       realidad es de terceros pasa a la cartera (pasarATerceros).
//   16/11: GET trae también "repetidos": cheques cuyo débito o depósito
//       está dos veces (el de Gypi y el del extracto; chequesRepetidos en
//       finanzasCorregir.js). POST { accion: "anular_repetidos" } une cada
//       cheque al movimiento del banco y anula el que cargó Gypi.
//   22/12 (T4): el mismo cheque no entra dos veces. crear con un número e
//       importe que ya están → 409 con cheque_repetido (confirmar_cheque
//       carga otro igual; usar_cheque = id registra el pago en el que ya
//       entró por el listado del banco sin pago). GET "duplicados": los que
//       ya están dos veces. POST { accion: "unir_duplicados" } los une.
//   22/12: GET "sin_pago" = los e-cheq propios sin su pago al proveedor.
//       POST { accion: "registrar_pagos", items: [{ id, proveedor_id? }] } lo
//       registra; si el saldo ya se ajustó después, la deuda no cambia.
//       GET "cuenta_echeq" = { saldo, deberia, diferencia } de E-cheq
//       diferidos a pagar contra los por debitar. POST { accion:
//       "ajustar_cuenta_echeq", diferencia } la deja igual.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { registrarOperaciones, yaRegistradas } from "../../../lib/finanzasMotor";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { feriadosFinanzas } from "../../../lib/finanzasDiasHabiles";
import { CLAVE_PLANIFICACION } from "../../../lib/planificacion";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { ESTADOS_CHEQUE, TIPOS_CHEQUE, cambioDeEstado, cuentasCheques, deshacerCambio, operacionAlta, pasarATerceros, validarCheque } from "../../../lib/finanzasCheques";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { frenoRepetidos, repetidosEnBase } from "../../../lib/finanzasRepetidosServidor";
import { clienteDeLista, faltaColumna192 } from "../../../lib/elegirDeLista";
import { chequesRepetidos } from "../../../lib/finanzasCorregir";
import { chequeYaCargado, faltaElPago } from "../../../lib/finanzasChequesUnir";
import { leerUniones, unirCheques, verUnion } from "../../../lib/finanzasChequesUnirServidor";
import { ajustesDe, leerSinPago, moverCompensacion, registrarPagos, verSinPago } from "../../../lib/finanzasChequesPagoServidor";
import { ajusteDeEcheq, cuentaDeEcheq } from "../../../lib/finanzasChequesCuenta";
import { cuentaDelAjuste } from "../../../lib/finanzasAjusteSaldoServidor";
import { compensarPago } from "../../../lib/finanzasChequesPago";
import { CHEQUE_DESPUES } from "../../../lib/finanzasBanco";

const MAX_COPIAR = 2000;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const FALTA_174 = "Para los cheques falta correr la migración 174 en Supabase.";
const falta174 = (err) => /fin_cheques/.test(String(err?.message)) && /does not exist|42P01|PGRST20[05]|schema cache/.test(String(err?.message));

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);

/** 22/12 (T3): lo que es un pago propio de Gypi, no el débito del banco de un cheque. */
const ORIGENES_DE_OTRO_PAGO = new Set(["orden_pago", "gasto", "mi_caja", "cheque", "plazo_fijo"]);

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await leer(sesion, `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`)) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

async function contexto(sesion) {
  const e = sesion.empresa_id;
  const [cuentas, tesoreria, proveedores, clientes] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa&order=codigo.asc`),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda,activa&order=nombre.asc`),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo&order=nombre.asc,id.asc`),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,alias,activo,unido_a&order=nombre.asc,id.asc`).catch(() => []),
  ]);
  return { cuentas, tesoreria, proveedores, clientes: clientes || [] };
}

function error(err, donde) {
  if (falta174(err)) return NextResponse.json({ error: FALTA_174, falta_migracion: 174 }, { status: 409 });
  return errorFinanzas(err, donde);
}

const moverDias = (fecha, d) => new Date(Date.parse(`${fecha}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10);

/** 16/11: los cheques del último año con el débito o el depósito dos veces. */
async function repetidosDeCheques(sesion, tesoreria) {
  const e = sesion.empresa_id;
  const desde = moverDias(hoyAr(), -365);
  const cheques = await leer(sesion, `fin_cheques?empresa_id=eq.${e}&estado=in.(debitado,depositado)&op_cierre_id=not.is.null&fecha_pago=gte.${desde}&select=id,clase,estado,numero,importe,fecha_pago,beneficiario,recibido_de,librador,op_cierre_id&order=fecha_pago.asc,id.asc`, 20000);
  if (!cheques?.length) return [];
  const bancos = tesoreria.filter((t) => t.tipo === "banco").map((t) => `"${String(t.cuenta).replace(/"/g, "")}"`);
  if (!bancos.length) return [];
  const l = encodeURIComponent(bancos.join(","));
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${moverDias(desde, -10)}&or=(cuenta_debe.in.(${l}),cuenta_haber.in.(${l}))&select=id,fecha,tipo,descripcion,origen,total,total_ars,cuenta_debe,cuenta_haber,anulada_at&order=fecha.asc,id.asc`, 50000);
  // Los cheques de otros que ya tienen su movimiento del banco no se tocan
  const todos = await leer(sesion, `fin_cheques?empresa_id=eq.${e}&op_cierre_id=not.is.null&select=id,op_cierre_id`, 20000);
  const otros = (todos || []).filter((c) => !cheques.some((x) => x.id === c.id)).map((c) => ({ ...c, estado: "otro" }));
  return chequesRepetidos([...cheques, ...otros], ops || []);
}

const ORIGEN_TEXTO = { banco: "del extracto del banco", libro: "copiado del libro", manual: "cargado a mano" };
const parCheque = ({ cheque, gypi, otra }) => ({
  id: cheque.id, numero: cheque.numero, estado: cheque.estado, importe: cheque.importe, fecha_pago: cheque.fecha_pago,
  quien: cheque.beneficiario || cheque.recibido_de || cheque.librador || "",
  gypi: { id: gypi.id, fecha: gypi.fecha }, otra: { id: otra.id, fecha: otra.fecha, descripcion: otra.descripcion || "", origen: ORIGEN_TEXTO[otra.origen] || "cargado en otra pantalla" },
});

async function anularRepetidos(sesion) {
  const e = sesion.empresa_id;
  const ctx = await contexto(sesion);
  const pares = await repetidosDeCheques(sesion, ctx.tesoreria);
  if (!pares.length) return NextResponse.json({ ok: true, anuladas: 0 });
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  let anuladas = 0;
  for (const { cheque, gypi, otra } of pares) {
    const [unido] = (await sbPatch(`fin_cheques?id=eq.${cheque.id}&empresa_id=eq.${e}&op_cierre_id=eq.${gypi.id}`, { op_cierre_id: otra.id, updated_at: ahora }, { sesion })) || [];
    if (!unido) continue;
    const filas = await sbPatch(`fin_operaciones?id=eq.${gypi.id}&empresa_id=eq.${e}&origen=eq.cheque&anulada_at=is.null`, {
      anulada_at: ahora, anulada_por_nombre: `${quien || "Dueño"} (repetida con el extracto)`.slice(0, 120), updated_at: ahora,
    }, { sesion });
    anuladas += filas?.length || 0;
  }
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, anuladas });
}

/** 22/12: la cuenta E-cheq diferidos a pagar contra los e-cheq por debitar. */
async function leerCuentaEcheq(sesion, ctx, cheques) {
  const cuenta = cuentasCheques(ctx.cuentas).diferidos;
  if (!cuenta) return null;
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&anulada_at=is.null&or=(cuenta_debe.eq.${cuenta},cuenta_haber.eq.${cuenta})&select=id,total,total_ars,cuenta_debe,cuenta_haber,anulada_at&order=id.asc`, 50000);
  return { cuenta, ...cuentaDeEcheq(ops, cheques, cuenta) };
}

async function ajustarCuentaEcheq(sesion, d) {
  const ctx = await contexto(sesion);
  const cheques = await chequesVivos(sesion);
  // Con cheques repetidos o sin su pago, la diferencia no es la definitiva
  if ((await leerUniones(sesion, cheques)).length || (await leerSinPago(sesion, ctx)).length) {
    return NextResponse.json({ error: "Primero resolvé los otros avisos de Cheques (repetidos y sin pago)." }, { status: 409 });
  }
  const r = await leerCuentaEcheq(sesion, ctx, cheques);
  if (!r) return NextResponse.json({ error: "Falta la cuenta \"E-cheq diferidos a pagar\" en el plan de cuentas" }, { status: 400 });
  if (Math.abs(r.diferencia) < 0.01) return NextResponse.json({ ok: true, ya: true, diferencia: 0 });
  if (Math.abs(r.diferencia - Number(d.diferencia)) >= 0.01) return NextResponse.json({ error: "Los importes cambiaron mientras tanto. Actualizá la pantalla." }, { status: 409 });
  const ajuste = await cuentaDelAjuste(sesion, ctx.cuentas);
  const g = await registrarOperaciones(sesion, [ajusteDeEcheq(r.diferencia, { cuenta: r.cuenta, cuentaAjuste: ajuste.codigo, fecha: hoyAr() })], { quien: await nombreEmpleado(sesion), opId: d.op_id, suelta: true });
  if (g.respuesta) return g.respuesta;
  return NextResponse.json({ ok: true, diferencia: r.diferencia, operacion: g.filas[0] || null });
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const anulados = new URL(request.url).searchParams.get("anulados") === "1";
  try {
    const [ctx, cheques, planificacion] = await Promise.all([
      contexto(sesion),
      leer(sesion, `fin_cheques?empresa_id=eq.${e}${anulados ? "" : "&estado=neq.anulado"}&select=*&order=fecha_pago.asc,id.asc`, 20000),
      sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }).then((r) => r?.[0]?.valor || null).catch(() => null),
    ]);
    const repetidos = await repetidosDeCheques(sesion, ctx.tesoreria).catch(() => []);
    const [duplicados, sinPago] = await Promise.all([leerUniones(sesion, cheques).catch(() => []), leerSinPago(sesion, ctx).catch(() => [])]);
    const cuentaEcheq = duplicados.length || sinPago.length ? null : await leerCuentaEcheq(sesion, ctx, cheques).catch(() => null);
    // Los días sin bancos, para saber cuándo se debita o acredita cada cheque
    return NextResponse.json({ ...ctx, cheques, feriados: [...feriadosFinanzas(planificacion)].sort(), repetidos: repetidos.map(parCheque), duplicados: duplicados.map(verUnion), sin_pago: sinPago.map(verSinPago), cuenta_echeq: cuentaEcheq });
  } catch (err) {
    return error(err, "cheques GET");
  }
}

const COMO_ENTRO = { listado: "entró por el listado del banco", libro: "copiado del libro", manual: "cargado a mano", pago: "salió de una orden de pago" };
const chequesVivos = (sesion) => leer(sesion, `fin_cheques?empresa_id=eq.${sesion.empresa_id}&estado=neq.anulado&select=*&order=id.asc`, 20000);

/**
 * 22/12 (T4): el e-cheq ya entró por el listado del banco, sin el pago al
 * proveedor. En vez de cargar otro cheque, el pago va en ese.
 */
async function pagarConElDelListado(sesion, ch, cheque, ctx, opId) {
  const e = sesion.empresa_id;
  const datos = { proveedor_id: cheque.proveedor_id, beneficiario: ch.beneficiario || cheque.beneficiario, fecha_emision: ch.fecha_emision || cheque.fecha_emision, cuenta_banco: ch.cuenta_banco || cheque.cuenta_banco };
  const { op, error: sinCuentas } = operacionAlta({ ...ch, ...datos }, ctx.cuentas, datos.fecha_emision || hoyAr());
  if (sinCuentas) return NextResponse.json({ error: sinCuentas }, { status: 400 });
  // Si el saldo ya se ajustó con este cheque en Gypi, el pago no lo corre
  const ajuste = compensarPago(op, { chequeId: ch.id, desde: ch.created_at }, await ajustesDe(sesion, [op.proveedor_id]));
  const r = await registrarOperaciones(sesion, [op, ajuste], { quien: await nombreEmpleado(sesion), opId, avisar: false, suelta: true });
  if (r.respuesta) return r.respuesta;
  const [final] = (await sbPatch(`fin_cheques?id=eq.${ch.id}&empresa_id=eq.${e}&op_alta_id=is.null`, { ...datos, op_alta_id: r.filas[0]?.id || null, updated_at: new Date().toISOString() }, { sesion })) || [];
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, usado: true, cheque: final || ch });
}

/** 22/12 (T4): une los cheques que están cargados dos veces. */
async function unirDuplicados(sesion) {
  const r = await unirCheques(sesion, await chequesVivos(sesion), { quien: await nombreEmpleado(sesion) });
  broadcastRefresh(sesion.empresa_id, "fin_cheques");
  broadcastRefresh(sesion.empresa_id, "fin_operaciones");
  if (!r.unidos && r.errores.length) return NextResponse.json({ error: r.errores[0] }, { status: 409 });
  return NextResponse.json({ ok: true, ...r });
}

/** 22/12: registra el pago al proveedor de los e-cheq que no lo tienen. */
async function registrarSinPago(sesion, d) {
  const items = (Array.isArray(d.items) ? d.items : []).filter((i) => Number(i?.id) > 0).slice(0, 500);
  if (!items.length) return NextResponse.json({ error: "Elegí al menos un cheque" }, { status: 400 });
  const r = await registrarPagos(sesion, await contexto(sesion), items, { quien: await nombreEmpleado(sesion) });
  broadcastRefresh(sesion.empresa_id, "fin_cheques");
  broadcastRefresh(sesion.empresa_id, "fin_operaciones");
  if (!r.registrados) return NextResponse.json({ error: r.errores[0] || "Esos cheques ya tienen su pago. Actualizá la pantalla." }, { status: 409 });
  return NextResponse.json({ ok: true, ...r });
}

async function crear(sesion, d) {
  const e = sesion.empresa_id;
  const ctx = await contexto(sesion);
  const { cheque, errores } = validarCheque(d.cheque || {}, ctx);
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  // H2e (07/12): con número de operación, un cheque que llega dos veces (doble toque) no se carga otra vez
  const opId = d.op_id ? String(d.op_id).slice(0, 80) : null;
  if (opId) {
    const [ya] = await yaRegistradas(sesion, [opId, `${opId}-1`]);
    if (ya) {
      const [ch] = (await sbGet(`fin_cheques?empresa_id=eq.${e}&op_alta_id=eq.${Number(ya.id)}&select=*&limit=1`, { sesion, silent: true, fallback: [] })) || [];
      return NextResponse.json({ ok: true, ya: true, cheque: ch || null });
    }
  }
  // 22/12 (T4): el mismo cheque ya entró por otro camino (listado, libro, a mano)
  const mismo = cheque.numero ? chequeYaCargado(cheque, await chequesVivos(sesion)) : null;
  const completar = mismo && faltaElPago(mismo, cheque.proveedor_id);
  if (d.usar_cheque != null) {
    if (!completar || Number(d.usar_cheque) !== Number(mismo.id)) return NextResponse.json({ error: "Ese cheque ya no está como antes. Actualizá la pantalla." }, { status: 409 });
    return await pagarConElDelListado(sesion, mismo, cheque, ctx, opId);
  }
  if (mismo && d.confirmar_cheque !== true) {
    return NextResponse.json({
      error: `El cheque N° ${mismo.numero} por ese importe ya está cargado (${COMO_ENTRO[mismo.origen] || "en Gypi"}).`,
      cheque_repetido: { id: mismo.id, numero: mismo.numero, estado: ESTADOS_CHEQUE[mismo.estado]?.nombre || mismo.estado, fecha_pago: mismo.fecha_pago, como: COMO_ENTRO[mismo.origen] || "en Gypi", falta_pago: completar },
    }, { status: 409 });
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const nuevo = { ...cheque, empresa_id: e, origen: "manual", cargado_por_nombre: quien, created_at: ahora, updated_at: ahora };
  const [fila] = (await sbPost("fin_cheques", nuevo, { sesion }).catch((err) => {
    // Sin la migración 192 el cheque se guarda igual, con el nombre del cliente
    if (!("cliente_id" in nuevo) || !faltaColumna192(err)) throw err;
    const { cliente_id: _c, ...sin } = nuevo;
    return sbPost("fin_cheques", sin, { sesion });
  })) || [];
  if (!fila?.id) return NextResponse.json({ error: "No se pudo guardar el cheque" }, { status: 500 });
  const fecha = fila.fecha_emision || hoyAr();
  const { op, error: sinCuentas } = operacionAlta(fila, ctx.cuentas, fecha);
  if (sinCuentas) {
    // Sin las cuentas el cheque no puede quedar a medias
    await sbPatch(`fin_cheques?id=eq.${fila.id}&empresa_id=eq.${e}`, { estado: "anulado", notas: "Anulado: faltaban cuentas en el plan", updated_at: ahora }, { sesion });
    return NextResponse.json({ error: sinCuentas }, { status: 400 });
  }
  // H2e (07/12): el alta va al libro por el motor único
  const r = await registrarOperaciones(sesion, [op], { quien, opId, avisar: false, suelta: true });
  if (r.respuesta) {
    await sbPatch(`fin_cheques?id=eq.${fila.id}&empresa_id=eq.${e}`, { estado: "anulado", notas: "Anulado: no se pudo registrar en el libro", updated_at: ahora }, { sesion });
    return r.respuesta;
  }
  const [o] = r.filas;
  const [final] = (await sbPatch(`fin_cheques?id=eq.${fila.id}&empresa_id=eq.${e}`, { op_alta_id: o?.id || null, updated_at: ahora }, { sesion })) || [];
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cheque: final || fila });
}

async function cambiar(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta el cheque" }, { status: 400 });
  if (!FECHA.test(String(d.fecha || ""))) return NextResponse.json({ error: "Falta la fecha" }, { status: 400 });
  const [ch] = (await leer(sesion, `fin_cheques?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
  if (!ch) return NextResponse.json({ error: "No encontré ese cheque" }, { status: 404 });
  const ctx = await contexto(sesion);
  let proveedor = null;
  if (d.a === "entregado") {
    proveedor = ctx.proveedores.find((p) => Number(p.id) === Number(d.proveedor_id)) || null;
    if (d.proveedor_id && !proveedor) return NextResponse.json({ error: "Ese proveedor no está en la lista" }, { status: 400 });
  }
  const r = cambioDeEstado(ch, d.a, { fecha: d.fecha, cuenta_banco: d.cuenta_banco || null, proveedor }, ctx);
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  // 13/11: el débito o el depósito que ya está en el banco (de un extracto o
  // cargado a mano) no se carga otra vez: se usa ese movimiento ("usar_operacion")
  // o, si es otro distinto, se confirma ("confirmar_repetido")
  let usar = null;
  if (r.op) {
    // Solo el banco o la caja: la cartera de cheques tiene muchos del mismo importe
    // 30/11: el débito o el depósito llega al banco hasta 35 días después;
    // lo que ya es de otro cheque no se ofrece
    const conBanco = ["debitado", "depositado"].includes(d.a);
    const deOtros = conBanco
      ? ((await leer(sesion, `fin_cheques?empresa_id=eq.${e}&op_cierre_id=not.is.null&id=neq.${id}&select=op_cierre_id`, 20000)) || []).map((x) => Number(x.op_cierre_id))
      : [];
    const rev = await repetidosEnBase(sesion, [r.op], {
      tesoreria: ctx.tesoreria.filter((t) => t.tipo === "banco" || t.tipo === "caja"),
      excluir: deOtros, ...(conBanco ? { diasMax: CHEQUE_DESPUES } : {}),
    });
    // 22/12 (T3, auditoría: el débito del e-cheq de Scheimberg se unió con la
    // transferencia de la orden de pago N° 15, y quedaron dos salidas del banco):
    // un pago hecho en Gypi (orden de pago, gasto, Mi caja, otro cheque, plazo
    // fijo) es otro pago, no el débito de este cheque
    if (conBanco) rev.repetidos = rev.repetidos.map((x) => ({ ...x, parecidas: x.parecidas.filter((p) => !ORIGENES_DE_OTRO_PAGO.has(p.origen)) })).filter((x) => x.parecidas.length);
    const ofrecidas = new Set(rev.repetidos.flatMap((x) => x.parecidas.map((p) => Number(p.id))));
    if (d.usar_operacion != null) {
      usar = Number(d.usar_operacion);
      if (!ofrecidas.has(usar)) return NextResponse.json({ error: "Ese movimiento del banco ya no coincide con el cheque. Actualizá la pantalla." }, { status: 409 });
    } else if (d.confirmar_repetido !== true) {
      const freno = frenoRepetidos(rev);
      if (freno) return freno;
    }
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  // El cambio solo vale si el cheque sigue como lo leímos (dos personas a la vez)
  const [hecho] = (await sbPatch(`fin_cheques?id=eq.${id}&empresa_id=eq.${e}&estado=eq.${ch.estado}`, { ...r.cambios, updated_at: ahora }, { sesion })) || [];
  if (!hecho) return NextResponse.json({ error: "El cheque cambió mientras tanto. Actualizá la pantalla." }, { status: 409 });
  let final = hecho;
  if (usar) {
    [final] = (await sbPatch(`fin_cheques?id=eq.${id}&empresa_id=eq.${e}`, { op_cierre_id: usar, updated_at: ahora }, { sesion })) || [hecho];
  } else if (r.op) {
    // H2e (07/12): depositar, entregar, debitar… va al libro por el motor único
    const g = await registrarOperaciones(sesion, [r.op], { quien, avisar: false, suelta: true });
    if (g.error) throw new Error(g.error);
    const [o] = g.filas;
    [final] = (await sbPatch(`fin_cheques?id=eq.${id}&empresa_id=eq.${e}`, { op_cierre_id: o?.id || null, updated_at: ahora }, { sesion })) || [hecho];
  } else if (ch.op_alta_id) {
    // Anular: la operación del alta queda anulada (no se borra)
    await sbPatch(`fin_operaciones?id=eq.${ch.op_alta_id}&empresa_id=eq.${e}&anulada_at=is.null`, { anulada_at: ahora, anulada_por_nombre: quien || "Gypi (cheque anulado)", updated_at: ahora }, { sesion });
    await moverCompensacion(sesion, ch, { quien });
  }
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cheque: final });
}

/** 19/11: deshacer el último cambio de un cheque marcado por error. */
async function deshacer(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta el cheque" }, { status: 400 });
  const [ch] = (await leer(sesion, `fin_cheques?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
  if (!ch) return NextResponse.json({ error: "No encontré ese cheque" }, { status: 404 });
  const [ops, ordenes] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.cheque&origen_id=like.${id}:*&select=id,fecha,total,origen,origen_id,anulada_at&order=id.asc`),
    leer(sesion, `fin_ordenes_pago?empresa_id=eq.${e}&estado=neq.anulada&select=id,numero,estado,generado`).catch(() => []),
  ]);
  const r = deshacerCambio(ch, { ops: ops || [], ordenes: ordenes || [] });
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  if (d.probar === true) return NextResponse.json({ ok: true, a: r.a, texto: r.texto });
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const nota = `↩ ${ESTADOS_CHEQUE[ch.estado]?.nombre} deshecho por ${quien || "el Dueño"} el ${ahora.slice(8, 10)}/${ahora.slice(5, 7)}`;
  const notas = [ch.notas, nota].filter(Boolean).join(" · ").slice(-300);
  // Solo si el cheque sigue como lo leímos (dos personas a la vez)
  const [hecho] = (await sbPatch(`fin_cheques?id=eq.${id}&empresa_id=eq.${e}&estado=eq.${ch.estado}`, { ...r.cambios, notas, updated_at: ahora }, { sesion })) || [];
  if (!hecho) return NextResponse.json({ error: "El cheque cambió mientras tanto. Actualizá la pantalla." }, { status: 409 });
  for (const opId of r.anular) {
    await sbPatch(`fin_operaciones?id=eq.${opId}&empresa_id=eq.${e}&anulada_at=is.null`, { anulada_at: ahora, anulada_por_nombre: `${quien || "Dueño"} (cheque deshecho)`.slice(0, 120), updated_at: ahora }, { sesion });
  }
  for (const opId of r.revivir) {
    await sbPatch(`fin_operaciones?id=eq.${opId}&empresa_id=eq.${e}`, { anulada_at: null, anulada_por_nombre: null, updated_at: ahora }, { sesion });
  }
  if (r.revivir.length) await moverCompensacion(sesion, ch, { anular: false });
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cheque: hecho, texto: r.texto });
}

/** 19/11: un "propio" que es de terceros pasa a la cartera. */
async function aTerceros(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta el cheque" }, { status: 400 });
  const [ch] = (await leer(sesion, `fin_cheques?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
  if (!ch) return NextResponse.json({ error: "No encontré ese cheque" }, { status: 404 });
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.cheque&origen_id=like.${id}:*&select=id,origen,origen_id,anulada_at&order=id.asc`);
  const r = pasarATerceros(ch, { ops: ops || [] });
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const notas = [ch.notas, `Pasado de propio a de terceros por ${quien || "el Dueño"} el ${ahora.slice(8, 10)}/${ahora.slice(5, 7)}`].filter(Boolean).join(" · ").slice(-300);
  const [hecho] = (await sbPatch(`fin_cheques?id=eq.${id}&empresa_id=eq.${e}&clase=eq.propio&estado=eq.${ch.estado}`, { ...r.cambios, notas, updated_at: ahora }, { sesion })) || [];
  if (!hecho) return NextResponse.json({ error: "El cheque cambió mientras tanto. Actualizá la pantalla." }, { status: 409 });
  for (const opId of r.anular) {
    await sbPatch(`fin_operaciones?id=eq.${opId}&empresa_id=eq.${e}&anulada_at=is.null`, { anulada_at: ahora, anulada_por_nombre: `${quien || "Dueño"} (no era cheque propio)`.slice(0, 120), updated_at: ahora }, { sesion });
  }
  if (r.anular.length) await moverCompensacion(sesion, ch, { quien });
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cheque: hecho });
}

async function asignarCliente(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.id);
  if (!(id > 0)) return NextResponse.json({ error: "Falta el cheque" }, { status: 400 });
  const [ch] = (await leer(sesion, `fin_cheques?id=eq.${id}&empresa_id=eq.${e}&select=id,clase,recibido_de&limit=1`)) || [];
  if (!ch) return NextResponse.json({ error: "No encontré el cheque" }, { status: 404 });
  if (ch.clase !== "tercero") return NextResponse.json({ error: "Solo los cheques recibidos tienen cliente" }, { status: 400 });
  const ctx = await contexto(sesion);
  const cliente = d.cliente_id ? clienteDeLista({ id: d.cliente_id }, ctx.clientes) : null;
  if (d.cliente_id && !cliente) return NextResponse.json({ error: "Ese cliente no está en la lista" }, { status: 400 });
  const ahora = new Date().toISOString();
  const cambios = { cliente_id: cliente ? Number(cliente.id) : null, updated_at: ahora, ...(cliente ? { recibido_de: String(cliente.nombre).slice(0, 120) } : {}) };
  let final;
  try {
    [final] = (await sbPatch(`fin_cheques?id=eq.${id}&empresa_id=eq.${e}`, cambios, { sesion })) || [];
  } catch (err) {
    if (faltaColumna192(err)) return NextResponse.json({ error: "Para elegir el cliente del cheque falta correr la migración 192 en Supabase.", falta_migracion: 192 }, { status: 409 });
    throw err;
  }
  // Sus movimientos (alta, depósito, rechazo) pasan a la cuenta corriente del cliente
  await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.cheque&origen_id=like.${id}:*&proveedor_id=is.null`, { cliente_id: cambios.cliente_id, updated_at: ahora }, { sesion });
  broadcastRefresh(e, "fin_cheques");
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cheque: final || { ...ch, ...cambios } });
}

async function copiarLibro(sesion, d) {
  const e = sesion.empresa_id;
  const lista = Array.isArray(d.filas) ? d.filas : [];
  if (!lista.length) return NextResponse.json({ error: "No hay cheques para copiar" }, { status: 400 });
  if (lista.length > MAX_COPIAR) return NextResponse.json({ error: `Hasta ${MAX_COPIAR} cheques por vez` }, { status: 400 });
  const ctx = await contexto(sesion);
  const ids = new Set(ctx.proveedores.map((p) => Number(p.id)));
  const ya = new Set(((await leer(sesion, `fin_cheques?empresa_id=eq.${e}&origen=eq.libro&select=referencia`, 20000)) || []).map((c) => c.referencia));
  // 22/12 (T4): el que ya entró a mano, por el listado o por una orden de pago tampoco
  const deOtros = (await chequesVivos(sesion)).filter((c) => c.origen !== "libro");
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const nuevas = [];
  for (const [i, f] of lista.entries()) {
    const ref = String(f?.referencia ?? "").trim().slice(0, 60);
    if (!ref) return NextResponse.json({ error: `Fila ${i + 1}: falta el número de renglón del libro` }, { status: 400 });
    if (ya.has(ref)) continue;
    if (!["propio", "tercero"].includes(f.clase) || !TIPOS_CHEQUE[f.tipo]) return NextResponse.json({ error: `Fila ${i + 1}: revisá el tipo de cheque` }, { status: 400 });
    const vivos = f.clase === "propio" ? ["pendiente"] : ["en_cartera", "entregado"];
    if (!vivos.includes(f.estado) || !ESTADOS_CHEQUE[f.estado]) return NextResponse.json({ error: `Fila ${i + 1}: revisá el estado` }, { status: 400 });
    const importe = Math.round(Number(f.importe) * 100) / 100;
    if (!(importe > 0) || importe >= 1e13 || !FECHA.test(String(f.fecha_pago || ""))) return NextResponse.json({ error: `Fila ${i + 1}: revisá el importe y la fecha de pago` }, { status: 400 });
    if (chequeYaCargado({ clase: f.clase, numero: f.numero, importe }, deOtros)) continue;
    const proveedorId = f.proveedor_id && ids.has(Number(f.proveedor_id)) ? Number(f.proveedor_id) : null;
    const t = (v, n) => (v ? String(v).replace(/\s+/g, " ").trim().slice(0, n) || null : null);
    const cliente = f.clase === "tercero" ? clienteDeLista({ nombre: f.librador }, ctx.clientes) : null;
    nuevas.push({
      cliente_id: cliente ? Number(cliente.id) : null,
      empresa_id: e, origen: "libro", referencia: ref, clase: f.clase, tipo: f.tipo, estado: f.estado,
      banco: t(f.banco, 60), numero: t(f.numero, 40), librador: t(f.librador, 120), beneficiario: t(f.beneficiario, 120),
      proveedor_id: proveedorId, entregado_a: t(f.entregado_a, 120), recibido_de: f.clase === "tercero" ? t(f.librador, 120) : null,
      fecha_emision: FECHA.test(String(f.fecha_emision || "")) ? f.fecha_emision : null, fecha_pago: f.fecha_pago, importe,
      cuenta_banco: f.clase === "propio" && f.cuenta_banco && ctx.tesoreria.some((x) => x.cuenta === f.cuenta_banco) ? f.cuenta_banco : null,
      notas: "Copiado de R-CHEQUES", cargado_por_nombre: quien, created_at: ahora, updated_at: ahora,
    });
    ya.add(ref);
  }
  // Cada cheque recibido queda ligado a su cliente (migración 192; sin ella, solo el nombre)
  for (let i = 0; i < nuevas.length; i += 500) {
    const tanda = nuevas.slice(i, i + 500);
    await sbPost("fin_cheques", tanda, { sesion }).catch((err) => {
      if (!faltaColumna192(err)) throw err;
      return sbPost("fin_cheques", tanda.map(({ cliente_id: _c, ...x }) => x), { sesion });
    });
  }
  broadcastRefresh(e, "fin_cheques");
  return NextResponse.json({ ok: true, copiados: nuevas.length, repetidos: lista.length - nuevas.length });
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  try {
    if (d?.accion === "crear") return await crear(sesion, d);
    if (d?.accion === "cambiar") return await cambiar(sesion, d);
    if (d?.accion === "deshacer") return await deshacer(sesion, d);
    if (d?.accion === "a_terceros") return await aTerceros(sesion, d);
    if (d?.accion === "cliente") return await asignarCliente(sesion, d);
    if (d?.accion === "copiar_libro") return await copiarLibro(sesion, d);
    if (d?.accion === "unir_duplicados") return await unirDuplicados(sesion);
    if (d?.accion === "registrar_pagos") return await registrarSinPago(sesion, d);
    if (d?.accion === "ajustar_cuenta_echeq") return await ajustarCuentaEcheq(sesion, d);
    if (d?.accion === "anular_repetidos") return await anularRepetidos(sesion);
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    return error(err, `cheques ${d?.accion}`);
  }
}

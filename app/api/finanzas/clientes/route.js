// /api/finanzas/clientes — Finanzas, parte F4a (migración 177): clientes, su
// cuenta corriente y los cobros (reglas en app/lib/finanzasClientes.js).
//
//   GET → los clientes, las operaciones contra Deudores por Ventas (todas las
//       fechas), las cajas y bancos, las OT y el plan de cuentas. El saldo y
//       los movimientos los arma la pantalla.
//   POST { accion: "crear", cliente } / { accion: "editar", id, cliente, activo? }
//   POST { accion: "traer_de_ot" } → suma los clientes de las OT que faltan.
//   POST { accion: "unir", a, b } → b pasa a ser otro nombre de a (queda inactivo)
//       y sus operaciones pasan a a.
//   POST { accion: "no_es", a, b } → 27/12 (cambio 7): "¿Quién es este
//       nombre?" no vuelve a proponer ese par (claves "c12" o "eCEVT");
//       queda en config_sistema clientes_no_es. El GET lo trae en no_es.
//       28/12 (cambio 8): el GET trae también cuits_facturas (CUIT y nombre de
//       las facturas de venta del S.O.S) para proponer el CUIT que le falta a
//       un cliente; se guarda con "editar". "No es" de un CUIT: b = "e<CUIT>".
//   POST { accion: "cobrar", cliente_id, fecha, proyecto_id?, notas?, formas: [...] }
//       → las operaciones del cobro y los cheques recibidos (a la cartera).
//   POST { accion: "anular_cobro", grupo } → anula todo el cobro (no se borra);
//       no se puede si un cheque del cobro ya se depositó o entregó.
//   POST { accion: "ver_cobro", grupo } → lo cargado en ese cobro, para ✏ Corregir (06/12).
//   POST { accion: "corregir_cobro", grupo, ...como cobrar } → anula el de antes y
//       carga el corregido en un paso (si falla, el de antes queda como estaba).
//   POST { accion: "saldos_iniciales", fecha, filas: [{ cliente_id?, nombre, saldo }] }
//       → el saldo de cada cliente a la fecha de corte contra Ajuste De Capital
//       (los que no están en la lista se crean). Reemplaza el anterior.
//   POST { accion: "ajuste_saldo", clave, saldo_nuevo, fecha, motivo } → deja el
//       saldo del cliente en ese importe contra "Ajuste de resultados de
//       ejercicios anteriores" (punto 15 del 19/11; finanzasAjusteSaldo.js).
//   POST { accion: "ajuste_saldo_varios", items: [{ clave, saldo_nuevo }], fecha, motivo }
//       → lo mismo para varias cuentas de una vez (18/12).
//   POST { accion: "descuento", cliente_id, fecha, importe, proyecto_id?, motivo?, corrige? }
//       → un descuento al cliente (10/12; finanzasDescuentos.js): con OT baja
//       esa OT, sin OT la cuenta en general. Con corrige (el id del de antes)
//       lo reemplaza. Se anula como cualquier operación (/api/finanzas/operaciones).
//   POST { accion: "config_ventas", activo, desde } → prende o apaga la venta y
//       la entrega automática de las OT (F4b, app/lib/finanzasVentas.js) y la
//       corre una vez.
//   POST { accion: "revisar_ventas" } → la corre ahora (también corre sola en
//       cada sincronización del Plan de trabajo).
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { detallesPorOperacion, leerContextoDetalle } from "../../../lib/finanzasDetallePagoServidor";
import { unirClientesEnBase } from "../../../lib/unirServidor";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { datosAgendaDeCliente } from "../../../lib/proveedoresUnicos";
import { sesionFinanzas, soloElDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { accionContable } from "../../../lib/finanzasContable";
import { FECHA } from "../../../lib/finanzasOperaciones";
import { CUENTA_AJUSTE_CAPITAL, ORIGEN_SALDO_INICIAL } from "../../../lib/finanzasProveedores";
import { operacionAlta } from "../../../lib/finanzasCheques";
import {
  ORIGEN_COBRO, armarCobro, clientesNuevosDeOt, cobroParaCorregir, cuentasDeudores, emparejarCliente, operacionSaldoInicialCliente, validarCliente,
} from "../../../lib/finanzasClientes";
import { CLAVE_NO_ES, MAX_NO_ES, claveNoEs, leerNoEs } from "../../../lib/clientesNombres";
import { facturasConCuit } from "../../../lib/clientesCuit";
import { CLAVE_SOS_VENTAS } from "../../../lib/finanzasSosVentas";
import { ajustarSaldo, ajustarSaldosVarios } from "../../../lib/finanzasAjusteSaldoServidor";
import { cargarDescuento } from "../../../lib/finanzasDescuentosServidor";
import { opIdsDe, problemaDeForma, registrarOperaciones, yaRegistradas } from "../../../lib/finanzasMotor";
import { CLAVE_VENTAS_OT, configVentas, cuentasVentas, sincronizarVentasOt } from "../../../lib/finanzasVentas";

const MAX_SALDOS = 2000;
const COLUMNAS = "id,fecha,tipo,proveedor_id,cliente_id,entidad,proyecto_id,centro_costo,neto,total,moneda,tipo_cambio,total_ars,cuenta_debe,cuenta_haber,descripcion,referencia,origen,origen_id,estado,cargada_por_nombre,anulada_at";
const COLS_CLIENTE = "id,nombre,cuit,telefono,email,notas,alias,activo,unido_a";
const FALTA_177 = "Para los clientes falta correr la migración 177 en Supabase.";
const falta177 = (err) => /fin_clientes|cliente_id/.test(String(err?.message)) && /does not exist|42P01|42703|PGRST20[045]|schema cache/.test(String(err?.message));

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);
const lista = (codigos) => encodeURIComponent(codigos.map((c) => `"${String(c).replace(/"/g, "")}"`).join(","));

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await leer(sesion, `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`)) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

const leerClientes = (sesion) => leer(sesion, `fin_clientes?empresa_id=eq.${sesion.empresa_id}&select=${COLS_CLIENTE}&order=nombre.asc,id.asc`);
const leerCuentas = (sesion) => leer(sesion, `fin_cuentas?empresa_id=eq.${sesion.empresa_id}&select=codigo,nombre,activa&order=codigo.asc`);
const leerTesoreria = (sesion) => leer(sesion, `fin_tesoreria?empresa_id=eq.${sesion.empresa_id}&select=cuenta,nombre,tipo,moneda,activa&order=nombre.asc`);
// Con el cliente unido a la OT (184); sin la migración, solo el nombre
const leerProyectos = (sesion) => {
  const base = `proyectos?empresa_id=eq.${sesion.empresa_id}&order=id.desc&select=id,ot,cliente,obra,descripcion,estado`;
  return leer(sesion, `${base},cliente_id`, 10000).catch(() => leer(sesion, base, 10000));
};

export async function GET(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const e = sesion.empresa_id;
  try {
    const [cuentas, clientes, tesoreria, proyectos] = await Promise.all([leerCuentas(sesion), leerClientes(sesion), leerTesoreria(sesion), leerProyectos(sesion)]);
    const deu = [...cuentasDeudores(cuentas)];
    const operaciones = deu.length
      ? await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista(deu)}),cuenta_haber.in.(${lista(deu)}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 60000)
      : [];
    const [ventasOt, ctx] = await Promise.all([configVentas(e), leerContextoDetalle(sesion, { tesoreria, cuentas })]);
    const faltanCuentas = cuentasVentas(cuentas).error || null;
    // La forma de pago con detalle de cada cobro (10/12): dólares con cantidad y cambio, cheques
    const detalles_pago = detallesPorOperacion(operaciones, ctx);
    const [noEs, cuitsFacturas] = await Promise.all([
      leerFilaNoEs(sesion).then((f) => leerNoEs(f?.valor)).catch(() => []),
      // Cambio 8: el CUIT de las facturas de venta del S.O.S, para completar el del cliente
      sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_SOS_VENTAS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })
        .then((r) => facturasConCuit(r?.[0]?.valor)).catch(() => []),
    ]);
    return NextResponse.json({ cuentas, clientes, tesoreria, proyectos, operaciones, detalles_pago, cuentas_deudores: deu, ventas_ot: { ...ventasOt, error: faltanCuentas }, no_es: noEs, cuits_facturas: cuitsFacturas });
  } catch (err) {
    if (falta177(err)) return NextResponse.json({ error: FALTA_177, falta_migracion: true }, { status: 409 });
    return errorFinanzas(err, "clientes GET");
  }
}

async function guardarCliente(sesion, d) {
  const e = sesion.empresa_id;
  const { cliente, errores } = validarCliente(d.cliente || {});
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  const clientes = await leerClientes(sesion);
  const id = d.accion === "editar" ? Number(d.id) : null;
  if (d.accion === "editar" && !clientes.some((c) => Number(c.id) === id)) return NextResponse.json({ error: "No encontré ese cliente" }, { status: 404 });
  const otro = emparejarCliente(cliente.nombre, clientes.filter((c) => Number(c.id) !== id));
  if (otro && d.accion === "crear") return NextResponse.json({ error: `Ya está ${otro.nombre}: si es el mismo, unilos` }, { status: 409 });
  const ahora = new Date().toISOString();
  if (d.accion === "crear") {
    const [fila] = (await sbPost("fin_clientes", { ...cliente, empresa_id: e, created_at: ahora, updated_at: ahora }, { sesion })) || [];
    return NextResponse.json({ ok: true, cliente: fila });
  }
  const cambios = { ...cliente, updated_at: ahora };
  if (typeof d.activo === "boolean") cambios.activo = d.activo;
  const [fila] = (await sbPatch(`fin_clientes?id=eq.${id}&empresa_id=eq.${e}`, cambios, { sesion })) || [];
  // La agenda (fin_personas) sigue al cliente corregido; sin la 180 no hace nada (183)
  const agenda = datosAgendaDeCliente(cliente);
  if (Object.keys(agenda).length) await sbPatch(`fin_personas?empresa_id=eq.${e}&cliente_id=eq.${id}`, { ...agenda, updated_at: ahora }, { sesion, silent: true });
  return NextResponse.json({ ok: true, cliente: fila });
}

async function traerDeOt(sesion) {
  const e = sesion.empresa_id;
  const [clientes, proyectos] = await Promise.all([leerClientes(sesion), leerProyectos(sesion)]);
  const nuevos = clientesNuevosDeOt(proyectos, clientes);
  const ahora = new Date().toISOString();
  for (let i = 0; i < nuevos.length; i += 500) {
    await sbPost("fin_clientes", nuevos.slice(i, i + 500).map((nombre) => ({ empresa_id: e, nombre, created_at: ahora, updated_at: ahora })), { sesion });
  }
  return NextResponse.json({ ok: true, agregados: nuevos.length });
}

/** 27/12 (cambio 7): los pares que el Dueño dijo que no son el mismo cliente. */
const leerFilaNoEs = async (sesion) => (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_NO_ES}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0] || null;

async function noEsElMismo(sesion, d) {
  const e = sesion.empresa_id;
  const valida = (k) => typeof k === "string" && /^(c\d{1,12}|e[A-Z0-9Ñ]{1,120})$/.test(k);
  if (!valida(d.a) || !valida(d.b) || d.a === d.b) return NextResponse.json({ error: "Faltan los dos nombres" }, { status: 400 });
  const fila = await leerFilaNoEs(sesion);
  const pares = [...leerNoEs(fila?.valor).filter((x) => x !== claveNoEs(d.a, d.b)), claveNoEs(d.a, d.b)].slice(-MAX_NO_ES);
  const valor = { pares, actualizado_at: new Date().toISOString() };
  if (fila) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_NO_ES}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_NO_ES, valor }, { sesion });
  return NextResponse.json({ ok: true });
}

async function unir(sesion, d) {
  const e = sesion.empresa_id;
  const clientes = await leerClientes(sesion);
  const a = clientes.find((c) => Number(c.id) === Number(d.a));
  const b = clientes.find((c) => Number(c.id) === Number(d.b));
  if (!a || !b || a.id === b.id || a.activo === false || b.activo === false) return NextResponse.json({ error: "Elegí dos clientes distintos" }, { status: 400 });
  await unirClientesEnBase(sesion, a, b);
  broadcastRefresh(e, "fin_operaciones");
  broadcastRefresh(e, "finanzas");
  return NextResponse.json({ ok: true });
}

async function cobrar(sesion, d) {
  const e = sesion.empresa_id;
  const [clientes, cuentas, tesoreria, proyectos] = await Promise.all([leerClientes(sesion), leerCuentas(sesion), leerTesoreria(sesion), leerProyectos(sesion)]);
  const cliente = clientes.find((c) => Number(c.id) === Number(d.cliente_id));
  const grupo = `cb${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const { ops, cheques, total, errores } = armarCobro(d, { cliente, cuentas, tesoreria, proyectos, clientes, grupo });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  // H2b (07/12): con número de operación, un cobro que llega dos veces (doble
  // toque, señal cortada) no se graba otra vez, ni sus cheques
  const opId = d.op_id ? String(d.op_id).slice(0, 80) : null;
  const opIdCheque = (i) => (opId ? `${opId}-ch${i + 1}` : null);
  if (opId) {
    const ya = await yaRegistradas(sesion, [...opIdsDe(opId, ops.length), ...cheques.map((_, i) => opIdCheque(i))]);
    if (ya.length) return NextResponse.json({ ok: true, ya: true, grupo: String(ya[0].origen_id || "").split(":")[0], total });
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  // H2b (07/12): las formas de pago van por el motor único (forma, doble envío y guardado)
  if (ops.length) {
    const r = await registrarOperaciones(sesion, ops, { quien, opId, avisar: false });
    if (r.respuesta) return r.respuesta;
  }
  for (const [i, { cheque, op }] of cheques.entries()) {
    const [ch] = (await sbPost("fin_cheques", { ...cheque, empresa_id: e, origen: "manual", cargado_por_nombre: quien, created_at: ahora, updated_at: ahora }, { sesion })) || [];
    if (!ch?.id) continue;
    const { op: alta, error } = operacionAlta(ch, cuentas, d.fecha);
    if (error) {
      await sbPatch(`fin_cheques?id=eq.${ch.id}&empresa_id=eq.${e}`, { estado: "anulado", notas: "Anulado: faltaban cuentas en el plan", updated_at: ahora }, { sesion });
      return NextResponse.json({ error }, { status: 400 });
    }
    // Las cuentas del cheque, con los datos del cobro (cliente, OT, grupo)
    const r = await registrarOperaciones(sesion, [{ ...alta, ...op, cuenta_debe: alta.cuenta_debe, cuenta_haber: alta.cuenta_haber, neto: alta.neto, total: alta.total, moneda: "ARS", tipo_cambio: null, total_ars: alta.total_ars, referencia: alta.referencia }], {
      quien, opId: opIdCheque(i), avisar: false, suelta: true,
    });
    if (r.respuesta) {
      await sbPatch(`fin_cheques?id=eq.${ch.id}&empresa_id=eq.${e}`, { estado: "anulado", notas: "Anulado: no se pudo registrar en el libro", updated_at: ahora }, { sesion });
      return r.respuesta;
    }
    const [o] = r.filas;
    await sbPatch(`fin_cheques?id=eq.${ch.id}&empresa_id=eq.${e}`, { op_alta_id: o?.id || null, updated_at: ahora }, { sesion });
  }
  broadcastRefresh(e, "fin_operaciones");
  if (cheques.length) broadcastRefresh(e, "fin_cheques");
  return NextResponse.json({ ok: true, grupo, total });
}

/** Anula las operaciones y los cheques de un cobro. Devuelve lo anulado (para deshacerlo) o el error. */
async function anularGrupoCobro(sesion, grupo) {
  const e = sesion.empresa_id;
  if (!/^cb[0-9a-f]{12}$/.test(grupo)) return { response: NextResponse.json({ error: "Falta el cobro" }, { status: 400 }) };
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_COBRO}&anulada_at=is.null&origen_id=like.${grupo}:*&select=id`);
  if (!ops.length) return { response: NextResponse.json({ error: "No encontré ese cobro o ya estaba anulado" }, { status: 404 }) };
  const ids = ops.map((o) => o.id).join(",");
  const cheques = await leer(sesion, `fin_cheques?empresa_id=eq.${e}&op_alta_id=in.(${ids})&select=id,estado,numero`);
  const usado = cheques.find((c) => c.estado !== "en_cartera" && c.estado !== "anulado");
  if (usado) return { response: NextResponse.json({ error: `El cheque${usado.numero ? ` N° ${usado.numero}` : ""} de este cobro ya se depositó o se entregó: primero deshacé eso en Cheques` }, { status: 409 }) };
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=in.(${ids})&anulada_at=is.null`, { anulada_at: ahora, anulada_por_nombre: quien, updated_at: ahora }, { sesion });
  const enCartera = cheques.filter((c) => c.estado === "en_cartera").map((c) => c.id);
  if (enCartera.length) {
    await sbPatch(`fin_cheques?empresa_id=eq.${e}&id=in.(${enCartera.join(",")})&estado=eq.en_cartera`, { estado: "anulado", estado_fecha: ahora.slice(0, 10), updated_at: ahora }, { sesion });
    broadcastRefresh(e, "fin_cheques");
  }
  broadcastRefresh(e, "fin_operaciones");
  return { ids, cheques: enCartera };
}

async function anularCobro(sesion, d) {
  const r = await anularGrupoCobro(sesion, String(d.grupo || ""));
  return r.response || NextResponse.json({ ok: true });
}

/** ✏ Corregir un cobro (06/12): lo que se cargó, para abrir el formulario con todo puesto. */
async function verCobro(sesion, d) {
  const e = sesion.empresa_id;
  const grupo = String(d.grupo || "");
  if (!/^cb[0-9a-f]{12}$/.test(grupo)) return NextResponse.json({ error: "Falta el cobro" }, { status: 400 });
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_COBRO}&anulada_at=is.null&origen_id=like.${grupo}:*&select=${COLUMNAS}&order=id.asc`);
  if (!ops.length) return NextResponse.json({ error: "No encontré ese cobro o ya estaba anulado" }, { status: 404 });
  const [cheques, tesoreria] = await Promise.all([
    leer(sesion, `fin_cheques?empresa_id=eq.${e}&op_alta_id=in.(${ops.map((o) => o.id).join(",")})&select=id,op_alta_id,estado,tipo,banco,numero,fecha_pago,importe`),
    leerTesoreria(sesion),
  ]);
  const usado = cheques.find((c) => c.estado !== "en_cartera" && c.estado !== "anulado");
  return NextResponse.json({ ok: true, grupo, cobro: cobroParaCorregir(ops, { cheques, tesoreria }), cheque_usado: usado ? usado.numero || true : null });
}

/**
 * ✏ Corregir un cobro (06/12): anula el de antes y carga el corregido en un
 * solo paso. Primero se revisa el nuevo (si tiene un error, no se toca nada);
 * si no se pudo cargar, el de antes vuelve a quedar como estaba.
 */
async function corregirCobro(sesion, d) {
  const e = sesion.empresa_id;
  const grupo = String(d.grupo || "");
  const [clientes, cuentas, tesoreria, proyectos] = await Promise.all([leerClientes(sesion), leerCuentas(sesion), leerTesoreria(sesion), leerProyectos(sesion)]);
  const cliente = clientes.find((c) => Number(c.id) === Number(d.cliente_id));
  const prueba = armarCobro(d, { cliente, cuentas, tesoreria, proyectos, clientes, grupo: "cb000000000000" });
  if (prueba.errores.length) return NextResponse.json({ error: prueba.errores[0], errores: prueba.errores }, { status: 400 });
  const anulado = await anularGrupoCobro(sesion, grupo);
  if (anulado.response) return anulado.response;
  try {
    const res = await cobrar(sesion, d);
    if (res.status >= 400) throw Object.assign(new Error("no se cargó"), { res });
    const cuerpo = await res.json();
    return NextResponse.json({ ...cuerpo, corregido: grupo });
  } catch (err) {
    // El de antes vuelve a quedar vivo
    const ahora = new Date().toISOString();
    await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=in.(${anulado.ids})`, { anulada_at: null, anulada_por_nombre: null, updated_at: ahora }, { sesion, silent: true }).catch(() => null);
    if (anulado.cheques.length) await sbPatch(`fin_cheques?empresa_id=eq.${e}&id=in.(${anulado.cheques.join(",")})`, { estado: "en_cartera", updated_at: ahora }, { sesion, silent: true }).catch(() => null);
    broadcastRefresh(e, "fin_operaciones");
    if (err?.res) return err.res;
    throw err;
  }
}

async function saldosIniciales(sesion, d) {
  const e = sesion.empresa_id;
  if (!FECHA.test(String(d.fecha || ""))) return NextResponse.json({ error: "Falta la fecha de corte" }, { status: 400 });
  const filas = Array.isArray(d.filas) ? d.filas : [];
  if (!filas.length) return NextResponse.json({ error: "No hay saldos para cargar" }, { status: 400 });
  if (filas.length > MAX_SALDOS) return NextResponse.json({ error: `Hasta ${MAX_SALDOS} clientes por vez` }, { status: 400 });
  const [cuentas, clientesAntes] = await Promise.all([leerCuentas(sesion), leerClientes(sesion)]);
  const cuentaDeudores = [...cuentasDeudores(cuentas)][0];
  const cuentaAjuste = cuentas.find((c) => CUENTA_AJUSTE_CAPITAL.test(String(c.nombre || "").trim()))?.codigo;
  if (!cuentaDeudores || !cuentaAjuste) return NextResponse.json({ error: "Faltan las cuentas \"Deudores por Ventas\" o \"Ajuste De Capital\" en el plan de cuentas: copiá el libro en Configuración." }, { status: 400 });
  const clientes = [...clientesAntes];
  const ahora = new Date().toISOString();
  // Cada fila va a un cliente de la lista; los que no están se crean
  const porCliente = new Map();
  for (const [i, f] of filas.entries()) {
    const saldo = Number(f?.saldo);
    if (!Number.isFinite(saldo) || Math.abs(saldo) < 0.01) continue;
    if (Math.abs(saldo) >= 1e13) return NextResponse.json({ error: `Fila ${i + 1}: el saldo es demasiado grande` }, { status: 400 });
    let cliente = f?.cliente_id ? clientes.find((c) => Number(c.id) === Number(f.cliente_id) && c.activo !== false) : emparejarCliente(f?.nombre, clientes);
    if (f?.cliente_id && !cliente) return NextResponse.json({ error: `Fila ${i + 1}: ese cliente no está en la lista` }, { status: 400 });
    if (!cliente) {
      const nombre = String(f?.nombre || "").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!nombre) return NextResponse.json({ error: `Fila ${i + 1}: falta el cliente` }, { status: 400 });
      [cliente] = (await sbPost("fin_clientes", { empresa_id: e, nombre, created_at: ahora, updated_at: ahora }, { sesion })) || [];
      if (!cliente) continue;
      clientes.push(cliente);
    }
    porCliente.set(cliente.id, { cliente, saldo: (porCliente.get(cliente.id)?.saldo || 0) + saldo });
  }
  const finales = [...porCliente.values()].filter((x) => Math.abs(x.saldo) >= 0.01)
    .map((x) => operacionSaldoInicialCliente({ fecha: d.fecha, cliente: x.cliente, saldo: x.saldo }, { cuentaDeudores, cuentaAjuste }));
  // 07/12 (H2f): se revisa la forma antes de anular los saldos anteriores
  const mal = finales.map(problemaDeForma).find(Boolean);
  if (mal) return NextResponse.json({ error: mal }, { status: 400 });
  const claves = [...porCliente.keys()].map((id) => `"c${id}"`);
  for (let i = 0; i < claves.length; i += 100) {
    await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_SALDO_INICIAL}&anulada_at=is.null&cliente_id=not.is.null&origen_id=in.(${encodeURIComponent(claves.slice(i, i + 100).join(","))})`, {
      anulada_at: ahora, anulada_por_nombre: "Gypi (saldo inicial reemplazado)", updated_at: ahora,
    }, { sesion });
  }
  await registrarOperaciones(sesion, finales.map((f) => ({ ...f, created_at: ahora })), { quien: "Gypi (copiado del libro)", avisar: false });
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cargados: finales.length, clientes_nuevos: clientes.length - clientesAntes.length });
}

// Ventas de las OT (F4b): prender/apagar y desde qué fecha de carga
async function configurarVentas(sesion, d) {
  const e = sesion.empresa_id;
  const activo = Boolean(d.activo);
  const desde = String(d.desde || "");
  if (activo && !FECHA.test(desde)) return NextResponse.json({ error: "Elegí desde qué fecha se anotan las ventas" }, { status: 400 });
  if (activo) {
    const { error } = cuentasVentas(await leerCuentas(sesion));
    if (error) return NextResponse.json({ error }, { status: 400 });
  }
  const valor = { activo, desde: FECHA.test(desde) ? desde : null };
  // config_sistema va con la clave de servicio, como Mi caja (F3b)
  const ya = await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_VENTAS_OT}&select=clave&limit=1`, { sesion, silent: true, fallback: [] });
  if (ya?.length) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_VENTAS_OT}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_VENTAS_OT, valor }, { sesion });
  const r = activo ? await sincronizarVentasOt(e) : { accion: "apagada" };
  if (r.creadas || r.corregidas || r.anuladas) broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, ventas_ot: valor, resultado: r });
}

async function revisarVentas(sesion) {
  const e = sesion.empresa_id;
  const r = await sincronizarVentasOt(e);
  if (r.accion === "apagada") return NextResponse.json({ error: "Primero prendé las ventas de las OT" }, { status: 400 });
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  if (r.creadas || r.corregidas || r.anuladas) broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, resultado: r });
}

export async function POST(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  // P1 (20/12): Administración contable carga; lo demás lo hace el Dueño
  if (!accionContable("clientes", d?.accion, sesion)) return soloElDueno(sesion);
  if (!d || typeof d !== "object") return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  try {
    if (d.accion === "crear" || d.accion === "editar") return await guardarCliente(sesion, d);
    if (d.accion === "traer_de_ot") return await traerDeOt(sesion);
    if (d.accion === "unir") return await unir(sesion, d);
    if (d.accion === "no_es") return await noEsElMismo(sesion, d);
    if (d.accion === "cobrar") return await cobrar(sesion, d);
    if (d.accion === "anular_cobro") return await anularCobro(sesion, d);
    if (d.accion === "ver_cobro") return await verCobro(sesion, d);
    if (d.accion === "corregir_cobro") return await corregirCobro(sesion, d);
    if (d.accion === "saldos_iniciales") return await saldosIniciales(sesion, d);
    if (d.accion === "config_ventas") return await configurarVentas(sesion, d);
    if (d.accion === "revisar_ventas") return await revisarVentas(sesion);
    if (d.accion === "ajuste_saldo") return await ajustarSaldo(sesion, d, "cliente");
    if (d.accion === "ajuste_saldo_varios") return await ajustarSaldosVarios(sesion, d, "cliente");
    if (d.accion === "descuento") return await cargarDescuento(sesion, d);
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    if (falta177(err)) return NextResponse.json({ error: FALTA_177, falta_migracion: true }, { status: 409 });
    return errorFinanzas(err, `clientes ${d.accion}`);
  }
}

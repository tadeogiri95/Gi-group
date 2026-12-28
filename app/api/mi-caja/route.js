// /api/mi-caja — Finanzas, parte F3b: Mi caja (migración 176; reglas en
// app/lib/finanzasMiCaja.js). Para cualquier empleado que sea responsable de
// una caja (fin_tesoreria.responsable_id), sin entrar a Finanzas.
//
//   GET → sus cajas activas, con el saldo, los últimos movimientos y los
//       conceptos (los tipos de gasto e ingreso que el dueño no escondió). Sin cajas a cargo (o sin el módulo, o
//       sin la 171) devuelve { cajas: [] } y la pantalla no muestra nada.
//   POST { accion: "cargar", cuenta, clase: "gasto"|"ingreso", concepto,
//       importe, fecha, descripcion?, comprobante_url?, tipo_cambio? }
//       → la operación entra a su caja como "para revisar" y se avisa a los
//       dueños. Si la carga el dueño, entra confirmada.
//       Un gasto con proveedor (19/11, punto 14; finanzasPagoJunto.js) se anota
//       en su cuenta corriente: el gasto contra Proveedores y el pago desde la
//       caja (unidos por origen_id mc… y mc…-p). Con pagado: false queda solo
//       la deuda, para pagarla después.
//   POST { accion: "anular", id } → anula una propia que el dueño todavía no
//       revisó (para corregir un error). No se borra. El gasto y su pago se
//       anulan juntos.
//   Pases entre personas (10/11; reglas en app/lib/finanzasPases.js):
//   POST { accion: "pasar", cuenta, hacia, importe, fecha, descripcion?, tipo_cambio? }
//       → queda pendiente y se avisa al responsable de la otra caja.
//   POST { accion: "recibir", id } → el que recibe confirma: se anota la
//       transferencia entre las dos cajas, confirmada.
//   POST { accion: "rechazar", id } → no la recibió: no se anota nada y se
//       avisa al que la pasó y a los dueños.
//   POST { accion: "cancelar", id } → el que la pasó la saca mientras está pendiente.
//   Mi caja fácil (parte 10 del plan del 11/11):
//   POST { accion: "leer_ticket", cuenta, comprobante_url } → la IA lee la
//       foto del ticket (ya subida) y devuelve importe, fecha, comercio (unido
//       a un proveedor de la lista por CUIT o nombre), CUIT, letra, punto de
//       venta, número, IVA, detalle y concepto para llenar el formulario, y
//       avisa si ese comprobante ya está cargado. No guarda nada.
//   En "cargar" (11/11): el mismo comprobante del mismo proveedor, cargado
//       por cualquier camino (Mi caja, gasto, S.O.S, factura de OC), no entra
//       dos veces (409). Sin número, si en la caja hay otro del mismo importe
//       con pocos días de diferencia, pregunta (409 parecido) y se guarda con
//       igual_confirmado: true.
//
// El titular de la cuenta (11/11, pedido de Tadeo) carga en cualquier caja o
// banco activo, no solo en los suyos: en Mi caja elige la caja de la lista y
// lo que carga entra confirmado. Los pases entre personas siguen siendo solo
// de las cajas que tiene a cargo (no ve ni confirma los pases de otros), salvo
// lo que otro anota que recibió de una caja sin responsable o que pasó a ella,
// como la Caja Fuerte (K1 y K2, 22/12): eso lo confirma solo el titular.
//
// La RLS de fin_operaciones es solo del rol gerencial: esta ruta va con la
// clave de servicio y siempre filtra por la empresa y las cajas del que pide.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../lib/sbHelpers";
import { getModulosEmpresa, rechazarSiSinPlan } from "../../lib/planEnforcement";
import { broadcastRefresh } from "../../lib/broadcast";
import { enviarPushLegajos } from "../../lib/pushGerencia";
import { logger } from "../../lib/logger";
import { safeErrorMessage } from "../../lib/validate";
import { hoyAr, plata } from "../../lib/finanzasOperaciones";
import { conceptoDeOperacion } from "../../lib/finanzasConceptosCaja";
import { cuentaAnticipos, leerFijos, resumenAnticipos } from "../../lib/finanzasAnticipos";
import { CLAVE_SUELDOS } from "../../lib/finanzasSueldos";
import { CLAVE_MI_CAJA, ORIGEN_MI_CAJA, PROMPT_TICKET, comprobanteValido, conceptosMiCaja, conceptosMiCajaTodos, nombreNormal, esquemaTicket, propuestaTicket, referenciaTicket, resumenMiCaja, validarMovimientoMiCaja } from "../../lib/finanzasMiCaja";
import { avisoRepetido, fechaDma } from "../../lib/finanzasComprobantes";
import { clienteDeOt, indiceClientes } from "../../lib/finanzasClientes";
import { buscarComprobanteRepetido, buscarMovimientoParecido } from "../../lib/finanzasComprobantesServidor";
import { ErrorIa, leerDocumentoIa } from "../../lib/facturaIa";
import { MAX_ARCHIVO_B64 } from "../../lib/facturasSueltas";
import { checkRateLimit } from "../../lib/rateLimitMemory";
import { limiteExcedido } from "../../lib/rateLimit";
import { miCajaConProveedor } from "../../lib/finanzasPagoJunto";
import { randomUUID } from "node:crypto";

/** El gasto con proveedor y su pago de Mi caja (punto 14): mc<12> y mc<12>-p. */
const GRUPO_MI_CAJA = /^mc[0-9a-f]{12}(-p)?$/;
import { logAudit } from "../../lib/audit";
import { ipCliente } from "../../lib/ip";
import { accesoSesion, leerAccesos, requireModuloSesion } from "../../lib/accesosServidor";
import { CLAVE_PASES, ORIGEN_PASE, cajasQueConfirma, destinosPase, guardarPases, leerPases, operacionDePase, origenesPase, paseIgualPendiente, pasesDe, validarPase, validarRecibido } from "../../lib/finanzasPases";
import { registrarOperaciones, yaRegistradas } from "../../lib/finanzasMotor";
import { perfilDeja, rechazarSiPerfil } from "../../lib/perfilServidor";

const COLUMNAS = "id,fecha,tipo,total,moneda,total_ars,cuenta_debe,cuenta_haber,descripcion,origen,estado,anulada_at";
const sinTabla = (err) => /does not exist|42P01|42703|PGRST20[045]|schema cache/.test(String(err?.message));

/** Las cajas y bancos donde carga el titular: todos los activos (no plazos fijos ni FCI). */
const TIPOS_TITULAR = ["caja", "banco"];

/**
 * Las cajas activas donde puede cargar el que pide: las que tiene a cargo
 * (propia: true) y, si es el titular, además todas las cajas y bancos de la
 * empresa (las suyas primero). Sin el módulo, ninguna.
 */
async function misCajas(sesion) {
  if (!sesion.empleado_id) return [];
  const { modulos } = await getModulosEmpresa(sesion.empresa_id);
  if (!modulos.includes("finanzas")) return [];
  const columnas = "select=cuenta,nombre,tipo,moneda,activa,responsable_id&order=nombre.asc";
  const [{ data }, titular] = await Promise.all([
    sbGetAll(`fin_tesoreria?empresa_id=eq.${sesion.empresa_id}&responsable_id=eq.${sesion.empleado_id}&activa=eq.true&${columnas}`, { maxFilas: 50 }),
    accesoSesion(sesion).then((a) => a.titular).catch(() => false),
  ]);
  const propias = (data || []).map((c) => ({ ...c, propia: true }));
  if (!titular) return propias;
  const { data: todas } = await sbGetAll(`fin_tesoreria?empresa_id=eq.${sesion.empresa_id}&activa=eq.true&tipo=in.(${TIPOS_TITULAR.join(",")})&${columnas}`, { maxFilas: 200 });
  const ya = new Set(propias.map((c) => c.cuenta));
  return [...propias, ...(todas || []).filter((c) => !ya.has(c.cuenta)).map((c) => ({ ...c, propia: false }))];
}

/** Solo las que tiene a cargo: para los pases entre personas. */
const soloPropias = (cajas) => cajas.filter((c) => c.propia !== false);

/** Los proveedores de la empresa, para unir el comercio del ticket con uno de la lista. */
async function proveedoresDe(empresaId) {
  const { data } = await sbGetAll(`proveedores?empresa_id=eq.${empresaId}&select=id,nombre,cuit,activo&order=id.asc`, { maxFilas: 10000 }).catch(() => ({ data: [] }));
  return (data || []).filter((p) => p.activo !== false);
}

async function conceptos(empresaId) {
  const [cfg, tipos, cuentas] = await Promise.all([
    sbGet(`config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_MI_CAJA}&select=valor&limit=1`, { silent: true, fallback: [] }),
    sbGetAll(`fin_tipos_operacion?empresa_id=eq.${empresaId}&select=codigo,nombre,grupo,descripcion,cuenta_debe,cuenta_haber,activo&order=codigo.asc`, { maxFilas: 2000 }).then((r) => r.data),
    sbGetAll(`fin_cuentas?empresa_id=eq.${empresaId}&select=codigo,nombre&order=codigo.asc`, { maxFilas: 2000 }).then((r) => r.data || []).catch(() => []),
  ]);
  return { lista: conceptosMiCaja(cfg?.[0]?.valor, tipos, cuentas), tipos, cuentas, todos: conceptosMiCajaTodos(tipos, cuentas) };
}

/**
 * Para el cobro a un cliente (13/11): los clientes de la lista y las OT, así
 * la plata que entra queda en la cuenta del cliente en ese momento. Sin la 177
 * (o la 184) todavía, listas vacías o sin el cliente de la OT.
 */
async function clientesYOt(empresaId) {
  const [clientes, proyectos] = await Promise.all([
    sbGetAll(`fin_clientes?empresa_id=eq.${empresaId}&select=id,nombre,alias,activo,unido_a&order=nombre.asc,id.asc`, { maxFilas: 5000 }).then((r) => r.data || []).catch(() => []),
    sbGetAll(`proyectos?empresa_id=eq.${empresaId}&order=id.desc&select=id,ot,cliente,obra,descripcion,estado,cliente_id`, { maxFilas: 3000 })
      .catch(() => sbGetAll(`proyectos?empresa_id=eq.${empresaId}&order=id.desc&select=id,ot,cliente,obra,descripcion,estado`, { maxFilas: 3000 }))
      .then((r) => r.data || []).catch(() => []),
  ]);
  return { clientes, proyectos };
}

/** Lo que viaja a la pantalla: clientes vivos y OT con el cliente que les toca. */
function listasParaPantalla({ clientes, proyectos }) {
  const vivos = clientes.filter((c) => c.activo !== false && !c.unido_a);
  const indice = indiceClientes(clientes);
  return {
    clientes: vivos.map((c) => ({ id: c.id, nombre: c.nombre })),
    proyectos: proyectos.map((p) => ({ id: p.id, ot: p.ot, cliente: p.cliente || "", obra: p.obra || "", descripcion: p.descripcion || "", cliente_id: clienteDeOt(p, clientes, indice) })),
  };
}

/** Todas las cajas activas, el nombre de cada responsable y el titular (confirma lo de las que no tienen). */
async function cajasParaPases(empresaId) {
  const titularId = await leerAccesos(empresaId).then((a) => a.titularId || null).catch(() => null);
  const { data: tesoreria } = await sbGetAll(`fin_tesoreria?empresa_id=eq.${empresaId}&activa=eq.true&select=cuenta,nombre,tipo,moneda,activa,responsable_id&order=nombre.asc`, { maxFilas: 200 });
  const ids = [...new Set([...(tesoreria || []).map((t) => t.responsable_id), titularId].filter(Boolean))];
  const personal = ids.length
    ? (await sbGetAll(`empleados?empresa_id=eq.${empresaId}&id=in.(${ids.join(",")})&select=id,nombre,legajo`, { maxFilas: 200 })).data || []
    : [];
  return { tesoreria: tesoreria || [], personal, titularId };
}

async function leerListaPases(empresaId) {
  const [fila] = (await sbGet(`config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_PASES}&select=valor&limit=1`, { silent: true, fallback: [] })) || [];
  return { pases: leerPases(fila?.valor), existe: !!fila };
}

async function escribirListaPases(empresaId, pases, existe) {
  const valor = guardarPases(pases);
  if (existe) await sbPatch(`config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_PASES}`, { valor });
  else await sbPost("config_sistema", { empresa_id: empresaId, clave: CLAVE_PASES, valor });
}

const enLista = (cajas) => encodeURIComponent(cajas.map((c) => `"${String(c.cuenta).replace(/"/g, "")}"`).join(","));

export async function GET(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  try {
    // Cambio 14: con el perfil prendido, sin el permiso no ve su caja
    if (!(await perfilDeja(sesion, "mi_caja"))) return NextResponse.json({ cajas: [], sin_permiso_perfil: true });
    const cajas = await misCajas(sesion);
    if (!cajas.length) return NextResponse.json({ cajas: [] });
    const e = sesion.empresa_id;
    const [{ lista, tipos, cuentas, todos }, ops] = await Promise.all([
      conceptos(e),
      sbGetAll(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${enLista(cajas)}),cuenta_haber.in.(${enLista(cajas)}))&select=${COLUMNAS},comprobante_url&order=fecha.asc,id.asc`, { maxFilas: 20000 })
        .catch((err) => {
          // Sin la 176 todavía: sin la foto, pero el saldo se ve igual
          if (/comprobante_url/.test(String(err?.message))) return sbGetAll(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${enLista(cajas)}),cuenta_haber.in.(${enLista(cajas)}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, { maxFilas: 20000 });
          throw err;
        })
        .then((r) => r.data),
    ]);
    const nombres = new Map(tipos.map((t) => [t.codigo, nombreNormal(t.nombre || t.codigo)]));
    // 14/11: cada movimiento con el nombre de su concepto de caja ("Combustible")
    const nombreDe = todos.fijos ? (op, caja) => conceptoDeOperacion(op, caja.cuenta, todos)?.nombre || null : null;
    // Pases entre personas: nunca frenan Mi caja si algo falla
    const [{ tesoreria, personal, titularId }, { pases }] = await Promise.all([
      cajasParaPases(e).catch(() => ({ tesoreria: [], personal: [], titularId: null })),
      leerListaPases(e).catch(() => ({ pases: [] })),
    ]);
    const deCadaUno = pasesDe(pases, soloPropias(cajas).map((c) => c.cuenta), cajasQueConfirma(cajas));
    // 14/11: el dueño con sueldo fijo ve sus anticipos del mes y lo que queda por liquidar
    const anticipos = await anticiposDelDueno(sesion, { ops, cuentas, cajas: soloPropias(cajas) }).catch(() => null);
    return NextResponse.json({
      cajas: cajas.map((c) => ({ ...resumenMiCaja(ops, c, nombres, nombreDe), propia: c.propia !== false, destinos: c.propia !== false ? destinosPase(c, tesoreria, personal, titularId) : [], origenes: c.propia !== false ? origenesPase(c, tesoreria, personal, titularId) : [] })),
      titular: cajas.some((c) => c.propia === false),
      // Con Stock, el ticket de materiales se puede mandar al stock (11/11)
      con_stock: !(await requireModuloSesion(sesion, "stock").catch(() => true)),
      conceptos: lista, hoy: hoyAr(), ...deCadaUno,
      ...(anticipos ? { anticipos_sueldo: anticipos } : {}),
      ...(lista.ingresos.some((c) => c.pide_proveedor) ? { proveedores: (await proveedoresDe(e)).map((p) => ({ id: p.id, nombre: p.nombre })).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es")) } : {}),
      ...(lista.ingresos.some((c) => c.pide_cliente) ? listasParaPantalla(await clientesYOt(e)) : {}),
    });
  } catch (err) {
    if (sinTabla(err)) return NextResponse.json({ cajas: [] });
    logger.error("[mi-caja] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

/** Anticipos por combustible del mes y sueldo a liquidar del que tiene sueldo fijo (finanzasAnticipos). */
async function anticiposDelDueno(sesion, { ops, cuentas, cajas }) {
  const cuentaAnticipo = cuentaAnticipos(cuentas);
  if (!cuentaAnticipo || !cajas.length || !sesion.empleado_id) return null;
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_SUELDOS}&select=valor&limit=1`, { silent: true, fallback: [] });
  const sueldo = leerFijos(cfg?.[0]?.valor?.fijos)[String(sesion.empleado_id)];
  if (!sueldo) return null;
  const { data: descuentos } = await sbGetAll(`fin_operaciones?empresa_id=eq.${sesion.empresa_id}&origen=eq.pago_sueldo&anulada_at=is.null&origen_id=like.*:${encodeURIComponent(sesion.empleado_id)}:a*&select=id,total,total_ars,origen_id,anulada_at`, { maxFilas: 2000 });
  return resumenAnticipos({ ops, descuentos: descuentos || [], cuentaAnticipo, cajas: cajas.map((c) => c.cuenta), sueldo, empleadoId: sesion.empleado_id, hoy: hoyAr() });
}

async function nombreEmpleado(sesion) {
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { silent: true, fallback: [] })) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

async function avisarDuenos(empresaId, { quien, op, caja }) {
  try {
    const { data: duenos } = await sbGetAll(`empleados?empresa_id=eq.${empresaId}&rol=eq.gerencial&activo=eq.true&select=legajo&order=legajo.asc`);
    const gasto = op.cuenta_haber === caja.cuenta;
    await enviarPushLegajos(empresaId, (duenos || []).map((x) => x.legajo), {
      title: `📱 ${quien || "Alguien"} cargó ${gasto ? "un gasto" : "plata recibida"} en su caja`,
      body: `${plata(op.total, op.moneda)} · ${op.descripcion}`.slice(0, 180),
      data: { tipo: "mi_caja" },
    });
  } catch { /* el aviso no frena la carga */ }
}

async function cargar(sesion, d, cajas) {
  const e = sesion.empresa_id;
  const caja = cajas.find((c) => c.cuenta === d.cuenta);
  if (!caja) return NextResponse.json({ error: "Esa caja no está a tu cargo" }, { status: 403 });
  const [{ lista, cuentas }, proveedores] = await Promise.all([conceptos(e), proveedoresDe(e)]);
  const pideCliente = d.clase !== "gasto" && lista.ingresos.some((c) => c.codigo === d.concepto && c.pide_cliente);
  const { clientes, proyectos } = pideCliente || d.proyecto_id ? await clientesYOt(e) : { clientes: [], proyectos: [] };
  const { op, errores } = validarMovimientoMiCaja(d, {
    caja, conceptos: lista, confirmada: sesion.rol === "gerencial" || caja.propia === false,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, empresaId: e, hoy: hoyAr(), proveedores,
    clientes: clientes.filter((c) => c.activo !== false && !c.unido_a), proyectos,
  });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  // H2c (07/12): con número de operación, si ya llegó (señal cortada, doble toque) no se graba otra vez
  const opId = d.op_id ? String(d.op_id).slice(0, 80) : null;
  if (opId) {
    const ya = await yaRegistradas(sesion, [opId, `${opId}-1`, `${opId}-2`], { llave: true });
    if (ya.length) {
      const o = ya.find((x) => x.cuenta_debe === caja.cuenta || x.cuenta_haber === caja.cuenta) || ya[0];
      return NextResponse.json({ ok: true, ya: true, operacion: { id: o.id, estado: o.estado } });
    }
  }
  if (op.referencia) {
    const repetido = await buscarComprobanteRepetido(e, op);
    if (repetido) return NextResponse.json({ error: `${avisoRepetido(repetido, "Este ticket")} Si es otro, revisá el número.`, repetido: true }, { status: 409 });
  } else if (!d.igual_confirmado) {
    const igual = await buscarMovimientoParecido(e, op, caja.cuenta);
    if (igual) {
      return NextResponse.json({
        error: `Ya hay uno igual en esta caja: ${plata(igual.total, op.moneda)} del ${fechaDma(igual.fecha)}${igual.descripcion ? ` (${String(igual.descripcion).slice(0, 80)})` : ""}. ¿Es otro?`,
        parecido: true,
      }, { status: 409 });
    }
  }
  const quien = await nombreEmpleado(sesion);
  // 19/11 (punto 14): con proveedor, el gasto pasa por su cuenta corriente (y el pago, si se pagó ahora)
  const ops = d.clase === "gasto" ? miCajaConProveedor(op, { cuentas, pagado: d.pagado !== false }) : [op];
  const grupo = ops.length > 1 || ops[0] !== op ? `mc${randomUUID().replace(/-/g, "").slice(0, 12)}` : null;
  const filas = ops.map((x, i) => {
    const fila = { ...x, ...(grupo ? { origen_id: i ? `${grupo}-p` : grupo } : {}) };
    if (!fila.comprobante_url) delete fila.comprobante_url; // sin foto anda aunque falte la 176
    return fila;
  });
  // H2c (07/12): por el motor único, con la llave del servidor (el empleado no ve
  // Finanzas). Sin la 177 todavía se guarda igual, con el nombre del cliente.
  const r = await registrarOperaciones(sesion, filas, { quien, opId, llave: true, suelta: true, avisar: false });
  if (r.respuesta) return r.respuesta;
  const guardadas = r.filas;
  // La que se ve en la caja: el pago (o la única)
  const o = guardadas.find((x) => x.cuenta_debe === caja.cuenta || x.cuenta_haber === caja.cuenta) || guardadas[0];
  broadcastRefresh(e, "fin_operaciones");
  if (sesion.rol !== "gerencial") await avisarDuenos(e, { quien, op, caja });
  return NextResponse.json({ ok: true, operacion: o ? { id: o.id, estado: o.estado } : null, ...(grupo && ops.length === 1 ? { solo_deuda: true } : {}) });
}

async function legajosDe(empresaId, ids = []) {
  const limpios = [...new Set(ids.filter(Boolean))];
  if (!limpios.length) return [];
  const { data } = await sbGetAll(`empleados?empresa_id=eq.${empresaId}&id=in.(${limpios.join(",")})&activo=eq.true&select=legajo`, { maxFilas: 50 });
  return (data || []).map((x) => x.legajo);
}

async function avisar(empresaId, legajos, aviso) {
  try { if (legajos.length) await enviarPushLegajos(empresaId, legajos, { ...aviso, data: { tipo: "mi_caja" } }); } catch { /* el aviso no frena */ }
}

const nuevoIdPase = () => `pase-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** El mismo pase ya anotado a mano o por otro lado (las mismas cajas, el mismo importe, 4 días). */
async function yaAnotado(empresaId, op) {
  const dia = (n) => new Date(Date.parse(`${op.fecha}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const [o] = (await sbGet(`fin_operaciones?empresa_id=eq.${empresaId}&anulada_at=is.null&cuenta_debe=eq.${encodeURIComponent(op.cuenta_debe)}&cuenta_haber=eq.${encodeURIComponent(op.cuenta_haber)}&total=eq.${Number(op.total)}&fecha=gte.${dia(-4)}&fecha=lte.${dia(4)}&select=id,fecha,total,descripcion&order=id.desc&limit=1`, { silent: true, fallback: [] })) || [];
  return o || null;
}

const textoYaAnotado = (o, moneda) => `Ya hay uno igual anotado entre esas dos cajas: ${plata(o.total, moneda)} del ${fechaDma(o.fecha)}.`;

/**
 * "Le pasé plata a…" y (K1, 22/12) "Recibí de otra caja". Espera el sí del otro
 * lado, salvo que sea él mismo (sus dos cajas, o el titular y la Caja Fuerte).
 */
async function anotarPase(sesion, d, cajas) {
  const recibio = d.accion === "recibi";
  const e = sesion.empresa_id;
  const caja = cajas.find((c) => c.cuenta === d.cuenta);
  if (!caja) return NextResponse.json({ error: "Esa caja no está a tu cargo" }, { status: 403 });
  const [{ tesoreria, personal, titularId }, lista, quien] = await Promise.all([cajasParaPases(e), leerListaPases(e), nombreEmpleado(sesion)]);
  const ctx = { caja, quien, hoy: hoyAr(), id: nuevoIdPase(), ahora: new Date().toISOString() };
  const { pase, directo, errores } = recibio
    ? validarRecibido(d, { ...ctx, origenes: origenesPase(caja, tesoreria, personal, titularId) })
    : validarPase(d, { ...ctx, destinos: destinosPase(caja, tesoreria, personal, titularId) });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  const { op, errores: malas } = operacionDePase(pase, tesoreria);
  if (!op) return NextResponse.json({ error: malas[0] }, { status: 400 });
  // Con número de operación, si ya llegó (doble toque) no se anota otra vez
  const opId = d.op_id ? String(d.op_id).slice(0, 80) : null;
  if (opId && (lista.pases.some((p) => p.op_pedido === opId) || (await yaRegistradas(sesion, [opId, `${opId}-1`], { llave: true })).length)) {
    return NextResponse.json({ ok: true, ya: true, directo });
  }
  // El otro ya lo anotó de su lado: se confirma ese, no se carga otro
  const pendiente = paseIgualPendiente(lista.pases, pase);
  if (pendiente && Boolean(pendiente.pedido) !== recibio) {
    const otro = pendiente.pedido ? pendiente.para_nombre : pendiente.de_nombre;
    return NextResponse.json({ error: `${otro || "La otra persona"} ya anotó que ${recibio ? "te pasó" : "recibió"} esa plata: confirmala arriba, en Mi caja.` }, { status: 409 });
  }
  if (!d.igual_confirmado) {
    if (pendiente) return NextResponse.json({ error: `Ya anotaste uno igual y espera que ${recibio ? pendiente.de_nombre : pendiente.para_nombre} lo confirme. ¿Es otra plata?`, parecido: true }, { status: 409 });
    const o = await yaAnotado(e, op);
    if (o) return NextResponse.json({ error: `${textoYaAnotado(o, pase.moneda)} ¿Es otra plata?`, parecido: true }, { status: 409 });
  }
  if (directo) {
    const r = await registrarOperaciones(sesion, [op], { quien, opId, llave: true, suelta: true, avisar: false });
    if (r.respuesta) return r.respuesta;
    broadcastRefresh(e, "fin_operaciones");
    return NextResponse.json({ ok: true, directo: true });
  }
  await escribirListaPases(e, [{ ...pase, ...(opId ? { op_pedido: opId } : {}) }, ...lista.pases], lista.existe);
  broadcastRefresh(e, "fin_operaciones");
  const monto = plata(pase.importe, pase.moneda);
  await avisar(e, await legajosDe(e, [recibio ? pase.de_id : pase.para_id]), recibio
    ? { title: `📥 ${pase.para_nombre} anotó que recibió ${monto} de ${pase.desde_nombre}`, body: "Abrí Mi caja y confirmá si se la pasaste." }
    : pase.sin_responsable
      ? { title: `💸 ${quien || "Alguien"} anotó que pasó ${monto} a ${pase.hacia_nombre}`, body: "Abrí Mi caja y confirmá si entró." }
      : { title: `💸 ${quien || "Alguien"} te pasó ${monto}`, body: "Abrí Mi caja y confirmá si la recibiste para que entre en tu caja." });
  return NextResponse.json({ ok: true, pase: { id: pase.id } });
}

/** Esos legajos y los de los Dueños. */
async function conDuenos(empresaId, legajos) {
  const { data: duenos } = await sbGetAll(`empleados?empresa_id=eq.${empresaId}&rol=eq.gerencial&activo=eq.true&select=legajo`, { maxFilas: 50 });
  return [...new Set([...legajos, ...(duenos || []).map((x) => x.legajo)])];
}

/** El aviso de un "Recibí de otra caja" que se resolvió. */
async function avisarPedido(e, { pase, estado, monto }) {
  if (estado === "cancelado") {
    return avisar(e, await legajosDe(e, [pase.de_id]), { title: `${pase.para_nombre} canceló lo que había anotado: ${monto} de ${pase.desde_nombre}`, body: "Ya no tenés que confirmarlo." });
  }
  const suyos = await legajosDe(e, [pase.para_id]);
  if (estado === "recibido") return avisar(e, suyos, { title: `✓ ${pase.de_nombre} confirmó los ${monto} de ${pase.desde_nombre}`, body: "Ya están en tu caja." });
  return avisar(e, await conDuenos(e, suyos), { title: `⚠ ${pase.de_nombre} dice que no pasó ${monto} de ${pase.desde_nombre}`, body: `${pase.para_nombre} había anotado que los recibió el ${fechaDma(pase.fecha)}. No se anotó nada en las cajas.` });
}

/** Recibir, rechazar o cancelar un pase pendiente. */
async function resolverPase(sesion, d, cajas) {
  const e = sesion.empresa_id;
  const lista = await leerListaPases(e);
  const pase = lista.pases.find((p) => p.id === d.id && p.estado === "pendiente");
  const mias = new Set(soloPropias(cajas).map((c) => c.cuenta));
  const cancelar = d.accion === "cancelar";
  // Cancela el que lo anotó; confirma el del otro lado
  const [suya, otra] = pase?.pedido ? [pase.hacia, pase.desde] : [pase?.desde, pase?.hacia];
  const puede = Boolean(pase) && (cancelar ? mias.has(suya) : cajasQueConfirma(cajas).includes(otra));
  if (!puede) {
    return NextResponse.json({ error: "Ese pase ya se resolvió o no es para vos" }, { status: 404 });
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  let operacion = null;
  if (d.accion === "recibir") {
    const { tesoreria } = await cajasParaPases(e);
    const { op, errores } = operacionDePase(pase, tesoreria);
    if (!op) return NextResponse.json({ error: errores[0] || "Una de las cajas ya no está activa: pedile al dueño que lo cargue" }, { status: 409 });
    // Dos toques seguidos no anotan dos veces
    const [ya] = (await sbGet(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_PASE}&origen_id=eq.${encodeURIComponent(op.origen_id)}&anulada_at=is.null&select=id&limit=1`, { silent: true, fallback: [] })) || [];
    // 22/12: si ya lo cargaron a mano en Tesorería, se pregunta antes de anotarlo otra vez
    const anotado = ya || d.igual_confirmado ? null : await yaAnotado(e, op);
    if (anotado && Number(d.misma_op) !== Number(anotado.id)) {
      return NextResponse.json({ error: textoYaAnotado(anotado, pase.moneda), parecido: true, op_id: anotado.id }, { status: 409 });
    }
    const guardada = ya || anotado;
    // H2c (07/12): por el motor único, con la llave del servidor
    const r = guardada ? null : await registrarOperaciones(sesion, [op], { quien, llave: true, suelta: true, avisar: false });
    if (r?.respuesta) return r.respuesta;
    const [o] = guardada ? [guardada] : r.filas;
    operacion = o ? { id: o.id } : null;
  }
  const estado = d.accion === "recibir" ? "recibido" : cancelar ? "cancelado" : "rechazado";
  const nuevo = { ...pase, estado, resuelto_at: ahora, resuelto_por: quien, op_id: operacion?.id ?? null };
  await escribirListaPases(e, lista.pases.map((p) => (p.id === pase.id ? nuevo : p)), lista.existe);
  broadcastRefresh(e, "fin_operaciones");
  const monto = plata(pase.importe, pase.moneda);
  if (pase.pedido) {
    await avisarPedido(e, { pase, estado, monto });
  } else if (estado === "recibido") {
    await avisar(e, await legajosDe(e, [pase.de_id]), { title: `✓ ${pase.para_nombre} confirmó que recibió ${monto}`, body: `Ya salió de tu caja y entró en ${pase.sin_responsable ? pase.hacia_nombre : "la suya"}.` });
  } else if (estado === "rechazado") {
    const legajos = await conDuenos(e, await legajosDe(e, [pase.de_id]));
    await avisar(e, legajos, { title: `⚠ ${pase.para_nombre} dice que no recibió ${monto}`, body: `${pase.de_nombre || pase.desde_nombre} lo había anotado el ${pase.fecha.split("-").reverse().join("/")}. No se anotó nada en las cajas.` });
  } else {
    await avisar(e, await legajosDe(e, [pase.para_id]), { title: `${pase.de_nombre || "Se"} canceló el pase de ${monto}`, body: "Ya no tenés que confirmarlo." });
  }
  return NextResponse.json({ ok: true, estado, operacion });
}

async function anular(sesion, d, cajas) {
  const id = Number(d.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta el movimiento" }, { status: 400 });
  const e = sesion.empresa_id;
  const ahora = new Date().toISOString();
  const filas = await sbPatch(
    `fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&origen=eq.${ORIGEN_MI_CAJA}&estado=eq.para_revisar&anulada_at=is.null&or=(cuenta_debe.in.(${enLista(cajas)}),cuenta_haber.in.(${enLista(cajas)}))`,
    { anulada_at: ahora, anulada_por_nombre: await nombreEmpleado(sesion), updated_at: ahora },
  );
  if (!filas?.length) return NextResponse.json({ error: "Ese movimiento ya lo revisó el dueño o no es de tu caja: pedile que lo corrija" }, { status: 404 });
  // 19/11 (punto 14): el gasto del proveedor y su pago se anulan juntos
  const og = String(filas[0].origen_id || "");
  if (GRUPO_MI_CAJA.test(og)) {
    const base = og.slice(0, 14);
    await sbPatch(
      `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_MI_CAJA}&estado=eq.para_revisar&anulada_at=is.null&origen_id=in.(${base},${base}-p)`,
      { anulada_at: ahora, anulada_por_nombre: filas[0].anulada_por_nombre || null, updated_at: ahora },
    ).catch(() => null);
  }
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true });
}

const TIPO_FOTO = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** La IA lee la foto del ticket y vuelve el formulario lleno; el empleado revisa y guarda. */
async function leerTicket(request, sesion, d, cajas) {
  const e = sesion.empresa_id;
  if (!cajas.some((c) => c.cuenta === d.cuenta)) return NextResponse.json({ error: "Esa caja no está a tu cargo" }, { status: 403 });
  const url = String(d.comprobante_url || "");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const tipo = TIPO_FOTO[(url.match(/\.([a-z]+)$/i)?.[1] || "").toLowerCase()];
  if (!url || !tipo || !comprobanteValido(url, { supabaseUrl, empresaId: e })) return NextResponse.json({ error: "Sacá la foto del ticket de nuevo" }, { status: 400 });
  // S5 (auditoría 12/12): además del límite por servidor, uno en la base (lee con IA)
  if (checkRateLimit(`mi-caja-ticket:${sesion.empleado_id || sesion.legajo}`, 20, 60 * 60 * 1000).limited
    || await limiteExcedido(`mi-caja-ticket:${sesion.empleado_id || sesion.legajo}`, 20, { failOpen: true })) {
    return NextResponse.json({ error: "Leíste muchos tickets seguidos: cargá este a mano." }, { status: 429 });
  }
  const res = await fetch(url).catch(() => null);
  if (!res?.ok) return NextResponse.json({ error: "No se pudo bajar la foto del ticket" }, { status: 400 });
  const archivo = Buffer.from(await res.arrayBuffer()).toString("base64");
  if (archivo.length > MAX_ARCHIVO_B64) return NextResponse.json({ error: "La foto es muy grande para leerla: cargalo a mano" }, { status: 400 });
  const [{ lista, cuentas }, proveedores] = await Promise.all([conceptos(e), proveedoresDe(e)]);
  const opciones = lista.gastos;
  let r;
  try {
    r = await leerDocumentoIa({
      base64: archivo, tipo, maxTokens: 900, esquema: esquemaTicket(opciones),
      sistema: `${PROMPT_TICKET}\n\nConceptos:\n${opciones.map((c) => `- ${c.codigo}${c.nombre !== c.codigo ? ` (${c.nombre})` : ""}${c.leyenda ? `: ${c.leyenda}` : ""}`).join("\n")}`,
    });
  } catch (err) {
    if (err instanceof ErrorIa) return NextResponse.json({ error: `${err.message} Cargalo a mano.` }, { status: 502 });
    throw err;
  }
  logAudit({
    empresa_id: e, actor_id: sesion.empleado_id, actor_legajo: sesion.legajo, actor_rol: sesion.rol,
    accion: "chat_ia", entidad: "fin_mi_caja",
    datos_despues: { tipo: "ticket_mi_caja", tokens_input: r.uso.input_tokens, tokens_output: r.uso.output_tokens, model: r.modelo },
    ip: ipCliente(request),
  });
  const p = propuestaTicket(r.lectura, { conceptos: opciones, hoy: hoyAr(), proveedores });
  const referencia = referenciaTicket(p);
  const repetido = referencia ? await buscarComprobanteRepetido(e, { referencia, proveedor_id: p.proveedor_id, entidad: p.proveedor_id ? null : p.comercio }) : null;
  return NextResponse.json({ ok: true, ...p, repetido: repetido ? avisoRepetido(repetido, "Este ticket") : null });
}

export async function POST(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const sinPerfil = await rechazarSiPerfil(sesion, "mi_caja");
  if (sinPerfil) return sinPerfil;
  const d = await request.json().catch(() => null);
  if (!d || typeof d !== "object") return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  try {
    const cajas = await misCajas(sesion);
    if (!cajas.length) return NextResponse.json({ error: "No tenés ninguna caja a cargo" }, { status: 403 });
    if (d.accion === "cargar") return await cargar(sesion, d, cajas);
    if (d.accion === "anular") return await anular(sesion, d, cajas);
    if (d.accion === "pasar" || d.accion === "recibi") return await anotarPase(sesion, d, soloPropias(cajas));
    if (d.accion === "leer_ticket") return await leerTicket(request, sesion, d, cajas);
    if (["recibir", "rechazar", "cancelar"].includes(d.accion)) return await resolverPase(sesion, d, cajas);
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    if (/comprobante_url/.test(String(err?.message))) return NextResponse.json({ error: "Para guardar la foto del ticket falta correr la migración 176 en Supabase." }, { status: 409 });
    logger.error(`[mi-caja] ${d.accion}`, err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// /api/finanzas/sueldos — Finanzas, parte F5b (migración 178): las
// liquidaciones de sueldos (reglas en app/lib/finanzasSueldos.js).
//
//   GET → los conceptos y la cuenta del área de cada empleado, el plan de
//       cuentas, los empleados, las cajas y bancos, las liquidaciones (sin las
//       anuladas, salvo ?anuladas=1) y los pagos de sueldo.
//   POST { accion: "config", conceptos, areas } → guarda los conceptos.
//   POST { accion: "guardar", id?, periodo, fecha, renglones, notas? } → nueva
//       o corregida. 06/12: una confirmada también se corrige; su devengado se
//       rehace (no puede quedar debajo de lo ya pagado a cada uno).
//   POST { accion: "confirmar", id } → una operación SUELDOS (devengado) por importe.
//   POST { accion: "anular", id } → anula la liquidación y su devengado; no
//       se puede si tiene pagos vivos (se anulan antes).
//   POST { accion: "pagar", id, pagos: [{ empleado_id, cuenta, importe, fecha }] }
//       → una operación SUELDOS (pago) por empleado, desde la caja o el banco elegido.
//   POST { accion: "pagar_formas", id, fecha, formas: [{ tipo: "caja"|"cliente", cuenta?, cliente_id?, montos: { empleado_id: importe } }] }
//       → 27/12 (cambio 2 del plan de integración): varias formas a la vez; cada
//       forma paga parte de varios sueldos y cada sueldo se completa con varias
//       formas. "cliente" = lo paga un cliente que nos debe (app/lib/sueldosFormas.js).
//   POST { accion: "ligar", op_id, partes: [{ liq, empleado_id, importe }] } y
//       { accion: "desligar", op_id } → 27/12 (cambio 3, migración 264): un
//       pago que entró por otro lado (Mi caja, extracto, asiento) queda ligado
//       a uno o varios empleados (app/lib/sueldosLigar.js). El GET trae esos
//       movimientos sin ligar con una sugerencia (sin_ligar).
//   POST { accion: "anular_pago", op_id } → anula un pago de sueldo.
//   POST { accion: "corregir_pago", op_id, cuenta, importe, fecha } → 06/12:
//       anula ese pago y carga uno nuevo con lo corregido.
//   14/11: en config van también los sueldos fijos de los dueños (fijos); el
//   GET trae los anticipos por carga de combustible de cada uno por mes, y un
//   pago con descontar: true descuenta los del mes de la liquidación
//   (Sueldos A Pagar contra Anticipo de sueldos; finanzasAnticipos.js).
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige). Los
// conceptos van en config_sistema.
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { FECHA } from "../../../lib/finanzasOperaciones";
import {
  CLAVE_SUELDOS, ORIGEN_LIQUIDACION, ORIGEN_PAGO_SUELDO, cuentaSueldosAPagar, cuentasDeArea, leerConfigSueldos, operacionPagoSueldo,
  operacionesLiquidacion, pagadoPorEmpleado, totalesLiquidacion, validarConfigSueldos, validarLiquidacion,
} from "../../../lib/finanzasSueldos";
import { anticiposPorMes, cuentaAnticipos, descontadosDe, mesDeLiquidacion, operacionDescuentoAnticipos } from "../../../lib/finanzasAnticipos";
import { registrarOperaciones } from "../../../lib/finanzasMotor";
import { pagosConFormas } from "../../../lib/sueldosFormas";
import { faltantes, movimientosSinLigar, sugerencia, validarPartes } from "../../../lib/sueldosLigar";
import { cuentasDeudores } from "../../../lib/finanzasClientes";
import { clientesConSaldo } from "../../../lib/clientesConSaldoServidor";
import { rechazarSiPerfil } from "../../../lib/perfilServidor";

const FALTA_178 = "Para los sueldos falta correr la migración 178 en Supabase.";
const falta178 = (err) => /fin_liquidaciones/.test(String(err?.message)) && /does not exist|42P01|PGRST20[05]|schema cache/.test(String(err?.message));
const COLUMNAS_OP = "id,fecha,tipo,entidad,total,total_ars,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at,cliente_id";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * H2c (07/12): lo que los sueldos escriben en el libro pasa por el motor único
 * (forma y guardado). Un renglón mal armado corta antes de grabar.
 */
async function alLibro(sesion, ops, quien, suelta = false) {
  const r = await registrarOperaciones(sesion, ops, { quien, avisar: false, suelta });
  if (r.error) throw new Error(r.error);
  return r.filas;
}

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await leer(sesion, `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`)) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

async function leerConfig(sesion, cuentas) {
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_SUELDOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] });
  return { guardada: Boolean(cfg?.length), ...leerConfigSueldos(cfg?.[0]?.valor, cuentas) };
}

async function contexto(sesion) {
  const e = sesion.empresa_id;
  const [cuentas, tesoreria, empleados] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa&order=codigo.asc`),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda,activa,responsable_id&order=nombre.asc`),
    leer(sesion, `empleados?empresa_id=eq.${e}&select=id,nombre,legajo,division,activo&order=nombre.asc`),
  ]);
  const config = await leerConfig(sesion, cuentas || []);
  return { cuentas: cuentas || [], tesoreria: tesoreria || [], empleados: empleados || [], config };
}

async function leerLiquidacion(sesion, id) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const [l] = (await leer(sesion, `fin_liquidaciones?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=*&limit=1`)) || [];
  return l || null;
}

const opsDeLiquidacion = (sesion, id, origen) =>
  leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&origen=eq.${origen}&origen_id=like.l${id}:*&select=${COLUMNAS_OP}&order=id.asc`, 20000);

/** 27/12 (264): sin la columna sueldo_partes no hay pagos ligados. */
const falta264 = (err) => /sueldo_partes/.test(String(err?.message)) && /42703|does not exist|PGRST204|schema cache|column/.test(String(err?.message));
const FALTA_264 = "Para ligar pagos de sueldo falta correr la migración 264 en Supabase.";

/** 27/12 (264): los movimientos vivos ligados a sueldos ([] si falta la 264). */
async function ligados(sesion) {
  try {
    return (await leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&sueldo_partes=not.is.null&anulada_at=is.null&select=${COLUMNAS_OP},sueldo_partes&order=fecha.asc,id.asc`, 20000)) || [];
  } catch (err) {
    if (falta264(err)) return [];
    throw err;
  }
}

/** Los pagos de una liquidación: los de Sueldos y los ligados (para saber cuánto se pagó). */
async function pagosDe(sesion, id) {
  const [propios, otros] = await Promise.all([opsDeLiquidacion(sesion, id, ORIGEN_PAGO_SUELDO), ligados(sesion)]);
  return [...(propios || []), ...otros.filter((o) => (o.sueldo_partes || []).some((p) => Number(p?.liq) === Number(id)))];
}

function error(err, donde) {
  if (falta178(err)) return NextResponse.json({ error: FALTA_178, falta_migracion: 178 }, { status: 409 });
  return errorFinanzas(err, donde);
}

/**
 * Los anticipos por carga de combustible de cada responsable de una caja:
 * { empleado_id: { "2026-11": importe } }.
 */
async function anticiposDeCadaUno(sesion, ctx) {
  const cuentaAnticipo = cuentaAnticipos(ctx.cuentas);
  const cajasDe = new Map();
  for (const t of ctx.tesoreria) if (t.responsable_id) cajasDe.set(String(t.responsable_id), [...(cajasDe.get(String(t.responsable_id)) || []), t.cuenta]);
  if (!cuentaAnticipo || !cajasDe.size) return {};
  const ops = (await leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&cuenta_debe=eq.${encodeURIComponent(cuentaAnticipo)}&anulada_at=is.null&select=${COLUMNAS_OP}&order=fecha.asc,id.asc`, 20000)) || [];
  const out = {};
  for (const [emp, cajas] of cajasDe) {
    const meses = anticiposPorMes(ops, { cuentaAnticipo, cajas });
    if (meses.size) out[emp] = Object.fromEntries([...meses].map(([m, x]) => [m, x.total]));
  }
  return out;
}

/** 27/12: los clientes (para "Lo paga un cliente"); sin la 177 no hay y la forma no se ofrece. */
const leerClientes = (sesion) => leer(sesion, `fin_clientes?empresa_id=eq.${sesion.empresa_id}&select=id,nombre,activo,unido_a&order=nombre.asc,id.asc`, 20000).catch(() => []);

const refrescar = (e, ...tablas) => tablas.forEach((t) => broadcastRefresh(e, t));
const mal = (msg, status = 400) => NextResponse.json({ error: msg }, { status });

/**
 * 27/12 (cambio 3): los movimientos que bajaron Sueldos A Pagar sin decir de
 * quién, con la sugerencia de a quién van. Sin la 264 no se pueden ligar.
 */
async function bandeja(sesion, { ctx, liquidaciones, pagos }) {
  const cuentaAPagar = cuentaSueldosAPagar(ctx.cuentas);
  if (!cuentaAPagar || !liquidaciones.some((l) => l.estado === "confirmada")) return { lista: [], falta_264: false };
  let ops;
  let sin264 = false;
  const base = `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&cuenta_debe=eq.${encodeURIComponent(cuentaAPagar)}&anulada_at=is.null&origen=not.in.(${ORIGEN_PAGO_SUELDO},${ORIGEN_LIQUIDACION})&order=fecha.desc,id.desc`;
  try {
    ops = await leer(sesion, `${base}&select=${COLUMNAS_OP},sueldo_partes`, 3000);
  } catch (err) {
    if (!falta264(err)) throw err;
    sin264 = true;
    ops = await leer(sesion, `${base}&select=${COLUMNAS_OP}`, 3000);
  }
  const falta = faltantes({ liquidaciones, conceptos: ctx.config.conceptos, ops: pagos });
  const lista = movimientosSinLigar(ops || [], { cuentaAPagar, liquidaciones }).map((o) => ({ ...o, sugerencia: sugerencia(o, falta) }));
  return { lista, falta_264: sin264 && lista.length > 0 };
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  // Cambio 14: con el perfil prendido, Sueldos según su nivel
  const sinPerfil = response ? null : await rechazarSiPerfil(sesion, "sueldos");
  if (sinPerfil) return sinPerfil;
  if (response) return response;
  const e = sesion.empresa_id;
  const anuladas = new URL(request.url).searchParams.get("anuladas") === "1";
  try {
    const [ctx, liquidaciones, ops] = await Promise.all([
      contexto(sesion),
      leer(sesion, `fin_liquidaciones?empresa_id=eq.${e}${anuladas ? "" : "&estado=neq.anulada"}&select=*&order=fecha.desc,id.desc`, 2000),
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_PAGO_SUELDO}&select=${COLUMNAS_OP}&order=fecha.asc,id.asc`, 50000),
    ]);
    const conLigados = [...(ops || []), ...(await ligados(sesion))];
    const sinLigar = await bandeja(sesion, { ctx, liquidaciones: liquidaciones || [], pagos: conLigados }).catch(() => ({ lista: [], falta_264: false }));
    const [anticipos, clientes] = await Promise.all([
      anticiposDeCadaUno(sesion, ctx).catch(() => ({})),
      leerClientes(sesion).then((lista) => clientesConSaldo(sesion, { cuentas: ctx.cuentas, clientes: lista })).catch(() => []),
    ]);
    return NextResponse.json({
      conceptos: ctx.config.conceptos, areas: ctx.config.areas, fijos: ctx.config.fijos, anticipos, config_guardada: ctx.config.guardada,
      cuentas: ctx.cuentas, cuentas_area: cuentasDeArea(ctx.cuentas), cuenta_a_pagar: cuentaSueldosAPagar(ctx.cuentas),
      empleados: ctx.empleados, tesoreria: ctx.tesoreria, liquidaciones: liquidaciones || [], pagos: conLigados, clientes,
      sin_ligar: sinLigar.lista, falta_264: sinLigar.falta_264,
    });
  } catch (err) {
    return error(err, "sueldos GET");
  }
}

async function guardarConfig(sesion, d) {
  const e = sesion.empresa_id;
  const ctx = await contexto(sesion);
  const { valor, errores } = validarConfigSueldos(d, ctx.cuentas);
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  const ya = await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_SUELDOS}&select=clave&limit=1`, { sesion, silent: true, fallback: [] });
  if (ya?.length) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_SUELDOS}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_SUELDOS, valor }, { sesion });
  return NextResponse.json({ ok: true, ...leerConfigSueldos(valor, ctx.cuentas) });
}

async function guardar(sesion, d) {
  const e = sesion.empresa_id;
  const ctx = await contexto(sesion);
  const { liquidacion, errores } = validarLiquidacion(d, { conceptos: ctx.config.conceptos, empleados: ctx.empleados });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  const notas = String(d.notas ?? "").replace(/\s+/g, " ").trim().slice(0, 500) || null;
  const ahora = new Date().toISOString();
  if (d.id != null) {
    const l = await leerLiquidacion(sesion, Number(d.id));
    if (!l) return mal("No encontré esa liquidación", 404);
    if (l.estado === "confirmada") return corregirConfirmada(sesion, l, { ...liquidacion, notas }, ctx);
    if (l.estado !== "borrador") return mal("Esta liquidación está anulada: cargala de nuevo con “📄 Copiar como nueva”.");
    const [hecha] = (await sbPatch(`fin_liquidaciones?id=eq.${l.id}&empresa_id=eq.${e}&estado=eq.borrador`, { ...liquidacion, notas, updated_at: ahora }, { sesion })) || [];
    if (!hecha) return mal("La liquidación cambió mientras tanto. Actualizá la pantalla.", 409);
    refrescar(e, "fin_liquidaciones");
    return NextResponse.json({ ok: true, liquidacion: hecha });
  }
  const [nueva] = (await sbPost("fin_liquidaciones", {
    ...liquidacion, notas, empresa_id: e, estado: "borrador", cargada_por_nombre: await nombreEmpleado(sesion), created_at: ahora, updated_at: ahora,
  }, { sesion })) || [];
  if (!nueva?.id) return mal("No se pudo guardar la liquidación", 500);
  refrescar(e, "fin_liquidaciones");
  return NextResponse.json({ ok: true, liquidacion: nueva });
}

/**
 * ✏ Corregir una liquidación ya confirmada (06/12, pedido de Tadeo: corregir
 * sin anular y volver a cargar). La misma liquidación queda con lo nuevo y su
 * devengado en el libro se rehace: se anulan los renglones de antes y entran
 * los nuevos. Los pagos ya hechos quedan, pero a nadie se le puede dejar un
 * total menor a lo que ya cobró (primero se corrige o anula ese pago).
 */
async function corregirConfirmada(sesion, l, cambios, ctx) {
  const e = sesion.empresa_id;
  const nueva = { ...l, ...cambios };
  if (!nueva.renglones?.length) return mal("La liquidación no tiene empleados");
  const { ops, errores } = operacionesLiquidacion(nueva, { conceptos: ctx.config.conceptos, areas: ctx.config.areas, cuentaAPagar: cuentaSueldosAPagar(ctx.cuentas) });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  if (!ops.length) return mal("La liquidación no tiene importes");
  const pagado = pagadoPorEmpleado(l.id, await pagosDe(sesion, l.id));
  const { porEmpleado } = totalesLiquidacion(nueva, ctx.config.conceptos);
  const nombreDe = (emp) => (l.renglones || []).find((r) => String(r.empleado_id) === emp)?.nombre || "Un empleado";
  for (const [emp, ya] of Object.entries(pagado)) {
    if (!(ya > 0)) continue;
    const total = porEmpleado.find((x) => x.empleado_id === emp)?.total || 0;
    if (total + 0.01 < ya) return mal(`${nombreDe(emp)} ya cobró $ ${ya.toLocaleString("es-AR", { minimumFractionDigits: 2 })}: corregí o anulá antes ese pago.`);
  }
  const antes = ((await opsDeLiquidacion(sesion, l.id, ORIGEN_LIQUIDACION)) || []).filter((o) => !o.anulada_at).map((o) => o.id);
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const [hecha] = (await sbPatch(`fin_liquidaciones?id=eq.${l.id}&empresa_id=eq.${e}&estado=eq.confirmada`, { ...cambios, updated_at: ahora }, { sesion })) || [];
  if (!hecha) return mal("La liquidación cambió mientras tanto. Actualizá la pantalla.", 409);
  const volver = async () => {
    const como = Object.fromEntries(Object.keys(cambios).map((k) => [k, l[k] ?? null]));
    await sbPatch(`fin_liquidaciones?id=eq.${l.id}&empresa_id=eq.${e}`, { ...como, updated_at: new Date().toISOString() }, { sesion }).catch(() => {});
  };
  // Los renglones de antes se anulan primero: la base no deja dos vivos con el mismo origen
  let anuladas = [];
  try {
    if (antes.length) {
      anuladas = (await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=in.(${antes.join(",")})&anulada_at=is.null`, {
        anulada_at: ahora, anulada_por_nombre: quien || "Gypi (liquidación corregida)", updated_at: ahora,
      }, { sesion })) || [];
    }
    await alLibro(sesion, ops, quien);
  } catch (err) {
    const ids = anuladas.map((o) => o.id).filter(Boolean);
    if (ids.length) await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=in.(${ids.join(",")})`, { anulada_at: null, anulada_por_nombre: null, updated_at: new Date().toISOString() }, { sesion }).catch(() => {});
    await volver();
    throw err;
  }
  refrescar(e, "fin_liquidaciones", "fin_operaciones");
  return NextResponse.json({ ok: true, liquidacion: hecha, corregida: true, operaciones: ops.length });
}

async function confirmar(sesion, d) {
  const e = sesion.empresa_id;
  const l = await leerLiquidacion(sesion, Number(d.id));
  if (!l) return mal("No encontré esa liquidación", 404);
  if (l.estado !== "borrador") return mal("Esta liquidación ya no está en borrador");
  const ctx = await contexto(sesion);
  if (!l.renglones?.length) return mal("La liquidación no tiene empleados");
  const { ops, errores } = operacionesLiquidacion(l, { conceptos: ctx.config.conceptos, areas: ctx.config.areas, cuentaAPagar: cuentaSueldosAPagar(ctx.cuentas) });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  if (!ops.length) return mal("La liquidación no tiene importes");
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  // Se marca primero: dos clics no devengan dos veces
  const [tomada] = (await sbPatch(`fin_liquidaciones?id=eq.${l.id}&empresa_id=eq.${e}&estado=eq.borrador`, { estado: "confirmada", confirmada_at: ahora, updated_at: ahora }, { sesion })) || [];
  if (!tomada) return mal("La liquidación cambió mientras tanto. Actualizá la pantalla.", 409);
  try {
    await alLibro(sesion, ops, quien);
  } catch (err) {
    await sbPatch(`fin_liquidaciones?id=eq.${l.id}&empresa_id=eq.${e}`, { estado: "borrador", confirmada_at: null, updated_at: new Date().toISOString() }, { sesion }).catch(() => {});
    throw err;
  }
  refrescar(e, "fin_liquidaciones", "fin_operaciones");
  return NextResponse.json({ ok: true, liquidacion: tomada, operaciones: ops.length });
}

async function anular(sesion, d) {
  const e = sesion.empresa_id;
  const l = await leerLiquidacion(sesion, Number(d.id));
  if (!l) return mal("No encontré esa liquidación", 404);
  if (l.estado === "anulada") return mal("Esta liquidación ya está anulada");
  if (l.estado === "confirmada") {
    const pagos = await pagosDe(sesion, l.id);
    if (pagos.some((o) => !o.anulada_at)) return mal("La liquidación tiene pagos. Anulá (o desligá) primero los pagos.");
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const [hecha] = (await sbPatch(`fin_liquidaciones?id=eq.${l.id}&empresa_id=eq.${e}&estado=eq.${l.estado}`, { estado: "anulada", updated_at: ahora }, { sesion })) || [];
  if (!hecha) return mal("La liquidación cambió mientras tanto. Actualizá la pantalla.", 409);
  if (l.estado === "confirmada") {
    await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_LIQUIDACION}&origen_id=like.l${l.id}:*&anulada_at=is.null`, {
      anulada_at: ahora, anulada_por_nombre: quien || "Gypi (liquidación anulada)", updated_at: ahora,
    }, { sesion });
  }
  refrescar(e, "fin_liquidaciones", "fin_operaciones");
  return NextResponse.json({ ok: true, liquidacion: hecha });
}

async function pagar(sesion, d) {
  const e = sesion.empresa_id;
  const l = await leerLiquidacion(sesion, Number(d.id));
  if (!l) return mal("No encontré esa liquidación", 404);
  if (l.estado !== "confirmada") return mal("Solo se paga una liquidación confirmada");
  const ctx = await contexto(sesion);
  const cuentaAPagar = cuentaSueldosAPagar(ctx.cuentas);
  if (!cuentaAPagar) return mal("Falta la cuenta \"Sueldos A Pagar\" en el plan de cuentas");
  const ya = await pagosDe(sesion, l.id);
  const pagado = pagadoPorEmpleado(l.id, ya);
  const { porEmpleado } = totalesLiquidacion(l, ctx.config.conceptos);
  const lista = (Array.isArray(d.pagos) ? d.pagos : []).slice(0, 1000);
  if (!lista.length) return mal("Elegí a quién pagar");
  const ops = [];
  const vistos = new Set();
  let anticipos = null;
  let todosLosPagos = null;
  for (const p of lista) {
    const emp = String(p?.empleado_id ?? "");
    const renglon = (l.renglones || []).find((r) => String(r.empleado_id) === emp);
    const tot = porEmpleado.find((x) => x.empleado_id === emp);
    if (!renglon || !tot) return mal("Hay un empleado que no está en la liquidación");
    if (vistos.has(emp)) return mal(`${renglon.nombre} está dos veces`);
    vistos.add(emp);
    const importe = centavos(p.importe);
    const falta = centavos(tot.total - (pagado[emp] || 0));
    // 14/11: los anticipos por combustible del mes se descuentan del sueldo
    let descuento = 0;
    if (p.descontar) {
      const mes = mesDeLiquidacion(l);
      const cuentaAnticipo = cuentaAnticipos(ctx.cuentas);
      if (!cuentaAnticipo) return mal("Falta la cuenta \"Anticipo De Sueldos\" en el plan de cuentas");
      if (!FECHA.test(String(p.fecha || ""))) return mal(`${renglon.nombre}: falta la fecha del pago`);
      if (anticipos === null) anticipos = await anticiposDeCadaUno(sesion, ctx);
      const hechos = descontadosDe(todosLosPagos || (todosLosPagos = (await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_PAGO_SUELDO}&anulada_at=is.null&select=${COLUMNAS_OP}`, 50000)) || []), emp);
      descuento = hechos[mes] ? 0 : centavos(anticipos[emp]?.[mes] || 0);
      if (!(descuento > 0)) return mal(`${renglon.nombre}: no tiene anticipos de ese mes para descontar`);
      if (descuento > falta + 0.01) return mal(`${renglon.nombre}: los anticipos superan lo que le falta cobrar`);
      ops.push(operacionDescuentoAnticipos({ liq: l, renglon, importe: descuento, fecha: p.fecha, mes }, { cuentaAPagar, cuentaAnticipo }));
      if (!(importe > 0)) continue;
    }
    if (!(importe > 0)) return mal(`${renglon.nombre}: falta el importe`);
    if (importe + descuento > falta + 0.01) return mal(`${renglon.nombre}: le falta cobrar $ ${centavos(falta - descuento).toLocaleString("es-AR", { minimumFractionDigits: 2 })}`);
    const caja = ctx.tesoreria.find((t) => t.cuenta === String(p.cuenta || "") && t.activa !== false);
    if (!caja) return mal(`${renglon.nombre}: elegí la caja o el banco`);
    if (caja.moneda && caja.moneda !== "ARS") return mal(`${renglon.nombre}: los sueldos se pagan desde una caja o banco en pesos`);
    const fecha = FECHA.test(String(p.fecha || "")) ? p.fecha : null;
    if (!fecha) return mal(`${renglon.nombre}: falta la fecha del pago`);
    const n = ya.filter((o) => String(o.origen_id).startsWith(`l${l.id}:${emp}:`)).length + 1;
    ops.push(operacionPagoSueldo({ liq: l, renglon, caja, importe, fecha, n }, cuentaAPagar));
  }
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  try {
    await alLibro(sesion, ops, quien);
  } catch (err) {
    if (/23505|duplicate key/.test(String(err?.message))) return mal("Ese pago ya se estaba cargando. Actualizá la pantalla.", 409);
    throw err;
  }
  refrescar(e, "fin_operaciones");
  return NextResponse.json({ ok: true, pagos: ops.length });
}

/**
 * 27/12 (cambio 2 del plan de integración): pagar con varias formas a la vez.
 * Cada casillero de la grilla (empleado × forma) es un pago del empleado. Se
 * graba todo junto o nada.
 */
async function pagarFormas(sesion, d) {
  const e = sesion.empresa_id;
  const l = await leerLiquidacion(sesion, Number(d.id));
  if (!l) return mal("No encontré esa liquidación", 404);
  if (l.estado !== "confirmada") return mal("Solo se paga una liquidación confirmada");
  const ctx = await contexto(sesion);
  const usaCliente = (Array.isArray(d.formas) ? d.formas : []).some((f) => f?.tipo === "cliente");
  const [existentes, clientes] = await Promise.all([
    pagosDe(sesion, l.id),
    usaCliente ? leerClientes(sesion) : Promise.resolve([]),
  ]);
  const { ops, errores } = pagosConFormas(d, {
    liq: l, porEmpleado: totalesLiquidacion(l, ctx.config.conceptos).porEmpleado, pagado: pagadoPorEmpleado(l.id, existentes), existentes,
    tesoreria: ctx.tesoreria, clientes: clientes || [], cuentaAPagar: cuentaSueldosAPagar(ctx.cuentas), cuentaDeudores: [...cuentasDeudores(ctx.cuentas.filter((c) => c.activa !== false))][0] || null,
  });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  const quien = await nombreEmpleado(sesion);
  try {
    await alLibro(sesion, ops, quien);
  } catch (err) {
    if (/23505|duplicate key/.test(String(err?.message))) return mal("Ese pago ya se estaba cargando. Actualizá la pantalla.", 409);
    throw err;
  }
  refrescar(e, "fin_operaciones");
  return NextResponse.json({ ok: true, pagos: ops.length });
}

/**
 * ✏ Corregir un pago de sueldo (06/12): otra fecha, importe o caja. Se anula
 * el pago de antes y entra uno nuevo con lo corregido; nunca más de lo que le
 * falta cobrar al empleado contando lo que ya tenía este pago.
 */
async function corregirPago(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.op_id);
  if (!Number.isInteger(id) || id <= 0) return mal("Falta el pago");
  const [op] = (await leer(sesion, `fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&origen=eq.${ORIGEN_PAGO_SUELDO}&anulada_at=is.null&select=${COLUMNAS_OP}&limit=1`)) || [];
  if (!op) return mal("Ese pago ya no está (¿lo anularon?)", 404);
  const m = String(op.origen_id || "").match(/^l(\d+):([^:]+):(\d+)$/);
  if (!m) return mal("Este renglón es un descuento de anticipos: anulalo y volvé a pagar.");
  if (op.cliente_id) return mal("Este pago lo hizo un cliente: anulalo y volvé a cargarlo.");
  const l = await leerLiquidacion(sesion, Number(m[1]));
  if (!l || l.estado !== "confirmada") return mal("La liquidación de este pago ya no está confirmada");
  const emp = m[2];
  const renglon = (l.renglones || []).find((r) => String(r.empleado_id) === emp);
  if (!renglon) return mal("Ese empleado ya no está en la liquidación");
  const ctx = await contexto(sesion);
  const cuentaAPagar = cuentaSueldosAPagar(ctx.cuentas);
  if (!cuentaAPagar) return mal("Falta la cuenta \"Sueldos A Pagar\" en el plan de cuentas");
  const importe = centavos(d.importe);
  if (!(importe > 0)) return mal("Falta el importe");
  const fecha = FECHA.test(String(d.fecha || "")) ? d.fecha : null;
  if (!fecha) return mal("Falta la fecha del pago");
  const caja = ctx.tesoreria.find((t) => t.cuenta === String(d.cuenta || "") && t.activa !== false);
  if (!caja) return mal("Elegí la caja o el banco");
  if (caja.moneda && caja.moneda !== "ARS") return mal("Los sueldos se pagan desde una caja o banco en pesos");
  const todos = await pagosDe(sesion, l.id);
  const pagado = pagadoPorEmpleado(l.id, todos.filter((o) => o.id !== op.id));
  const total = totalesLiquidacion(l, ctx.config.conceptos).porEmpleado.find((x) => x.empleado_id === emp)?.total || 0;
  const falta = centavos(total - (pagado[emp] || 0));
  if (importe > falta + 0.01) return mal(`${renglon.nombre}: le falta cobrar $ ${falta.toLocaleString("es-AR", { minimumFractionDigits: 2 })}`);
  const pre = `l${l.id}:${emp}:`;
  const n = Math.max(0, ...todos.map((o) => String(o.origen_id)).filter((x) => x.startsWith(pre)).map((x) => Number(x.slice(pre.length)) || 0)) + 1;
  const nueva = operacionPagoSueldo({ liq: l, renglon, caja, importe, fecha, n }, cuentaAPagar);
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const [anulada] = (await sbPatch(`fin_operaciones?id=eq.${op.id}&empresa_id=eq.${e}&anulada_at=is.null`, {
    anulada_at: ahora, anulada_por_nombre: quien || "Gypi (pago de sueldo corregido)", updated_at: ahora,
  }, { sesion })) || [];
  if (!anulada) return mal("Ese pago cambió mientras tanto. Actualizá la pantalla.", 409);
  try {
    await alLibro(sesion, [nueva], quien, true);
  } catch (err) {
    await sbPatch(`fin_operaciones?id=eq.${op.id}&empresa_id=eq.${e}`, { anulada_at: null, anulada_por_nombre: null, updated_at: new Date().toISOString() }, { sesion }).catch(() => {});
    throw err;
  }
  refrescar(e, "fin_operaciones");
  return NextResponse.json({ ok: true });
}

/** 27/12 (cambio 3): liga un movimiento a uno o varios empleados de liquidaciones confirmadas. */
async function ligar(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.op_id);
  if (!Number.isInteger(id) || id <= 0) return mal("Falta el movimiento");
  const ctx = await contexto(sesion);
  const cuentaAPagar = cuentaSueldosAPagar(ctx.cuentas);
  let op;
  try {
    [op] = (await leer(sesion, `fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&select=${COLUMNAS_OP},sueldo_partes&limit=1`)) || [];
  } catch (err) {
    if (falta264(err)) return NextResponse.json({ error: FALTA_264, falta_migracion: 264 }, { status: 409 });
    throw err;
  }
  if (!op) return mal("Ese movimiento ya no está (¿lo anularon?)", 404);
  if (op.cuenta_debe !== cuentaAPagar || op.origen === ORIGEN_PAGO_SUELDO || op.origen === ORIGEN_LIQUIDACION) return mal("Ese movimiento no es un pago de sueldos para ligar");
  if (op.sueldo_partes) return mal("Ese movimiento ya está ligado. Desligalo primero.", 409);
  const liqIds = [...new Set((Array.isArray(d.partes) ? d.partes : []).map((p) => Number(p?.liq)).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 20);
  const liquidaciones = liqIds.length ? (await leer(sesion, `fin_liquidaciones?empresa_id=eq.${e}&id=in.(${liqIds.join(",")})&select=*`)) || [] : [];
  const pagos = (await Promise.all(liqIds.map((x) => pagosDe(sesion, x)))).flat();
  const { partes, errores } = validarPartes(op, d.partes, { liquidaciones, conceptos: ctx.config.conceptos, ops: pagos });
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  const [hecha] = (await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&sueldo_partes=is.null`, {
    sueldo_partes: partes, updated_at: new Date().toISOString(),
  }, { sesion })) || [];
  if (!hecha) return mal("Ese movimiento cambió mientras tanto. Actualizá la pantalla.", 409);
  refrescar(e, "fin_operaciones");
  return NextResponse.json({ ok: true, partes });
}

/** 27/12 (cambio 3): saca el ligado (el movimiento queda como estaba). */
async function desligar(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.op_id);
  if (!Number.isInteger(id) || id <= 0) return mal("Falta el movimiento");
  try {
    const [hecha] = (await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&sueldo_partes=not.is.null`, { sueldo_partes: null, updated_at: new Date().toISOString() }, { sesion })) || [];
    if (!hecha) return mal("Ese movimiento ya no estaba ligado", 404);
  } catch (err) {
    if (falta264(err)) return NextResponse.json({ error: FALTA_264, falta_migracion: 264 }, { status: 409 });
    throw err;
  }
  refrescar(e, "fin_operaciones");
  return NextResponse.json({ ok: true });
}

async function anularPago(sesion, d) {
  const e = sesion.empresa_id;
  const id = Number(d.op_id);
  if (!Number.isInteger(id) || id <= 0) return mal("Falta el pago");
  const ahora = new Date().toISOString();
  const quien = await nombreEmpleado(sesion);
  const [hecha] = (await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&origen=eq.${ORIGEN_PAGO_SUELDO}&anulada_at=is.null`, {
    anulada_at: ahora, anulada_por_nombre: quien || "Gypi (pago de sueldo anulado)", updated_at: ahora,
  }, { sesion })) || [];
  if (!hecha) return mal("Ese pago ya estaba anulado", 404);
  refrescar(e, "fin_operaciones");
  return NextResponse.json({ ok: true });
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  // Cambio 14: con el perfil prendido, Sueldos según su nivel
  const sinPerfil = response ? null : await rechazarSiPerfil(sesion, "sueldos");
  if (sinPerfil) return sinPerfil;
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  try {
    if (d?.accion === "config") return await guardarConfig(sesion, d);
    if (d?.accion === "guardar") return await guardar(sesion, d);
    if (d?.accion === "confirmar") return await confirmar(sesion, d);
    if (d?.accion === "anular") return await anular(sesion, d);
    if (d?.accion === "pagar") return await pagar(sesion, d);
    if (d?.accion === "pagar_formas") return await pagarFormas(sesion, d);
    if (d?.accion === "ligar") return await ligar(sesion, d);
    if (d?.accion === "desligar") return await desligar(sesion, d);
    if (d?.accion === "anular_pago") return await anularPago(sesion, d);
    if (d?.accion === "corregir_pago") return await corregirPago(sesion, d);
    return mal("Acción desconocida");
  } catch (err) {
    return error(err, `sueldos ${d?.accion}`);
  }
}

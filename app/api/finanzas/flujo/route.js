// /api/finanzas/flujo — Finanzas, parte F6b: el flujo de caja real por mes y
// lo que viene por semana (reglas en app/lib/finanzasFlujo.js). Sin migración.
//
//   GET ?hasta=AAAA-MM[&desde=AAAA-MM] → los meses de desde a hasta (30/11,
//       como el Estado de Resultados; sin desde, los 12 que terminan en
//       hasta; por defecto, el mes en curso) en pesos y en dólares, y las próximas 8 semanas en pesos (con
//       los intereses de los plazos fijos al vencer). 3/12: la plata es
//       solo caja y bancos; plazos fijos, FCI y títulos van en Inversiones
//       (y lo depositado en un plazo fijo vuelve a la caja al vencer).
//       Y "Del resultado a la caja" (método indirecto, app/lib/finanzasFlujoIndirecto.js).
//   POST { accion: "lineas", tipos, centros } → las líneas del flujo de cada
//       tipo de operación (y de cada centro de costo de Desarrollismo),
//       copiadas de la hoja dim_flujo del libro.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige). Las
// líneas van en config_sistema.
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { mesesEntre } from "../../../lib/finanzasResultados";
import { feriadosFinanzas } from "../../../lib/finanzasDiasHabiles";
import { CLAVE_PLANIFICACION } from "../../../lib/planificacion";
import { CLAVE_FLUJO, conciliacionTesoreria, flujoPrevisto, flujoReal, operacionesSinFondos, saldoCajas, validarLineasFlujo } from "../../../lib/finanzasFlujo";
import { cobrosDeOts, finDeOtsEnPlan, pagosAProveedores, pagosDeOcAbiertas } from "../../../lib/finanzasFlujoAdelante";
import { CLAVE_PLAZOS_FIJOS, capitalPorVolver, interesesPorCobrar, leerGuardados, leerOpsPlazos, listaPlazos } from "../../../lib/finanzasPlazosFijos";
import { CLAVE_TITULOS, leerTitulos } from "../../../lib/finanzasInversiones";
import { controlIndirecto, flujoIndirecto } from "../../../lib/finanzasFlujoIndirecto";
import { plazosSinInteres } from "../../../lib/finanzasPlazosFijosServidor";
import { CLAVE_SUELDOS, ORIGEN_PAGO_SUELDO, leerConfigSueldos, pagadoPorEmpleado, totalesLiquidacion } from "../../../lib/finanzasSueldos";

const COLUMNAS = "id,fecha,tipo,centro_costo,neto,iva,otros_impuestos,moneda,tipo_cambio,total,total_ars,cuenta_debe,cuenta_haber,estado,anulada_at,origen,origen_id,proveedor_id,cliente_id,entidad,proyecto_id,referencia";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const config = async (sesion, clave) => (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${clave}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0]?.valor || null;

/** Lo que falta pagar de cada liquidación confirmada (si la 178 no está, nada). */
async function sueldosPorPagar(sesion, ops, cuentas) {
  const e = sesion.empresa_id;
  const liqs = await leer(sesion, `fin_liquidaciones?empresa_id=eq.${e}&estado=eq.confirmada&select=id,periodo,fecha,renglones`, 500).catch(() => []);
  if (!liqs.length) return [];
  const { conceptos } = leerConfigSueldos(await config(sesion, CLAVE_SUELDOS), cuentas);
  const pagos = ops.filter((o) => o.origen === ORIGEN_PAGO_SUELDO);
  return liqs.map((l) => {
    const pagado = pagadoPorEmpleado(l.id, pagos);
    const falta = totalesLiquidacion(l, conceptos).porEmpleado.reduce((s, x) => s + Math.max(0, x.total - (pagado[x.empleado_id] || 0)), 0);
    return { fecha: l.fecha, importe: Math.round(falta * 100) / 100, detalle: `Sueldos ${l.periodo}` };
  }).filter((s) => s.importe > 0);
}

/**
 * Los plazos fijos de la lista con su situación: para los intereses que
 * faltan cobrar (parte 8 del 11/11) y para cuadrar con el Reporte de
 * Tesorería (1/12).
 */
async function plazosConSituacion(sesion, tesoreria, hoy) {
  const guardados = leerGuardados(await config(sesion, CLAVE_PLAZOS_FIJOS));
  if (!guardados.length) return [];
  const cuentasPf = tesoreria.filter((t) => t.tipo === "plazo_fijo").map((t) => t.cuenta);
  const { ops, cuentasInteres } = await leerOpsPlazos((path) => leer(sesion, path, 20000), sesion.empresa_id, cuentasPf, hoy);
  return listaPlazos(guardados, ops, cuentasPf, hoy, { cuentasInteres });
}


export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const q = new URL(request.url).searchParams;
  const pedido = q.get("hasta");
  const hoy = hoyAr();
  const hasta = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(pedido || "")) ? pedido : hoy.slice(0, 7);
  // Si "desde" vino mal, al revés o muy largo, son los 12 meses hasta "hasta"
  const meses = mesesEntre(q.get("desde"), hasta);
  try {
    const [ops, tesoreria, cuentas, lineas, cheques, ordenes, planificacion, titulos, tipos] = await Promise.all([
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&select=${COLUMNAS}&order=fecha.asc,id.asc`, 300000),
      leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda,activa`),
      // Con su renglón del Estado de Resultados (migración 179), para el puente de la parte 3; sin la 179, sin él
      leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa,rubro,linea_eerr`).catch(() => leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa`)),
      config(sesion, CLAVE_FLUJO),
      leer(sesion, `fin_cheques?empresa_id=eq.${e}&estado=in.(pendiente,en_cartera)&select=id,clase,estado,fecha_pago,importe,banco,numero,librador,beneficiario`, 20000).catch(() => []),
      leer(sesion, `fin_ordenes_pago?empresa_id=eq.${e}&estado=in.(borrador,para_aprobar,aprobada,rechazada)&select=id,numero,proveedor_id,proveedor_nombre,fecha,estado,total,formas`).catch(() => []),
      config(sesion, CLAVE_PLANIFICACION),
      // 3/12: la cuenta de títulos es una inversión, no caja
      config(sesion, CLAVE_TITULOS),
      // Para abrir cada operación en sus renglones (el IVA a su cuenta), como el Mayor
      leer(sesion, `fin_tipos_operacion?empresa_id=eq.${e}&select=codigo,nombre,grupo`).catch(() => []),
    ]);
    const lin = validarLineasFlujo(lineas || {});
    const cuentaTitulos = leerTitulos(titulos).cuenta;
    const real = flujoReal({ ops, tesoreria, cuentas, lineas: lin, meses, cuentaTitulos });
    // 3/12, parte 2: del resultado a la caja (método indirecto), todo en pesos
    const ind = flujoIndirecto({ ops, tesoreria, cuentas, tipos, meses, cuentaTitulos });
    const indirecto = { ...ind, control: controlIndirecto(ind, real.monedas.TOTAL) };
    // 04/12: lo que un cliente le pagó directo a un proveedor y las compensaciones (sin caja ni bancos)
    const sin_fondos = operacionesSinFondos({ ops, cuentas, meses });
    const [sueldos, plazos, plazos_sin_interes] = await Promise.all([
      sueldosPorPagar(sesion, ops, cuentas),
      plazosConSituacion(sesion, tesoreria, hoy).catch(() => []),
      // 20/11: plazos fijos vencidos sin el interés registrado (aviso)
      plazosSinInteres(sesion).catch(() => null),
    ]);
    const intereses = interesesPorCobrar(plazos, hoy);
    const capitalPlazos = capitalPorVolver(plazos, hoy);
    // 1/12: ¿cuadra el saldo de hoy con la posición de fondos del Reporte de Tesorería?
    const cuadre = conciliacionTesoreria({ ops, tesoreria, hoy, plazos, sinInteres: plazos_sin_interes });
    const adelante = await loQueSeSabe(sesion, { ops, cuentas, ordenes, hoy });
    const previsto = {
      ...flujoPrevisto({ hoy, saldoHoy: saldoCajas(ops, tesoreria, "ARS"), cheques, ordenes, sueldos, intereses, capitalPlazos, ...adelante, feriados: feriadosFinanzas(planificacion) }),
      avisos: adelante.avisos,
    };
    return NextResponse.json({ hasta, desde: meses[0], hoy, ...real, indirecto, sin_fondos, previsto, cuadre, plazos_sin_interes, lineas_cargadas: Object.keys(lin.tipos).length });
  } catch (err) {
    return errorFinanzas(err, "flujo GET");
  }
}

/**
 * El día en que los planes de producción confirmados terminan cada OT (13/12,
 * Tadeo: el cobro se espera cuando el plan la termina). Planes que siguen
 * vigentes o terminaron hace poco; si no se puede leer, el flujo usa la fecha
 * de entrega de la OT.
 */
async function finDeLosPlanes(sesion, hoy) {
  const e = sesion.empresa_id;
  const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 90);
  const desde = d.toISOString().slice(0, 10);
  try {
    const planes = await leer(sesion, `planes_produccion?empresa_id=eq.${e}&estado=eq.confirmado&hasta=gte.${desde}&select=id,hasta,pendientes`, 500);
    if (!planes.length) return new Map();
    const items = await leer(sesion, `plan_produccion_items?empresa_id=eq.${e}&plan_id=in.(${planes.map((p) => p.id).join(",")})&fecha=gte.${desde}&select=plan_id,ot,fecha&order=fecha.asc,id.asc`, 50000);
    return finDeOtsEnPlan(planes, items);
  } catch {
    return new Map();
  }
}

/**
 * Lo que ya se sabe que viene (auditoría del 12/11, parte 11): cobros de cada
 * OT para su entrega, facturas de proveedores sin orden de pago y OC abiertas.
 * Si algo no se puede leer, el flujo sigue sin eso.
 */
async function loQueSeSabe(sesion, { ops, cuentas, ordenes, hoy }) {
  const e = sesion.empresa_id;
  const avisos = [];
  const [proveedores, proyectos, ocs] = await Promise.all([
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,plazo_dias,condicion_pago`).catch(() => []),
    leer(sesion, `proyectos?empresa_id=eq.${e}&select=id,ot,cliente,obra,descripcion,fecha_entrega,estado`, 20000).catch(() => []),
    leer(sesion, `ordenes_compra?empresa_id=eq.${e}&estado=in.(enviada,recibida_parcial)&select=id,numero,proveedor_id,proveedor_nombre,moneda,estado,fecha_prometida,enviada_at,created_at,factura_numero,factura_fecha,anulada_at`, 2000).catch(() => []),
  ]);
  const ids = ocs.map((o) => Number(o.id)).filter(Boolean);
  const items = ids.length
    ? await leer(sesion, `ordenes_compra_items?empresa_id=eq.${e}&orden_id=in.(${ids.slice(0, 500).join(",")})&select=orden_id,cantidad,precio_unitario,iva_alicuota`, 20000).catch(() => [])
    : [];
  const { pagos, en_dolares: enDolares } = pagosDeOcAbiertas({ ocs, items, proveedores, hoy });
  const finPlan = await finDeLosPlanes(sesion, hoy);
  if (enDolares) avisos.push(`${enDolares} orden${enDolares === 1 ? "" : "es"} de compra en dólares no ${enDolares === 1 ? "entra" : "entran"}: todavía no ${enDolares === 1 ? "tiene" : "tienen"} tipo de cambio`);
  return {
    cobros: cobrosDeOts({ ops, cuentas, proyectos, hoy, finPlan }).cobros,
    aPagar: pagosAProveedores({ ops, cuentas, proveedores, ordenes, hoy }),
    ocs: pagos,
    avisos,
  };
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (d?.accion !== "lineas") return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const valor = validarLineasFlujo(d);
  if (!Object.keys(valor.tipos).length) return NextResponse.json({ error: "No vino ningún tipo con su línea" }, { status: 400 });
  const e = sesion.empresa_id;
  try {
    const ya = await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_FLUJO}&select=clave&limit=1`, { sesion, silent: true, fallback: [] });
    if (ya?.length) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_FLUJO}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_FLUJO, valor }, { sesion });
    return NextResponse.json({ ok: true, tipos: Object.keys(valor.tipos).length, centros: Object.keys(valor.centros).length });
  } catch (err) {
    return errorFinanzas(err, "flujo lineas");
  }
}

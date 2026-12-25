// /api/finanzas/inicio — Finanzas → 🏠 Inicio (parte 10 del plan del 11/11;
// reglas en app/lib/finanzasInicio.js). Sin migración.
//
//   GET → la plata en cajas y bancos (pesos y dólares), lo que entró y salió
//       en el mes y lo que hay que hacer: cheques que se debitan esta semana,
//       cheques para depositar, órdenes de pago para aprobar o pagar, plazos
//       fijos vencidos, Mi caja y operaciones para revisar, y costos de Flota
//       y Maquinaria para pasar a Finanzas, y órdenes de compra recibidas
//       sin factura (11/11). Lo que falla (una tabla de un
//       módulo que la empresa no tiene) queda en cero.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbRpc } from "../../../lib/sbHelpers";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { getModulosEmpresa } from "../../../lib/planEnforcement";
import { hoyAr, inicioMes } from "../../../lib/finanzasOperaciones";
import { feriadosFinanzas } from "../../../lib/finanzasDiasHabiles";
import { CLAVE_PLANIFICACION } from "../../../lib/planificacion";
import { saldosTesoreria, totalesTesoreria } from "../../../lib/finanzasTesoreria";
import { cajasPorMoneda, deltaCaja, esFondo } from "../../../lib/finanzasFlujo";
import { ORIGEN_GASTO } from "../../../lib/finanzasGastos";
import { CLAVE_QUITADOS, costosMantenimiento, leerQuitados } from "../../../lib/finanzasIntegracion";
import { CLAVE_PLAZOS_FIJOS, leerGuardados, leerOpsPlazos, vencidosPendientes } from "../../../lib/finanzasPlazosFijos";
import { pendientesFinanzas } from "../../../lib/finanzasInicio";
import { ESTADOS_OC_RECIBIDA, faltaFacturaOc } from "../../../lib/ordenesCompra";
import { CLAVE_LIBRO_FIN } from "../../../lib/finanzasLibro";
import { leerGastosDirectos, leerParaOrdenar } from "../../../lib/finanzasParaOrdenarServidor";
import { leerRepetidosLibro } from "../../../lib/finanzasRepetidosLibroServidor";
import { leerFacturasAlStock } from "../../../lib/facturasAlStockServidor";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const leerSiHay = (sesion, path, maxFilas) => leer(sesion, path, maxFilas).catch(() => []);
const config = async (sesion, clave) => (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${clave}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0]?.valor || null;

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const hoy = hoyAr();
  const desdeMes = inicioMes(hoy);
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 12);
  const haceUnAnio = d.toISOString().slice(0, 10);
  try {
    const tesoreria = await leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda,activa`);
    const lista = encodeURIComponent(tesoreria.map((t) => `"${String(t.cuenta).replace(/"/g, "")}"`).join(","));
    const cuentasPf = tesoreria.filter((t) => t.tipo === "plazo_fijo").map((t) => t.cuenta);
    const [ops, revisar, ordenes, cheques, planificacion, mantenimientos, fallas, gastos, plazos, opsPlazos, recibidas, quitados, libro, sinPlan, paraOrdenar, pagosDirectos, repetidosLibro, facturasAlStock] = await Promise.all([
      tesoreria.length ? leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=fecha,total,total_ars,cuenta_debe,cuenta_haber,estado&order=fecha.asc`, 100000) : [],
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&estado=eq.para_revisar&anulada_at=is.null&select=id,origen,total`, 2000),
      leerSiHay(sesion, `fin_ordenes_pago?empresa_id=eq.${e}&estado=in.(borrador,para_aprobar,aprobada,rechazada)&select=id,numero,estado,total,generado`),
      leerSiHay(sesion, `fin_cheques?empresa_id=eq.${e}&estado=in.(pendiente,en_cartera)&select=id,clase,estado,fecha_pago,importe`, 20000),
      config(sesion, CLAVE_PLANIFICACION),
      leerSiHay(sesion, `vehiculo_mantenimientos?empresa_id=eq.${e}&fecha=gte.${haceUnAnio}&costo=gt.0&select=id,vehiculo_id,tipo,fecha,costo`),
      leerSiHay(sesion, `maquina_fallas?empresa_id=eq.${e}&estado=eq.resuelta&cerrado_at=gte.${haceUnAnio}&costo=gt.0&select=id,maquina_id,estado,costo,cerrado_at,created_at`),
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_GASTO}&anulada_at=is.null&or=(origen_id.like.ga*,origen_id.like.gb*)&select=origen_id,total,anulada_at`, 20000),
      config(sesion, CLAVE_PLAZOS_FIJOS),
      cuentasPf.length ? leerOpsPlazos((path) => leerSiHay(sesion, path, 20000), e, cuentasPf, hoy) : { ops: [], cuentasInteres: [] },
      // Órdenes de compra con mercadería recibida y sin factura (sin el módulo Compras queda vacío)
      leerSiHay(sesion, `ordenes_compra?empresa_id=eq.${e}&estado=in.(${ESTADOS_OC_RECIBIDA.join(",")})&select=id,estado,factura_numero,factura_fecha`, 2000),
      config(sesion, CLAVE_QUITADOS),
      // Etapa 7: lo cargado a mano en el libro de Google (lo deja el script)
      config(sesion, CLAVE_LIBRO_FIN),
      // Migración 193: cuentas usadas que no están en el plan (sin la migración, nada)
      sbRpc("fin_cuentas_sin_plan", { p_empresa: e }, { sesion, silent: true, fallback: [] }),
      // A3 (17/12): proveedores que cobraron sin factura devengada (si falla, nada)
      leerParaOrdenar(sesion).then((r) => r.items.length).catch(() => 0),
      leerGastosDirectos(sesion).then((r) => r.length).catch(() => 0),
      // A6 (17/12): lo cargado en el libro y también en Gypi (si falla, nada)
      leerRepetidosLibro(sesion).then((r) => r.parejas.length).catch(() => 0),
      // I1 (25/12): facturas de materiales del S.O.S que no sumaron al stock (si falla, nada)
      leerFacturasAlStock(sesion, { conSugeridos: false, hoy }).then((r) => r.facturas.length).catch(() => 0),
    ]);
    const confirmadas = ops.filter((o) => o.estado !== "para_revisar");
    // 3/12: la plata es solo caja y bancos (plazos fijos y FCI son inversiones)
    const totales = totalesTesoreria(saldosTesoreria(confirmadas, tesoreria.filter(esFondo)));
    // Lo que entró y salió de cajas y bancos en el mes (entre cajas propias no cuenta)
    const cajas = cajasPorMoneda(tesoreria);
    let entro = 0;
    let salio = 0;
    for (const o of confirmadas) {
      if (o.fecha < desdeMes || o.fecha > hoy) continue;
      const v = deltaCaja(o, cajas).ARS;
      if (v > 0) entro += v; else salio -= v;
    }
    const costos = costosMantenimiento({ mantenimientos, fallas, ops: gastos, quitados: leerQuitados(quitados) }).pendientes;
    const { apagados } = await getModulosEmpresa(e);
    const guardados = leerGuardados(plazos);
    const pendientes = pendientesFinanzas({
      hoy, revisar, ordenes, cheques, feriados: feriadosFinanzas(planificacion),
      costos: costos.length, costosTotal: costos.reduce((s, c) => s + c.costo, 0),
      sinFactura: apagados.includes("ordenes_compra") ? 0 : recibidas.filter(faltaFacturaOc).length,
      libroManual: Number(libro?.manuales?.total) || 0,
      cuentasSinPlan: Array.isArray(sinPlan) ? sinPlan : [],
      paraOrdenar,
      pagosDirectos,
      repetidosLibro,
      facturasAlStock: apagados.includes("stock") ? 0 : facturasAlStock,
      plazosVencidos: guardados.length ? vencidosPendientes(guardados, opsPlazos.ops, cuentasPf, hoy, { cuentasInteres: opsPlazos.cuentasInteres }).length : 0,
    });
    return NextResponse.json({
      hoy, saldo: totales, mes: { desde: desdeMes, entro: Math.round(entro * 100) / 100, salio: Math.round(salio * 100) / 100 },
      pendientes, cajas: tesoreria.length,
    });
  } catch (err) {
    return errorFinanzas(err, "inicio GET");
  }
}

// /api/compras — Proveedores y pedidos de material (Compras, parte 20; ítem
// 41; migración 113).
//
// GET  → { comprador }: si la sesión puede comprar (proveedores, consolidar).
// POST { accion, ... }
//   proveedor_guardar     → alta o edición (comprador)
//   proveedor_baja        → dar de baja o reactivar (comprador)
//   proveedores_importar  → nombres pegados de la planilla; agrega los que faltan (comprador)
//   proveedores_unir      → el repetido pasa al que queda con todo lo suyo (Dueño o Supervisor; 183)
//                           (proveedor_guardar no deja crear otro con el mismo CUIT o nombre,
//                           y pregunta si hay uno parecido: es_otro = true para seguir)
//   pedido_crear          → pedido de material (gestión: jefes de taller,
//                           gerencia, dueños, Administración; operarios no); con origen y
//                           origen_id sale de un pendiente de obra, una falla o un arreglo (185)
//   pedidos_crear         → varios pedidos de una vez, pegados de la hoja INVENTARIO
//                           (un pedido por artículo; misma OT, fecha y observación)
//   pedido_anular         → el comprador, cualquiera pendiente; quien lo pidió, el suyo pendiente
//   pedido_editar         → corregir un pedido pendiente (mismos permisos que anular); queda
//                           registro de quién, cuándo y qué cambió (121)
//   oc_crear              → una OC en borrador por proveedor con los renglones elegidos en
//                           "A comprar"; los pedidos de los jefes pasan a en_oc (comprador; 114)
//                           (la nota de cada pedido pasa a la observación del renglón; 120)
//                           Los renglones sin proveedor van juntos a una orden "A cotizar"
//                           (borrador sin proveedor; 125)
//   oc_cotizacion_pedir   → anota a qué proveedores se les pidió cotización de una orden
//                           "A cotizar" (comprador; 125)
//   oc_cotizacion_guardar → lo que contestó un proveedor: total sin IVA, plazo y nota
//   oc_cotizacion_quitar  → saca un proveedor de la lista
//   oc_adjudicar          → la orden "A cotizar" pasa a ser del proveedor elegido y
//                           sigue como cualquier borrador
//   oc_guardar            → moneda, fecha prometida, notas, cantidades, precios y
//                           observaciones; quitar renglones (en borrador); el pedido
//                           quitado vuelve a pendiente
//                           Cada renglón puede ir en otra unidad de compra (cajas,
//                           rollos) con cuántas unidades de stock trae cada una;
//                           al recibir entra al stock convertido (152)
//   oc_enviar             → borrador → enviada
//   oc_anular             → la OC queda anulada y sus pedidos vuelven a pendiente
//   oc_cerrar_faltantes   → una OC recibida en parte se cierra con motivo: lo que no llegó
//                           no va a venir. Sale de las OC abiertas (planilla) y lo que faltó
//                           de cada pedido vuelve a pendiente en "A comprar" (comprador; 123)
//   recepcion_crear       → lo que llegó con un remito (gestión: jefes de taller y
//                           Administración); cada renglón con SKU entra como ingreso de
//                           stock; la OC pasa a recibida en parte o recibida (115)
//   recepcion_anular      → la recepción y sus ingresos quedan anulados (comprador)
//   recepcion_corregir    → anula la recepción y la vuelve a cargar con otras cantidades (comprador)
//   oc_factura            → N° y fecha de factura, tipo de cambio, otros impuestos y
//                           por renglón cantidad, precio sin IVA e IVA % (122); los
//                           ingresos con otro precio se reemplazan (comprador)
//   oc_otra_factura_guardar → otra factura de la OC, de otro proveedor o una segunda
//                           (173): proveedor, N°, fecha, renglones; no toca el stock
//   oc_otra_factura_anular  → la anula (no se borra) y su compra en Finanzas también
// Comprador = gerencia o Administración sin división asignada (un supervisor
// de división pide y recibe, pero no compra). Con RLS_RUTAS=on todo va con el
// pase del usuario ({ sesion }), salvo recibir, anular una recepción y la
// factura: van todo o nada en una función de la base (130, service_role)
// después de chequear permisos y la OC con el pase del usuario.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { comprasBody } from "../../lib/schemas";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import { requireModuloSesion } from "../../lib/accesosServidor";
import { puedePedir } from "../../lib/compras";
import { logger } from "../../lib/logger";
import { comoDueno } from "../../lib/alcance";

import { faltaMigracion, faltaMigracionEdicion, faltaMigracionOc, faltaMigracionObservacion, faltaMigracionCierre, faltaMigracionUnidad, faltaMigracionCotizaciones, faltaMigracionFactura, faltaMigracionTransacciones, faltaMigracionRecepcion, soloComprador } from "../../lib/comprasMigracionServidor";
import { esComprador, guardarProveedor, unirProveedores, repetidos, bajaProveedor, importarProveedores } from "../../lib/comprasProveedoresServidor";
import { crearPedido, crearPedidos, anularPedido, editarPedido } from "../../lib/comprasPedidosServidor";
import { crearOrdenes, guardarOrden, enviarOrden, anularOrden, cerrarOrdenConFaltantes, crearRecepcion, anularRecepcion, corregirRecepcion, facturaOrden, faltaMigracionOtrasFacturas, guardarOtraFactura, anularOtraFactura } from "../../lib/comprasOrdenesServidor";
import { pedirCotizacion, guardarCotizacion, quitarCotizacion, adjudicarOrden } from "../../lib/comprasCotizacionesServidor";
import { rechazarSiPerfil } from "../../lib/perfilServidor";
async function chequeos(sesion) {
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  // Compras es un módulo propio (viene con las OT y se puede apagar aparte, 131)
  return requireModuloSesion(sesion, "compras");
}

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const comprador = await esComprador(sesion);
    if (new URL(request.url).searchParams.get("repetidos")) {
      if (!comprador) return soloComprador();
      const bloqueo = await chequeos(sesion);
      if (bloqueo) return bloqueo;
      return NextResponse.json({ ...(await repetidos(sesion)), puede_unir: await comoDueno(sesion) });
    }
    return NextResponse.json({ comprador, puede_pedir: puedePedir(sesion.rol) });
  } catch (err) {
    logger.error("[compras] GET error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(comprasBody, raw);
    if (parsed.response) return parsed.response;
    const bloqueo = await chequeos(sesion);
    if (bloqueo) return bloqueo;
    const d = parsed.data;
    try {
      // Cambio 14: con el perfil prendido, pedir compras según su nivel
      if (["pedido_crear", "pedidos_crear", "pedido_editar"].includes(d.accion)) {
        const sinPerfil = await rechazarSiPerfil(sesion, "pedir_compras");
        if (sinPerfil) return sinPerfil;
      }
      if (d.accion === "pedido_crear") return await crearPedido(sesion, d);
      if (d.accion === "pedidos_crear") return await crearPedidos(sesion, d);
      if (d.accion === "pedido_anular") return await anularPedido(sesion, d.id);
      if (d.accion === "pedido_editar") return await editarPedido(sesion, d);
      if (d.accion === "recepcion_crear") return await crearRecepcion(sesion, d);
      if (!(await esComprador(sesion))) return soloComprador();
      if (d.accion === "proveedor_guardar") return await guardarProveedor(sesion, d);
      if (d.accion === "proveedor_baja") return await bajaProveedor(sesion, d);
      if (d.accion === "proveedores_importar") return await importarProveedores(sesion, d.nombres);
      if (d.accion === "proveedores_unir") return await unirProveedores(sesion, d);
      if (d.accion === "oc_crear") return await crearOrdenes(sesion, d);
      if (d.accion === "oc_guardar") return await guardarOrden(sesion, d);
      if (d.accion === "oc_enviar") return await enviarOrden(sesion, d.id);
      if (d.accion === "oc_anular") return await anularOrden(sesion, d.id);
      if (d.accion === "oc_cerrar_faltantes") return await cerrarOrdenConFaltantes(sesion, d);
      if (d.accion === "oc_cotizacion_pedir") return await pedirCotizacion(sesion, d);
      if (d.accion === "oc_cotizacion_guardar") return await guardarCotizacion(sesion, d);
      if (d.accion === "oc_cotizacion_quitar") return await quitarCotizacion(sesion, d.id);
      if (d.accion === "oc_adjudicar") return await adjudicarOrden(sesion, d.id);
      if (d.accion === "recepcion_anular") return await anularRecepcion(sesion, d.id);
      if (d.accion === "recepcion_corregir") return await corregirRecepcion(sesion, d);
      if (d.accion === "oc_otra_factura_guardar") return await guardarOtraFactura(sesion, d);
      if (d.accion === "oc_otra_factura_anular") return await anularOtraFactura(sesion, d.factura_id);
      return await facturaOrden(sesion, d);
    } catch (err) {
      if (faltaMigracionUnidad(err)) {
        return NextResponse.json({ error: "Para comprar en otra unidad (cajas, rollos, metros) falta correr la migración 152 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionTransacciones(err)) {
        return NextResponse.json({ error: "Para recibir mercadería y cargar facturas falta correr la migración 130 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionOtrasFacturas(err)) {
        return NextResponse.json({ error: "Para cargar otra factura de la orden falta correr la migración 173 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionCotizaciones(err)) {
        return NextResponse.json({ error: "Para pedir cotizaciones falta correr la migración 125 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionCierre(err)) {
        return NextResponse.json({ error: "Para cerrar órdenes con faltantes falta correr la migración 123 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionFactura(err)) {
        return NextResponse.json({ error: "Para cargar la factura con IVA y otros impuestos falta correr la migración 122 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionEdicion(err)) {
        return NextResponse.json({ error: "Para corregir pedidos falta correr la migración 121 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionObservacion(err)) {
        return NextResponse.json({ error: "Para la observación de cada renglón falta correr la migración 120 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionRecepcion(err)) {
        return NextResponse.json({ error: "Para recibir con remito falta correr la migración 115 en Supabase." }, { status: 409 });
      }
      if (faltaMigracionOc(err)) {
        return NextResponse.json({ error: "Para las órdenes de compra falta correr la migración 114 en Supabase." }, { status: 409 });
      }
      if (faltaMigracion(err)) {
        return NextResponse.json({ error: "Para usar Compras falta correr la migración 113 en Supabase." }, { status: 409 });
      }
      throw err;
    }
  } catch (err) {
    logger.error("[compras] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

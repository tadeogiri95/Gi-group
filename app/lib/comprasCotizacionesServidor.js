// app/lib/comprasCotizacionesServidor.js — /api/compras: cotizaciones y
// adjudicación. Salió de app/api/compras/route.js en la auditoría 24/12, C1.
import { NextResponse } from "next/server";
import { sbGet, sbPost, sbPatch, sbDelete } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { ocACotizar } from "./ordenesCompra";
import { leerOrden, noEncontreOc, nombreEmpleado } from "./comprasRecepcion";


export const noEsACotizar = () => NextResponse.json({ error: "Esa orden ya tiene proveedor: no está a cotizar" }, { status: 409 });

export async function leerCotizacion(sesion, id) {
  const [c] = (await sbGet(`ordenes_compra_cotizaciones?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=*&limit=1`, { sesion })) || [];
  return c || null;
}
export const noEncontreCotizacion = () => NextResponse.json({ error: "No encontré esa cotización" }, { status: 404 });

/** Anota a qué proveedores se les pidió cotización; los que ya estaban no se repiten. */
export async function pedirCotizacion(sesion, { id, proveedores: ids }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const oc = await leerOrden(sesion, id);
  if (!oc) return noEncontreOc();
  if (!ocACotizar(oc)) return noEsACotizar();
  const unicos = [...new Set(ids)];
  const provs = (await sbGet(`proveedores?empresa_id=eq.${e}&id=in.(${unicos.join(",")})&select=id,nombre,activo`, opts)) || [];
  if (provs.length !== unicos.length || provs.some((p) => !p.activo)) {
    return NextResponse.json({ error: "Uno de los proveedores no existe o está dado de baja. Actualizá la lista." }, { status: 409 });
  }
  const ya = new Set(((await sbGet(`ordenes_compra_cotizaciones?orden_id=eq.${oc.id}&empresa_id=eq.${e}&select=proveedor_id`, opts)) || []).map((c) => c.proveedor_id));
  const quien = await nombreEmpleado(sesion);
  const nuevas = provs.filter((p) => !ya.has(p.id)).map((p) => ({
    empresa_id: e, orden_id: oc.id, proveedor_id: p.id, proveedor_nombre: String(p.nombre).slice(0, 120),
    pedida_por: sesion.empleado_id || null, pedida_por_nombre: quien,
  }));
  const creadas = nuevas.length ? (await sbPost("ordenes_compra_cotizaciones", nuevas, opts)) || [] : [];
  broadcastRefresh(e, "ordenes_compra");
  return NextResponse.json({ ok: true, cotizaciones: creadas });
}

export async function guardarCotizacion(sesion, d) {
  const e = sesion.empresa_id;
  const c = await leerCotizacion(sesion, d.id);
  if (!c) return noEncontreCotizacion();
  const oc = await leerOrden(sesion, c.orden_id);
  if (!oc) return noEncontreOc();
  if (!ocACotizar(oc)) return noEsACotizar();
  const ahora = new Date().toISOString();
  const respondida = d.total !== null || d.plazo_dias !== null || Boolean(d.nota);
  const [fila] = (await sbPatch(`ordenes_compra_cotizaciones?id=eq.${c.id}&empresa_id=eq.${e}`, {
    total: d.total, plazo_dias: d.plazo_dias, nota: d.nota, respondida_at: respondida ? c.respondida_at || ahora : null, updated_at: ahora,
  }, { sesion })) || [];
  broadcastRefresh(e, "ordenes_compra");
  return NextResponse.json({ ok: true, cotizacion: fila || c });
}

export async function quitarCotizacion(sesion, id) {
  const e = sesion.empresa_id;
  const c = await leerCotizacion(sesion, id);
  if (!c) return NextResponse.json({ ok: true });
  const oc = await leerOrden(sesion, c.orden_id);
  if (oc && !ocACotizar(oc)) return noEsACotizar();
  await sbDelete(`ordenes_compra_cotizaciones?id=eq.${c.id}&empresa_id=eq.${e}`, { sesion });
  broadcastRefresh(e, "ordenes_compra");
  return NextResponse.json({ ok: true });
}

/** El proveedor elegido se queda con la orden: deja de estar a cotizar y sigue como borrador. */
export async function adjudicarOrden(sesion, id) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const c = await leerCotizacion(sesion, id);
  if (!c) return noEncontreCotizacion();
  const oc = await leerOrden(sesion, c.orden_id);
  if (!oc) return noEncontreOc();
  if (!ocACotizar(oc)) return noEsACotizar();
  const [prov] = (await sbGet(`proveedores?id=eq.${c.proveedor_id}&empresa_id=eq.${e}&select=id,nombre,activo&limit=1`, opts)) || [];
  if (!prov?.activo) return NextResponse.json({ error: "Ese proveedor está dado de baja" }, { status: 409 });
  const ahora = new Date().toISOString();
  // Solo si sigue a cotizar: dos personas eligiendo a la vez no se pisan
  const [fila] = (await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}&estado=eq.borrador&proveedor_id=is.null`, {
    proveedor_id: prov.id, proveedor_nombre: String(prov.nombre).slice(0, 120), updated_at: ahora,
  }, opts)) || [];
  if (!fila) return noEsACotizar();
  await sbPatch(`ordenes_compra_cotizaciones?id=eq.${c.id}&empresa_id=eq.${e}`, { elegida: true, updated_at: ahora }, opts);
  broadcastRefresh(e, "ordenes_compra");
  return NextResponse.json({ ok: true, orden: fila });
}

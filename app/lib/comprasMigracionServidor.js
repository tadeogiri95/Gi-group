// app/lib/comprasMigracionServidor.js — /api/compras: avisos de migración que falta y
// respuesta para quien no compra (salió de app/api/compras/route.js en la auditoría 24/12, C1).
import { NextResponse } from "next/server";


export function faltaMigracion(err) {
  const m = String(err?.message);
  return /proveedores|pedidos_compra/.test(m) && /does not exist|42P01|PGRST20[05]|schema cache/.test(m);
}

export function faltaMigracionEdicion(err) {
  const m = String(err?.message);
  return /pedidos_compra_cambios|editado_por|editado_at/.test(m) && /does not exist|42P01|42703|PGRST20[45]|schema cache/.test(m);
}

export function faltaMigracionOc(err) {
  const m = String(err?.message);
  return /ordenes_compra|orden_id/.test(m) && /does not exist|42P01|42703|PGRST20[05]|schema cache/.test(m);
}

export function faltaMigracionObservacion(err) {
  const m = String(err?.message);
  return /observacion/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

export function faltaMigracionLink(err) {
  const m = String(err?.message);
  return /\blink\b/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

export const FALTA_224 = "Para guardar el link del producto falta correr la migración 224 en Supabase.";

export function faltaMigracionCierre(err) {
  const m = String(err?.message);
  return (/cerrada_motivo|cerrada_por|cerrada_at|faltante_de/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m))
    || (/ordenes_compra_estado_check/.test(m) && /23514|violates/.test(m));
}

export function faltaMigracionUnidad(err) {
  const m = String(err?.message);
  return /\bfactor\b|unidad_stock/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

/** Columnas de la unidad de compra (152): solo si el renglón va en otra unidad que la del stock. */
export function columnasUnidad(l) {
  const factor = Number(l.factor) > 0 ? Number(l.factor) : 1;
  return factor !== 1 || l.unidad_stock ? { factor, unidad_stock: l.unidad_stock || null } : {};
}

export function faltaMigracionCotizaciones(err) {
  const m = String(err?.message);
  return /ordenes_compra_cotizaciones/.test(m) && /does not exist|42P01|42703|PGRST20[05]|schema cache/.test(m);
}

export function faltaMigracionFactura(err) {
  const m = String(err?.message);
  return /cantidad_facturada|iva_alicuota|factura_otros_impuestos/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

export function faltaMigracionTransacciones(err) {
  const m = String(err?.message);
  return /compras_(recibir|anular_recepcion|factura)/.test(m) && /PGRST202|42883|Could not find the function/.test(m);
}

export function faltaMigracionRecepcion(err) {
  const m = String(err?.message);
  return /recepciones_compra|factura_numero|factura_fecha|tipo_cambio/.test(m) && /does not exist|42P01|42703|PGRST20[05]|schema cache/.test(m);
}

export const FALTA_183 = "Para unir proveedores repetidos falta correr la migración 183 en Supabase.";

export const soloComprador = () => NextResponse.json({ error: "Los proveedores los maneja Administración" }, { status: 403 });

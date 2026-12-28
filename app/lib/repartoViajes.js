// app/lib/repartoViajes.js — el Reparto del día arma los viajes de Logística
// (28/12, cambio 9 del plan de integración). Sin migración.
//
// Antes el reparto (quién va en cada vehículo y a qué obras) y los viajes de
// Logística (vehículo, chofer y paradas) se cargaban por separado. Ahora, al
// guardar el reparto de hoy o de un día que viene, cada vehículo con obras
// queda como un viaje de distribución de ese día: el que maneja es el chofer
// y cada obra es una parada (con la dirección y el pin de sus OT).
//   - Si el vehículo ya tenía su viaje armado desde el reparto y no salió, se
//     actualiza (chofer y paradas).
//   - Si ya salió o terminó, no se toca.
//   - Si el vehículo ya no tiene obras en el reparto, su viaje se cancela.
// Los viajes armados desde el reparto se reconocen por sus notas
// (MARCA_REPARTO); los cargados a mano en Logística no se tocan.
import { obrasDeOts } from "./logistica";

export const MARCA_REPARTO = "Armado desde el Reparto del día";
export const MOTIVO_CANCELADO = "Se sacó del Reparto del día";

/** ¿El viaje lo armó el reparto? */
export const esDelReparto = (v) => String(v?.notas || "").startsWith(MARCA_REPARTO);

/** Las notas del viaje: la marca y, si tiene, la nota de la cuadrilla. */
export const notasViaje = (c) => (c?.notas ? `${MARCA_REPARTO}: ${c.notas}` : MARCA_REPARTO).slice(0, 500);

/** Las paradas del viaje: una por obra, con sus OT, en el orden de las obras. */
export function paradasDeCuadrilla(c, proyectos = []) {
  const ots = new Set((c?.ots || []).map(String));
  const filas = proyectos.filter((p) => ots.has(String(p.ot))).map((p) => ({ ...p, estado: "activo" }));
  // En el orden en que se pusieron las obras en el vehículo
  const pos = new Map((c?.ots || []).map((ot, i) => [String(ot), i]));
  const primera = (o) => Math.min(...o.ots.map((ot) => pos.get(ot) ?? 1e9));
  return obrasDeOts(filas).sort((a, b) => primera(a) - primera(b)).slice(0, 50).map((o, i) => ({
    orden: i + 1, lugar_id: null, ots: o.ots, nombre: o.nombre.slice(0, 200), cliente: o.cliente || null,
    direccion: o.direccion, lat: o.lat, lng: o.lng, accion: "entregar", notas: null, estado: "pendiente",
  }));
}

/**
 * Qué hacer con los viajes del día.
 * @param {{ fecha: string, cuadrillas: object[], viajes: object[], proyectos: object[] }} ctx
 *   viajes: los de Logística de ese día (id, numero, estado, vehiculo_id, chofer_id, notas)
 * @returns {{ crear: { fila, paradas }[], cambiar: { id, numero, fila, paradas }[], cancelar: { id, numero }[], salieron: { id, numero }[] }}
 */
export function planViajes({ fecha, cuadrillas = [], viajes = [], proyectos = [] }) {
  const nuestros = viajes.filter((v) => esDelReparto(v) && v.estado !== "cancelado").sort((a, b) => Number(a.id) - Number(b.id));
  const out = { crear: [], cambiar: [], cancelar: [], salieron: [] };
  const usados = new Set();
  for (const c of cuadrillas) {
    if (c.vehiculo_id == null) continue;
    const paradas = paradasDeCuadrilla(c, proyectos);
    if (!paradas.length) continue;
    const fila = { tipo: "distribucion", fecha, hora: null, vehiculo_id: c.vehiculo_id, chofer_id: c.chofer_id || null, origen_id: null, vuelve: true, notas: notasViaje(c) };
    const previo = nuestros.find((v) => v.vehiculo_id === c.vehiculo_id && !usados.has(v.id));
    if (!previo) { out.crear.push({ fila, paradas }); continue; }
    usados.add(previo.id);
    if (previo.estado === "planificado") out.cambiar.push({ id: previo.id, numero: previo.numero, fila, paradas });
    else out.salieron.push({ id: previo.id, numero: previo.numero });
  }
  for (const v of nuestros) if (!usados.has(v.id) && v.estado === "planificado") out.cancelar.push({ id: v.id, numero: v.numero });
  return out;
}

/** El texto corto de lo que pasó con los viajes, para el aviso de guardado. */
export function textoViajes(r) {
  if (!r || r.pasado || r.error) return "";
  const partes = [];
  if (r.creados?.length) partes.push(`${r.creados.length === 1 ? "nuevo el" : "nuevos los"} N° ${r.creados.join(", ")}`);
  if (r.cambiados?.length) partes.push(`${r.cambiados.length === 1 ? "actualizado el" : "actualizados los"} N° ${r.cambiados.join(", ")}`);
  if (r.cancelados?.length) partes.push(`${r.cancelados.length === 1 ? "cancelado el" : "cancelados los"} N° ${r.cancelados.join(", ")}`);
  if (r.salieron?.length) partes.push(`${r.salieron.length === 1 ? "el" : "los"} N° ${r.salieron.join(", ")} ya ${r.salieron.length === 1 ? "salió" : "salieron"} y no se ${r.salieron.length === 1 ? "tocó" : "tocaron"}`);
  return partes.length ? `🚚 Viajes en Logística: ${partes.join("; ")}.` : "";
}

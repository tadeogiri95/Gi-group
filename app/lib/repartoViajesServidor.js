// app/lib/repartoViajesServidor.js — guarda los viajes de Logística que arma
// el Reparto del día (cambio 9; reglas en app/lib/repartoViajes.js).
import { sbGet, sbPost, sbPatch, sbDelete } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { hoyArg } from "./dates";
import { MOTIVO_CANCELADO, planViajes } from "./repartoViajes";

const comillas = (ot) => `"${String(ot).replace(/"/g, "")}"`;

/** Crea el viaje con el número siguiente (si dos se guardan a la vez, el segundo toma el otro). */
async function crearViaje(sesion, fila, paradas) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  for (let intento = 0; ; intento++) {
    const [ultimo] = (await sbGet(`logistica_viajes?empresa_id=eq.${e}&select=numero&order=numero.desc&limit=1`, opts)) || [];
    try {
      const [viaje] = (await sbPost("logistica_viajes", { ...fila, empresa_id: e, numero: (ultimo?.numero || 0) + 1, estado: "planificado", creado_por: sesion.empleado_id || null }, opts)) || [];
      if (paradas.length) await sbPost("logistica_paradas", paradas.map((p) => ({ ...p, empresa_id: e, viaje_id: viaje.id })), opts);
      return viaje;
    } catch (err) {
      if (!String(err?.message).includes("23505") || intento >= 2) throw err;
    }
  }
}

/**
 * Pone los viajes del día como dice el reparto. Los días pasados no se tocan.
 * @returns {Promise<{ pasado?: true, creados: number[], cambiados: number[], cancelados: number[], salieron: number[] }>}
 */
export async function sincronizarViajes(sesion, fecha, cuadrillas) {
  const vacio = { creados: [], cambiados: [], cancelados: [], salieron: [] };
  if (fecha < hoyArg()) return { ...vacio, pasado: true };
  const e = sesion.empresa_id;
  const opts = { sesion };
  const ots = [...new Set(cuadrillas.filter((c) => c.vehiculo_id != null).flatMap((c) => c.ots || []))];
  const [viajes, proyectos] = await Promise.all([
    sbGet(`logistica_viajes?empresa_id=eq.${e}&fecha=eq.${fecha}&select=id,numero,estado,vehiculo_id,chofer_id,notas&order=id.asc`, opts),
    ots.length ? sbGet(`proyectos?empresa_id=eq.${e}&ot=in.(${ots.map(comillas).join(",")})&select=id,ot,obra,cliente,direccion,lat,lng`, opts) : [],
  ]);
  const plan = planViajes({ fecha, cuadrillas, viajes: viajes || [], proyectos: proyectos || [] });
  if (!plan.crear.length && !plan.cambiar.length && !plan.cancelar.length) return { ...vacio, salieron: plan.salieron.map((v) => v.numero) };
  const ahora = new Date().toISOString();
  const r = { ...vacio, salieron: plan.salieron.map((v) => v.numero) };
  for (const { fila, paradas } of plan.crear) r.creados.push((await crearViaje(sesion, fila, paradas)).numero);
  for (const { id, numero, fila, paradas } of plan.cambiar) {
    const [v] = (await sbPatch(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&estado=eq.planificado`, { ...fila, updated_at: ahora }, opts)) || [];
    if (!v) { r.salieron.push(numero); continue; } // salió recién
    await sbDelete(`logistica_paradas?viaje_id=eq.${id}&empresa_id=eq.${e}`, opts);
    if (paradas.length) await sbPost("logistica_paradas", paradas.map((p) => ({ ...p, empresa_id: e, viaje_id: id })), opts);
    r.cambiados.push(numero);
  }
  for (const { id, numero } of plan.cancelar) {
    const [v] = (await sbPatch(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&estado=eq.planificado`, { estado: "cancelado", motivo_cancelado: MOTIVO_CANCELADO, updated_at: ahora }, opts)) || [];
    if (v) r.cancelados.push(numero);
  }
  broadcastRefresh(e, "logistica_viajes");
  return r;
}

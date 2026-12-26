// app/lib/puestoFijo.js — Celular fijo de un puesto, en el servidor (U9, 25/12).
//
// Gestión deja un celular en Corte, Canto, etc. El celular recibe una cookie
// httpOnly (gypi_puesto) que solo sirve para escanear piezas en ESA etapa. El
// operario elige su nombre, sin usuario ni clave: el escaneo queda a su nombre,
// pero con esa cookie no se puede ver ni cambiar nada más. Se guarda en
// `sesiones` como el kiosco (lib/kiosco.js), así se quita a distancia.
import { NextResponse } from "next/server";
import { verifyToken } from "./jwt";
import { sbGet } from "./sbHelpers";
import { isUUID } from "./validate";
import { leerCookie, hashJti } from "./kiosco";

export const COOKIE_PUESTO = "gypi_puesto";

/**
 * El puesto de este celular, si está activo.
 * @returns {Promise<{ empresa_id: string, etapa: number, jti: string } | null>}
 */
export async function validarPuesto(request) {
  const token = leerCookie(request, COOKIE_PUESTO);
  if (!token) return null;
  const p = await verifyToken(token, "puesto");
  if (!p?.eid || !p.jti || !(Number(p.etapa) > 0)) return null;
  const filas = await sbGet(`sesiones?token_hash=eq.${hashJti(p.jti)}&revocada=eq.false&select=id&limit=1`);
  if (!filas?.length) return null;
  return { empresa_id: p.eid, etapa: Number(p.etapa), jti: p.jti };
}

/**
 * Sesión para anotar un escaneo a nombre de quien se eligió en la pantalla:
 * un operario activo de la misma empresa. Nunca con permisos de gestión.
 */
export async function sesionDePuesto(request, empleadoId) {
  const puesto = await validarPuesto(request);
  if (!puesto) {
    return { response: NextResponse.json({ error: "Este celular ya no está activado para un puesto. Avisale a tu encargado." }, { status: 401 }) };
  }
  const [emp] = (isUUID(String(empleadoId || "")) && await sbGet(
    `empleados?id=eq.${empleadoId}&empresa_id=eq.${puesto.empresa_id}&activo=eq.true&rol=eq.operativo&select=id,legajo&limit=1`
  )) || [];
  if (!emp) return { response: NextResponse.json({ error: "Elegí de nuevo tu nombre para escanear." }, { status: 403 }) };
  return { sesion: { empleado_id: emp.id, empresa_id: puesto.empresa_id, legajo: emp.legajo, rol: "operativo", jti: null, etapa_puesto: puesto.etapa } };
}

/**
 * Los operarios para elegir: primero los que tienen ese puesto en su ficha
 * (propio), después los demás; cada grupo por nombre.
 */
export function personasDelPuesto(empleados = [], puestosDeLaEtapa = []) {
  const ids = new Set(puestosDeLaEtapa.map((p) => p.id));
  return (empleados || [])
    .map((e) => ({ id: e.id, nombre: e.nombre, propio: [e.puesto_id, e.puesto_2_id, e.puesto_3_id].some((id) => id && ids.has(id)) }))
    .sort((a, b) => Number(b.propio) - Number(a.propio) || String(a.nombre).localeCompare(String(b.nombre), "es"));
}

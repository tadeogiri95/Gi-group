// app/lib/comprasSinRepetidos.js — Pedidos y órdenes de compra (D2, migración
// 238) y viajes y paradas de Logística (D4, migración 239) que se graban una
// sola vez aunque lleguen dos veces (auditoría 12/12).
//
// La pantalla manda un número de operación (op_id) que no cambia en los
// reintentos. Cada fila lleva "<op_id>-1", "<op_id>-2"… Si ya hay alguna con
// esos números, no se graba de nuevo y se devuelve lo que estaba (ya: true).
// Sin la migración, la columna no está: se graba como antes. Solo servidor.
import { sbGet, sbPost } from "./sbHelpers";
import { enLista, esOpRepetida, faltaColumnaOpId, opIdsTanda } from "./stockMotor";

export { opIdsTanda };

/** Las filas de esa tabla ya grabadas con esos números. Sin la columna todavía, ninguna. */
export async function yaGrabadas(sesion, tabla, opIds) {
  if (!opIds?.length) return [];
  return (await sbGet(`${tabla}?empresa_id=eq.${sesion.empresa_id}&op_id=${encodeURIComponent(enLista(opIds))}&select=*&order=id.asc`, { sesion, silent: true, fallback: [] })) || [];
}

/**
 * Graba una fila o una lista con su número de operación (opIds[i] para la fila
 * i). Si la base dice que ese número ya está (dos pedidos a la vez), devuelve
 * lo grabado antes. Sin la columna (238 sin correr), graba sin el número.
 * Los demás errores siguen para arriba. Devuelve { filas, ya }.
 */
export async function grabarUnaVez(sesion, tabla, filas, opIds = []) {
  const una = !Array.isArray(filas);
  let lista = (una ? [filas] : filas).map((f, i) => (opIds[i] ? { ...f, op_id: opIds[i] } : f));
  for (let intento = 0; ; intento++) {
    try {
      const creadas = (await sbPost(tabla, una ? lista[0] : lista, { sesion })) || [];
      return { filas: creadas, ya: false };
    } catch (err) {
      if (opIds.length && esOpRepetida(err)) return { filas: await yaGrabadas(sesion, tabla, opIds), ya: true };
      if (intento === 0 && faltaColumnaOpId(err) && lista.some((f) => "op_id" in f)) {
        lista = lista.map(({ op_id: _sin, ...f }) => f);
        continue;
      }
      throw err;
    }
  }
}

// app/lib/operacionUnica.js — Número de operación para no grabar dos veces lo
// mismo (B3, auditoría 04/12; migración 227).
//
// Si el celular manda un retiro, se corta la señal antes de que llegue la
// respuesta y el operario toca de nuevo, el servidor recibe dos veces lo
// mismo. Con este número, que es el mismo mientras el pedido no cambie, el
// servidor reconoce el segundo y no lo graba (responde ya: true).
//
// Uso: body = conOpId("retiro", { accion, tipo, sku, cantidad, … });
//      al guardar bien: olvidarOp("retiro") (el próximo, aunque sea igual,
//      es otro retiro de verdad).
import { nuevoOpId } from "./colaOffline";

const ultimos = new Map();

/** El número de operación de este pedido: el mismo mientras no cambie nada. */
export function opIdPara(canal, datos) {
  const clave = JSON.stringify(datos ?? null);
  const u = ultimos.get(canal);
  if (u && u.clave === clave) return u.id;
  const id = nuevoOpId();
  ultimos.set(canal, { clave, id });
  return id;
}

/** El pedido con su número de operación, listo para mandar. */
export function conOpId(canal, datos) {
  return { ...datos, op_id: opIdPara(canal, datos) };
}

/** Después de guardar bien: el próximo pedido igual es otro. */
export function olvidarOp(canal) {
  ultimos.delete(canal);
}

// app/lib/avisosEnVivo.js — Reparte en la pantalla los avisos en vivo que ya
// llegan por el canal de la empresa ("cambió la tabla X"). HomeContent escucha
// el canal una sola vez y avisa acá; cada tarjeta escucha solo sus tablas, sin
// abrir otro canal.
export const EVENTO_CAMBIO = "gypi:cambio";

/** Las tablas que lee la carga del Inicio (lib/cargaInicio.js): solo esas la repiten. */
const TABLAS_INICIO = new Set(["empleados", "fichadas", "solicitudes", "reglas_bot", "notificaciones"]);

/** ¿El aviso obliga a repetir la carga del Inicio? Sin tabla, por las dudas sí. */
export const recargaInicio = (tabla) => !tabla || TABLAS_INICIO.has(tabla);

/** Avisa a las tarjetas abiertas que cambió una tabla. */
export function avisarCambio(tabla) {
  if (typeof window === "undefined" || !tabla) return;
  window.dispatchEvent(new window.CustomEvent(EVENTO_CAMBIO, { detail: { tabla } }));
}

/**
 * Llama a fn cuando cambia alguna de las tablas. Devuelve cómo dejar de escuchar.
 * @param {string[]} tablas
 * @param {(tabla: string) => void} fn
 */
export function alCambiar(tablas, fn) {
  const oir = (e) => { if (tablas.includes(e.detail?.tabla)) fn(e.detail.tabla); };
  window.addEventListener(EVENTO_CAMBIO, oir);
  return () => window.removeEventListener(EVENTO_CAMBIO, oir);
}

// app/lib/modoEsencial.js — Modo "Lo esencial" (29/12, pedido de Tadeo: al
// gerente de operaciones Gypi le parecía un despelote).
//
// Cada persona de la oficina lo prende para sí misma en Más (o Mi cuenta).
// Con el modo prendido se ven solo las pantallas de todos los días; el resto
// sigue estando detrás de "Ver todo". Arranca apagado para todos.
// La lista es la de la hoja "Tu semana con Gypi" (aprobada por Tadeo el 29/12).
// Se guarda en config_sistema, clave `modo_esencial_<empleado>` (sin migración).

/** Pestañas de los botones de gestión (menuGestion.js) que quedan a la vista. */
export const OPCIONES_ESENCIALES = new Set([
  // Producción
  "ot", "panel", "planificacion", "reportes",
  // Logística
  "log-reparto", "log-viajes",
  // Materiales
  "stock", "compras",
  // Mantenimiento
  "flota", "maquinaria",
]);

/** Renglones de Más que quedan a la vista. */
export const SECCIONES_ESENCIALES = new Set(["equipo", "permisos", "mantenimiento", "minuta", "privacidad"]);

/** Pestañas de Reportes que quedan a la vista. */
export const REPORTES_ESENCIALES = new Set(["hoy", "semana", "produccion"]);

/** Clave de config_sistema de cada persona. */
export const claveModoEsencial = (empleadoId) => `modo_esencial_${empleadoId}`;

/** Solo la oficina tiene menú de gestión: al operario no le cambia nada. */
export const puedeModoEsencial = (usuario) => usuario?.rol === "gerencial" || usuario?.rol === "administrativo";

/**
 * Deja lo esencial de una lista. `id` lee el id de cada elemento.
 * `actual`: lo que la persona está mirando no se esconde (si llegó por un
 * enlace o un aviso, la pantalla no desaparece abajo de sus pies).
 */
export function soloEsencial(lista, ids, { activo = true, id = (x) => x.id, actual = null } = {}) {
  if (!activo) return lista;
  return lista.filter((x) => ids.has(id(x)) || (actual != null && id(x) === actual));
}

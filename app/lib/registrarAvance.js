// app/lib/registrarAvance.js — 📈 Avance: el catálogo único para anotar el
// avance de producción (plan de canales únicos, P2; 07/12).
//
// Como 📦 Mover stock y ➕ Cargar: todas las pantallas (detalle de la OT,
// Tablero de producción y el Inicio de planta) abren la misma lista, con la
// OT que ya se sabe. Cada forma de anotar avance tiene un solo formulario y
// todas terminan en el registro único de avance (app/lib/avanceMotor.js):
//   escanear → Escanear piezas (cada pieza por la etapa en que pasó)
//   terminar  → "Terminé esta etapa": la etapa queda cerrada
//   no_aplica → gestión marca que la etapa no corresponde a la OT
// 26/12: Tadeo sacó la firma de etapas (no se usaba); "terminar" alcanza.
// El ✍ Checkeo manual (procesos sin escaneo) sigue a la vista en el detalle de
// la OT y en la Carga del plan, y también guarda por el registro único.
import { etapasDeOt } from "./avanceManual";

export const DOCUMENTOS_AVANCE = {
  escanear: { id: "escanear", icono: "🧩", nombre: "Escanear piezas",   detalle: "Cada pieza por la etapa en que pasó", gestion: false },
  terminar:  { id: "terminar",  icono: "✅", nombre: "Terminé una etapa", detalle: "Avisás que terminaste la etapa", gestion: false },
  no_aplica: { id: "no_aplica", icono: "➖", nombre: "Etapa que no aplica", detalle: "Marcás que una etapa no corresponde a esta OT", gestion: true },
};

export const ORDEN_AVANCE = ["escanear", "terminar", "no_aplica"];

export const esGestionAvance = (rol) => rol === "gerencial" || rol === "administrativo";

/** Las formas de anotar avance que puede usar este rol, en orden (solo las pedidas, si se pasa la lista). */
export function documentosAvance(rol, lista = null) {
  const pedidos = lista ? ORDEN_AVANCE.filter((id) => lista.includes(id)) : ORDEN_AVANCE;
  return pedidos.filter((id) => !DOCUMENTOS_AVANCE[id].gestion || esGestionAvance(rol));
}

/** Las etapas que se pueden terminar o marcar "no aplica" en esa OT (la ruta de su división, sin Control). */
export function etapasParaAvance(proyecto, etapas = [], divisiones = []) {
  return etapasDeOt(proyecto || {}, etapas, divisiones);
}

/** El cuerpo para /api/avance. */
export function cuerpoAvance(doc, { ot, etapa }) {
  const accion = doc === "terminar" ? "terminar" : "no_aplica";
  return { accion, ot: String(ot), etapa: Number(etapa) };
}

/** El aviso al terminar. */
export function textoHecho(doc, nombreEtapa, ot) {
  if (doc === "terminar") return `Listo: ${nombreEtapa} de la OT ${ot} quedó terminada`;
  return `${nombreEtapa} de la OT ${ot} quedó como que no aplica`;
}

// app/lib/registrarAvance.js — 📈 Avance: el catálogo único para anotar el
// avance de producción (plan de canales únicos, P2; 07/12).
//
// Como 📦 Mover stock y ➕ Cargar: todas las pantallas (detalle de la OT,
// Tablero de producción y el Inicio de planta) abren la misma lista, con la
// OT que ya se sabe. Cada forma de anotar avance tiene un solo formulario y
// todas terminan en el registro único de avance (app/lib/avanceMotor.js):
//   escanear → Escanear piezas (cada pieza por la etapa en que pasó)
//   terminar → "Terminé esta etapa": queda esperando la firma
//   firmar   → gestión firma una etapa terminada (o la marca "no aplica")
// El ✍ Checkeo manual (procesos sin escaneo) sigue a la vista en el detalle de
// la OT y en la Carga del plan, y también guarda por el registro único.
import { etapasDeOt } from "./avanceManual";

export const DOCUMENTOS_AVANCE = {
  escanear: { id: "escanear", icono: "🧩", nombre: "Escanear piezas",   detalle: "Cada pieza por la etapa en que pasó", gestion: false },
  terminar: { id: "terminar", icono: "✅", nombre: "Terminé una etapa", detalle: "Avisás que terminaste; queda esperando la firma", gestion: false },
  firmar:   { id: "firmar",   icono: "✍️", nombre: "Firmar una etapa",  detalle: "Firmás el cierre de una etapa terminada, o la marcás como que no aplica", gestion: true },
};

export const ORDEN_AVANCE = ["escanear", "terminar", "firmar"];

export const esGestionAvance = (rol) => rol === "gerencial" || rol === "administrativo";

/** Las formas de anotar avance que puede usar este rol, en orden (solo las pedidas, si se pasa la lista). */
export function documentosAvance(rol, lista = null) {
  const pedidos = lista ? ORDEN_AVANCE.filter((id) => lista.includes(id)) : ORDEN_AVANCE;
  return pedidos.filter((id) => !DOCUMENTOS_AVANCE[id].gestion || esGestionAvance(rol));
}

/** Las etapas que se pueden terminar o firmar en esa OT (la ruta de su división, sin Control). */
export function etapasParaAvance(proyecto, etapas = [], divisiones = []) {
  return etapasDeOt(proyecto || {}, etapas, divisiones);
}

/** El cuerpo para /api/avance. */
export function cuerpoAvance(doc, { ot, etapa, noAplica = false }) {
  const accion = doc === "terminar" ? "terminar" : noAplica ? "no_aplica" : "aprobar";
  return { accion, ot: String(ot), etapa: Number(etapa) };
}

/** El aviso al terminar. */
export function textoHecho(doc, nombreEtapa, ot, noAplica = false) {
  if (doc === "terminar") return `Listo: ${nombreEtapa} de la OT ${ot} quedó terminada, esperando la firma`;
  return noAplica ? `${nombreEtapa} de la OT ${ot} quedó como que no aplica` : `Firmaste ${nombreEtapa} de la OT ${ot}`;
}

// app/lib/otLista.js — Lo que muestra cada OT en la lista del celular
// (auditoría 01/11, PR 4): estado con la etapa en curso, avance por escaneo y
// la entrega, para no tener que abrir la OT para saber cómo va.
import { textoObjetivo } from "./semanaObjetivo";
import { fechaCorta } from "./ot";
import { estadoLustrado, lustradoAtrasado } from "./lustradoOt";

/** Nombre de la etapa que se está trabajando (la primera empezada y no cerrada). */
export function etapaEnCurso(fila) {
  const celdas = fila?.celdas || [];
  const enCurso = celdas.find((c) => c.estado === "en_curso");
  if (enCurso) return enCurso.etapa?.nombre || null;
  // Una etapa terminada sin aprobar y la siguiente sin empezar: va la siguiente
  const siguiente = celdas.find((c) => c.estado === "pendiente");
  return siguiente && celdas.some((c) => c.estado !== "pendiente" && c.estado !== "no_aplica") ? siguiente.etapa?.nombre || null : null;
}

/**
 * Estado de la OT para la etiqueta de la tarjeta.
 * @param {object} p        la OT
 * @param {{ enCurso?: object|null, porcentaje?: number|null, pausa?: object|null }} datos
 *   enCurso: su fila del tablero si está en curso; porcentaje: avance por escaneo;
 *   pausa: su pausa abierta (151), si está en pausa;
 *   lustrado: su tanda de lustrado (221), si lleva
 * @returns {{ texto: string, tono: "amber"|"green"|"muted"|"red" }}
 */
export function estadoOtLista(p, { enCurso = null, porcentaje = null, pausa = null, lustrado = null } = {}) {
  if (p?.estado === "cerrado") return { texto: "Cerrada", tono: "muted" };
  if (p?.terminado_planilla) return { texto: "Terminada en planilla", tono: "muted" };
  if (pausa) return { texto: "⏸ En pausa", tono: "muted" };
  // En el lustrador (221): es lo que la tiene esperando
  if (estadoLustrado(lustrado) === "en_lustrador") {
    return lustradoAtrasado(lustrado) ? { texto: "🎨 Lustrador atrasado", tono: "red" } : { texto: "🎨 En el lustrador", tono: "amber" };
  }
  // Todas sus etapas terminadas (con escaneo o completadas a mano, 27/11)
  // aunque falte la firma: ya no se muestra "En curso"
  const todasTerminadas = !!enCurso?.celdas?.length && enCurso.celdas.every((c) => ["terminada", "aprobada", "no_aplica"].includes(c.estado));
  // Terminó en la planta pero el lustrado todavía no salió (221)
  const faltaMandar = estadoLustrado(lustrado) === "por_enviar";
  if (todasTerminadas) return faltaMandar ? { texto: "🎨 Falta mandar al lustrador", tono: "amber" } : { texto: "Producción terminada", tono: "green" };
  if (enCurso) {
    const etapa = etapaEnCurso(enCurso);
    return { texto: etapa ? `En curso · ${etapa}` : "En curso", tono: "amber" };
  }
  if (porcentaje != null && porcentaje >= 100) return faltaMandar ? { texto: "🎨 Falta mandar al lustrador", tono: "amber" } : { texto: "Producción terminada", tono: "green" };
  if (porcentaje != null && porcentaje > 0) return { texto: "En curso", tono: "amber" };
  return { texto: "Sin empezar", tono: "muted" };
}

/** "Entrega S45 (6/11)", "Entrega 31/10/2026" o "" si no tiene. */
export function textoEntrega(p, modo) {
  const t = textoObjetivo(p, modo);
  if (t) return t.startsWith("entrega ") ? `Entrega ${t.slice(8)}` : `Entrega ${t}`;
  return p?.fecha_entrega ? `Entrega ${fechaCorta(p.fecha_entrega)}` : "";
}

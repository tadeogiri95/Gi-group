// app/lib/avanceMotor.js — Registro único del avance de producción (plan de
// canales únicos, etapa Avance, P1; 07/12).
//
// El avance de una OT entra por cuatro lados: el escaneo de piezas
// (/api/piezas/paso), "Terminé esta etapa" y las firmas (/api/avance), el
// checkeo manual con "Completar a mano" y la cantidad hecha en cada tarea.
// Antes cada uno escribía por su cuenta (el checkeo manual y la cantidad, desde
// el navegador por la ruta genérica /api/data). Ahora todos pasan por acá, en
// el servidor, con las mismas reglas:
//   - una etapa firmada (o "no aplica") no vuelve atrás por un escaneo ni por
//     "Terminé esta etapa";
//   - cada cambio queda en el historial de la OT (audit_log "ot.cambio") con
//     quién y cuándo, venga de donde venga;
//   - avisa a las pantallas abiertas.
import { sbGet, sbPost, sbPatch, sbDelete } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { logAudit } from "./audit";
import { filaDeAvance } from "./historialOt";
import { logger } from "./logger";

const filtroEtapa = (e, ot, etapa) => `avance_etapas?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(ot)}&etapa=eq.${etapa}`;

/** El historial de la OT (nunca falla). */
export function anotarAvance(sesion, ot, accion, campos = {}) {
  const fila = filaDeAvance({ sesion, ot, accion, etapa: campos.etapa ?? null });
  if (Object.keys(campos).length) fila.datos_despues = { ...fila.datos_despues, campos };
  return logAudit(fila).catch(() => false);
}

/**
 * Marca una etapa de la OT.
 *   estado: "terminada" | "aprobada" | "no_aplica"
 *   soloSiNueva: no toca una etapa que ya tiene estado (el último escaneo).
 * Devuelve { avance, cambiado }.
 */
export async function marcarEtapa(sesion, { ot, etapa, estado, soloSiNueva = false, origen = null }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const filtro = filtroEtapa(e, ot, etapa);
  const [actual] = (await sbGet(`${filtro}&select=id,estado&limit=1`, opts)) || [];
  if (actual && soloSiNueva) return { avance: actual, cambiado: false };
  // Una etapa ya firmada (o marcada "no aplica") no vuelve atrás por "terminar"
  if (estado === "terminada" && actual && actual.estado !== "terminada") return { avance: actual, cambiado: false };
  const ahora = new Date().toISOString();
  const cambios = estado === "terminada"
    ? { estado, terminada_por: sesion.empleado_id || null, terminada_at: ahora, updated_at: ahora }
    : { estado, aprobada_por: sesion.empleado_id || null, aprobada_at: ahora, updated_at: ahora };
  let fila;
  try {
    [fila] = actual
      ? (await sbPatch(filtro, cambios, opts)) || []
      : (await sbPost("avance_etapas", { empresa_id: e, ot, etapa, ...cambios }, opts)) || [];
  } catch (err) {
    // Dos escaneos a la vez terminaron la etapa: la otra fila ya quedó
    if (!soloSiNueva) throw err;
    logger.warn?.("[avance] no se pudo terminar la etapa", { ot, etapa, error: err?.message });
    return { avance: null, cambiado: false };
  }
  broadcastRefresh(e, "avance_etapas");
  if (origen) anotarAvance(sesion, ot, estado === "terminada" ? "terminar" : estado === "aprobada" ? "aprobar" : "no_aplica", { etapa, origen });
  return { avance: fila || null, cambiado: true };
}

/** Vuelve la etapa a pendiente. */
export async function reabrirEtapa(sesion, { ot, etapa, origen = null }) {
  const e = sesion.empresa_id;
  const filtro = filtroEtapa(e, ot, etapa);
  const [actual] = (await sbGet(`${filtro}&select=id&limit=1`, { sesion })) || [];
  if (actual) await sbDelete(filtro, { sesion });
  broadcastRefresh(e, "avance_etapas");
  if (origen) anotarAvance(sesion, ot, "reabrir", { etapa, origen });
  return { avance: null, cambiado: !!actual };
}

/**
 * ✍ Checkeo manual de la OT (141) con "Completar a mano" (27/11):
 *   valor     → { activo, etapas: { codigo: pct }, por, at } (proyectos.avance_manual)
 *   terminar  → etapas con escaneo completadas a mano (quedan terminadas)
 *   reabrir   → las que se destildaron (vuelven a seguir el escaneo)
 * Guarda el historial de % (146) solo de lo que cambió; sin esa migración, el
 * checkeo se guarda igual. Devuelve { proyecto, fallaron }.
 */
export async function guardarAvanceManual(sesion, { proyecto, valor, terminar = [], reabrir = [] }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const antes = proyecto.avance_manual && typeof proyecto.avance_manual === "object" ? proyecto.avance_manual : {};
  const [act] = (await sbPatch(`proyectos?id=eq.${proyecto.id}&empresa_id=eq.${e}`, { avance_manual: valor }, opts)) || [];
  broadcastRefresh(e, "proyectos");
  if (valor.activo) {
    const previas = antes.activo ? antes.etapas || {} : {};
    const cambios = Object.entries(valor.etapas || {})
      .filter(([c, n]) => previas[c] !== n)
      .map(([c, n]) => ({ empresa_id: e, ot: String(proyecto.ot), etapa: Number(c), pct: n }));
    if (cambios.length) await sbPost("avance_manual_historial", cambios, { ...opts, silent: true }).catch(() => null);
  }
  anotarAvance(sesion, proyecto.ot, "manual", { activo: !!valor.activo, etapas: valor.etapas || {} });
  let fallaron = 0;
  for (const etapa of terminar) {
    await marcarEtapa(sesion, { ot: String(proyecto.ot), etapa: Number(etapa), estado: "terminada", origen: "manual" }).catch(() => { fallaron++; });
  }
  for (const etapa of reabrir) {
    await reabrirEtapa(sesion, { ot: String(proyecto.ot), etapa: Number(etapa), origen: "manual" }).catch(() => { fallaron++; });
  }
  return { proyecto: act || null, fallaron };
}

/**
 * La cantidad hecha en una tarea (placas, metros, piezas…). La anota quien
 * hizo la tarea, o la oficina. Devuelve la tarea o null si no es suya.
 */
export async function anotarCantidadTarea(sesion, { id, cantidad, gestion = false }) {
  const e = sesion.empresa_id;
  const propia = gestion ? "" : `&empleado_id=eq.${sesion.empleado_id}`;
  const [fila] = (await sbPatch(`registro_actividades?empresa_id=eq.${e}&id=eq.${id}${propia}`, { cantidad }, { sesion })) || [];
  if (fila) broadcastRefresh(e, "registro_actividades");
  return fila || null;
}

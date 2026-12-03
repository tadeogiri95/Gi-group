// app/lib/cerrarOt.js — Cerrar una OT pide el acta de instalación firmada
// (Tadeo, 03/12: alguien cerró una OT que todavía no se había instalado y
// desapareció de Instalación). Sin el acta firmada solo el Dueño o un
// supervisor la puede cerrar, escribiendo el motivo. Cada cierre queda en
// audit_log ("ot.cambio") con quién, cuándo y el motivo, y la Lista lo
// muestra en las OT cerradas.
//
// Lo usan /api/proyectos/cerrar (que es el único camino para cerrar: /api/data
// rechaza el PATCH con estado "cerrado") y la pantalla de OT.

export const MAX_MOTIVO = 300;
export const MAX_OT_POR_VEZ = 200;
export const MOTIVO_LOTE = "🧹 Cierre en lote: OT sin movimiento";
export const ERROR_SIN_ACTA = "Esta OT no tiene el acta de instalación firmada. Si todavía no se instaló, tiene que seguir en Instalación. Solo el Dueño o un supervisor la puede cerrar igual, escribiendo el motivo.";
export const ERROR_SIN_MOTIVO = "Escribí por qué se cierra sin el acta firmada.";
export const ERROR_USAR_BOTON = "Para cerrar una OT usá el botón Cerrar OT: pide el acta de instalación firmada.";

/** Motivo limpio (sin espacios de más, cortado al máximo). */
export function limpiarMotivo(m) {
  return String(m ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_MOTIVO);
}

/**
 * ¿Se puede cerrar? Con el acta firmada, siempre; sin el acta, solo el Dueño
 * o un supervisor y con motivo.
 * @returns {{ ok: true, sinActa: boolean } | { ok: false, error: string }}
 */
export function puedeCerrar({ firmada, comoDueno, motivo }) {
  if (firmada) return { ok: true, sinActa: false };
  if (!comoDueno) return { ok: false, error: ERROR_SIN_ACTA };
  if (!limpiarMotivo(motivo)) return { ok: false, error: ERROR_SIN_MOTIVO };
  return { ok: true, sinActa: true };
}

/** Lo que se guarda en audit_log.datos_despues.campos al cerrar. */
export function camposCierre({ sinActa, motivo }) {
  const m = limpiarMotivo(motivo);
  return { estado: "cerrado", ...(sinActa ? { sin_acta: true } : {}), ...(m ? { motivo: m } : {}) };
}

/**
 * Último cierre de cada OT, desde las filas de audit_log (las más nuevas
 * primero o en cualquier orden).
 * @param {{ created_at: string, actor_id?: string, entidad_id: string, datos_despues?: object }[]} filas
 * @returns {Map<string, { at: string, actor_id: string|null, actor_rol: string|null, motivo: string|null, sinActa: boolean }>}
 */
export function cierresPorOt(filas = []) {
  const out = new Map();
  for (const f of filas || []) {
    const campos = f?.datos_despues?.campos || {};
    if (campos.estado !== "cerrado" || f.entidad_id == null) continue;
    const ot = String(f.entidad_id);
    const previo = out.get(ot);
    if (previo && String(previo.at) >= String(f.created_at)) continue;
    out.set(ot, { at: f.created_at, actor_id: f.actor_id || null, actor_rol: f.actor_rol || null, motivo: campos.motivo || null, sinActa: campos.sin_acta === true });
  }
  return out;
}

const fechaDia = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // AAAA-MM-DD en hora de Argentina → DD/MM (igual en cualquier navegador)
  const [, m, dia] = d.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).split("-");
  return `${dia}/${m}`;
};

/**
 * Texto corto de quién cerró la OT, para la Lista. null si está abierta.
 * @param {object} p la OT (estado, terminado_planilla)
 * @param {{ at: string, quien?: string|null, motivo?: string|null, sinActa?: boolean }|null} cierre
 */
export function textoCierre(p, cierre) {
  if (p?.estado !== "cerrado") return null;
  if (!cierre) return p?.terminado_planilla === true ? "Cerrada por la planilla (TERMINADO = SI)" : null;
  const partes = [`Cerrada por ${cierre.quien || "alguien sin nombre"}${cierre.at ? ` el ${fechaDia(cierre.at)}` : ""}`];
  if (cierre.sinActa) partes.push("sin acta");
  if (cierre.motivo) partes.push(cierre.motivo);
  return partes.join(" · ");
}

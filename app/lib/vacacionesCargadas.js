// app/lib/vacacionesCargadas.js — Vacaciones que carga gerencia (Tadeo, 12/12:
// "configurar los días de vacaciones del personal para que no se cuenten esas
// horas en el Gantt, la planificación y donde influya").
//
// Hasta ahora las vacaciones solo las pedía el empleado desde su app y
// gerencia las aprobaba. Muchos operarios no usan la app, así que gerencia
// las carga por ellos: queda una solicitud de tipo "vacaciones" ya aprobada,
// la misma que leen la Planificación, el Gantt, el Panel de control y el
// informe (app/lib/capacidadReal.js). Sin migración.
import { diasEntre, MAX_DIAS_SOLICITUD } from "./tiposSolicitud";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Marca en el motivo de las que cargó gerencia (para mostrarlas aparte). */
export const MARCA_CARGADA = "🏖️ Cargadas por";

/**
 * Valida y arma la solicitud aprobada.
 * @param {{ empleado: object, desde: string, hasta?: string, motivo?: string, quien?: string, empresaId?: string }} d
 * @returns {{ ok: true, body: object, dias: number } | { ok: false, error: string }}
 */
export function armarVacaciones({ empleado, desde, hasta, motivo = "", quien = "", empresaId = null }) {
  if (!empleado?.id || empleado.legajo == null) return { ok: false, error: "Elegí la persona" };
  if (!FECHA.test(String(desde || ""))) return { ok: false, error: "Elegí la fecha desde" };
  const fin = hasta ? String(hasta) : desde;
  if (!FECHA.test(fin)) return { ok: false, error: "La fecha hasta no es válida" };
  const dias = diasEntre(desde, fin);
  if (dias < 1) return { ok: false, error: "La fecha hasta no puede ser anterior a la fecha desde" };
  if (dias > MAX_DIAS_SOLICITUD) return { ok: false, error: `Como mucho ${MAX_DIAS_SOLICITUD} días por carga` };
  const detalle = String(motivo || "").replace(/\s+/g, " ").trim();
  const autor = String(quien || "").trim() || "gerencia";
  const body = {
    empleado_id: empleado.id,
    legajo: Number(empleado.legajo),
    nombre_empleado: empleado.nombre || "",
    tipo: "vacaciones",
    motivo: `${MARCA_CARGADA} ${autor}${detalle ? ` · ${detalle}` : ""}`.slice(0, 500),
    fecha: desde,
    fecha_hasta: fin,
    desde,
    hasta: fin,
    estado: "aprobado",
    ...(empresaId ? { empresa_id: empresaId } : {}),
  };
  return { ok: true, body, dias };
}

/**
 * Las vacaciones aprobadas que todavía no terminaron (de hoy en adelante),
 * de una persona o de todas, ordenadas por fecha.
 * @param {object[]} solicitudes
 * @param {{ hoy: string, empleadoId?: string|null }} o
 */
export function vacacionesVigentes(solicitudes = [], { hoy, empleadoId = null } = {}) {
  return (solicitudes || [])
    .filter((s) => s && s.tipo === "vacaciones" && s.estado === "aprobado" && FECHA.test(String(s.fecha || "").slice(0, 10)))
    .filter((s) => !empleadoId || s.empleado_id === empleadoId)
    .map((s) => {
      const desde = String(s.fecha).slice(0, 10);
      const hasta = FECHA.test(String(s.fecha_hasta || "").slice(0, 10)) ? String(s.fecha_hasta).slice(0, 10) : desde;
      return { ...s, desde, hasta, dias: Math.max(1, diasEntre(desde, hasta)), cargada: String(s.motivo || "").startsWith(MARCA_CARGADA) };
    })
    .filter((s) => !hoy || s.hasta >= hoy)
    .sort((a, b) => a.desde.localeCompare(b.desde) || String(a.nombre_empleado || "").localeCompare(String(b.nombre_empleado || "")));
}

/** Se pisa con otras vacaciones aprobadas de la misma persona. */
export function seSuperpone(vigentes = [], { empleadoId, desde, hasta }) {
  const fin = hasta || desde;
  return (vigentes || []).find((v) => v.empleado_id === empleadoId && v.desde <= fin && v.hasta >= desde) || null;
}

/** "12/1" o "12/1 al 20/1". */
export function rangoCorto(desde, hasta) {
  const c = (f) => { const [, m, d] = String(f).split("-"); return `${Number(d)}/${Number(m)}`; };
  return !hasta || hasta === desde ? c(desde) : `${c(desde)} al ${c(hasta)}`;
}

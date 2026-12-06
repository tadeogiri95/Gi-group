// app/lib/tareaCorregir.js — Gerencia corrige una tarea cargada (OT, etapa,
// horario y cantidad) (Tadeo, 06/12: "editar cualquier registro", E5).
// Sin migración: la tarea se cambia en registro_actividades y la corrección
// queda en audit_log con el motivo (accion "tarea.corregir"), que es el
// historial que se muestra debajo de la tarea.
import { horaHHMM } from "./calc";
import { horaLocal } from "./offline";

export const ACCION_CORREGIR_TAREA = "tarea.corregir";
export const TZ_DEFECTO = "America/Argentina/Buenos_Aires";
const OT_VALIDA = /^[^"',()\\]{1,40}$/;

function diaSiguiente(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Instante (ISO) de una fecha y hora del reloj de la empresa. */
export function instanteLocal(fecha, hhmm, tz = TZ_DEFECTO) {
  const deseado = Date.parse(`${fecha}T${hhmm}:00Z`);
  let t = deseado;
  // Dos vueltas alcanzan aunque haya cambio de horario
  for (let i = 0; i < 2; i++) {
    const l = horaLocal(tz, new Date(t));
    t += deseado - Date.parse(`${l.fecha}T${l.hora}:00Z`);
  }
  return new Date(t).toISOString();
}

/** "HH:MM" de un instante en el reloj de la empresa. */
export const horaDe = (iso, tz = TZ_DEFECTO) => (iso ? horaLocal(tz, new Date(iso)).hora : "");

/**
 * Valida lo que manda la pantalla.
 * @returns {{ error: string } | { datos: { codigo_proyecto: string|null, etapa: number, inicio: string, fin: string|null, cantidad?: number|null, motivo: string } }}
 */
export function validarCorreccionTarea(d) {
  if (!d || typeof d !== "object") return { error: "Faltan los datos" };
  const ot = d.codigo_proyecto == null || String(d.codigo_proyecto).trim() === "" ? null : String(d.codigo_proyecto).trim();
  if (ot != null && !OT_VALIDA.test(ot)) return { error: "OT inválida" };
  const etapa = Number(d.etapa);
  if (!Number.isInteger(etapa) || etapa < 0 || etapa > 9999) return { error: "Etapa inválida" };
  const inicio = horaHHMM(d.inicio);
  if (!inicio) return { error: "Hora de inicio inválida" };
  const fin = d.fin ? horaHHMM(d.fin) : null;
  if (d.fin && !fin) return { error: "Hora de fin inválida" };
  const out = { codigo_proyecto: ot, etapa, inicio, fin, motivo: String(d.motivo || "").trim() };
  if ("cantidad" in d) {
    const t = String(d.cantidad ?? "").trim().replace(",", ".");
    const n = t === "" ? null : Number(t);
    if (n != null && (!Number.isFinite(n) || n < 0 || n > 99999999)) return { error: "Cantidad inválida" };
    out.cantidad = n;
  }
  if (out.motivo.length < 3) return { error: "Escribí el motivo de la corrección" };
  if (out.motivo.length > 300) return { error: "El motivo es muy largo" };
  return { datos: out };
}

/**
 * Lo que queda en la tarea. Si el fin es más temprano que el inicio, es del
 * día siguiente (turno noche). Sin fin, la tarea sigue en curso.
 */
export function camposTarea({ fecha, inicio, fin, tz = TZ_DEFECTO }) {
  const hora_inicio = instanteLocal(fecha, inicio, tz);
  if (!fin) return { hora_inicio, hora_fin: null, duracion_min: null };
  const hora_fin = instanteLocal(fin < inicio ? diaSiguiente(fecha) : fecha, fin, tz);
  const duracion_min = Math.round((Date.parse(hora_fin) - Date.parse(hora_inicio)) / 60000);
  return { hora_inicio, hora_fin, duracion_min };
}

/** Texto corto de una tarea para el historial: "M-7471 · etapa 3 · 08:00 → 10:30". */
export function textoTarea(t, tz = TZ_DEFECTO) {
  if (!t) return "";
  const etapa = Number(t.etapa) === 0 ? "parado" : `etapa ${t.etapa}`;
  const horario = `${horaDe(t.hora_inicio, tz)} → ${t.hora_fin ? horaDe(t.hora_fin, tz) : "en curso"}`;
  return [t.codigo_proyecto, etapa, horario].filter(Boolean).join(" · ");
}

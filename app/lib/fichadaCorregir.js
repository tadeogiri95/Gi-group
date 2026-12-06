// app/lib/fichadaCorregir.js — Gerencia corrige la entrada y la salida de una
// fichada, o carga un día que no se fichó (Tadeo, 06/12: "editar cualquier
// registro", E4). Sin migración: se recalculan las horas, la tardanza y las
// horas extra como al fichar, y el cambio queda en audit_log con el motivo
// (accion "fichada.corregir"), que es el historial que se muestra.
import { calcularJornada, calcularTardanza, horaHHMM, normalizarReglasAsistencia } from "./calc";

export const ACCION_CORREGIR_FICHADA = "fichada.corregir";
const DIAS = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** El día siguiente a una fecha YYYY-MM-DD. */
function diaSiguiente(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Valida lo que manda la pantalla.
 * @returns {{ error: string } | { datos: { fecha: string, ingreso: string|null, egreso: string|null, motivo: string } }}
 */
export function validarCorreccionFichada(d) {
  if (!d || typeof d !== "object") return { error: "Faltan los datos" };
  const fecha = String(d.fecha || "");
  if (!FECHA.test(fecha)) return { error: "Fecha inválida" };
  const ingreso = d.ingreso ? horaHHMM(d.ingreso) : null;
  const egreso = d.egreso ? horaHHMM(d.egreso) : null;
  if (d.ingreso && !ingreso) return { error: "Hora de entrada inválida" };
  if (d.egreso && !egreso) return { error: "Hora de salida inválida" };
  if (!ingreso) return { error: "Falta la hora de entrada" };
  const motivo = String(d.motivo || "").trim();
  if (motivo.length < 3) return { error: "Escribí el motivo de la corrección" };
  if (motivo.length > 300) return { error: "El motivo es muy largo" };
  return { datos: { fecha, ingreso, egreso, motivo } };
}

/**
 * Los datos que quedan en la fichada con la entrada y la salida corregidas.
 * Si la salida es más temprano que la entrada, es del día siguiente (turno noche).
 * La tardanza se calcula con la grilla del empleado y las reglas de la empresa,
 * sin bloqueos (la carga gerencia).
 */
export function camposFichada({ fecha, ingreso, egreso, diagrama, reglas }) {
  const r = normalizarReglasAsistencia(reglas);
  const grilla = diagrama?.[DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()]];
  const t = grilla?.in ? calcularTardanza(horaHHMM(grilla.in), ingreso, 0, { ...r, bloqueo_min: null, bloqueo_tardanzas_mes: null }) : null;
  const tarde = t?.estado === "tarde";
  const out = {
    ingreso,
    egreso: egreso || null,
    llegada_tarde: tarde,
    minutos_tarde: tarde ? t.minutos : 0,
    horas_trabajadas: null,
    horas_extra: 0,
  };
  if (egreso) {
    const fechaEgreso = egreso < ingreso ? diaSiguiente(fecha) : fecha;
    const j = calcularJornada({ fechaIngreso: fecha, horaIngreso: ingreso, fechaEgreso, horaEgreso: egreso, diagrama });
    if (j) {
      out.horas_trabajadas = j.horasTrabajadas.toFixed(2);
      out.horas_extra = j.horasExtra;
    }
  }
  return out;
}

/** "08:20 → 17:00" (o "sin salida") para el historial. */
export function textoHorario(f) {
  if (!f || !f.ingreso) return "sin fichar";
  return `${String(f.ingreso).slice(0, 5)} → ${f.egreso ? String(f.egreso).slice(0, 5) : "sin salida"}`;
}

/** Correcciones de audit_log agrupadas por fecha de la fichada (la más nueva primero). */
export function correccionesPorFecha(filas = [], nombres = new Map()) {
  const out = new Map();
  for (const a of filas) {
    const d = a?.datos_despues || {};
    if (!d.fecha) continue;
    const lista = out.get(d.fecha) || [];
    lista.push({
      at: a.created_at,
      quien: (a.actor_id && nombres.get(String(a.actor_id))) || null,
      motivo: d.motivo || "",
      antes: textoHorario(a.datos_antes),
      despues: textoHorario(d),
    });
    out.set(d.fecha, lista);
  }
  for (const l of out.values()) l.sort((x, y) => String(y.at).localeCompare(String(x.at)));
  return out;
}

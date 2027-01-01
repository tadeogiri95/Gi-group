// app/lib/finanzasDiasHabiles.js — Finanzas: cuándo se mueve de verdad la
// plata de un cheque (Tadeo, 11/11). Sin migración.
//
// Un cheque se deposita el día que vence si es día hábil; si vence un día no
// hábil, el siguiente día hábil. El banco lo debita (o lo acredita, si es de
// un tercero) el día hábil siguiente al depósito. Ejemplos:
//   vence el martes 10        → se deposita el 10 → se debita el miércoles 11
//   vence el sábado 14        → se deposita el lunes 16 → se debita el martes 17
//   vence el viernes 6/11 (Día del Bancario) → se deposita el lunes 9 → martes 10
//
// Días no hábiles: sábados, domingos, los feriados que la empresa cargó en
// Parámetros de planificación y los feriados bancarios de abajo (los
// nacionales, los días no laborables y el Día del Bancario, 6/11).
import { esDiaHabil, diaHabilSiguiente } from "./planInstalacion";
import { normalizarFeriados } from "./planificacion";
import { FERIADOS_NACIONALES } from "./feriadosNacionales";

/** Feriados y días sin bancos (BCRA): los nacionales (feriadosNacionales.js,
 *  la misma lista que usa Producción) más el Día del Bancario. */
export const FERIADOS_BANCARIOS = [
  ...FERIADOS_NACIONALES,
  { fecha: "2026-11-06", nombre: "Día del Bancario" },
  { fecha: "2027-11-06", nombre: "Día del Bancario" },
].sort((x, y) => x.fecha.localeCompare(y.fecha));

/**
 * Los días sin bancos: los bancarios más los que cargó la empresa.
 * @param {any} configPlanificacion el valor de config_sistema "planificacion" (o null)
 * @returns {Set<string>}
 */
export function feriadosFinanzas(configPlanificacion = null) {
  const propios = normalizarFeriados(configPlanificacion?.feriados);
  return new Set([...FERIADOS_BANCARIOS, ...propios].map((f) => f.fecha));
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** El día que se deposita un cheque que vence en `vence`. */
export function fechaDeposito(vence, feriados = null) {
  if (!FECHA.test(String(vence || ""))) return null;
  return esDiaHabil(vence, feriados) ? vence : diaHabilSiguiente(vence, feriados);
}

/** El día que el banco lo debita (propio) o lo acredita (de un tercero): el hábil siguiente al depósito. */
export function fechaDebito(vence, feriados = null) {
  const d = fechaDeposito(vence, feriados);
  return d ? diaHabilSiguiente(d, feriados) : null;
}

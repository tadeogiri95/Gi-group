// app/lib/feriadosNacionales.js — Feriados nacionales y días no laborables de
// Argentina (auditoría 01/01/2027, cambio 2). Una sola lista para todo Gypi:
// Producción (Gantt, Planificación, Diseño y Técnica, Instalación, capacidad),
// el aviso de escaneo de las 12 y, con el Día del Bancario, Finanzas
// (finanzasDiasHabiles.js). Antes Producción solo conocía los que la empresa
// cargaba a mano en Parámetros de planificación y planificaba Carnaval o
// Semana Santa como días de trabajo.
// Revisar cada año: los puentes y los días no laborables los fija el Gobierno.
// Sin imports a propósito: la usan secuencia.js y finanzasDiasHabiles.js.

export const FERIADOS_NACIONALES = [
  // 2026
  ["2026-01-01", "Año Nuevo"], ["2026-02-16", "Carnaval"], ["2026-02-17", "Carnaval"],
  ["2026-03-23", "Día no laborable"], ["2026-03-24", "Día de la Memoria"], ["2026-04-02", "Malvinas / Jueves Santo"],
  ["2026-04-03", "Viernes Santo"], ["2026-05-01", "Día del Trabajador"], ["2026-05-25", "Revolución de Mayo"],
  ["2026-06-15", "Paso a la Inmortalidad de Güemes"], ["2026-06-20", "Día de la Bandera"], ["2026-07-09", "Día de la Independencia"],
  ["2026-07-10", "Día no laborable"], ["2026-08-17", "Paso a la Inmortalidad de San Martín"], ["2026-10-12", "Diversidad Cultural"],
  ["2026-11-23", "Soberanía Nacional"], ["2026-12-07", "Día no laborable"],
  ["2026-12-08", "Inmaculada Concepción"], ["2026-12-25", "Navidad"],
  // 2027
  ["2027-01-01", "Año Nuevo"], ["2027-02-08", "Carnaval"], ["2027-02-09", "Carnaval"],
  ["2027-03-24", "Día de la Memoria"], ["2027-03-25", "Jueves Santo"], ["2027-03-26", "Viernes Santo"],
  ["2027-04-02", "Malvinas"], ["2027-05-01", "Día del Trabajador"], ["2027-05-25", "Revolución de Mayo"],
  ["2027-06-20", "Día de la Bandera"], ["2027-06-21", "Paso a la Inmortalidad de Güemes"], ["2027-07-09", "Día de la Independencia"],
  ["2027-08-16", "Paso a la Inmortalidad de San Martín"], ["2027-10-11", "Diversidad Cultural"],
  ["2027-11-22", "Soberanía Nacional"], ["2027-12-08", "Inmaculada Concepción"], ["2027-12-25", "Navidad"],
].map(([fecha, nombre]) => ({ fecha, nombre }));

/** Solo las fechas, como Set de "AAAA-MM-DD". */
export const FECHAS_NACIONALES = new Set(FERIADOS_NACIONALES.map((f) => f.fecha));

/** El nombre del feriado nacional de ese día, o null. */
export function feriadoNacional(fecha) {
  return FERIADOS_NACIONALES.find((f) => f.fecha === fecha)?.nombre || null;
}

/** ¿Tiene la lista los feriados de ese año? (aviso en Parámetros de planificación) */
export function anioConFeriados(anio) {
  return FERIADOS_NACIONALES.some((f) => f.fecha.startsWith(`${anio}-`));
}

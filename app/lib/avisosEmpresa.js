// app/lib/avisosEmpresa.js — 📣 Cartelera de avisos de la empresa (03/12,
// mejora del operario en el celular, parte 4; migración 226). La oficina
// publica avisos cortos y el equipo los ve en su Inicio.

export const MAX_TITULO = 80;
export const MAX_TEXTO = 600;
export const MAX_AVISOS_INICIO = 5;
// El último aviso que vio esta persona en este celular (para marcar los nuevos)
export const CLAVE_AVISOS_VISTOS = "gypi_avisos_vistos";

/** Los que se muestran hoy: sin fecha de fin o con fin hoy o después; fijados primero y después los más nuevos. */
export function avisosVigentes(avisos = [], hoy) {
  return (avisos || [])
    .filter((a) => a && (!a.hasta || a.hasta >= hoy))
    .sort((a, b) => Number(!!b.fijado) - Number(!!a.fijado) || String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id);
}

/** ¿Cuántos avisos son más nuevos que el último que vio? */
export function avisosNuevos(avisos = [], ultimoVisto = 0) {
  return (avisos || []).filter((a) => Number(a.id) > Number(ultimoVisto || 0)).length;
}

/** ¿Falta la migración 226? */
export const falta226 = (err) => /avisos_empresa/.test(String(err?.message ?? err)) && /does not exist|could not find|PGRST20[45]|42P01/i.test(String(err?.message ?? err));

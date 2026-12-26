// app/lib/sectorDelMes.js — 🏆 Sector del mes (manual de gerencia, H5, 20/12).
//
// Usa los datos para reconocer, no para castigar: por cada sector (etapa de
// la planta) cuenta en el mes las piezas que pasaron (escaneos), las etapas
// firmadas y los defectos que nacieron ahí (no conformidades con ese origen).
// El "sector del mes" es el que trabajó con menos defectos por pieza (a igual
// cuenta, el que más piezas pasó). También muestra los sectores con cero
// defectos y el que más defectos encontró, para que se vea que anotar un
// defecto está bien. No nombra a ninguna persona.

/** Mínimo de piezas para competir (con menos, cero defectos no dice nada). */
export const MIN_PIEZAS = 10;
export const MENSAJE_DEFECTOS = "Anotar un defecto está bien: así se arregla en la planta y no en la casa del cliente.";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "2026-12-20" → "2026-11" (el último mes completo). */
export function mesAnterior(hoy) {
  const [a, m] = String(hoy).slice(0, 7).split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

/** Desde el 1° del mes hasta el 1° del siguiente (sin incluirlo), en hora de Argentina. */
export function rangoMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  const sig = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
  return { desde: `${mes}-01T00:00:00-03:00`, hasta: `${sig}-01T00:00:00-03:00` };
}

/** "2026-11" → "noviembre 2026". */
export function nombreMes(mes) {
  const [a, m] = String(mes).split("-").map(Number);
  return MESES[m - 1] ? `${MESES[m - 1]} ${a}` : String(mes);
}

/**
 * Los números de cada sector en el mes. Solo quedan los que trabajaron.
 * @param {{ etapas?: {codigo:number,nombre:string}[], pasos?: {etapa:number}[], avance?: {etapa:number,estado?:string}[], nc?: {etapa_origen?:number,etapa_detecta?:number,cantidad?:number}[] }} d
 */
export function sectoresDelMes({ etapas = [], pasos = [], avance = [], nc = [] } = {}) {
  const nombres = new Map();
  for (const e of etapas) if (e?.codigo != null && !nombres.has(Number(e.codigo))) nombres.set(Number(e.codigo), e.nombre);
  const por = new Map();
  const de = (codigo) => {
    const c = Number(codigo);
    if (!Number.isFinite(c) || c <= 0) return null;
    if (!por.has(c)) por.set(c, { codigo: c, nombre: nombres.get(c) || `Etapa ${c}`, piezas: 0, firmadas: 0, defectos: 0, detectados: 0 });
    return por.get(c);
  };
  for (const p of pasos) { const s = de(p.etapa); if (s) s.piezas += 1; }
  for (const a of avance) {
    if (a.estado && a.estado !== "terminada" && a.estado !== "aprobada") continue;
    const s = de(a.etapa); if (s) s.firmadas += 1;
  }
  for (const n of nc) {
    const cant = Math.max(1, Number(n.cantidad) || 1);
    const o = n.etapa_origen != null ? de(n.etapa_origen) : null;
    if (o) o.defectos += cant;
    const d = n.etapa_detecta != null ? de(n.etapa_detecta) : null;
    if (d) d.detectados += cant;
  }
  return [...por.values()]
    .filter((s) => s.piezas > 0 || s.firmadas > 0)
    .map((s) => ({ ...s, por_cien: s.piezas > 0 ? Math.round((s.defectos / s.piezas) * 1000) / 10 : null }))
    .sort((a, b) => b.piezas - a.piezas || b.firmadas - a.firmadas || a.codigo - b.codigo);
}

const tasa = (s) => (s.piezas > 0 ? s.defectos / s.piezas : s.defectos);
const compite = (s) => s.piezas >= MIN_PIEZAS || (s.piezas === 0 && s.firmadas > 0);

/** El sector del mes y por qué (o null si ninguno trabajó lo suficiente). */
export function sectorGanador(sectores = []) {
  const lista = sectores.filter(compite)
    .sort((a, b) => tasa(a) - tasa(b) || b.piezas - a.piezas || b.firmadas - a.firmadas || a.codigo - b.codigo);
  const g = lista[0];
  if (!g) return null;
  const trabajo = g.piezas > 0 ? `${g.piezas} ${g.piezas === 1 ? "pieza" : "piezas"}` : `${g.firmadas} ${g.firmadas === 1 ? "etapa terminada" : "etapas terminadas"}`;
  const motivo = g.defectos === 0
    ? `Cero defectos con ${trabajo}`
    : `${trabajo} y solo ${g.defectos} ${g.defectos === 1 ? "defecto" : "defectos"}`;
  return { ...g, motivo };
}

/** Todo lo que muestra la tarjeta. */
export function resumenSectorDelMes(datos) {
  const sectores = sectoresDelMes(datos);
  const ganador = sectorGanador(sectores);
  const cero = sectores.filter((s) => compite(s) && s.defectos === 0 && s.codigo !== ganador?.codigo).map((s) => s.nombre);
  const ojo = [...sectores].sort((a, b) => b.detectados - a.detectados || a.codigo - b.codigo)[0];
  const buen_ojo = ojo && ojo.detectados > 0 ? { nombre: ojo.nombre, detectados: ojo.detectados } : null;
  return { sectores, ganador, cero, buen_ojo };
}

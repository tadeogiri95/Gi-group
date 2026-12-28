// app/lib/indicadores.js — Indicadores de gestión, K1 (28/12, pedido de
// Tadeo: "verdaderos KPI, no lo que entró, salió o está en curso").
//
// Un indicador no es un conteo: tiene una META (se cambia por empresa; de
// entrada, la de una Pyme del rubro o la del Budget), un COLOR según la meta,
// la TENDENCIA de las últimas semanas y los CULPABLES (lo que más lo empuja,
// cada uno con dónde mirarlo). Las metas quedan en config_sistema
// "indicadores_metas", sin migración.
//
// K1 trae al Inicio tres que ya calculaba el Panel de control
// (panelProduccion.js), sobre semanas COMPLETAS (la semana en curso todavía no
// dice nada):
//   P2 Producción a tiempo   OT que terminaron fábrica hasta su límite.
//   P4 Plan cumplido         lo planificado que se hizo.
//   P8 Máquinas disponibles  horas sin falla ÷ horas de la semana.
import { semaforo } from "./panelProduccion";

export const CLAVE_METAS = "indicadores_metas";

/** Las metas de base. menor: mejor cuanto más bajo. */
export const METAS_BASE = {
  entregas: { bien: 90, atencion: 75 },
  plan: { bien: 90, atencion: 75 },
  maquinas: { bien: 97, atencion: 93 },
};

export const INDICADORES = {
  entregas: { titulo: "Producción a tiempo", pregunta: "¿Terminamos de fabricar antes del límite?", unidad: "%", destino: "proyectos:panel" },
  plan: { titulo: "Plan cumplido", pregunta: "¿Hicimos lo que planificamos?", unidad: "%", destino: "proyectos:panel" },
  maquinas: { titulo: "Máquinas disponibles", pregunta: "¿Las fallas frenan la planta?", unidad: "%", destino: "proyectos:panel" },
};

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const redondear = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** Las metas guardadas, limpias, encima de las de base. */
export function metasDe(guardadas) {
  const out = {};
  for (const [id, base] of Object.entries(METAS_BASE)) {
    const g = guardadas && typeof guardadas === "object" ? guardadas[id] : null;
    const bien = num(g?.bien), atencion = num(g?.atencion);
    out[id] = bien != null && atencion != null && bien >= 0 && bien <= 100 && atencion >= 0 && atencion <= 100 && (base.menor ? atencion >= bien : atencion <= bien)
      ? { ...base, bien, atencion } : { ...base };
  }
  return out;
}

/** Solo lo que difiere de la base (lo que se guarda). */
export function metasParaGuardar(metas) {
  const limpias = metasDe(metas);
  const out = {};
  for (const [id, m] of Object.entries(limpias)) if (m.bien !== METAS_BASE[id].bien || m.atencion !== METAS_BASE[id].atencion) out[id] = { bien: m.bien, atencion: m.atencion };
  return out;
}

/** Horas de la semana sin falla, en %, para todas las máquinas juntas. */
export function disponibilidad(maq) {
  if (!maq?.maquinas) return null;
  const total = maq.maquinas * 7 * 24;
  return redondear(Math.max(0, 100 - (maq.horasParada / total) * 100));
}

const valorDe = {
  entregas: (s) => s.entregas?.produccion?.pct ?? null,
  plan: (s) => s.plan?.cumplimiento ?? null,
  maquinas: (s) => disponibilidad(s.maquinas),
};

const culpablesDe = {
  entregas: (s) => (s.entregas?.produccion?.tarde || []).slice(0, 3).map((f) => ({
    texto: `OT ${f.ot}${f.cliente ? ` · ${f.cliente}` : ""}`, detalle: `${f.diasTarde} ${f.diasTarde === 1 ? "día" : "días"} tarde`,
  })),
  plan: () => [],
  maquinas: (s) => (s.maquinas?.porMaquina || []).slice(0, 3).map((m) => ({ texto: m.codigo ? `${m.codigo} · ${m.nombre}` : m.nombre, detalle: `${m.horas} h parada` })),
};

const baseDe = {
  entregas: (s) => {
    const p = s.entregas?.produccion;
    return p?.conFecha ? `${p.aTiempo} de ${p.conFecha} OT` : "Ninguna OT terminó fábrica";
  },
  plan: (s) => (s.plan?.procesosPlanificados ? `${s.plan.procesosCumplidos} de ${s.plan.procesosPlanificados} procesos` : "Sin plan confirmado"),
  maquinas: (s) => (s.maquinas?.maquinas ? `${s.maquinas.horasParada} h paradas en ${s.maquinas.maquinas} máquinas` : "Sin máquinas cargadas"),
};

/**
 * Las tarjetas de Producción desde el panel (semanas completas, la última
 * es la que se muestra).
 * @returns {{ id, titulo, pregunta, unidad, valor, meta, color, serie, cambio, base, culpables, destino }[]}
 */
export function indicadoresProduccion(panel, metas = METAS_BASE) {
  const semanas = (panel?.semanas || []).filter((s) => !s.futura);
  if (!semanas.length) return [];
  const ultima = semanas[semanas.length - 1];
  const m = metasDe(metas);
  return Object.keys(INDICADORES).map((id) => {
    const serie = semanas.map((s) => ({ desde: s.desde, valor: valorDe[id](s) }));
    const valor = serie[serie.length - 1].valor;
    const anterior = [...serie.slice(0, -1)].reverse().find((x) => x.valor != null)?.valor ?? null;
    return {
      id, ...INDICADORES[id], valor, meta: m[id], color: semaforo(valor, m[id]), serie,
      cambio: valor != null && anterior != null ? redondear(valor - anterior) : null,
      base: baseDe[id](ultima), culpables: culpablesDe[id](ultima), semana: { desde: ultima.desde, hasta: ultima.hasta },
    };
  });
}

/** La fecha para pedir el panel: un día de la semana pasada (la última completa). */
export function fechaSemanaPasada(hoy) {
  return new Date(Date.parse(`${hoy}T12:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
}

/** "▲ 5,0" / "▼ 2,5" / "= igual" (mejor o peor según la meta). */
export function textoCambio(cambio, meta) {
  if (cambio == null) return null;
  if (cambio === 0) return { texto: "= igual que la semana anterior", mejor: null };
  const sube = cambio > 0;
  return { texto: `${sube ? "▲" : "▼"} ${Math.abs(cambio).toLocaleString("es-AR")} puntos contra la semana anterior`, mejor: meta?.menor ? !sube : sube };
}

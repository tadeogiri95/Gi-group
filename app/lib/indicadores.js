// app/lib/indicadores.js — Indicadores de gestión, K1 (28/12, pedido de
// Tadeo: "verdaderos KPI, no lo que entró, salió o está en curso").
//
// Un indicador no es un conteo: tiene una META (se cambia por empresa; de
// entrada, la de una Pyme del rubro o la del Budget), un COLOR según la meta,
// la TENDENCIA de las últimas semanas y los CULPABLES (lo que más lo empuja,
// cada uno con dónde mirarlo). Las metas quedan en config_sistema
// "indicadores_metas", sin migración.
//
// K1 trae al Inicio dos que ya calculaba el Panel de control
// (panelProduccion.js), sobre semanas COMPLETAS (la semana en curso todavía no
// dice nada):
//   P2 Producción a tiempo   OT que terminaron fábrica hasta su límite.
//   P4 Plan cumplido         lo planificado que se hizo.
// (Tadeo, 28/12: sin P5 a P8.)
// K2 suma P1, margen de contribución por OT, por mes (margenContribucion.js;
// 31/12: el mismo del mes de Finanzas abierto por OT, solo para el Dueño). K3 suma P3, horas
// reales contra presupuestadas de las OT cerradas, por mes (rendimientoHoras.js).
import { semaforo } from "./panelProduccion";
import { textoMetodo } from "./margenContribucion";

export const CLAVE_METAS = "indicadores_metas";

/** Las metas de base. menor: mejor cuanto más bajo. */
export const METAS_BASE = {
  entregas: { bien: 90, atencion: 75 },
  plan: { bien: 90, atencion: 75 },
  margen: { bien: 53.3, atencion: 45 },
  // K3: horas reales ÷ presupuestadas; más es peor
  horas: { bien: 110, atencion: 125, menor: true },
  // K4 (Finanzas; indicadoresFinanzas.js). tope: hasta cuánto se puede poner
  equilibrio: { bien: 110, atencion: 100, tope: 300 },
  mc: { bien: 53.3, atencion: 45 },
  // 29/12: EBITDA = el neto (14,7 / 7) antes de ganancias, intereses y amortizaciones
  ebitda: { bien: 25, atencion: 14 },
  neto: { bien: 14.7, atencion: 7 },
  fijos: { bien: 105, atencion: 115, menor: true },
  // K5 (indicadoresCaja.js), en días
  caja: { bien: 30, atencion: 15, tope: 365 },
  cobro: { bien: 45, atencion: 60, menor: true, tope: 365 },
  pago: { bien: 45, atencion: 30, tope: 365 },
  stock: { bien: 30, atencion: 60, menor: true, tope: 365 },
  ciclo: { bien: 30, atencion: 60, menor: true, tope: 365 },
};

export const INDICADORES = {
  entregas: { titulo: "Producción a tiempo", pregunta: "¿Terminamos de fabricar antes del límite?", unidad: "%", destino: "proyectos:panel" },
  plan: { titulo: "Plan cumplido", pregunta: "¿Hicimos lo que planificamos?", unidad: "%", destino: "proyectos:panel" },
  margen: { titulo: "Margen de contribución por OT", pregunta: "¿Cada OT deja lo presupuestado para pagar la estructura?", unidad: "%", destino: "proyectos:reportes" },
  horas: { titulo: "Horas reales contra presupuestadas", pregunta: "¿La gente tarda lo que presupuestamos? 100 % es justo lo presupuestado.", unidad: "%", destino: "proyectos:reportes" },
  equilibrio: { titulo: "Avance contra el punto de equilibrio", pregunta: "¿Este mes vamos a entregar lo que hace falta para no perder? 100 % es justo el equilibrio.", unidad: "%", destino: "finanzas:fin-resultados" },
  mc: { titulo: "Margen de contribución del mes", pregunta: "¿Cuánto deja cada peso entregado para pagar los gastos fijos?", unidad: "%", destino: "finanzas:fin-resultados" },
  ebitda: { titulo: "EBITDA", pregunta: "¿Cuánto deja la operación sobre lo entregado, antes de intereses, impuesto a las ganancias y amortizaciones?", unidad: "%", destino: "finanzas:fin-resultados" },
  neto: { titulo: "Resultado neto", pregunta: "¿Cuánto ganamos sobre lo entregado, después de todo?", unidad: "%", destino: "finanzas:fin-resultados" },
  caja: { titulo: "Días de caja", pregunta: "¿Cuántos días aguanta la plata en caja y bancos sin cobrar nada, al ritmo de gasto de los últimos meses?", unidad: "días", destino: "finanzas:fin-flujo" },
  cobro: { titulo: "Días de cobro", pregunta: "¿Cuántos días tardan los clientes en pagar lo entregado?", unidad: "días", destino: "finanzas:fin-cuentas" },
  pago: { titulo: "Días de pago", pregunta: "¿Cuántos días tardamos en pagarles a los proveedores?", unidad: "días", destino: "finanzas:fin-patrimonio" },
  stock: { titulo: "Días de stock", pregunta: "¿Para cuántos días de producción alcanza el stock valuado?", unidad: "días", destino: "finanzas:fin-patrimonio" },
  ciclo: { titulo: "Ciclo de caja", pregunta: "¿Cuántos días pasan desde que pagamos los materiales hasta que cobramos? Stock + cobro − pago.", unidad: "días", destino: "finanzas:fin-patrimonio" },
  fijos: { titulo: "Gastos fijos contra lo esperado", pregunta: "¿Los gastos fijos se fueron de lo esperado? 100 % es justo lo esperado.", unidad: "%", destino: "finanzas:fin-resultados" },
};

/** Los indicadores de cada sección del Inicio. */
export const GRUPO_FINANZAS = ["equilibrio", "mc", "ebitda", "neto", "fijos", "caja", "cobro", "pago", "stock", "ciclo"];

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const redondear = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** Hasta cuánto se puede poner una meta (en %). */
export const topeMeta = (m) => m?.tope ?? (m?.menor ? 300 : 100);

/** Las metas guardadas, limpias, encima de las de base. */
export function metasDe(guardadas) {
  const out = {};
  for (const [id, base] of Object.entries(METAS_BASE)) {
    const g = guardadas && typeof guardadas === "object" ? guardadas[id] : null;
    const bien = num(g?.bien), atencion = num(g?.atencion);
    const tope = topeMeta(base);
    out[id] = bien != null && atencion != null && bien >= 0 && bien <= tope && atencion >= 0 && atencion <= tope && (base.menor ? atencion >= bien : atencion <= bien)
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

const valorDe = {
  entregas: (s) => s.entregas?.produccion?.pct ?? null,
  plan: (s) => s.plan?.cumplimiento ?? null,
};

const culpablesDe = {
  entregas: (s) => (s.entregas?.produccion?.tarde || []).slice(0, 3).map((f) => ({
    texto: `OT ${f.ot}${f.cliente ? ` · ${f.cliente}` : ""}`, detalle: `${f.diasTarde} ${f.diasTarde === 1 ? "día" : "días"} tarde`,
  })),
  plan: () => [],
};

const baseDe = {
  entregas: (s) => {
    const p = s.entregas?.produccion;
    return p?.conFecha ? `${p.aTiempo} de ${p.conFecha} OT` : "Ninguna OT terminó fábrica";
  },
  plan: (s) => (s.plan?.procesosPlanificados ? `${s.plan.procesosCumplidos} de ${s.plan.procesosPlanificados} procesos` : "Sin plan confirmado"),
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
  return ["entregas", "plan"].map((id) => {
    const serie = semanas.map((s) => ({ desde: s.desde, valor: valorDe[id](s) }));
    const valor = serie[serie.length - 1].valor;
    const anterior = [...serie.slice(0, -1)].reverse().find((x) => x.valor != null)?.valor ?? null;
    return {
      id, ...INDICADORES[id], valor, meta: m[id], color: semaforo(valor, m[id]), serie,
      cambio: valor != null && anterior != null ? redondear(valor - anterior) : null,
      base: baseDe[id](ultima), culpables: culpablesDe[id](ultima), semana: { desde: ultima.desde, hasta: ultima.hasta },
      periodo: "semana", periodoTexto: `Semana del ${corta(ultima.desde)} al ${corta(ultima.hasta)}`,
    };
  });
}

const corta = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m) => MESES[Number(m.slice(5, 7)) - 1] || m;

/**
 * Una tarjeta mensual: se muestra el último mes con dato.
 */
function mensual(id, meses, metas) {
  const m = metasDe(metas)[id];
  const serie = meses.map((x) => ({ desde: x.mes, valor: x.valor }));
  const i = meses.map((x) => x.valor != null).lastIndexOf(true);
  const ultimo = i >= 0 ? meses[i] : meses[meses.length - 1];
  const valor = i >= 0 ? meses[i].valor : null;
  const anterior = i > 0 ? [...meses.slice(0, i)].reverse().find((x) => x.valor != null)?.valor ?? null : null;
  const nombre = nombreMes(ultimo.mes);
  return {
    ultimo,
    tarjeta: {
      id, ...INDICADORES[id], valor, meta: m, color: semaforo(valor, m), serie,
      cambio: valor != null && anterior != null ? redondear(valor - anterior) : null,
      periodo: "mes", periodoTexto: `${nombre[0].toUpperCase()}${nombre.slice(1)} ${ultimo.mes.slice(0, 4)}`,
    },
  };
}

/**
 * P1: la tarjeta del margen de contribución por OT desde margenPorOtDelEstado
 * (31/12: el mismo margen del mes de Finanzas, abierto por OT; misma meta que
 * el de Finanzas, "mc"). Se muestra el último mes terminado.
 */
export function indicadorMargen(meses = [], metas = METAS_BASE, metodo = null) {
  if (!meses.length) return null;
  const m = metasDe(metas);
  const { ultimo, tarjeta } = mensual("margen", meses, { ...m, margen: m.mc });
  const estimadas = ultimo.estimadas ? ` (${ultimo.estimadas} con valor estimado)` : "";
  const otros = ultimo.otrosPct != null ? ` (${ultimo.otrosPct.toLocaleString("es-AR")} % de lo entregado)` : "";
  const sinPrecio = ultimo.sinPrecioArt ? ` · Ojo: ${ultimo.sinPrecioArt} artículo${ultimo.sinPrecioArt === 1 ? "" : "s"} de estas OT no tiene${ultimo.sinPrecioArt === 1 ? "" : "n"} precio y cuenta${ultimo.sinPrecioArt === 1 ? "" : "n"} $ 0` : "";
  const cuantas = ultimo.ots + ultimo.estimadas;
  return {
    ...tarjeta,
    base: (cuantas
      ? `Es el mismo margen del mes de Finanzas, abierto por OT: ${cuantas} OT entregadas${estimadas}. A cada una se le restan sus materiales y lo cargado a ella; los demás costos variables del mes (terceros, costos de fábrica, impuestos y comisiones${otros}) se reparten según lo que entregó cada una. La mano de obra no`
      : "Ninguna OT entregada en el mes")
      + (metodo ? `. ${textoMetodo(metodo)}` : "") + sinPrecio,
    tituloCulpables: "Las OT con menor margen (las que lo bajan)",
    culpables: ultimo.peores.map((o) => ({ texto: `OT ${o.ot}${o.cliente ? ` · ${o.cliente}` : ""}`, detalle: `${o.pct.toLocaleString("es-AR")} %${o.estimada ? " (valor estimado)" : ""}` })),
  };
}

const horasTxt = (h) => `${Number(h).toLocaleString("es-AR", { maximumFractionDigits: 1 })} h`;

/** P3 (K3): la tarjeta de horas reales contra presupuestadas desde rendimientoPorMes. */
export function indicadorHoras(meses = [], metas = METAS_BASE) {
  if (!meses.length) return null;
  const { ultimo, tarjeta } = mensual("horas", meses, metas);
  const sinDato = ultimo.etapasSinDato ? ` · ${ultimo.etapasSinDato} ${ultimo.etapasSinDato === 1 ? "etapa" : "etapas"} sin escaneos quedan aparte (sin dato)` : "";
  const afuera = `${ultimo.sinHoras ? ` · ${ultimo.sinHoras} sin horas presupuestadas o reales quedan afuera` : ""}${sinDato}`;
  const etapa = ultimo.etapas.find((x) => x.demas > 0);
  return {
    ...tarjeta,
    base: ultimo.conHoras
      ? `${ultimo.conHoras} OT cerradas: ${horasTxt(ultimo.reales)} reales contra ${horasTxt(ultimo.presupuestadas)} presupuestadas${etapa ? `. La etapa que más se pasó: ${etapa.nombre}, ${horasTxt(etapa.demas)} de más (${etapa.pct} %)` : ""}${afuera}`
      : `Ninguna OT cerrada con horas${afuera}`,
    culpables: ultimo.peores.map((o) => ({ texto: `OT ${o.ot}${o.cliente ? ` · ${o.cliente}` : ""}`, detalle: `${horasTxt(o.demas)} de más (${o.pct} %)` })),
  };
}

/** La fecha para pedir el panel: un día de la semana pasada (la última completa). */
export function fechaSemanaPasada(hoy) {
  return new Date(Date.parse(`${hoy}T12:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
}

/** "▲ 5,0" / "▼ 2,5" / "= igual" (mejor o peor según la meta). */
export function textoCambio(cambio, meta, periodo = "semana", unidad = "%") {
  if (cambio == null) return null;
  const que = unidad === "días" ? (Math.abs(cambio) === 1 ? "día" : "días") : "puntos";
  const antes = periodo === "mes" ? "el mes anterior" : "la semana anterior";
  if (cambio === 0) return { texto: `= igual que ${antes}`, mejor: null };
  const sube = cambio > 0;
  return { texto: `${sube ? "▲" : "▼"} ${Math.abs(cambio).toLocaleString("es-AR")} ${que} contra ${antes}`, mejor: meta?.menor ? !sube : sube };
}

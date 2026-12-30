// app/lib/indicadoresFinanzas.js — K4 (28/12, pedido de Tadeo: "verdaderos
// KPI de finanzas"): las tarjetas de Finanzas del Inicio. Salen de los mismos
// números del Estado de Resultados (/api/finanzas/resultados) y de su tablero
// "Equilibrio y márgenes" (finanzasEquilibrio.js, con la marca Variable/Fijo
// de cada rubro), y del presupuesto si está cargado (fin_presupuesto).
//
//   F1 Avance contra el punto de equilibrio: lo entregado en el mes en curso
//      proyectado a fin de mes (lo entregado ÷ la parte del mes que pasó),
//      sobre el punto de equilibrio del mes. El equilibrio es el del
//      presupuesto de ese mes; sin presupuesto, el de los últimos 3 meses
//      cerrados (fijos ÷ % de margen de contribución).
//   F2 Margen de contribución del mes: (entregas − variables) ÷ entregas del
//      último mes cerrado. Lo empujan los variables más grandes.
//   EBITDA (29/12, pedido de Tadeo, va antes del neto): resultado neto +
//      impuesto a las ganancias + resultados financieros (intereses y gastos
//      de banco, neto de lo ganado en plazos fijos) + amortizaciones (la
//      línea CMV_CIF_DEP, "Amortizaciones del Ejercicio"), sobre las
//      entregas, del último mes cerrado.
//   F3 Resultado neto: después del impuesto a las ganancias, sobre las
//      entregas, del último mes cerrado.
//   F8 Gastos fijos contra lo esperado: los fijos del último mes cerrado
//      sobre los del presupuesto de ese mes; sin presupuesto, sobre el
//      promedio de los 3 meses anteriores. Lo empujan los rubros que más
//      subieron.
// Solo meses cerrados para F2, F3 y F8: un mes a medias no dice nada.
import { equilibrio, partidasPresupuesto, partidasReales } from "./finanzasEquilibrio";
import { avanceDelMes, itemsPresupuesto } from "./finanzasPresupuesto";
import { comportamientoDe, RUBROS_COSTO, VARIABLE } from "./finanzasComportamiento";
import { INDICADORES, metasDe, METAS_BASE } from "./indicadores";
import { mesesHasta } from "./margenContribucion";
import { semaforo } from "./panelProduccion";

/** Cuántos meses se leen (los 6 que se muestran y 3 antes, para comparar). */
export const MESES_LEIDOS = 9;
export const MESES_VISTOS = 6;

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m) => { const n = MESES[Number(String(m).slice(5, 7)) - 1] || m; return `${n[0].toUpperCase()}${n.slice(1)} ${String(m).slice(0, 4)}`; };
const r1 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
const hay = (n) => Math.abs(Number(n) || 0) >= 0.01;
/** $ en millones, corto: "$ 228,4 M". */
export const millones = (v) => `$ ${((Number(v) || 0) / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
const NOMBRE_RUBRO = new Map(RUBROS_COSTO.map((r) => [r.clave, r.nombre]));
const SIN_RUBRO = new Set(["ING", "OTR", "GAN"]);

/** Los meses que se le piden al Estado de Resultados. */
export const mesesFinanzas = (hoy) => mesesHasta(hoy, MESES_LEIDOS);

/** Costo por rubro de cada mes (solo secciones de costo). */
function rubrosPorMes(partidas, n) {
  const out = Array.from({ length: n }, () => new Map());
  for (const p of partidas || []) {
    if (p.i == null || p.i < 0 || p.i >= n || SIN_RUBRO.has(p.niif) || !NOMBRE_RUBRO.has(p.rubro)) continue;
    out[p.i].set(p.rubro, (out[p.i].get(p.rubro) || 0) + p.v);
  }
  return out;
}

/** Amortizaciones: la línea CMV_CIF_DEP (en el presupuesto, el código). */
const esAmortizacion = (codigo) => /^CMV_CIF_DEP/i.test(String(codigo || ""));

/** Por mes, lo que se suma al resultado antes de ganancias para el EBITDA: financieros y amortizaciones. */
function sumandosEbitda(lineas, n) {
  const fin = Array.from({ length: n }, () => 0);
  const amo = Array.from({ length: n }, () => 0);
  for (const l of lineas) {
    const dest = l.niif === "FIN" ? fin : esAmortizacion(l.codigo) ? amo : null;
    if (!dest) continue;
    (l.valores || []).forEach((v, i) => { if (i < n) dest[i] += Number(v) || 0; });
  }
  return { fin, amo };
}
const lineasReales = (res) => (res?.filas || []).filter((f) => f.tipo === "linea").map((f) => ({ niif: f.seccion, codigo: f.linea, valores: f.valores }));
function lineasPresupuesto(meses, renglones, n) {
  return itemsPresupuesto(meses, renglones).filter((x) => x.niif === "FIN" || esAmortizacion(x.codigo)).map((x) => {
    const valores = Array.from({ length: n }, () => 0);
    valores[x.i] = x.v;
    return { niif: x.niif, codigo: x.codigo, valores };
  });
}

const tarjeta = (id, metas, serieCompleta, i, extra) => {
  const m = metas[id];
  const serie = serieCompleta.slice(-MESES_VISTOS);
  const valor = i >= 0 ? serieCompleta[i].valor : null;
  const anterior = i > 0 ? [...serieCompleta.slice(0, i)].reverse().find((x) => x.valor != null)?.valor ?? null : null;
  return {
    id, ...INDICADORES[id], valor, meta: m, color: semaforo(valor, m), serie,
    cambio: valor != null && anterior != null ? r1(valor - anterior) : null,
    periodo: "mes", ...extra,
  };
};

/**
 * @param {{ res: { meses: string[], filas: object[], config?: object }, renglones?: object[], metas?: object, hoy: string }} d
 *   res = la respuesta de /api/finanzas/resultados; renglones = fin_presupuesto de esos meses
 * @returns {object[]} las 5 tarjetas (las que tienen con qué calcularse)
 */
export function indicadoresFinanzas({ res, renglones = [], metas = METAS_BASE, hoy }) {
  const meses = res?.meses || [];
  const n = meses.length;
  if (!n) return [];
  const m = metasDe(metas);
  const marcas = res?.config?.comportamiento || {};
  const reales = partidasReales(res);
  const eq = equilibrio(reales, n, marcas).meses;
  const pp = renglones?.length ? partidasPresupuesto(meses, renglones) : [];
  const eqP = pp.length ? equilibrio(pp, n, marcas).meses : null;
  const conPpto = (i) => !!eqP && hay(eqP[i]?.entregas);
  const actual = String(hoy).slice(0, 7);
  const cerrado = (i) => meses[i] < actual && hay(eq[i].entregas);
  const ultimoCerrado = meses.map((_, i) => cerrado(i)).lastIndexOf(true);
  const rubros = rubrosPorMes(reales, n);
  const rubrosP = eqP ? rubrosPorMes(pp, n) : null;
  const out = [];

  // F1: el equilibrio de referencia de cada mes
  const tresAntes = (i) => [i - 3, i - 2, i - 1].filter((k) => k >= 0 && cerrado(k));
  const peReal = (i) => {
    const ks = tresAntes(i);
    if (!ks.length) return null;
    const ent = ks.reduce((s, k) => s + eq[k].entregas, 0);
    const mc = ks.reduce((s, k) => s + eq[k].mc, 0);
    const fij = ks.reduce((s, k) => s + eq[k].fijos, 0);
    return mc > 0 && ent > 0 ? (fij / ks.length) / (mc / ent) : null;
  };
  const peDe = (i) => (conPpto(i) && eqP[i].pe ? { pe: eqP[i].pe, fuente: "del presupuesto" } : (() => { const p = peReal(i); return p ? { pe: p, fuente: "de los 3 meses anteriores" } : null; })());
  const iAct = meses.indexOf(actual);
  const avance = iAct >= 0 ? avanceDelMes(actual, hoy) : 0;
  const entregasDe = (i) => (i === iAct ? (avance > 0 ? eq[i].entregas / avance : null) : (cerrado(i) ? eq[i].entregas : null));
  const serieEq = meses.map((mes, i) => {
    const ref = peDe(i);
    const e = entregasDe(i);
    return { desde: mes, valor: ref && e != null ? r1((e / ref.pe) * 100) : null };
  });
  if (iAct >= 0) {
    const ref = peDe(iAct);
    const proy = entregasDe(iAct);
    const dia = Number(String(hoy).slice(8, 10));
    out.push(tarjeta("equilibrio", m, serieEq, iAct, {
      periodoTexto: `${nombreMes(actual)}, proyectado con ${dia} ${dia === 1 ? "día" : "días"} del mes`,
      base: ref ? `Equilibrio ${millones(ref.pe)} por mes (${ref.fuente}). La proyección es lo entregado hasta hoy ÷ la parte del mes que pasó` : "Sin meses cerrados ni presupuesto para saber el punto de equilibrio",
      culpables: ref ? [
        { texto: "Entregado hasta hoy", detalle: millones(eq[iAct].entregas) },
        { texto: "Proyección a fin de mes", detalle: millones(proy) },
        proy >= ref.pe ? { texto: "Por encima del equilibrio", detalle: millones(proy - ref.pe) } : { texto: "Falta para el equilibrio", detalle: millones(ref.pe - proy) },
      ] : [],
    }));
  }

  if (ultimoCerrado < 0) return out;
  const u = ultimoCerrado;
  const periodoTexto = nombreMes(meses[u]);
  const deVentas = (v) => `${r1((v / eq[u].entregas) * 100).toLocaleString("es-AR")} % de lo entregado`;

  // F2
  const serieMc = meses.map((mes, i) => ({ desde: mes, valor: cerrado(i) ? eq[i].mc_pct : null }));
  const variables = [...rubros[u]].filter(([r, v]) => comportamientoDe(r, marcas) === VARIABLE && v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  out.push(tarjeta("mc", m, serieMc, u, {
    periodoTexto,
    base: `Entregas ${millones(eq[u].entregas)} menos costos variables ${millones(eq[u].variables)}, sobre las entregas${conPpto(u) && eqP[u].mc_pct != null ? `. Presupuesto: ${eqP[u].mc_pct.toLocaleString("es-AR")} %` : ""}`,
    culpables: variables.map(([r, v]) => ({ texto: NOMBRE_RUBRO.get(r), detalle: deVentas(v) })),
  }));

  // EBITDA: al resultado antes de ganancias se le devuelven financieros y amortizaciones (quedan afuera)
  const se = sumandosEbitda(lineasReales(res), n);
  const ebitdaDe = (e, i, s) => e[i].rai + s.fin[i] + s.amo[i];
  const pctDe = (v, ent) => (hay(ent) ? r1((v / ent) * 100) : null);
  const serieEbitda = meses.map((mes, i) => ({ desde: mes, valor: cerrado(i) ? pctDe(ebitdaDe(eq, i, se), eq[i].entregas) : null }));
  const ebitdaU = ebitdaDe(eq, u, se);
  const conPct = (v) => `${millones(v)} (${deVentas(v)})`;
  const ebitdaP = conPpto(u) ? pctDe(ebitdaDe(eqP, u, sumandosEbitda(lineasPresupuesto(meses, renglones, n), n)), eqP[u].entregas) : null;
  out.push(tarjeta("ebitda", m, serieEbitda, u, {
    periodoTexto,
    // 30/12: es el Resultado operativo (EBIT) del Estado de Resultados más las amortizaciones
    base: `Resultado operativo del Estado de Resultados ${millones(ebitdaU - se.amo[u])} más amortizaciones ${millones(se.amo[u])} = ${millones(ebitdaU)}, sobre las entregas. No cuenta el resultado financiero (ganancia o pérdida) ni el impuesto a las ganancias. Resultado neto: ${millones(eq[u].neto)}${ebitdaP != null ? `. Presupuesto: ${ebitdaP.toLocaleString("es-AR")} %` : ""}`,
    // 30/12 (Tadeo): no "lo empujan": es lo que queda afuera del EBITDA
    tituloCulpables: "Lo que no se cuenta (sí está en el resultado neto)",
    culpables: [
      ...(hay(se.amo[u]) ? [{ texto: "Amortizaciones", detalle: conPct(se.amo[u]) }] : []),
      ...(hay(se.fin[u]) ? [{ texto: se.fin[u] > 0 ? "Pérdida financiera (intereses y gastos de banco, menos lo ganado)" : "Ganancia financiera (plazos fijos y FCI, menos intereses y gastos de banco)", detalle: conPct(Math.abs(se.fin[u])) }] : []),
      ...(hay(eq[u].ganancias) ? [{ texto: "Impuesto a las ganancias", detalle: conPct(eq[u].ganancias) }] : []),
    ],
  }));

  // F3
  const serieNeto = meses.map((mes, i) => ({ desde: mes, valor: cerrado(i) ? eq[i].rentabilidad_neta : null }));
  out.push(tarjeta("neto", m, serieNeto, u, {
    periodoTexto,
    base: `Resultado después del impuesto a las ganancias ${millones(eq[u].neto)}, sobre las entregas${conPpto(u) && eqP[u].rentabilidad_neta != null ? `. Presupuesto: ${eqP[u].rentabilidad_neta.toLocaleString("es-AR")} %` : ""}`,
    culpables: [
      { texto: "Margen de contribución", detalle: `${(eq[u].mc_pct ?? 0).toLocaleString("es-AR")} %` },
      { texto: "Gastos fijos", detalle: deVentas(eq[u].fijos) },
      ...(hay(eq[u].ganancias) ? [{ texto: "Impuesto a las ganancias", detalle: deVentas(eq[u].ganancias) }] : []),
    ],
  }));

  // F8: contra el presupuesto o el promedio de los 3 meses anteriores
  const refFijos = (i) => {
    if (conPpto(i) && hay(eqP[i].fijos)) return { v: eqP[i].fijos, rubros: rubrosP[i], fuente: "el presupuesto" };
    const ks = tresAntes(i);
    if (!ks.length) return null;
    const prom = new Map();
    for (const k of ks) for (const [r, v] of rubros[k]) prom.set(r, (prom.get(r) || 0) + v / ks.length);
    const v = ks.reduce((s, k) => s + eq[k].fijos, 0) / ks.length;
    return hay(v) ? { v, rubros: prom, fuente: `el promedio de ${ks.length === 1 ? "el mes anterior" : `los ${ks.length} meses anteriores`}` } : null;
  };
  const serieFijos = meses.map((mes, i) => { const ref = cerrado(i) ? refFijos(i) : null; return { desde: mes, valor: ref && ref.v > 0 ? r1((eq[i].fijos / ref.v) * 100) : null }; });
  const ref = refFijos(u);
  if (ref) {
    const subas = [...rubros[u]].filter(([r]) => comportamientoDe(r, marcas) !== VARIABLE)
      .map(([r, v]) => ({ r, dif: v - (ref.rubros.get(r) || 0), base: ref.rubros.get(r) || 0 }))
      .filter((x) => x.dif >= 1).sort((a, b) => b.dif - a.dif).slice(0, 3);
    out.push(tarjeta("fijos", m, serieFijos, u, {
      periodoTexto,
      base: `Fijos ${millones(eq[u].fijos)} contra ${millones(ref.v)} de ${ref.fuente}`,
      culpables: subas.map((x) => ({ texto: NOMBRE_RUBRO.get(x.r), detalle: `+${millones(x.dif)}${x.base > 0 ? ` (+${r1((x.dif / x.base) * 100).toLocaleString("es-AR")} %)` : ""}` })),
    }));
  }
  return out;
}

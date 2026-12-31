// app/lib/finanzasEquilibrio.js — Budget 2027, parte 4 (13/12, pedido de
// Tadeo): el tablero "Equilibrio y márgenes" del Estado de Resultados, real y
// presupuestado, con la marca Variable/Fijo de cada rubro
// (finanzasComportamiento.js).
//
//   - Entregas = la sección de ingresos por entregas (con descuentos y notas
//     de crédito).
//   - Costos variables = los rubros marcados Variable. Margen de
//     contribución = entregas − variables (y su % sobre las entregas).
//   - Costos fijos = todo lo demás antes del impuesto a las ganancias, neto
//     de los otros ingresos (alquileres, intereses ganados), como el Budget.
//   - Punto de equilibrio = fijos ÷ % de margen de contribución: lo que hay
//     que entregar para no ganar ni perder. Por semana = mensual × 12 ÷ 52.
//   - Margen de seguridad = cuánto se puede caer lo entregado antes de
//     llegar al equilibrio (en % de las entregas).
//   - Rentabilidad sobre precio = resultado ÷ entregas, antes y después del
//     impuesto a las ganancias.
//   - Tramos del bono (14/12, configurables; finanzasBonos.js): lo que hay
//     que entregar para que el resultado antes de ganancias sea el % del
//     tramo = fijos ÷ (% MC − % del tramo), y cuánto es el bono ahí (ese % de
//     las entregas). El bono del lapso es el del tramo más alto alcanzado.
//   - 14/12 (pedido de Tadeo): el bono se decide MES POR MES. Cada mes es
//     independiente y tiene que llegar al tramo por sí solo; el bono del
//     lapso es la suma de los bonos de cada mes (no el del lapso entero).
//     Cada mes dice además cuál es el próximo tramo y cuánto le faltó.
//   - 14/12 (pedido de Tadeo): los tramos se miden con la rentabilidad NETA
//     (después del impuesto a las ganancias). Para las entregas necesarias,
//     el % del tramo se lleva a "antes de ganancias" con la tasa del período
//     (ganancias ÷ resultado): fijos ÷ (% MC − % tramo ÷ (1 − tasa)). Si el
//     período no tiene ganancias anotadas, se usa la tasa del lapso.
import { SECCIONES_NIIF } from "./finanzasResultados";
import { comportamientoDe, VARIABLE } from "./finanzasComportamiento";
import { itemsPresupuesto } from "./finanzasPresupuesto";
import { BONOS_DE_ENTRADA } from "./finanzasBonos";

export const SEMANAS_POR_MES = 52 / 12;

export const INGRESO = new Set(SECCIONES_NIIF.filter((s) => s.ingreso).map((s) => s.id));
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const r1 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 1000) / 10);

/** Los renglones del estado real como partidas { i, niif, rubro, v }. */
export function partidasReales(estado) {
  const out = [];
  for (const f of estado?.filas || []) {
    if (f.tipo !== "linea") continue;
    (f.valores || []).forEach((v, i) => out.push({ i, niif: f.seccion, rubro: `${f.origen}_${f.grupo}`, v: Number(v) || 0 }));
  }
  return out;
}

/** Los renglones del presupuesto de esos meses como partidas. */
export function partidasPresupuesto(meses, renglones) {
  return itemsPresupuesto(meses, renglones).map((x) => ({ i: x.i, niif: x.niif, rubro: `${x.origen}_${x.grupo}`, v: x.v }));
}

/** Los indicadores de un conjunto de importes (un mes o todo el lapso). */
export function indicadores({ entregas, variables, fijos, ganancias, meses = 1, tramos = BONOS_DE_ENTRADA, tasaGanancias = 0 }) {
  const mc = entregas - variables;
  const mcPct = Math.abs(entregas) >= 0.01 ? mc / entregas : null;
  const pe = mcPct != null && mcPct > 0 ? fijos / mcPct : null;
  const rai = mc - fijos;
  const neto = rai - ganancias;
  const conVentas = (n) => (Math.abs(entregas) >= 0.01 ? n / entregas : null);
  return {
    entregas: r2(entregas),
    variables: r2(variables),
    mc: r2(mc),
    mc_pct: r1(mcPct),
    variables_pct: r1(conVentas(variables)),
    fijos: r2(fijos),
    pe: pe == null ? null : r2(pe),
    pe_mes: pe == null ? null : r2(pe / meses),
    pe_semana: pe == null ? null : r2(pe / meses / SEMANAS_POR_MES),
    margen_seguridad: pe == null ? null : r1(conVentas(entregas - pe)),
    rai: r2(rai),
    rentabilidad: r1(conVentas(rai)),
    ganancias: r2(ganancias),
    neto: r2(neto),
    rentabilidad_neta: r1(conVentas(neto)),
    ...bonos(),
  };
  function bonos() {
    // La rentabilidad neta (después de ganancias) es la que define el tramo
    const rent = conVentas(neto);
    const tasa = rai > 0 && ganancias > 0 ? ganancias / rai : Number(tasaGanancias) || 0;
    const lista = tramos.map((t) => {
      const falta = mcPct != null && tasa < 1 ? mcPct - t.rentabilidad / 100 / (1 - tasa) : null;
      const ventas = falta != null && falta > 0 ? fijos / falta : null;
      return {
        rentabilidad: t.rentabilidad, bono: t.bono,
        entregas: ventas == null ? null : r2(ventas),
        entregas_mes: ventas == null ? null : r2(ventas / meses),
        bono_mes: ventas == null ? null : r2((ventas / meses) * t.bono / 100),
        alcanzado: rent != null && rent * 100 >= t.rentabilidad - 1e-9,
      };
    });
    const tramo = [...lista].reverse().find((t) => t.alcanzado) || null;
    const prox = lista.find((t) => !t.alcanzado) || null;
    const siguiente = prox && {
      rentabilidad: prox.rentabilidad, bono: prox.bono, entregas: prox.entregas,
      falta: prox.entregas == null ? null : r2(Math.max(prox.entregas - entregas, 0)),
    };
    return { tramos: lista, bono_tramo: tramo ? tramo.rentabilidad : null, bono_pct: tramo ? tramo.bono : 0, bono_monto: tramo ? r2(entregas * tramo.bono / 100) : 0, siguiente };
  }
}

/**
 * Por mes y del lapso: { meses: [indicadores…], total: indicadores, hay }.
 * marcas = config.comportamiento (lo guardado; lo demás, de entrada).
 */
export function equilibrio(partidas, cantMeses, marcas = {}, tramos = BONOS_DE_ENTRADA) {
  const cero = () => Array.from({ length: cantMeses }, () => 0);
  const ent = cero(); const vari = cero(); const fij = cero(); const gan = cero();
  for (const p of partidas || []) {
    if (p.i == null || p.i < 0 || p.i >= cantMeses) continue;
    if (p.niif === "ING") { ent[p.i] += p.v; continue; }
    const costo = INGRESO.has(p.niif) ? -p.v : p.v;
    if (p.niif === "GAN") gan[p.i] += costo;
    else if (comportamientoDe(p.rubro, marcas) === VARIABLE) vari[p.i] += costo;
    else fij[p.i] += costo;
  }
  const suma = (a) => a.reduce((s, x) => s + x, 0);
  // La tasa de ganancias del lapso, para los meses sin ganancias anotadas
  const raiLapso = suma(ent) - suma(vari) - suma(fij);
  const tasaGanancias = raiLapso > 0 && suma(gan) > 0 ? suma(gan) / raiLapso : 0;
  const meses = ent.map((_, i) => indicadores({ entregas: ent[i], variables: vari[i], fijos: fij[i], ganancias: gan[i], tramos, tasaGanancias }));
  const lapso = indicadores({ entregas: suma(ent), variables: suma(vari), fijos: suma(fij), ganancias: suma(gan), meses: cantMeses || 1, tramos });
  // El bono se decide mes por mes: el del lapso es la suma de los meses.
  const bonoMeses = meses.reduce((s, m) => s + m.bono_monto, 0);
  const total = {
    ...lapso,
    bono_monto: r2(bonoMeses),
    bono_meses: meses.filter((m) => m.bono_tramo != null).length,
    bono_pct: Math.abs(lapso.entregas) >= 0.01 ? r1(bonoMeses / lapso.entregas) : 0,
    bono_tramo: null,
    siguiente: null,
    // Cuántos meses alcanzaron cada tramo (los tramos del lapso son el promedio por mes)
    tramos: lapso.tramos.map((t, k) => ({ ...t, alcanzado: false, meses_alcanzado: meses.filter((m) => m.tramos[k]?.alcanzado).length })),
  };
  return { meses, total, hay: (partidas || []).some((p) => Math.abs(p.v) >= 0.01) };
}

/**
 * 14/12 (pedido de Tadeo): simulador del mes. La base sale de un conjunto de
 * meses (los reales cerrados del lapso, o el presupuesto): promedio de
 * entregas por mes, % de costos variables sobre entregas, fijos por mes y
 * cuánto se lleva el impuesto a las ganancias del resultado.
 * `meses` = indicadores de cada mes; `usar` = índices de los meses a promediar.
 */
export function baseSimulacion(meses, usar) {
  const lista = (usar || meses.map((_, i) => i)).map((i) => meses[i]).filter(Boolean);
  if (!lista.length) return null;
  const s = (k) => lista.reduce((t, m) => t + (Number(m[k]) || 0), 0);
  const entregas = s("entregas");
  if (Math.abs(entregas) < 0.01) return null;
  const rai = s("rai");
  return {
    meses: lista.length,
    entregas: r2(entregas / lista.length),
    variables_pct: Math.round((s("variables") / entregas) * 10000) / 100,
    fijos: r2(s("fijos") / lista.length),
    ganancias_pct: rai > 0 ? Math.round((s("ganancias") / rai) * 10000) / 100 : 0,
  };
}

/**
 * Cómo daría un mes con estas entregas: los mismos indicadores del tablero
 * (resultado, rentabilidad, equilibrio, margen de seguridad, bono del tramo
 * alcanzado y el próximo). Ganancias = su % sobre el resultado, solo si hay
 * ganancia.
 */
export function simularMes({ entregas, variables_pct, fijos, ganancias_pct = 0, tramos = BONOS_DE_ENTRADA }) {
  const e = Number(entregas) || 0;
  const variables = e * (Number(variables_pct) || 0) / 100;
  const f = Number(fijos) || 0;
  const rai = e - variables - f;
  const ganancias = rai > 0 ? rai * (Number(ganancias_pct) || 0) / 100 : 0;
  return indicadores({ entregas: e, variables, fijos: f, ganancias, meses: 1, tramos, tasaGanancias: (Number(ganancias_pct) || 0) / 100 });
}

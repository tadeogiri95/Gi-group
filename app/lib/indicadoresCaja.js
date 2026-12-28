// app/lib/indicadoresCaja.js — K5 (28/12, pedido de Tadeo): las tarjetas de
// la plata en el Inicio, en días. Como el Tablero del mes (tableroMes.js):
// saldos de la Situación patrimonial a cada fin de mes (y a hoy) contra lo de
// un mes promedio del Estado de Resultados (los 3 últimos meses cerrados).
//
//   F4 Días de caja   caja y bancos ÷ (variables + fijos del mes promedio) × 30,
//                     y la primera semana en rojo del flujo previsto.
//   F5 Días de cobro  créditos por ventas ÷ entregas del mes promedio × 30.
//   F6 Días de pago   deudas comerciales ÷ variables del mes promedio × 30.
//   F7 Días de stock  bienes de cambio ÷ variables del mes promedio × 30.
//   Ciclo de caja     stock + cobro − pago: los días que la plata está afuera.
import { equilibrio, partidasReales } from "./finanzasEquilibrio";
import { INDICADORES, metasDe, METAS_BASE } from "./indicadores";
import { millones, MESES_VISTOS } from "./indicadoresFinanzas";
import { semaforo } from "./panelProduccion";
import { DIAS_MES, finDeMesDe } from "./tableroMes";

export const CAJA = "01.01.01";
export const CREDITOS = "01.01.02";
export const STOCK = "01.01.04";
export const DEUDAS = "02.01.02";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m) => { const n = MESES[Number(String(m).slice(5, 7)) - 1] || m; return `${n[0].toUpperCase()}${n.slice(1)} ${String(m).slice(0, 4)}`; };
const corta = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const hay = (n) => Math.abs(Number(n) || 0) >= 0.01;

/** Las fechas de corte: el fin de cada mes cerrado de los que se ven y hoy. */
export function cortesDe(meses, hoy) {
  const actual = String(hoy).slice(0, 7);
  return meses.slice(-MESES_VISTOS).map((m) => (m < actual ? finDeMesDe(m) : String(hoy).slice(0, 10)));
}

/**
 * @param {{ res: object, cortes: { hasta: string, rubros: Record<string, number> }[], previsto?: { semanas: string[], saldo: number[] }|null, metas?: object, hoy: string }} d
 *   res = /api/finanzas/resultados; cortes = /api/finanzas/patrimonio?cortes=…; previsto = el de /api/finanzas/flujo
 * @returns {object[]} caja, cobro, pago, stock y ciclo (los que se pueden calcular)
 */
export function indicadoresCaja({ res, cortes = [], previsto = null, metas = METAS_BASE, hoy }) {
  const meses = res?.meses || [];
  if (!meses.length || !cortes.length) return [];
  const m = metasDe(metas);
  const eq = equilibrio(partidasReales(res), meses.length, res?.config?.comportamiento || {}).meses;
  const actual = String(hoy).slice(0, 7);
  const cerrado = (i) => meses[i] < actual && hay(eq[i].entregas);
  const porMes = new Map(cortes.map((c) => [c.hasta.slice(0, 7), c]));
  // El mes promedio para cada mes: los 3 últimos cerrados hasta ese (sin el mes en curso)
  const promedio = (i) => {
    const ks = [];
    for (let k = meses[i] < actual ? i : i - 1; k >= 0 && ks.length < 3; k--) if (cerrado(k)) ks.push(k);
    if (!ks.length) return null;
    const p = (f) => ks.reduce((s, k) => s + f(eq[k]), 0) / ks.length;
    return { entregas: p((x) => x.entregas), variables: p((x) => x.variables), gastos: p((x) => x.variables + x.fijos), meses: ks.length };
  };
  const dias = (saldo, base) => (base > 0 ? Math.round((saldo / base) * DIAS_MES) : null);
  const puntos = meses.map((mes, i) => {
    const c = porMes.get(mes);
    const pr = promedio(i);
    if (!c || !pr) return { mes, c, pr, v: {} };
    const r = (cod) => Number(c.rubros?.[cod]) || 0;
    const caja = dias(r(CAJA), pr.gastos);
    const cobro = dias(r(CREDITOS), pr.entregas);
    const pago = dias(Math.abs(r(DEUDAS)), pr.variables);
    const stock = r(STOCK) > 0 ? dias(r(STOCK), pr.variables) : null;
    const ciclo = cobro != null && pago != null ? (stock ?? 0) + cobro - pago : null;
    return { mes, c, pr, v: { caja, cobro, pago, stock, ciclo } };
  });
  const i = puntos.map((p) => !!(p.c && p.pr)).lastIndexOf(true);
  if (i < 0) return [];
  const u = puntos[i];
  const r = (cod) => Number(u.c.rubros?.[cod]) || 0;
  const periodoTexto = u.mes === actual ? `Hoy, ${corta(u.c.hasta)}` : `Fin de ${nombreMes(u.mes)}`;
  const base = `Contra un mes promedio de ${u.pr.meses === 1 ? "el último mes cerrado" : `los últimos ${u.pr.meses} meses cerrados`}`;

  const tarjeta = (id, extra) => {
    const serie = puntos.slice(-MESES_VISTOS).map((p) => ({ desde: p.mes, valor: p.v[id] ?? null }));
    const valor = u.v[id] ?? null;
    if (valor == null) return null;
    const anterior = [...puntos.slice(0, i)].reverse().find((p) => p.v[id] != null)?.v[id] ?? null;
    return { id, ...INDICADORES[id], valor, meta: m[id], color: semaforo(valor, m[id]), serie, cambio: anterior != null ? valor - anterior : null, periodo: "mes", periodoTexto, ...extra };
  };

  // La primera semana en rojo del flujo previsto
  const roja = previsto?.saldo?.findIndex((s) => s < 0) ?? -1;
  const semanaRoja = previsto?.semanas?.length
    ? (roja >= 0 ? { texto: "Primera semana en rojo", detalle: `la del ${corta(previsto.semanas[roja])} (${millones(previsto.saldo[roja])})` } : { texto: `Próximas ${previsto.semanas.length} semanas`, detalle: "ninguna en rojo" })
    : null;

  return [
    tarjeta("caja", {
      base: `${base}: ${millones(u.pr.gastos)} de gastos por mes (variables y fijos)${roja >= 0 ? ". En rojo porque el flujo previsto tiene una semana con saldo negativo" : ""}`,
      culpables: [{ texto: "En caja y bancos", detalle: millones(r(CAJA)) }, ...(semanaRoja ? [semanaRoja] : [])],
      ...(roja >= 0 ? { color: "mal" } : {}),
    }),
    tarjeta("cobro", { base: `${base}: ${millones(u.pr.entregas)} de entregas por mes`, culpables: [{ texto: "Los clientes deben", detalle: millones(r(CREDITOS)) }] }),
    tarjeta("pago", { base: `${base}: ${millones(u.pr.variables)} de costos variables por mes`, culpables: [{ texto: "Se les debe a proveedores", detalle: millones(Math.abs(r(DEUDAS))) }] }),
    tarjeta("stock", { base: `${base}: ${millones(u.pr.variables)} de costos variables por mes`, culpables: [{ texto: "Stock valuado en Finanzas", detalle: millones(r(STOCK)) }] }),
    tarjeta("ciclo", {
      base: "Días de stock + días de cobro − días de pago",
      culpables: [
        { texto: "Stock", detalle: `${u.v.stock ?? 0} días` },
        { texto: "Cobro", detalle: `${u.v.cobro} días` },
        { texto: "Pago", detalle: `− ${u.v.pago} días` },
      ],
    }),
  ].filter(Boolean);
}

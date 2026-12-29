// app/lib/indicadoresCaja.js — K5 (28/12, pedido de Tadeo): las tarjetas de
// la plata en el Inicio, en días. Como el Tablero del mes (tableroMes.js):
// saldos de la Situación patrimonial a cada fin de mes (y a hoy) contra lo de
// un mes promedio del Estado de Resultados (los 3 últimos meses cerrados).
//
//   F4 Días de caja   caja y bancos ÷ (variables + fijos del mes promedio) × 30,
//                     y la primera semana en rojo del flujo previsto. 29/12
//                     (pedido de Tadeo): solo las cajas y cuentas de banco de
//                     Tesorería, sin títulos, FCI, plazos fijos ni cheques, y
//                     la tarjeta lo dice.
//   F5 Días de cobro  lo que los clientes deben de lo YA ENTREGADO ÷ lo
//                     entregado en un mes promedio × 30 (29/12, pedido de
//                     Tadeo: con las entregas, no con las ventas del libro).
//                     Sale de las cuentas corrientes por OT (las de Finanzas →
//                     Cuentas corrientes): cada OT entregada con su IVA en su
//                     fecha de entrega, menos lo cobrado. Lo que un cliente
//                     pagó de más (seña de OT sin entregar) va aparte, no resta.
//   F6 Días de pago   lo que se les debe a proveedores ÷ lo comprado en un mes
//                     promedio × 30 (29/12, pedido de Tadeo: solo deuda real).
//                     Proveedor por proveedor, como su cuenta corriente: lo que
//                     está a favor nuestro (adelantos, acopio) va aparte y no
//                     resta, y los pagos que no dicen a qué proveedor se avisan.
//   F7 Días de stock  el inventario valorizado de Materiales ÷ los materiales
//                     de un mes promedio del Estado de Resultados × 30 (29/12,
//                     pedido de Tadeo: el stock es el de Materiales y el
//                     consumo, el del método elegido en Resultados: %,
//                     compras, necesidades o consumo). No el del libro, que
//                     suma las compras y nunca baja el consumo.
//   Ciclo de caja     stock + cobro − pago: los días que la plata está afuera.
import { equilibrio, partidasReales } from "./finanzasEquilibrio";
import { INDICADORES, metasDe, METAS_BASE } from "./indicadores";
import { millones, MESES_VISTOS } from "./indicadoresFinanzas";
import { semaforo } from "./panelProduccion";
import { DIAS_MES, finDeMesDe } from "./tableroMes";
import { factorIva } from "./finanzasOtClientes";

export const CAJA = "01.01.01";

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
 * Lo que los clientes deben de lo ya entregado al día `hasta` (29/12).
 * @param {{ nombre: string, ots: object[], cobros: object[] }[]} clientes los de /api/finanzas/ot-clientes
 * @returns {{ deben: number, adelantaron: number, mayores: { nombre: string, saldo: number }[] }}
 */
export function deudaDeEntregas(clientes = [], hasta = "") {
  let deben = 0;
  let adelantaron = 0;
  const lista = [];
  for (const c of clientes || []) {
    let s = 0;
    for (const o of c.ots || []) if (o.entregada && o.fecha && o.fecha <= hasta) s += (Number(o.valor) || 0) * factorIva(o);
    for (const x of c.cobros || []) if (x.fecha && x.fecha <= hasta) s -= Number(x.importe) || 0;
    if (s >= 0.01) { deben += s; lista.push({ nombre: c.nombre || "Sin nombre", saldo: s }); } else if (s <= -0.01) adelantaron -= s;
  }
  return { deben, adelantaron, mayores: lista.sort((a, b) => b.saldo - a.saldo).slice(0, 2) };
}

/** Los materiales de cada mes del Estado de Resultados (renglones CMV_MAT, con el método elegido). */
export function materialesPorMes(res) {
  const n = res?.meses?.length || 0;
  const out = Array.from({ length: n }, () => 0);
  for (const f of res?.filas || []) {
    if (f.tipo !== "linea" || f.origen !== "CMV" || f.grupo !== "MAT") continue;
    (f.valores || []).forEach((v, i) => { if (i < n) out[i] += Number(v) || 0; });
  }
  return out;
}

/** Lo entregado (con IVA) en un mes promedio de esos meses (AAAA-MM). */
export function entregasPorMes(clientes = [], meses = []) {
  if (!meses.length) return 0;
  const en = new Set(meses);
  let total = 0;
  for (const c of clientes || []) for (const o of c.ots || []) if (o.entregada && en.has(String(o.fecha).slice(0, 7))) total += (Number(o.valor) || 0) * factorIva(o);
  return total / meses.length;
}

/**
 * @param {{ res: object, cortes: { hasta: string, rubros: Record<string, number> }[], clientes?: object[]|null, inventario?: { fecha: string, total: number, sin_precio?: number, negativos?: number }[], previsto?: { semanas: string[], saldo: number[] }|null, metas?: object, hoy: string }} d
 *   res = /api/finanzas/resultados; cortes y compras = cortes y compras_por_mes de /api/finanzas/patrimonio?cortes=…; clientes = los de
 *   /api/finanzas/ot-clientes (sin ellos no hay días de cobro); inventario = /api/stock/inventario?cortes=…
 *   (sin él no hay días de stock); previsto = el de /api/finanzas/flujo
 * @returns {object[]} caja, cobro, pago, stock y ciclo (los que se pueden calcular)
 */
export function indicadoresCaja({ res, cortes = [], compras = {}, clientes = null, inventario = [], previsto = null, metas = METAS_BASE, hoy }) {
  const meses = res?.meses || [];
  if (!meses.length || !cortes.length) return [];
  const m = metasDe(metas);
  const eq = equilibrio(partidasReales(res), meses.length, res?.config?.comportamiento || {}).meses;
  const actual = String(hoy).slice(0, 7);
  const cerrado = (i) => meses[i] < actual && hay(eq[i].entregas);
  const porMes = new Map(cortes.map((c) => [c.hasta.slice(0, 7), c]));
  const invMes = new Map((inventario || []).map((x) => [String(x.fecha).slice(0, 7), x]));
  const mat = materialesPorMes(res);
  // El mes promedio para cada mes: los 3 últimos cerrados hasta ese (sin el mes en curso)
  const promedio = (i) => {
    const ks = [];
    for (let k = meses[i] < actual ? i : i - 1; k >= 0 && ks.length < 3; k--) if (cerrado(k)) ks.push(k);
    if (!ks.length) return null;
    const p = (f) => ks.reduce((s, k) => s + f(eq[k]), 0) / ks.length;
    return { entregas: p((x) => x.entregas), variables: p((x) => x.variables), materiales: ks.reduce((t, k) => t + mat[k], 0) / ks.length, gastos: p((x) => x.variables + x.fijos), meses: ks.length, cuales: ks.map((k) => meses[k]) };
  };
  const dias = (saldo, base) => (base > 0 ? Math.round((saldo / base) * DIAS_MES) : null);
  const puntos = meses.map((mes, i) => {
    const c = porMes.get(mes);
    const pr = promedio(i);
    if (!c || !pr) return { mes, c, pr, v: {} };
    const caja = c.disponible ? dias(c.disponible.total, pr.gastos) : null;
    // Días de cobro: de las cuentas corrientes por OT, no del libro
    const entregado = clientes ? entregasPorMes(clientes, pr.cuales) : 0;
    const deuda = clientes ? deudaDeEntregas(clientes, c.hasta) : null;
    const cobro = deuda ? dias(deuda.deben, entregado) : null;
    // Días de pago: la deuda real con cada proveedor contra lo comprado por mes
    const comprado = pr.cuales.reduce((t, k) => t + (Number(compras?.[k]) || 0), 0) / pr.cuales.length;
    const pago = c.proveedores ? dias(c.proveedores.debemos, comprado) : null;
    const inv = invMes.get(mes) || null;
    const stock = inv && inv.total > 0 ? dias(inv.total, pr.materiales) : null;
    const ciclo = cobro != null && pago != null ? (stock ?? 0) + cobro - pago : null;
    return { mes, c, pr, deuda, entregado, inv, comprado, v: { caja, cobro, pago, stock, ciclo } };
  });
  const i = puntos.map((p) => !!(p.c && p.pr)).lastIndexOf(true);
  if (i < 0) return [];
  const u = puntos[i];
  const r = (cod) => Number(u.c.rubros?.[cod]) || 0;
  const disp = u.c.disponible;
  const fuera = r(CAJA) - (disp?.total || 0);
  const periodoTexto = u.mes === actual ? `Hoy, ${corta(u.c.hasta)}` : `Fin de ${nombreMes(u.mes)}`;
  const base = `Contra un mes promedio de ${u.pr.meses === 1 ? "el último mes cerrado" : `los últimos ${u.pr.meses} meses cerrados`}`;

  const tarjeta = (id, extra) => {
    const serie = puntos.slice(-MESES_VISTOS).map((p) => ({ desde: p.mes, valor: p.v[id] ?? null }));
    const valor = u.v[id] ?? null;
    if (valor == null) return null;
    const anterior = [...puntos.slice(0, i)].reverse().find((p) => p.v[id] != null)?.v[id] ?? null;
    // Un número negativo donde menos es mejor no es "bien": casi siempre falta cargar algo
    const color = valor < 0 && m[id]?.menor ? null : semaforo(valor, m[id]);
    return { id, ...INDICADORES[id], valor, meta: m[id], color, serie, cambio: anterior != null ? valor - anterior : null, periodo: "mes", periodoTexto, ...extra };
  };

  // La primera semana en rojo del flujo previsto
  const roja = previsto?.saldo?.findIndex((s) => s < 0) ?? -1;
  const semanaRoja = previsto?.semanas?.length
    ? (roja >= 0 ? { texto: "Primera semana en rojo", detalle: `la del ${corta(previsto.semanas[roja])} (${millones(previsto.saldo[roja])})` } : { texto: `Próximas ${previsto.semanas.length} semanas`, detalle: "ninguna en rojo" })
    : null;

  return [
    disp && tarjeta("caja", {
      base: `Solo la plata en caja y bancos (pesos y dólares), sin títulos, FCI, plazos fijos ni cheques. ${base}: ${millones(u.pr.gastos)} de gastos por mes (variables y fijos)${roja >= 0 ? ". En rojo porque el flujo previsto tiene una semana con saldo negativo" : ""}`,
      culpables: [
        { texto: "En cajas", detalle: millones(disp.cajas) },
        { texto: "En bancos", detalle: millones(disp.bancos) },
        ...(hay(fuera) ? [{ texto: "Inversiones y cheques (no cuentan)", detalle: millones(fuera) }] : []),
        ...(semanaRoja ? [semanaRoja] : []),
      ],
      ...(roja >= 0 ? { color: "mal" } : {}),
    }),
    u.deuda && tarjeta("cobro", {
      base: `${base}: ${millones(u.entregado)} entregados por mes (con IVA, según las OT). Lo que deben sale de Cuentas corrientes: las OT entregadas menos lo cobrado`,
      culpables: [
        { texto: "Los clientes deben de lo entregado", detalle: millones(u.deuda.deben) },
        ...u.deuda.mayores.map((x) => ({ texto: x.nombre, detalle: millones(x.saldo) })),
        ...(hay(u.deuda.adelantaron) ? [{ texto: "Adelantaron (OT sin entregar o pagado de más), no resta", detalle: millones(u.deuda.adelantaron) }] : []),
      ],
    }),
    u.c.proveedores && tarjeta("pago", {
      base: `${base}: ${millones(u.comprado)} comprados a proveedores por mes. Lo que se debe sale de la cuenta de cada proveedor`,
      culpables: [
        { texto: "Se les debe a proveedores", detalle: millones(u.c.proveedores.debemos) },
        ...(hay(u.c.proveedores.a_favor) ? [{ texto: "A favor nuestro (adelantos o acopio), no resta", detalle: millones(u.c.proveedores.a_favor) }] : []),
        ...u.c.proveedores.favor.map((x) => ({ texto: `${x.nombre} (a favor)`, detalle: millones(x.saldo) })),
        ...(u.c.proveedores.sin_proveedor?.cantidad ? [{ texto: `Pagos sin proveedor (${u.c.proveedores.sin_proveedor.cantidad}): asignalos para que bajen la deuda`, detalle: millones(u.c.proveedores.sin_proveedor.total) }] : []),
      ],
    }),
    u.inv && tarjeta("stock", {
      base: `${base}: ${millones(u.pr.materiales)} de materiales por mes, como los calcula el Estado de Resultados. El stock es el inventario valorizado de Materiales`,
      culpables: [
        { texto: "Stock en Materiales, valorizado", detalle: millones(u.inv.total) },
        ...(u.inv.negativos ? [{ texto: "Artículos en negativo (no suman)", detalle: String(u.inv.negativos) }] : []),
        ...(u.inv.sin_precio ? [{ texto: "Artículos sin precio (no suman)", detalle: String(u.inv.sin_precio) }] : []),
      ],
    }),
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

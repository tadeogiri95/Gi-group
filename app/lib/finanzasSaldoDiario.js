// app/lib/finanzasSaldoDiario.js — T5 (22/12): el saldo de Gypi contra el del
// banco día por día. Sin migración.
//
// El extracto ya decía si el saldo FINAL era igual; si no, había que buscar a
// ciegas. Acá se arma el saldo de cada día de los dos lados y se dice qué día
// se cortó y por qué movimientos:
//   "revisar": está en Gypi y no en el banco, o con otro importe.
//   "cargar": lo arregla la misma carga (falta en Gypi, o el banco lo corrigió
//             o ya no lo muestra y se anula).
//   "fecha": está en los dos lados con otro día: se compensa solo.
// Los saldos del banco quedan guardados (config_sistema finanzas_saldos_banco:
// { cuenta: { fecha: saldo } }), así Tesorería avisa si después se tocó algo.
import { movimientoEnCuenta } from "./finanzasBanco";

export const CLAVE_SALDOS_BANCO = "finanzas_saldos_banco";
/** Cuántos días se guardan por cuenta. */
export const MAX_DIAS_GUARDADOS = 400;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100 || 0;
const igual = (n) => Math.abs(n) < 0.01;
const suma = (lista, de) => centavos(lista.reduce((t, x) => t + de(x), 0));

/** El saldo del banco al cierre de cada día con movimientos: { fecha: saldo }. */
export function saldosPorDia(movimientos = [], saldoAnterior = null) {
  if (saldoAnterior == null) return {};
  const porDia = new Map();
  for (const m of movimientos) porDia.set(m.fecha, (porDia.get(m.fecha) || 0) + m.importe);
  const saldos = {};
  let saldo = saldoAnterior;
  for (const fecha of [...porDia.keys()].sort()) {
    saldo = centavos(saldo + porDia.get(fecha));
    saldos[fecha] = saldo;
  }
  return saldos;
}

/**
 * Por qué se separan los dos saldos: un renglón por cada movimiento que no
 * está igual, el mismo día, de los dos lados. `importe` es lo que le suma a la
 * diferencia (Gypi menos banco) ese día.
 */
function causas(filas, cuenta, usd, parecidos) {
  const mov = (o) => movimientoEnCuenta(o, cuenta, usd);
  const lista = [];
  const usadas = new Set();
  const conPareja = new Set(filas.flatMap((f) => [f.op, ...(f.junto || []), ...(f.repartida || []), f.reemplaza, f.plazo_ya]).filter(Boolean).map((o) => o.id));
  for (const [i, f] of filas.entries()) {
    // Lo mismo con otro importe: el renglón que el banco corrigió, o el plazo fijo que hay que revisar
    // o el que se parece a uno de Gypi que quedó sin pareja (no son dos problemas, es uno)
    const parecida = [f.sospecha?.parecida, parecidos?.get(i)].find((o) => o && !conPareja.has(o.id) && !usadas.has(o.id));
    const otra = f.op ? null : f.reemplaza || f.plazo_ya || parecida || null;
    const ops = f.op ? [f.op, ...(f.junto || []), ...(f.repartida || [])] : otra ? [otra] : [];
    ops.forEach((o) => usadas.add(o.id));
    const renglon = { descripcion: f.descripcion || "", fecha_banco: f.fecha };
    if (!ops.length) {
      lista.push({ clase: "cargar", motivo: "falta", fecha: f.fecha, importe: centavos(-f.importe), ...renglon });
      continue;
    }
    const dif = centavos(suma(ops, mov) - f.importe);
    if (!igual(dif)) {
      lista.push({ clase: f.reemplaza ? "cargar" : "revisar", motivo: "importe", fecha: f.fecha, importe: dif, op: f.ajuste_interes ? f.junto[0] : ops[0], ...renglon });
    }
    for (const o of ops) {
      if (o.fecha === f.fecha) continue;
      lista.push({ clase: "fecha", motivo: "fecha", fecha: o.fecha, importe: mov(o), op: o, ...renglon });
      lista.push({ clase: "fecha", motivo: "fecha", fecha: f.fecha, importe: centavos(-mov(o)), op: o, ...renglon });
    }
  }
  return { lista, usadas };
}

/**
 * El control día por día de un extracto ya emparejado (emparejarExtracto).
 * @param {{ movimientos: object[], saldo_anterior: number|null }} ext
 * @param {object[]} filas de emparejarExtracto
 * @param {{ usd?: boolean, parecidos?: Map<number, object> }} [opciones] parecidos: parecidosEnGypi
 * @param {object[]} operaciones todas las vivas de la cuenta, desde el principio
 * @returns {null | {
 *   anterior: { banco: number, gypi: number, dif: number }  antes del primer día (dif sin contar lo que solo tiene otra fecha),
 *   dias: { fecha: string, banco: number, gypi: number, dif: number, causas: object[] }[],
 *   primero: string|null  el primer día con algo para revisar,
 *   revisar: number, cargar: number, fecha: number  cuántos movimientos de cada clase,
 *   saldos: Record<string, number> }}
 */
export function controlDiario(ext, filas = [], operaciones = [], cuenta, { usd = false, parecidos = null } = {}) {
  const saldos = saldosPorDia(ext?.movimientos, ext?.saldo_anterior);
  const fechasBanco = Object.keys(saldos);
  if (!fechasBanco.length) return null;
  const desde = fechasBanco[0];
  const hasta = fechasBanco[fechasBanco.length - 1];
  const vivas = operaciones.filter((o) => !o.anulada_at);
  const mov = (o) => movimientoEnCuenta(o, cuenta, usd);

  const { lista, usadas } = causas(filas, cuenta, usd, parecidos);
  for (const o of vivas) {
    if (usadas.has(o.id) || o.fecha < desde || o.fecha > hasta || igual(mov(o))) continue;
    lista.push({ clase: o.origen === "banco" ? "cargar" : "revisar", motivo: "sobra", fecha: o.fecha, importe: mov(o), op: o, descripcion: o.descripcion || "", fecha_banco: null });
  }

  const gypiAntes = suma(vivas.filter((o) => o.fecha < desde), mov);
  const corridas = suma(lista.filter((c) => c.fecha < desde), (c) => c.importe);
  const anterior = { banco: centavos(ext.saldo_anterior), gypi: gypiAntes, dif: centavos(gypiAntes - ext.saldo_anterior - corridas) };

  const gypiDia = new Map();
  for (const o of vivas) if (o.fecha >= desde && o.fecha <= hasta && mov(o)) gypiDia.set(o.fecha, (gypiDia.get(o.fecha) || 0) + mov(o));
  let banco = anterior.banco;
  let gypi = gypiAntes;
  const dias = [...new Set([...fechasBanco, ...gypiDia.keys()])].sort().map((fecha) => {
    banco = saldos[fecha] ?? banco;
    gypi = centavos(gypi + (gypiDia.get(fecha) || 0));
    return { fecha, banco, gypi, dif: centavos(gypi - banco), causas: lista.filter((c) => c.fecha === fecha) };
  });
  const cuantas = (clase) => lista.filter((c) => c.clase === clase).length;
  return {
    anterior, dias,
    primero: dias.find((d) => d.causas.some((c) => c.clase === "revisar"))?.fecha || null,
    revisar: cuantas("revisar"), cargar: cuantas("cargar"),
    // Cada una está dos veces: el día de Gypi y el del banco
    fecha: new Set(lista.filter((c) => c.clase === "fecha").map((c) => c.op.id)).size,
    saldos,
  };
}

/**
 * Los saldos del extracto que se guardan: sin el último día (puede estar
 * incompleto si se bajó antes del cierre) ni los de hoy en adelante.
 */
export function saldosParaGuardar(saldos, hoy) {
  const dias = Object.entries(saldos && typeof saldos === "object" && !Array.isArray(saldos) ? saldos : {})
    .filter(([f, n]) => FECHA.test(f) && typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e13).sort();
  return Object.fromEntries(dias.slice(0, -1).filter(([f]) => f < hoy).map(([f, n]) => [f, centavos(n)]));
}

/** Suma los días nuevos a los guardados de la cuenta (gana el extracto más nuevo). */
export function juntarSaldos(valor, cuenta, nuevos) {
  const base = valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {};
  const dias = Object.entries({ ...(base[cuenta] || {}), ...nuevos }).sort(([a], [b]) => a.localeCompare(b)).slice(-MAX_DIAS_GUARDADOS);
  return { ...base, [cuenta]: Object.fromEntries(dias) };
}

/**
 * Los saldos guardados del banco contra lo que hoy dice Gypi.
 * @returns {null | { hasta: string, banco: number, gypi: number, dif: number, igual_hasta: string|null, dias: { fecha: string, banco: number, gypi: number, dif: number }[] }}
 *   igual_hasta: el último día que daba igual (null si ninguno).
 */
export function revisarGuardados(guardados, operaciones = [], cuenta, usd = false) {
  const fechas = Object.keys(guardados || {}).filter((f) => FECHA.test(f)).sort();
  if (!fechas.length) return null;
  const ops = operaciones.filter((o) => !o.anulada_at).sort((a, b) => a.fecha.localeCompare(b.fecha));
  let i = 0;
  let gypi = 0;
  const dias = fechas.map((fecha) => {
    for (; i < ops.length && ops[i].fecha <= fecha; i++) gypi += movimientoEnCuenta(ops[i], cuenta, usd);
    const banco = Number(guardados[fecha]);
    return { fecha, banco, gypi: centavos(gypi), dif: centavos(gypi - banco) };
  });
  const ultimo = dias[dias.length - 1];
  return { hasta: ultimo.fecha, banco: ultimo.banco, gypi: ultimo.gypi, dif: ultimo.dif, igual_hasta: [...dias].reverse().find((d) => igual(d.dif))?.fecha || null, dias };
}

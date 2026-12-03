// app/lib/finanzasFlujoIndirecto.js — Finanzas → Flujo de caja, parte 2 del
// pedido del 3/12 de Tadeo: "Del resultado a la caja" (método indirecto, como
// pide la NIC 7 / RT 8 y 9). Sin migración: sale de fin_operaciones.
//
// Parte del resultado del período según el libro y llega a cuánto cambió la
// caja y bancos (pesos y dólares juntos, los dólares a lo que costaron, igual
// que la vista "Todo en pesos" del flujo). Por partida doble, todo lo que
// cambia la caja tiene su contrapartida en otra cuenta, así que:
//
//   variación de caja y bancos = resultado
//     + lo que no movió plata (amortizaciones, bajas de bienes)
//     ± cambios en el capital de trabajo (lo que se vende y no se cobra,
//       el stock, lo que se compra y no se paga, impuestos, sueldos)
//     ± inversiones (plazos fijos, FCI, títulos, bienes de uso)
//     ± financiación (préstamos, aportes y retiros de los dueños)
//
// Reglas:
//   - Mismo criterio que el flujo: operaciones confirmadas (sin "para
//     revisar" ni anuladas), cada una en sus renglones con asientoDe (el IVA a
//     su cuenta), todo en pesos (renglonesEnPesos).
//   - Caja y bancos = las cuentas de caja y banco de Configuración → Cajas y
//     bancos (sin plazos fijos ni FCI: son inversiones, 3/12).
//   - Cada cuenta va a su renglón por el código (rubro de 3 niveles, como la
//     Situación patrimonial). Plazos fijos, FCI y títulos, por Cajas y bancos
//     y la cuenta de títulos de Inversiones.
//   - "Lo que no movió plata": en una operación sin caja que tiene resultados,
//     lo que va contra bienes de uso o intangibles (01.02) es una amortización
//     o una baja; se suma en el operativo y no en inversiones.
//   - Efecto en la caja de cada cuenta = −(debe − haber): un activo que sube
//     resta, una deuda que sube suma; el resultado (ingresos − gastos) suma.
import { renglonesEnPesos } from "./finanzasMayor";
import { RUBROS, rubroDe } from "./finanzasPatrimonio";
import { cajasPorMoneda, cuentasDeInversion } from "./finanzasFlujo";

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const SECCIONES_INDIRECTO = [
  { id: "OPE", nombre: "Actividades operativas" },
  { id: "INV", nombre: "Actividades de inversión" },
  { id: "FIN", nombre: "Actividades de financiación" },
];

/** Los renglones fijos (los de capital de trabajo salen de cada rubro). */
export const LINEAS_INDIRECTO = {
  RES: { seccion: "OPE", nombre: "Resultado del período según el libro (ganancia o pérdida)" },
  NOEROG: { seccion: "OPE", nombre: "Más: lo que no movió plata (amortizaciones y bajas de bienes)" },
  INV_FIN: { seccion: "INV", nombre: "Plazos fijos, FCI y títulos" },
  INV_BIENES: { seccion: "INV", nombre: "Bienes de uso, intangibles y otras inversiones" },
  FIN_DEUDAS: { seccion: "FIN", nombre: "Préstamos y deudas bancarias o financieras" },
  FIN_PN: { seccion: "FIN", nombre: "Aportes, retiros y dividendos de los dueños" },
};

const esResultado = (c) => !/^0[123]/.test(String(c || ""));
const esActivo = (c) => String(c || "").startsWith("01");

/** El renglón de una cuenta que no es caja ni resultado. */
export function lineaIndirecto(cuenta, inversiones = new Map()) {
  const c = String(cuenta || "");
  const rubro = rubroDe(c);
  if (inversiones.has(c) || rubro === "01.01.05") return "INV_FIN";
  if (c.startsWith("01.02")) return "INV_BIENES";
  if (rubro === "02.01.01" || rubro === "02.02.01") return "FIN_DEUDAS";
  if (c.startsWith("03")) return "FIN_PN";
  return `CT|${rubro}`;
}

/** Nombre de un renglón de capital de trabajo (por el rubro). */
function nombreCapitalTrabajo(rubro) {
  if (rubro === "01.01.01") return "Valores a depositar y otras disponibilidades";
  return RUBROS[rubro] || `Otras cuentas (${rubro})`;
}

export const nombreLineaIndirecto = (l) => LINEAS_INDIRECTO[l]?.nombre || (l.startsWith("CT|") ? nombreCapitalTrabajo(l.slice(3)) : l);
export const seccionIndirecto = (l) => LINEAS_INDIRECTO[l]?.seccion || "OPE";

/**
 * Del resultado a la caja, por mes.
 * @param {{ ops: object[], tesoreria: object[], cuentas: object[], tipos?: object[], meses: string[], cuentaTitulos?: string|null }} d
 * @returns {{ meses, filas, variacion: number[], resultado: number[] }}
 */
export function flujoIndirecto({ ops = [], tesoreria = [], cuentas = [], tipos = [], meses = [], cuentaTitulos = null }) {
  const fondos = cajasPorMoneda(tesoreria).TOTAL;
  const inversiones = cuentasDeInversion(tesoreria, cuentas, cuentaTitulos);
  const nombreCuenta = new Map(cuentas.map((c) => [c.codigo, c.nombre]));
  const idx = new Map(meses.map((m, i) => [m, i]));
  const ctx = { cuentas, tipos };
  const cero = () => meses.map(() => 0);
  const variacion = cero();
  // linea → cuenta → valores por mes
  const por = new Map();
  const sumar = (linea, cuenta, i, v) => {
    const l = por.get(linea) || new Map();
    const x = l.get(cuenta) || cero();
    x[i] += v;
    l.set(cuenta, x);
    por.set(linea, l);
  };
  for (const op of ops) {
    if (op.anulada_at || op.estado === "para_revisar") continue;
    const i = idx.get(String(op.fecha || "").slice(0, 7));
    if (i == null) continue;
    const renglones = renglonesEnPesos(op, ctx);
    const conCaja = renglones.some((r) => fondos.has(r.cuenta));
    const conResultado = renglones.some((r) => esResultado(r.cuenta));
    for (const r of renglones) {
      const dh = r.debe - r.haber;
      if (!dh) continue;
      if (fondos.has(r.cuenta)) { variacion[i] += dh; continue; }
      const efecto = -dh;
      if (esResultado(r.cuenta)) { sumar("RES", r.cuenta, i, efecto); continue; }
      const linea = !conCaja && conResultado && String(r.cuenta).startsWith("01.02") ? "NOEROG" : lineaIndirecto(r.cuenta, inversiones);
      sumar(linea, r.cuenta, i, efecto);
    }
  }
  const orden = Object.keys(LINEAS_INDIRECTO);
  const posicion = (l) => {
    if (l === "RES") return 0;
    if (l === "NOEROG") return 1;
    if (l.startsWith("CT|")) return 2;
    return 3 + orden.indexOf(l);
  };
  const filas = [];
  for (const sec of SECCIONES_INDIRECTO) {
    const ls = [...por.keys()].filter((l) => seccionIndirecto(l) === sec.id).sort((a, b) => posicion(a) - posicion(b) || a.localeCompare(b));
    const lineas = ls.map((l) => {
      const cuentasL = [...por.get(l).entries()].map(([cuenta, v]) => ({ cuenta, valores: v.map(centavos), total: centavos(v.reduce((s, x) => s + x, 0)) }));
      const valores = meses.map((_, i) => centavos(cuentasL.reduce((s, c) => s + c.valores[i], 0)));
      return { l, cuentasL, valores, total: centavos(valores.reduce((s, x) => s + x, 0)) };
    }).filter((x) => x.cuentasL.some((c) => Math.abs(c.total) >= 0.01 || c.valores.some((v) => Math.abs(v) >= 0.01)));
    if (!lineas.length) continue;
    const t = meses.map((_, i) => centavos(lineas.reduce((s, x) => s + x.valores[i], 0)));
    filas.push({ tipo: "seccion", id: sec.id, nombre: sec.nombre, valores: t, total: centavos(t.reduce((s, x) => s + x, 0)) });
    for (const x of lineas) {
      const capital = x.l.startsWith("CT|");
      // Qué pasó con el rubro: un activo que sube usa plata; una deuda que sube la da
      const rubroActivo = capital && esActivo(x.l.slice(3));
      const que = capital && Math.abs(x.total) >= 0.01 ? (rubroActivo ? (x.total < 0 ? ": subió" : ": bajó") : (x.total > 0 ? ": subió" : ": bajó")) : "";
      filas.push({ tipo: "linea", id: `${sec.id}|${x.l}`, seccion: sec.id, linea: x.l, nombre: `${capital ? "Cambio en " : ""}${nombreLineaIndirecto(x.l)}${que}`, valores: x.valores, total: x.total });
      const detalles = x.cuentasL
        .filter((c) => Math.abs(c.total) >= 0.01 || c.valores.some((v) => Math.abs(v) >= 0.01))
        .sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.cuenta.localeCompare(b.cuenta));
      for (const c of detalles) filas.push({ tipo: "cuenta", id: `${sec.id}|${x.l}|${c.cuenta}`, seccion: sec.id, linea: x.l, cuenta: c.cuenta, nombre: `${c.cuenta} · ${nombreCuenta.get(c.cuenta) || "Sin nombre"}`, valores: c.valores, total: c.total });
    }
  }
  const resultado = filas.find((f) => f.id === "OPE|RES")?.valores || cero();
  return { meses, filas, variacion: variacion.map(centavos), resultado };
}

/**
 * El control (como un cuadre): lo que da el método indirecto contra lo que
 * cambió la caja y bancos según el flujo ("Todo en pesos").
 * @param {ReturnType<typeof flujoIndirecto>} ind
 * @param {{ apertura: number, neto: number[], cierre: number[] }} total monedas.TOTAL del flujo
 */
export function controlIndirecto(ind, total) {
  const suma = ind.meses.map((_, i) => centavos(ind.filas.filter((f) => f.tipo === "seccion").reduce((s, f) => s + f.valores[i], 0)));
  const neto = total?.neto || ind.meses.map(() => 0);
  const diferencia = ind.meses.map((_, i) => centavos((neto[i] || 0) - suma[i]));
  return {
    explicado: suma,
    neto: neto.map(centavos),
    apertura: centavos(total?.apertura),
    cierre: (total?.cierre || []).map(centavos),
    diferencia,
    cuadra: diferencia.every((d) => Math.abs(d) < 1),
  };
}

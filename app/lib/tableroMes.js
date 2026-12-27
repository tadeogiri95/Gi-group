// app/lib/tableroMes.js — 🎯 Tablero del mes (manual de gerencia, A5, 20/12):
// los 8 números de la reunión mensual con su semáforo, todos de pantallas que
// ya existen (Estado de resultados y equilibrio, Situación patrimonial, OT,
// Indicadores del personal). Acá solo las cuentas y los semáforos.

export const DIAS_MES = 30;

const r1 = (n) => Math.round(n * 10) / 10;
const prom = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/** "2026-12" → "2026-11". */
export function mesAnteriorDe(mes) {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}
/** Los n meses que terminan en `mes`, del más viejo al más nuevo. */
export function mesesHastaDe(mes, n) {
  const out = [mes];
  while (out.length < n) out.unshift(mesAnteriorDe(out[0]));
  return out;
}
/** Último día del mes "AAAA-MM". */
export function finDeMesDe(mes) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

/** Saldo de un rubro de la situación patrimonial (por código). */
export function saldoRubro(situacion, codigo) {
  for (const s of situacion?.secciones || []) {
    const r = (s.rubros || []).find((x) => x.codigo === codigo);
    if (r) return Number(r.saldo) || 0;
  }
  return 0;
}

const millones = (n) => {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return `$ ${(v / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M`;
  return `$ ${Math.round(v).toLocaleString("es-AR")}`;
};
const pctTexto = (n) => `${r1(n).toLocaleString("es-AR")} %`;

/**
 * Los 8 números con su semáforo.
 * @param {{
 *   meses: { entregas: number, variables: number, mc_pct: number|null, pe: number|null }[],  equilibrio por mes (mc_pct en %) (el último es el del tablero)
 *   situacion?: object|null,  situación patrimonial al fin del mes
 *   atrasadas?: number|null,
 *   horas?: { actual: number, anterior: number|null }|null,
 *   sinFichaje?: boolean,  sin el módulo Fichaje no va el número de horas extra
 * }} d
 * @returns {{ id: string, titulo: string, valor: string, detalle: string, tono: "verde"|"amarillo"|"rojo"|"gris" }[]}
 */
export function numerosTablero({ meses = [], situacion = null, atrasadas = null, horas = null, sinFichaje = false } = {}) {
  const out = [];
  const mes = meses.at(-1) || null;
  const antes = meses.slice(0, -1);
  const gris = (id, titulo, detalle) => ({ id, titulo, valor: "—", detalle, tono: "gris" });

  // 1. Entregas contra el promedio de los meses anteriores
  if (mes) {
    const base = prom(antes.map((m) => m.entregas).filter((x) => Math.abs(x) >= 0.01));
    const rel = base ? mes.entregas / base : null;
    out.push({ id: "entregas", titulo: "Entregas", valor: millones(mes.entregas), detalle: base ? `${rel >= 1 ? "▲" : "▼"} ${pctTexto(Math.abs(rel - 1) * 100)} contra el promedio de los ${antes.length} meses anteriores` : "Sin meses anteriores para comparar", tono: rel == null ? "gris" : rel >= 1 ? "verde" : rel >= 0.9 ? "amarillo" : "rojo" });
  } else out.push(gris("entregas", "Entregas", "Sin datos de Finanzas"));

  // 2. Margen de contribución
  if (mes?.mc_pct != null) {
    const m = mes.mc_pct; // ya viene en %
    const base = prom(antes.map((x) => x.mc_pct).filter((x) => x != null));
    const dif = base == null ? null : m - base;
    out.push({ id: "margen", titulo: "Margen de contribución", valor: pctTexto(m), detalle: dif == null ? "Sobre las entregas" : `${dif >= 0 ? "▲" : "▼"} ${r1(Math.abs(dif)).toLocaleString("es-AR")} puntos contra los meses anteriores`, tono: dif == null ? (m > 0 ? "verde" : "rojo") : dif >= 0 ? "verde" : dif >= -3 ? "amarillo" : "rojo" });
  } else out.push(gris("margen", "Margen de contribución", "Sin entregas en el mes"));

  // 3. Punto de equilibrio: cuánto hay que entregar para no perder
  if (mes?.pe != null && mes.pe > 0) {
    const cubre = mes.entregas / mes.pe;
    out.push({ id: "equilibrio", titulo: "Punto de equilibrio", valor: millones(mes.pe), detalle: cubre >= 1 ? `Se entregó ${pctTexto((cubre - 1) * 100)} por encima` : `Faltaron ${millones(mes.pe - mes.entregas)} para cubrir los fijos`, tono: cubre >= 1.1 ? "verde" : cubre >= 1 ? "amarillo" : "rojo" });
  } else out.push(gris("equilibrio", "Punto de equilibrio", "Sin margen positivo en el mes"));

  // 4 y 5. Días de cobro y de pago (saldo a fin de mes ÷ lo del mes promedio × 30)
  const ultimos = meses.slice(-3);
  const entregasProm = prom(ultimos.map((m) => m.entregas));
  const variablesProm = prom(ultimos.map((m) => m.variables));
  const creditos = saldoRubro(situacion, "01.01.02");
  const deudas = Math.abs(saldoRubro(situacion, "02.01.02"));
  const diasCobro = situacion && entregasProm > 0 ? Math.round((creditos / entregasProm) * DIAS_MES) : null;
  const diasPago = situacion && variablesProm > 0 ? Math.round((deudas / variablesProm) * DIAS_MES) : null;
  out.push(diasCobro == null ? gris("cobro", "Días de cobro", "Sin entregas o sin situación patrimonial")
    : { id: "cobro", titulo: "Días de cobro", valor: `${diasCobro} días`, detalle: `Los clientes deben ${millones(creditos)}`, tono: diasCobro <= 45 ? "verde" : diasCobro <= 60 ? "amarillo" : "rojo" });
  out.push(diasPago == null ? gris("pago", "Días de pago", "Sin costos variables o sin situación patrimonial")
    : { id: "pago", titulo: "Días de pago", valor: `${diasPago} días`, detalle: diasCobro == null ? `Se les debe ${millones(deudas)} a proveedores` : diasPago >= diasCobro ? "Se paga después de cobrar" : `Se paga ${diasCobro - diasPago} días antes de cobrar`, tono: diasCobro == null ? "gris" : diasPago >= diasCobro ? "verde" : diasCobro - diasPago <= 15 ? "amarillo" : "rojo" });

  // 6. Stock en días (bienes de cambio ÷ costos variables del mes promedio × 30)
  const stock = saldoRubro(situacion, "01.01.04");
  const diasStock = situacion && stock > 0 && variablesProm > 0 ? Math.round((stock / variablesProm) * DIAS_MES) : null;
  out.push(diasStock == null ? gris("stock", "Stock en días", "Sin stock valuado en Finanzas")
    : { id: "stock", titulo: "Stock en días", valor: `${diasStock} días`, detalle: `${millones(stock)} en materiales`, tono: diasStock <= 30 ? "verde" : diasStock <= 60 ? "amarillo" : "rojo" });

  // 7. OT atrasadas (hoy)
  out.push(atrasadas == null ? gris("atrasadas", "OT atrasadas", "Sin datos de las OT")
    : { id: "atrasadas", titulo: "OT atrasadas", valor: String(atrasadas), detalle: atrasadas ? "Pasaron su semana del Plan sin terminar" : "Ninguna pasó su semana del Plan", tono: atrasadas === 0 ? "verde" : atrasadas <= 3 ? "amarillo" : "rojo" });

  // 8. Horas extra contra el mes anterior
  if (horas && horas.actual != null) {
    const ant = horas.anterior;
    const rel = ant > 0 ? horas.actual / ant : null;
    out.push({ id: "horas", titulo: "Horas extra", valor: `${r1(horas.actual).toLocaleString("es-AR")} h`, detalle: ant == null ? "Del mes" : `${r1(ant).toLocaleString("es-AR")} h el mes anterior`, tono: rel == null ? (horas.actual > 0 ? "amarillo" : "verde") : rel <= 1 ? "verde" : rel <= 1.2 ? "amarillo" : "rojo" });
  } else if (!sinFichaje) out.push(gris("horas", "Horas extra", "Sin fichadas del mes"));

  return out;
}

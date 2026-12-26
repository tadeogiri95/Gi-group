// Tarjeta "La cadena" del Inicio de gerencia (auditoría 17/12, N7).
//
// Un renglón con los 5 pasos del trabajo, de punta a punta:
//   📝 Presupuestos → 📋 OT abiertas → 📦 Materiales → 🚚 Para entregar → 💵 A cobrar
// Cada paso: un número grande, una línea corta y un toque que lleva a la
// pantalla de ese paso. Lo que está trabado va en rojo, para ver de un
// vistazo dónde se frena el trabajo.
//
// Los pasos que la persona no puede ver (o que la empresa no usa) no
// aparecen: llegan en null. Sin migración.

export const DIAS_PRESUPUESTO_VIEJO = 15;
export const DIAS_DEUDA_VIEJA = 60;
export const DIAS_PARA_ENTREGAR = 7;

const DIA = 86400000;
const diaUtc = (f) => Date.parse(`${String(f).slice(0, 10)}T00:00:00Z`);
const plural = (n, uno, varios) => (n === 1 ? uno : varios.replace("N", String(n)));

/** Presupuestos enviados que esperan respuesta, y cuántos hace más de 15 días. */
export function resumenPresupuestos(lista = [], hoy) {
  const limite = diaUtc(hoy) - DIAS_PRESUPUESTO_VIEJO * DIA;
  let esperando = 0;
  let viejos = 0;
  for (const p of lista || []) {
    if (p?.estado !== "enviado") continue;
    esperando += 1;
    const f = p.updated_at || p.fecha;
    if (f && diaUtc(f) < limite) viejos += 1;
  }
  return { esperando, viejos };
}

/** OC por llegar (enviada o recibida en parte), atrasadas, y pedidos sin OC. */
export function resumenMateriales(ordenes = [], pedidos = [], hoy) {
  let porLlegar = 0;
  let atrasadas = 0;
  for (const o of ordenes || []) {
    if (!o || !["enviada", "recibida_parcial"].includes(o.estado)) continue;
    porLlegar += 1;
    if (o.fecha_prometida && diaUtc(o.fecha_prometida) < diaUtc(hoy)) atrasadas += 1;
  }
  const sinOc = (pedidos || []).filter((p) => p?.estado === "pendiente").length;
  return { por_llegar: porLlegar, atrasadas, pedidos: sinOc };
}

/**
 * Lo que deben los clientes (solo saldos a favor de la empresa) y cuánto es deuda quieta hace más de 60 días.
 * Desde el 26/12 llegan los saldos por OT (saldosClientesSegunOt), como en Cuentas corrientes.
 */
export function resumenCobrar(saldos = [], hoy) {
  const limite = diaUtc(hoy) - DIAS_DEUDA_VIEJA * DIA;
  let total = 0;
  let viejos = 0;
  let clientes = 0;
  for (const s of saldos || []) {
    const saldo = Number(s?.saldo) || 0;
    if (saldo <= 1) continue;
    total += saldo;
    clientes += 1;
    if (s.ultimo && diaUtc(s.ultimo) < limite) viejos += 1;
  }
  return { total: Math.round(total), clientes, viejos };
}

/** OT abiertas (no cerradas ni terminadas en la planilla). */
export const otAbiertas = (proyectos = []) => (proyectos || []).filter((p) => p && p.estado !== "cerrado" && !p.terminado_planilla);

/** De las OT abiertas: cuántas tienen la semana del Plan en los próximos 7 días y cuántas ya se pasaron sin terminar. */
export function resumenEntregas(proyectos = [], hoy, avance = new Map()) {
  const h = diaUtc(hoy);
  let proximas = 0;
  let atrasadas = 0;
  for (const p of otAbiertas(proyectos)) {
    if (!p.fecha_objetivo) continue;
    const f = diaUtc(p.fecha_objetivo);
    const terminada = Number(avance.get(String(p.ot))) >= 100;
    if (f < h) { if (!terminada) atrasadas += 1; continue; }
    if (f <= h + DIAS_PARA_ENTREGAR * DIA) proximas += 1;
  }
  return { proximas, atrasadas };
}

/** "$ 12,3 M" / "$ 850 mil" / "$ 900": corto para que entre en la tarjeta. */
export function plataCorta(n) {
  const v = Math.round(Number(n) || 0);
  const coma = (x) => String(Math.round(x * 10) / 10).replace(".", ",");
  if (Math.abs(v) >= 1e6) return `$ ${coma(v / 1e6)} M`;
  if (Math.abs(v) >= 1e4) return `$ ${Math.round(v / 1000)} mil`;
  return `$ ${v.toLocaleString("es-AR")}`;
}

/**
 * Los pasos de la cadena, en orden. Un dato null = ese paso no se muestra.
 * @returns {{ id, icono, titulo, numero: string, texto: string, rojo: string|null, ir: string }[]}
 */
export function pasosCadena({ presupuestos = null, proyectos = null, avance = new Map(), enPlanta = null, materiales = null, cobrar = null, hoy }) {
  const out = [];
  if (presupuestos) {
    out.push({
      id: "presupuestos", icono: "📝", titulo: "Presupuestos", numero: String(presupuestos.esperando),
      texto: "esperando respuesta",
      rojo: presupuestos.viejos ? plural(presupuestos.viejos, `1 hace más de ${DIAS_PRESUPUESTO_VIEJO} días`, `N hace más de ${DIAS_PRESUPUESTO_VIEJO} días`) : null,
      ir: "presupuestos:presupuestar",
    });
  }
  if (proyectos) {
    const abiertas = otAbiertas(proyectos).length;
    out.push({
      id: "ot", icono: "📋", titulo: "OT abiertas", numero: String(abiertas),
      texto: enPlanta === null ? "en la planilla" : `${enPlanta} con avance en planta`,
      rojo: null,
      ir: "proyectos:ot",
    });
  }
  if (materiales) {
    out.push({
      id: "materiales", icono: "📦", titulo: "Materiales", numero: String(materiales.por_llegar),
      texto: materiales.pedidos ? `por llegar · ${materiales.pedidos} pedido${materiales.pedidos === 1 ? "" : "s"} sin orden` : "órdenes por llegar",
      rojo: materiales.atrasadas ? plural(materiales.atrasadas, "1 orden atrasada", "N órdenes atrasadas") : null,
      ir: "inventario:compras",
    });
  }
  if (proyectos) {
    const e = resumenEntregas(proyectos, hoy, avance);
    out.push({
      id: "entregas", icono: "🚚", titulo: "Para entregar", numero: String(e.proximas),
      texto: `en los próximos ${DIAS_PARA_ENTREGAR} días`,
      rojo: e.atrasadas ? plural(e.atrasadas, "1 OT pasó su semana", "N OT pasaron su semana") : null,
      ir: "proyectos:ot",
    });
  }
  if (cobrar) {
    out.push({
      id: "cobrar", icono: "💵", titulo: "A cobrar", numero: plataCorta(cobrar.total),
      texto: plural(cobrar.clientes, "1 cliente debe", "N clientes deben"),
      rojo: cobrar.viejos ? plural(cobrar.viejos, `1 sin movimiento hace ${DIAS_DEUDA_VIEJA} días`, `N sin movimiento hace ${DIAS_DEUDA_VIEJA} días`) : null,
      ir: "finanzas:fin-cuentas",
    });
  }
  return out;
}

/** Dónde se frena: el primer paso en rojo (para el título de la tarjeta). */
export function dondeSeFrena(pasos = []) {
  return pasos.find((p) => p.rojo) || null;
}

// app/lib/finanzasParaOrdenar.js — A3 de la auditoría del 17/12: la bandeja
// "Asientos para ordenar", arriba de Finanzas → 📆 Devengamiento. Sin migración.
//
// Lista los proveedores a los que se les pagó más de lo devengado (saldo a
// favor nuestro): un pago sin la factura cargada. Al 17/12 eran 13, por
// $ 49 millones. Por cada uno (decisión de Tadeo: se pregunta por renglón y
// "gasto del mes" viene marcado):
//   🧾 Devengar como gasto → Gasto a Proveedores por el saldo a favor, con la
//      fecha del último pago (POST /api/finanzas/operaciones accion "gasto").
//   ⏳ Es un anticipo → se anota en config_sistema "finanzas_anticipos"
//      ({ [proveedor_id]: { monto, fecha, quien } }) y deja de aparecer hasta
//      que el saldo a favor pase ese monto.
// A2 sumará acá los gastos pagados directo de conceptos que se devengan.
import { claveDe, efectoDeuda, saldosProveedores } from "./finanzasProveedores";

export const CLAVE_ANTICIPOS = "finanzas_anticipos";
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** Menos de un peso a favor es redondeo. */
const MINIMO = 1;

/** Los anticipos guardados, limpios: { "5": { monto, fecha, quien } }. */
export function leerAnticipos(valor) {
  const out = {};
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return out;
  for (const [id, a] of Object.entries(valor)) {
    const monto = centavos(a?.monto);
    if (/^\d+$/.test(id) && monto > 0) out[id] = { monto, fecha: String(a?.fecha || "").slice(0, 10), quien: String(a?.quien || "").slice(0, 120) };
  }
  return out;
}

/**
 * Los proveedores para ordenar, del mayor saldo a favor al menor.
 * @param {{ ops: object[], cuentasProv: Set<string>, proveedores: object[], anticipos?: object }} p
 * @returns {{ proveedor_id: number, nombre: string, a_favor: number, ultimo_pago: string, fin_tipo: string }[]}
 */
export function proveedoresParaOrdenar({ ops = [], cuentasProv, proveedores = [], anticipos = {} } = {}) {
  const ultimoPago = new Map();
  for (const op of ops) {
    if (!op.proveedor_id || efectoDeuda(op, cuentasProv) >= 0) continue;
    const c = claveDe(op);
    if (!ultimoPago.has(c) || op.fecha > ultimoPago.get(c)) ultimoPago.set(c, op.fecha);
  }
  const porId = new Map(proveedores.map((p) => [Number(p.id), p]));
  return saldosProveedores(ops, cuentasProv, proveedores)
    .filter((s) => s.proveedor_id && s.deuda <= -MINIMO)
    .map((s) => ({
      proveedor_id: Number(s.proveedor_id),
      nombre: s.nombre || porId.get(Number(s.proveedor_id))?.nombre || "",
      a_favor: centavos(-s.deuda),
      ultimo_pago: ultimoPago.get(s.clave) || s.ultimo,
      fin_tipo: porId.get(Number(s.proveedor_id))?.fin_tipo || "",
    }))
    .filter((x) => {
      const a = anticipos[String(x.proveedor_id)];
      return !a || x.a_favor > a.monto + MINIMO;
    })
    .sort((a, b) => b.a_favor - a.a_favor || a.nombre.localeCompare(b.nombre));
}

/** El texto del pendiente en el Inicio y en Para decidir hoy. */
export function textoParaOrdenar(n) {
  return n === 1
    ? "1 proveedor cobró sin factura devengada: devengá el gasto o marcalo como anticipo"
    : `${n} proveedores cobraron sin factura devengada: devengá el gasto o marcalos como anticipo`;
}

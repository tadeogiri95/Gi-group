// app/lib/finanzasDetallePagoServidor.js — lee de la base lo que hace falta
// para el detalle de la forma de pago (10/12; reglas en finanzasDetallePago.js):
// las operaciones en dólares y los cheques unidos a una operación. Si algo no
// se puede leer, queda el medio de siempre. No guarda nada.
import { sbGetAll } from "./sbHelpers";
import { contextoDetalle, detalleDePago } from "./finanzasDetallePago";

const leer = (sesion, path, maxFilas) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []).catch(() => []);

/**
 * @param {object} sesion
 * @param {{ tesoreria?: object[], cuentas?: object[] }} base
 * @returns {Promise<ReturnType<typeof contextoDetalle>>}
 */
export async function leerContextoDetalle(sesion, { tesoreria = [], cuentas = [] } = {}) {
  const e = sesion.empresa_id;
  const [usd, cheques] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&moneda=eq.USD&origen_id=not.is.null&select=id,origen,origen_id,moneda,total,tipo_cambio,cuenta_debe,cuenta_haber,anulada_at&order=id.asc`, 20000),
    leer(sesion, `fin_cheques?empresa_id=eq.${e}&or=(op_alta_id.not.is.null,op_cierre_id.not.is.null)&select=id,tipo,banco,numero,fecha_pago,estado,op_alta_id,op_cierre_id&order=id.asc`, 20000),
  ]);
  return contextoDetalle({ tesoreria, cuentas, usd, cheques });
}

/**
 * { id de operación: "Dólares · USD 1.000 a $1.150 · Caja USD" } para las
 * operaciones que tienen forma de pago (las demás no van).
 */
export function detallesPorOperacion(ops = [], ctx) {
  const out = {};
  for (const op of ops) {
    const t = detalleDePago(op, ctx);
    if (t) out[op.id] = t;
  }
  return out;
}

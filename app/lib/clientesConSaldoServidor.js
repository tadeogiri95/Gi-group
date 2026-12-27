// app/lib/clientesConSaldoServidor.js — Los clientes activos con lo que debe
// cada uno, para "Lo paga un cliente" (04/12 en órdenes de pago; 27/12 también
// en Sueldos). Si algo falla, sin saldos (saldo: null).
import { sbGetAll } from "./sbHelpers";
import { cuentasDeudores, saldosClientes } from "./finanzasClientes";

/**
 * @param {object} sesion la del usuario
 * @param {{ cuentas: object[], clientes: object[] }} ctx el plan de cuentas y fin_clientes
 * @returns {Promise<{ id: number, nombre: string, saldo: number|null }[]>}
 */
export async function clientesConSaldo(sesion, { cuentas = [], clientes = [] }) {
  const activos = clientes.filter((c) => c.activo !== false && !c.unido_a);
  const deu = [...cuentasDeudores(cuentas)];
  if (!activos.length || !deu.length) return activos.map((c) => ({ id: c.id, nombre: c.nombre, saldo: null }));
  const lista = deu.map((c) => `"${c}"`).join(",");
  const ops = await sbGetAll(`fin_operaciones?empresa_id=eq.${sesion.empresa_id}&anulada_at=is.null&or=(cuenta_debe.in.(${encodeURIComponent(lista)}),cuenta_haber.in.(${encodeURIComponent(lista)}))&select=id,fecha,total_ars,cuenta_debe,cuenta_haber,cliente_id,entidad,anulada_at&order=fecha.asc,id.asc`, { sesion, maxFilas: 60000 })
    .then((r) => r.data)
    .catch(() => null);
  const saldo = ops ? new Map(saldosClientes(ops, new Set(deu), clientes).filter((s) => s.cliente_id).map((s) => [Number(s.cliente_id), s.saldo])) : new Map();
  return activos.map((c) => ({ id: c.id, nombre: c.nombre, saldo: ops ? saldo.get(Number(c.id)) ?? 0 : null }));
}

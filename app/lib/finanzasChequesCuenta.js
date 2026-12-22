// app/lib/finanzasChequesCuenta.js — 22/12 (auditoría, Tesorería): la cuenta
// "E-cheq diferidos a pagar" tiene que dar lo mismo que los e-cheq propios por
// debitar. Los cheques viejos del libro se debitaron sin tener cargado su pago
// y la dejaron corrida: acá se compara y se arma el ajuste que la corrige,
// contra la misma cuenta que los ajustes de saldo de proveedores (no toca
// bancos, proveedores ni el resultado). Reglas sin base.
import { ORIGEN_AJUSTE_SALDO, TIPO_AJUSTE_SALDO, origenIdAjuste } from "./finanzasAjusteSaldo";

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * @param {object[]} ops operaciones vivas de la cuenta
 * @param {object[]} cheques los cheques de Gypi
 * @param {string} cuenta E-cheq diferidos a pagar
 * @returns {{ saldo: number, deberia: number, diferencia: number }} lo que se
 *   debe según la cuenta, según los cheques, y cuánto le falta a la cuenta
 */
export function cuentaDeEcheq(ops = [], cheques = [], cuenta) {
  const saldo = centavos(ops.filter((o) => !o.anulada_at).reduce((s, o) => {
    const importe = Number(o.total_ars ?? o.total) || 0;
    return s + (o.cuenta_haber === cuenta ? importe : 0) - (o.cuenta_debe === cuenta ? importe : 0);
  }, 0));
  const deberia = centavos(cheques.filter((c) => c.clase === "propio" && c.estado === "pendiente").reduce((s, c) => s + (Number(c.importe) || 0), 0));
  return { saldo, deberia, diferencia: centavos(deberia - saldo) };
}

/** El ajuste que deja la cuenta igual a los cheques por debitar. */
export function ajusteDeEcheq(diferencia, { cuenta, cuentaAjuste, fecha, marca = null }) {
  const total = Math.abs(centavos(diferencia));
  if (total < 0.01) return null;
  const sube = diferencia > 0;
  return {
    fecha, tipo: TIPO_AJUSTE_SALDO, proveedor_id: null, entidad: null, neto: total, iva: 0, otros_impuestos: 0,
    total, moneda: "ARS", tipo_cambio: null, total_ars: total,
    cuenta_debe: sube ? cuentaAjuste : cuenta, cuenta_haber: sube ? cuenta : cuentaAjuste,
    descripcion: "Ajuste de saldo · E-cheq a pagar: queda igual a los e-cheq por debitar",
    referencia: null, origen: ORIGEN_AJUSTE_SALDO, origen_id: origenIdAjuste("echeq", marca), estado: "confirmada",
  };
}

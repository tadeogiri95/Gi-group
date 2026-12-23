// app/lib/finanzasCajasCc.js — 23/12 (pedido de Tadeo): las cajas de algunas
// personas funcionan como una cuenta corriente con la empresa y pueden quedar
// en negativo. Sin migración.
//
//   - Saldo a favor de la empresa (positivo): es un activo, como cualquier caja.
//   - Saldo en contra (negativo): es un pasivo, lo que la empresa le debe a
//     esa persona. En el Mayor no se avisa "al revés" y en la Situación
//     patrimonial va con las deudas de corto plazo, no restando de Caja y bancos.
//   - No cambia ninguna operación ni el saldo de la caja: solo cómo se muestra.
//
// Cuáles son las elige el Dueño en el Mayor; quedan en config_sistema
// (finanzas_cajas_cc = { cuentas: [...] }).
import { sbGet } from "./sbHelpers";

export const CLAVE_CAJAS_CC = "finanzas_cajas_cc";
/** Rubro del pasivo corriente donde va lo que se les debe (no es una cuenta del plan). */
export const RUBRO_CAJAS_CC = "02.01.CC";

/** Las cuentas guardadas, o null si nunca se eligieron. */
export function leerCajasCc(valor) {
  if (!Array.isArray(valor?.cuentas)) return null;
  return [...new Set(valor.cuentas.filter((c) => typeof c === "string" && c))];
}

/** Las que se pueden marcar: cajas activas (los bancos no). */
export const cajasPosibles = (tesoreria = []) => tesoreria.filter((t) => t.tipo === "caja" && t.activa !== false);

/** De lo que se pidió, solo las que son cajas de la empresa. */
export function cajasCcValidas(cuentas, tesoreria = []) {
  const posibles = new Set(cajasPosibles(tesoreria).map((t) => t.cuenta));
  return [...new Set(Array.isArray(cuentas) ? cuentas : [])].filter((c) => posibles.has(c));
}

/** De qué lado va el saldo de una caja que funciona como cuenta corriente. */
export const ladoCajaCc = (saldo) => (Number(saldo) < 0 ? "pasivo" : "activo");

/** La fila de config_sistema (o null). */
export async function filaCajasCc(sesion) {
  const filas = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_CAJAS_CC}&select=valor&limit=1`, { sesion });
  return filas?.[0] || null;
}

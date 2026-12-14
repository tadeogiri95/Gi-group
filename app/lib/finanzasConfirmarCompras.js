// app/lib/finanzasConfirmarCompras.js — Las compras "para revisar" porque el
// proveedor no tenía cuenta se confirman solas cuando ya la tiene (14/12,
// pedido de Tadeo: 77 compras del S.O.S quedaron marcadas aunque después le
// cargó la cuenta a cada proveedor). Sin migración.
//
// La marca "para revisar" se pone una sola vez, al cargar la compra (CSV del
// S.O.S, factura de una OC o suelta). Si después se guarda la cuenta del
// proveedor (📚 Cuenta de cada proveedor, "Recordar" en el S.O.S), Gypi
// confirma las compras de ese proveedor que ya están en esa cuenta (las de un
// mes cerrado se saltan). Si se le elige la cuenta con Imputar → Cuenta, esa
// compra queda confirmada (quien la eligió ya la revisó).
import { sbGet, sbPatch } from "./sbHelpers";
import { CLAVE_CUENTAS_PROV, leerCuentasProveedores } from "./finanzasProveedores";
import { logger } from "./logger";

/** Las compras que se confirman solas (las de Mantenimiento se revisan a mano). */
export const ORIGENES_SE_CONFIRMAN_CON_CUENTA = ["sos", "factura_oc", "factura_oc_otra", "factura_suelta", "compra_manual"];

/** ¿Se confirma al cambiarle la cuenta con Imputar? (quien la eligió ya la revisó) */
export const seConfirmaAlImputarCuenta = (op) => !!op && !op.anulada_at && op.estado === "para_revisar" && ORIGENES_SE_CONFIRMAN_CON_CUENTA.includes(op.origen);

/**
 * De las operaciones, las que ya están en la cuenta guardada de su proveedor.
 * @param {object[]} ops
 * @param {Record<string,string>} cuentas { "p12": "04.02…" }
 * @returns {object[]}
 */
export function comprasConCuentaDelProveedor(ops = [], cuentas = {}) {
  return ops.filter((o) => {
    if (!o || o.anulada_at || o.estado !== "para_revisar") return false;
    if (!ORIGENES_SE_CONFIRMAN_CON_CUENTA.includes(o.origen) || !o.proveedor_id) return false;
    const cuenta = cuentas[`p${o.proveedor_id}`];
    return !!cuenta && (o.cuenta_debe === cuenta || o.cuenta_haber === cuenta);
  });
}

/**
 * Confirma las compras para revisar que ya están en la cuenta de su proveedor.
 * Nunca hace fallar a quien la llama: si algo sale mal, lo anota y devuelve 0.
 * @param {object} sesion
 * @param {{ cuentas?: Record<string,string>, proveedorIds?: number[] }} [opciones]
 *   cuentas: las guardadas (si no vienen, se leen); proveedorIds: solo esos
 * @returns {Promise<number>} cuántas se confirmaron
 */
export async function confirmarComprasConCuenta(sesion, { cuentas, proveedorIds } = {}) {
  const e = sesion.empresa_id;
  try {
    const guardadas = cuentas || leerCuentasProveedores((await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_CUENTAS_PROV}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0]?.valor);
    if (!Object.keys(guardadas).length) return 0;
    const ids = (proveedorIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (proveedorIds && !ids.length) return 0;
    const deProveedores = ids.length ? `&proveedor_id=in.(${[...new Set(ids)].join(",")})` : "&proveedor_id=not.is.null";
    const ops = (await sbGet(`fin_operaciones?empresa_id=eq.${e}&estado=eq.para_revisar&anulada_at=is.null&origen=in.(${ORIGENES_SE_CONFIRMAN_CON_CUENTA.join(",")})${deProveedores}&select=id,origen,proveedor_id,cuenta_debe,cuenta_haber,estado,anulada_at&limit=5000`, { sesion, silent: true, fallback: [] })) || [];
    const listas = comprasConCuentaDelProveedor(ops, guardadas);
    const ahora = new Date().toISOString();
    let confirmadas = 0;
    // De a 10 por vez y una por una: un mes cerrado no frena a las demás
    for (let i = 0; i < listas.length; i += 10) {
      const tanda = await Promise.all(listas.slice(i, i + 10).map((o) => sbPatch(
        `fin_operaciones?id=eq.${o.id}&empresa_id=eq.${e}&estado=eq.para_revisar&anulada_at=is.null`,
        { estado: "confirmada", updated_at: ahora }, { sesion },
      ).then((f) => (f?.length ? 1 : 0)).catch(() => 0)));
      confirmadas += tanda.reduce((a, b) => a + b, 0);
    }
    return confirmadas;
  } catch (err) {
    logger.warn(`[finanzas] no se pudieron confirmar las compras con la cuenta del proveedor: ${err?.message || err}`);
    return 0;
  }
}

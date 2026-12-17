// app/lib/finanzasParaOrdenarServidor.js — A3 (17/12): lee lo que necesita la
// bandeja "Asientos para ordenar" (reglas en app/lib/finanzasParaOrdenar.js).
// La usan /api/finanzas/para-ordenar y el Inicio de Finanzas (para contar).
import { sbGet, sbGetAll } from "./sbHelpers";
import { cuentasProveedores } from "./finanzasProveedores";
import { CLAVE_ANTICIPOS, leerAnticipos, proveedoresParaOrdenar } from "./finanzasParaOrdenar";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** La fila de config con los anticipos (existe = ya hay una fila para actualizar). */
export async function leerConfigAnticipos(sesion) {
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_ANTICIPOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] });
  return { existe: Boolean(cfg?.length), anticipos: leerAnticipos(cfg?.[0]?.valor) };
}

/**
 * Los proveedores para ordenar de la empresa.
 * @param {object} sesion
 * @param {{ cuentas?: object[], proveedores?: object[] }} [ya] listas ya leídas, para no leerlas dos veces
 */
export async function leerParaOrdenar(sesion, ya = {}) {
  const e = sesion.empresa_id;
  const [cuentas, proveedores, { anticipos }] = await Promise.all([
    ya.cuentas || leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa&order=codigo.asc`),
    ya.proveedores || leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,fin_tipo,activo&order=nombre.asc,id.asc`),
    leerConfigAnticipos(sesion),
  ]);
  const prov = [...cuentasProveedores(cuentas)];
  if (!prov.length) return { items: [], anticipos };
  const lista = encodeURIComponent(prov.map((c) => `"${c}"`).join(","));
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=id,fecha,total_ars,cuenta_debe,cuenta_haber,proveedor_id,entidad,anulada_at&order=fecha.asc,id.asc`, 60000);
  return { items: proveedoresParaOrdenar({ ops, cuentasProv: new Set(prov), proveedores, anticipos }), anticipos };
}

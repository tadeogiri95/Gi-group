// app/lib/finanzasParaOrdenarServidor.js — A3 (17/12): lee lo que necesita la
// bandeja "Asientos para ordenar" (reglas en app/lib/finanzasParaOrdenar.js).
// La usan /api/finanzas/para-ordenar y el Inicio de Finanzas (para contar).
// A2 (17/12): también la lista de conceptos que se devengan siempre y sus
// pagos directos contra la caja (reglas en app/lib/finanzasDevengarSiempre.js).
import { sbGet, sbGetAll } from "./sbHelpers";
import { cuentasProveedores } from "./finanzasProveedores";
import { CLAVE_ANTICIPOS, leerAnticipos, proveedoresParaOrdenar } from "./finanzasParaOrdenar";
import { CLAVE_DEVENGAR_SIEMPRE, desdeDirectos, gastosDirectos, leerDevengarSiempre } from "./finanzasDevengarSiempre";
import { puedeCorregir } from "./finanzasCorregir";
import { CLAVE_LIBRO_FIN } from "./finanzasLibro";
import { hoyAr } from "./finanzasOperaciones";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** La fila de config con los anticipos (existe = ya hay una fila para actualizar). */
export async function leerConfigAnticipos(sesion) {
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_ANTICIPOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] });
  return { existe: Boolean(cfg?.length), anticipos: leerAnticipos(cfg?.[0]?.valor) };
}

const config = (sesion, clave) => sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${clave}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })
  .then((r) => ({ existe: Boolean(r?.length), valor: r?.[0]?.valor ?? null }));

/**
 * A2: la lista de conceptos que se devengan siempre, con el plan de cuentas y
 * las cajas para entenderla.
 * @returns {Promise<{ existe: boolean, valor: any, plan: object[], tesoreria: object[], cajas: Set<string>, siempre: string[], guardada: boolean, revisadas: string[] }>}
 */
export async function leerConfigDevengarSiempre(sesion) {
  const e = sesion.empresa_id;
  const [cfg, plan, tesoreria] = await Promise.all([
    config(sesion, CLAVE_DEVENGAR_SIEMPRE),
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,naturaleza,activa&order=codigo.asc`),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda,activa&order=cuenta.asc`),
  ]);
  const cajas = new Set(tesoreria.map((t) => t.cuenta));
  const { cuentas: siempre, guardada, revisadas } = leerDevengarSiempre(cfg.valor, plan, cajas);
  return { existe: cfg.existe, valor: cfg.valor, plan, tesoreria, cajas, siempre, guardada, revisadas };
}

/** A2: los pagos directos (Electricidad a Caja) de los conceptos que se devengan siempre. */
export async function leerGastosDirectos(sesion, cfg = null) {
  const e = sesion.empresa_id;
  const c = cfg || await leerConfigDevengarSiempre(sesion);
  if (!c.siempre.length || !c.cajas.size) return [];
  const enLista = (xs) => encodeURIComponent([...xs].map((x) => `"${String(x).replace(/"/g, "")}"`).join(","));
  const [ops, libro] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${desdeDirectos(hoyAr())}&cuenta_debe=in.(${enLista(c.siempre)})&cuenta_haber=in.(${enLista(c.cajas)})&select=id,fecha,total,total_ars,moneda,cuenta_debe,cuenta_haber,proveedor_id,entidad,descripcion,origen,anulada_at&order=fecha.desc,id.desc`, 5000),
    config(sesion, CLAVE_LIBRO_FIN),
  ]);
  const espejo = Boolean(libro.valor?.espejo_completo_at);
  return gastosDirectos({
    ops, siempre: new Set(c.siempre), cajas: c.cajas, revisadas: new Set(c.revisadas),
    seCorrige: (op) => puedeCorregir(op, { espejo }), cuentas: c.plan, tesoreria: c.tesoreria,
  });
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

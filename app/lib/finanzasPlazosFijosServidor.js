// app/lib/finanzasPlazosFijosServidor.js — lo de plazos fijos que lee y
// escribe la base (reglas en finanzasPlazosFijos.js). Lo usan
// /api/finanzas/plazos-fijos, /api/finanzas/banco (al subir el extracto),
// /api/finanzas/resultados y /api/finanzas/flujo (el aviso).
//
// 20/11: el banco devuelve capital e interés en un solo renglón. Al subir el
// extracto, Gypi registra solo el interés aparte (con el importe del registro
// de plazos fijos) y pasa el renglón a la cuenta del plazo fijo: el saldo del
// banco no cambia, queda igual que el extracto. Antes había que apretar
// "Registrar" en Finanzas → Plazos fijos y, si no, el interés no contaba en
// el Estado de Resultados ni en el flujo de fondos.
import { sbGet, sbGetAll, sbPatch } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { registrarOperaciones } from "./finanzasMotor";
import { hoyAr } from "./finanzasOperaciones";
import {
  CLAVE_PLAZOS_FIJOS, arreglosDelBanco, contextoPlazos, interesesDentroDelPlazo, interesesSinRegistrar, leerGuardados, leerOpsPlazos, operacionPlazo,
  vencidosPendientes,
} from "./finanzasPlazosFijos";
import { cuadrePlazos } from "./finanzasPlazosCuadre";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** La lista guardada, las cuentas de plazo fijo y sus operaciones. */
export async function leerTodoPlazos(sesion) {
  const e = sesion.empresa_id;
  const hoy = hoyAr();
  const [tesoreria, cfg] = await Promise.all([
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda,activa&order=nombre.asc`),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_PLAZOS_FIJOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
  ]);
  const cuentasPf = tesoreria.filter((t) => t.tipo === "plazo_fijo").map((t) => t.cuenta);
  const guardados = leerGuardados(cfg?.[0]?.valor);
  // Sin plazos guardados no hace falta leer las operaciones
  const { ops, cuentasInteres } = guardados.length || cuentasPf.length
    ? await leerOpsPlazos((path) => leer(sesion, path, 20000), e, cuentasPf, hoy)
    : { ops: [], cuentasInteres: [] };
  return { hoy, tesoreria, cuentasPf, cuentasInteres, ops, guardados, hay: Boolean(cfg?.length) };
}

/**
 * Pasa los renglones del extracto a la cuenta que corresponde (la del plazo
 * fijo o Intereses Ganados). Solo toca renglones que vinieron del banco.
 */
export async function aplicarCambiosPlazos(sesion, cambios = []) {
  const ahora = new Date().toISOString();
  for (const c of cambios) {
    await sbPatch(`fin_operaciones?id=eq.${Number(c.id)}&empresa_id=eq.${sesion.empresa_id}&origen=eq.banco&anulada_at=is.null`, { cuenta_haber: c.cuenta_haber, updated_at: ahora }, { sesion });
  }
  if (cambios.length) broadcastRefresh(sesion.empresa_id, "fin_operaciones");
}

export async function insertarOpsPlazos(sesion, ops = [], quien = null) {
  if (!ops.length) return;
  // H2a (07/12): por el motor único; un renglón mal armado no se graba callado
  const r = await registrarOperaciones(sesion, ops, { quien: quien || "Gypi (plazo fijo)" });
  if (r.error) throw new Error(`Plazo fijo: ${r.error}`);
}

/**
 * Lo que el banco ya trajo de los plazos vencidos: el interés aparte (si vino
 * junto con el capital) y los renglones pasados a la cuenta que corresponde.
 * No carga vencimientos ni intereses nuevos contra el banco (eso sigue con el
 * botón de Plazos fijos): solo ordena lo que ya está en el extracto.
 * @returns {Promise<{ cargadas: number, corregidas: number, interes: number, errores: string[] }>}
 */
export async function registrarInteresesDelBanco(sesion, { base = null, quien = null } = {}) {
  const e = sesion.empresa_id;
  const b = base || (await leerTodoPlazos(sesion));
  const pendientes = vencidosPendientes(b.guardados, b.ops, b.cuentasPf, b.hoy, { cuentasInteres: b.cuentasInteres })
    .filter((p) => p.falta.interes_junto > 0 || p.falta.ajustes.length > 0);
  // 22/12 (T2): también el interés que quedó dentro de un plazo fijo que no está en la planilla
  const dentro = dentroDe(b);
  if (!pendientes.length && !dentro.length) return { cargadas: 0, corregidas: 0, interes: 0, errores: [] };
  const [tipos, cuentas] = await Promise.all([
    leer(sesion, `fin_tipos_operacion?empresa_id=eq.${e}&select=codigo,cuenta_debe,cuenta_haber,activo`),
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa`),
  ]);
  const ops = [];
  const cambios = [];
  const errores = [];
  for (const p of pendientes) {
    const { ctx, errores: err } = contextoPlazos({ tipos, cuentas, tesoreria: b.tesoreria, banco: p.banco, cuenta_pf: p.cuenta_pf });
    if (err.length) { errores.push(`Plazo fijo ${p.certificado}: ${err[0]}`); continue; }
    const a = arreglosDelBanco(p, { ajustes: p.falta.ajustes, interesJunto: p.falta.interes_junto }, ctx);
    ops.push(...a.ops);
    cambios.push(...a.cambios);
  }
  ops.push(...opsDeDentro(dentro, { tipos, cuentas, tesoreria: b.tesoreria }, errores));
  await insertarOpsPlazos(sesion, ops, quien);
  await aplicarCambiosPlazos(sesion, cambios);
  const interes = Math.round(ops.reduce((s, o) => s + (Number(o.total) || 0), 0) * 100) / 100;
  return { cargadas: ops.length, corregidas: cambios.length, interes, errores };
}

/** Las cuentas de plazo fijo en pesos (el interés en dólares no se separa solo). */
const cuentasPfPesos = (b) => (b.tesoreria || []).filter((t) => t.tipo === "plazo_fijo" && t.moneda !== "USD").map((t) => t.cuenta);

/** 22/12 (T2): los intereses que quedaron dentro de la cuenta del plazo fijo. */
export function dentroDe(b) {
  return interesesDentroDelPlazo(b.ops, cuentasPfPesos(b), { guardados: b.guardados, cuentasInteres: b.cuentasInteres });
}

/**
 * El interés de cada uno, de la cuenta del plazo fijo a Intereses Ganados
 * (pf<certificado>:ij, como cuando el plazo está en la planilla): el banco no
 * cambia y el plazo fijo queda en cero.
 */
function opsDeDentro(dentro, { tipos, cuentas, tesoreria }, errores = []) {
  const ops = [];
  for (const x of dentro) {
    const { ctx, errores: err } = contextoPlazos({ tipos, cuentas, tesoreria, banco: x.banco, cuenta_pf: x.cuenta_pf });
    if (err.length) { errores.push(`Plazo fijo ${x.certificado}: ${err[0]}`); continue; }
    ops.push(operacionPlazo({ certificado: x.certificado, vencimiento: x.fecha, depositado: x.capital, interes: x.interes }, "ij", ctx, null, x.interes));
  }
  return ops;
}

/**
 * 22/12 (T6): cada cuenta de plazo fijo contra la planilla del banco. Los
 * plazos se leen de los últimos 2 años: lo anterior se suma acá, así el saldo
 * es el mismo que muestra Tesorería.
 */
export async function cuadreDe(sesion, b) {
  const cuentas = cuentasPfPesos(b);
  if (!cuentas.length) return [];
  const lista = encodeURIComponent(cuentas.map((c) => `"${c.replace(/"/g, "")}"`).join(","));
  const desde = `${Number(b.hoy.slice(0, 4)) - 2}${b.hoy.slice(4)}`;
  const viejas = await leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&anulada_at=is.null&fecha=lt.${desde}&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=id,fecha,tipo,total,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at&order=fecha.asc,id.asc`, 20000);
  return cuadrePlazos({ ...b, ops: [...viejas.filter((o) => o.fecha < desde), ...b.ops] });
}

/** El aviso: los plazos vencidos que todavía no tienen el interés registrado. */
export async function plazosSinInteres(sesion) {
  const b = await leerTodoPlazos(sesion);
  const sin = b.guardados.length
    ? interesesSinRegistrar(vencidosPendientes(b.guardados, b.ops, b.cuentasPf, b.hoy, { cuentasInteres: b.cuentasInteres }))
    : { cantidad: 0, importe: 0, certificados: [] };
  // 22/12 (T2): también el interés que quedó dentro de la cuenta del plazo fijo
  const dentro = dentroDe(b);
  if (!dentro.length) return sin;
  return {
    cantidad: sin.cantidad + dentro.length,
    importe: Math.round((sin.importe + dentro.reduce((t, x) => t + x.interes, 0)) * 100) / 100,
    certificados: [...sin.certificados, ...dentro.map((x) => x.certificado)],
  };
}

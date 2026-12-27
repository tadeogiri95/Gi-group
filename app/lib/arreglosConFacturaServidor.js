// app/lib/arreglosConFacturaServidor.js — Lee los costos previstos de Flota y
// Maquinaria y reemplaza uno por la factura del taller (27/12, cambio 5;
// reglas en app/lib/arreglosConFactura.js). Sin migración: la factura que lo
// reemplazó queda en la lista de quitados (config_sistema
// finanzas_costos_quitados), que también evita que Flota lo vuelva a crear.
import { sbGet, sbGetAll, sbPatch, sbPost } from "./sbHelpers";
import { CLAVE_QUITADOS, cambiarQuitados } from "./finanzasIntegracion";
import { esPrevisto, gruposPagados, vinculoDePrevisto } from "./arreglosConFactura";

export const COLUMNAS_ARREGLO = "id,fecha,tipo,proveedor_id,entidad,descripcion,referencia,total,total_ars,cuenta_debe,cuenta_haber,origen,origen_id,estado,cargada_por_nombre,anulada_at";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** Los previstos vivos y sin pagar que creó Gypi desde Flota o Maquinaria. */
export async function leerPrevistos(sesion) {
  const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&origen=eq.gasto&anulada_at=is.null&or=(origen_id.like.ga*,origen_id.like.gb*)&select=${COLUMNAS_ARREGLO}&order=fecha.desc,id.desc`, 20000);
  const pagados = gruposPagados(ops);
  return ops.filter((o) => esPrevisto(o, pagados));
}

/**
 * Anula el previsto y anota en quitados qué factura lo reemplazó.
 * @returns {Promise<{ ok: true } | { error: string, status: number }>}
 */
export async function reemplazarPrevisto(sesion, { previsto, facturaOpId, quien }) {
  const e = sesion.empresa_id;
  const vinculo = vinculoDePrevisto(previsto);
  if (!vinculo) return { error: "Ese gasto no salió de Flota ni de Maquinaria", status: 400 };
  const ahora = new Date().toISOString();
  const [hecha] = (await sbPatch(`fin_operaciones?id=eq.${Number(previsto.id)}&empresa_id=eq.${e}&anulada_at=is.null&origen_id=eq.${previsto.origen_id}`, {
    anulada_at: ahora, anulada_por_nombre: "Gypi (lo reemplaza la factura del taller)", updated_at: ahora,
  }, { sesion })) || [];
  if (!hecha) return { error: "Ese costo previsto ya no está (¿lo anularon?)", status: 409 };
  const [fila] = (await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_QUITADOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  const valor = cambiarQuitados(fila?.valor, vinculo, true, { at: ahora, por: quien || null, factura_op: facturaOpId });
  if (fila) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_QUITADOS}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_QUITADOS, valor }, { sesion });
  return { ok: true };
}

// app/lib/finanzasRepetidosLibroServidor.js — A6 (17/12): lee de la base lo
// que necesitan las parejas libro–Gypi (reglas en finanzasRepetidosLibro.js).
// La usan /api/finanzas/repetidos-libro y el Inicio de Finanzas (para contar).
import { sbGet, sbGetAll } from "./sbHelpers";
import { CLAVE_LIBRO_FIN } from "./finanzasLibro";
import { hoyAr } from "./finanzasOperaciones";
import { CLAVE_REPETIDOS_LIBRO, desdeParejas, leerRevisadas, parejasLibroGypi } from "./finanzasRepetidosLibro";

const COLUMNAS = "id,fecha,origen,tipo,entidad,descripcion,referencia,total,moneda,cuenta_debe,cuenta_haber,proveedor_id,cliente_id,anulada_at";
const leer = (sesion, path, maxFilas) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** Una fila de config_sistema (existe = ya hay una para actualizar). */
export const leerConfig = (sesion, clave) => sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${clave}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })
  .then((r) => ({ existe: Boolean(r?.length), valor: r?.[0]?.valor ?? null }));

/**
 * Las parejas libro–Gypi de la empresa y en qué está el libro.
 * @returns {Promise<{ parejas: object[], revisadas: string[], existe: boolean, valor: any, libro: { conectado: boolean, solo_lectura_at: string|null } }>}
 */
export async function leerRepetidosLibro(sesion) {
  const e = sesion.empresa_id;
  const desde = desdeParejas(hoyAr());
  const vivas = `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${desde}`;
  const [cfg, libroCfg, tesoreria, cuentas, delLibro] = await Promise.all([
    leerConfig(sesion, CLAVE_REPETIDOS_LIBRO),
    leerConfig(sesion, CLAVE_LIBRO_FIN),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta`, 1000),
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre`, 5000),
    leer(sesion, `${vivas}&origen=eq.libro&select=${COLUMNAS}&order=id.asc`, 60000),
  ]);
  const libro = { conectado: Boolean(libroCfg.valor?.hash), solo_lectura_at: libroCfg.valor?.espejo_completo_at || null };
  const revisadas = leerRevisadas(cfg.valor);
  if (!delLibro.length) return { parejas: [], revisadas, existe: cfg.existe, valor: cfg.valor, libro };
  const deGypi = await leer(sesion, `${vivas}&or=(origen.is.null,origen.not.in.(libro,saldo_inicial))&select=${COLUMNAS}&order=id.asc`, 60000);
  const parejas = parejasLibroGypi({
    ops: [...delLibro, ...deGypi],
    cajas: new Set(tesoreria.map((t) => t.cuenta)),
    revisadas,
    nombres: Object.fromEntries(cuentas.map((c) => [c.codigo, c.nombre])),
  });
  return { parejas, revisadas, existe: cfg.existe, valor: cfg.valor, libro };
}

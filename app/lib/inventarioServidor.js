// app/lib/inventarioServidor.js — Cuánto había de cada artículo al final de
// un día (migración 196, fotos de cada noche). Lo usan 📊 Inventario
// valorizado (/api/stock/inventario) y 📈 Variaciones e historial
// (/api/stock/variaciones, plan de inventario parte 4). Reglas en
// app/lib/inventarioValorizado.js. Todo con el pase del usuario ({ sesion }).
import { sbGet, sbGetAll } from "./sbHelpers";
import { deshacerMovimientos, finDelDia } from "./inventarioValorizado";

const leer = (sesion, path, maxFilas = 50000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/**
 * Cantidad de cada artículo al final del día `fecha` (pasado):
 * la primera foto de ese día o posterior, deshaciendo los movimientos de Gypi
 * cargados entre el día y la foto; sin foto, el stock de hoy (`base`)
 * deshaciendo todo lo cargado después.
 * @param {object} sesion
 * @param {string} fecha YYYY-MM-DD, anterior a hoy
 * @param {Map<string, number>} base stock de hoy (sku → cantidad)
 * @param {{ skus?: string|null }} [op] filtro ya armado (in.(...) codificado), o null para todos
 * @returns {Promise<{ cantidades: Map<string, number>, desde: "foto"|"hoy", foto_de: string|null, movimientos_deshechos: number, sin_fotos: boolean }>}
 */
export async function cantidadesAlDia(sesion, fecha, base, { skus = null } = {}) {
  const e = sesion.empresa_id;
  const filtro = skus ? `&sku=${skus}` : "";
  let fotos = [];
  let fotoDe = null;
  let sinFotos = false;
  try {
    const [primera] = (await sbGet(`stock_fotos?empresa_id=eq.${e}&fecha=gte.${fecha}&select=fecha&order=fecha.asc&limit=1`, { sesion })) || [];
    if (primera) {
      fotoDe = primera.fecha;
      fotos = await leer(sesion, `stock_fotos?empresa_id=eq.${e}&fecha=eq.${fotoDe}${filtro}&select=sku,stock&order=sku.asc`);
    }
  } catch {
    // Falta la migración 196: se calcula con el stock de hoy
    sinFotos = true;
    fotoDe = null;
  }
  let desde = "hoy";
  let punto = base;
  let hasta = "";
  if (fotoDe) {
    punto = new Map(fotos.map((f) => [f.sku, Number(f.stock) || 0]));
    desde = "foto";
    if (fotoDe > fecha) hasta = `&created_at=lte.${encodeURIComponent(finDelDia(fotoDe))}`;
  }
  let movimientos = [];
  if (!fotoDe || fotoDe > fecha) {
    movimientos = await leer(
      sesion,
      `movimientos_stock?empresa_id=eq.${e}${filtro}&anulado=eq.false&created_at=gt.${encodeURIComponent(finDelDia(fecha))}${hasta}&select=id,tipo,sku,cantidad,anulado&order=id.asc`
    ).catch(() => []);
  }
  return { cantidades: deshacerMovimientos(punto, movimientos), desde, foto_de: fotoDe, movimientos_deshechos: movimientos.length, sin_fotos: sinFotos };
}

// app/lib/avisoSinStockServidor.js — Lee de la base lo que necesita el aviso
// al consumir sin stock (parte 1 del plan de inventario, 15/12). Reglas en
// app/lib/avisoSinStock.js.
//
// El stock y los movimientos van con el pase del usuario ({ sesion }). Los
// ingresos de la planilla y de las facturas (v_precios_articulos) van con
// service_role filtrado por la empresa: el operario no ve precios (son solo
// de gestión), pero sí puede saber cuándo entró el artículo, cuánto y de qué
// proveedor. Del precio no se lee ni se devuelve nada.
import { sbGet, sbGetAll } from "./sbHelpers";
import { enLista } from "./stockMotor";
import { CLAVE_STOCK_CSV } from "./stock";
import { cambiosEnVivo } from "./stockVivo";
import { pedidoPorSku, revisarStock, ultimosIngresos } from "./avisoSinStock";

/**
 * Cuánto hay de cada artículo pedido y su último ingreso.
 * @param {{ empresa_id: string }} sesion
 * @param {{ sku: string, cantidad: number }[]} renglones
 */
export async function revisarStockEmpresa(sesion, renglones) {
  const pedido = pedidoPorSku(renglones);
  if (!pedido.size) return [];
  const e = sesion.empresa_id;
  const skus = encodeURIComponent(enLista([...pedido.keys()]));
  const conPase = { sesion, silent: true, fallback: [] };
  const sinError = { silent: true, fallback: [] };

  const [articulos, cfg, ingresosGypi, ingresosPrecios] = await Promise.all([
    // B1 (17/12): con la foto para el aviso; sin la migración 211, sin foto
    sbGet(`articulos_stock?empresa_id=eq.${e}&sku=${skus}&select=sku,nombre,unidad,stock,foto_url`, { sesion })
      .catch(() => sbGet(`articulos_stock?empresa_id=eq.${e}&sku=${skus}&select=sku,nombre,unidad,stock`, { sesion })),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_STOCK_CSV}&select=valor&limit=1`, sinError),
    sbGet(`movimientos_stock?empresa_id=eq.${e}&sku=${skus}&tipo=eq.ingreso&anulado=eq.false&select=sku,tipo,fecha,created_at,proveedor,cantidad,anulado&order=id.desc&limit=1000`, conPase),
    sbGet(`v_precios_articulos?empresa_id=eq.${e}&sku=${skus}&cantidad=gt.0&select=sku,fecha,proveedor,cantidad,origen&order=fecha.desc&limit=1000`, sinError),
  ]);

  // Lo cargado en Gypi que la planilla todavía no tenía al sincronizar (como Stock)
  const cambios = await cambiosDesdeSync(sesion, cfg?.[0]?.valor?.movs_incluidos, skus);

  return revisarStock(pedido, articulos || [], cambios, ultimosIngresos(ingresosGypi || [], ingresosPrecios || []));
}

/**
 * Lo cargado en Gypi después de la última sincronización con la planilla
 * (stockVivo.js), de esos artículos o de todos (skus null). Sin lectura del
 * script, nada: vale el stock de la planilla.
 * @param {object} sesion
 * @param {{ hasta: number, at?: string }|null|undefined} incluidos config_sistema stock_csv_url.movs_incluidos
 * @param {string|null} skus filtro ya armado (in.(...) codificado) o null
 * @returns {Promise<Map<string, number>>}
 */
export async function cambiosDesdeSync(sesion, incluidos, skus = null) {
  if (!incluidos || !Number.isFinite(Number(incluidos.hasta))) return new Map();
  const e = sesion.empresa_id;
  const filtro = skus ? `&sku=${skus}` : "";
  const cols = "select=sku,tipo,cantidad,anulado";
  const leer = (path) => sbGetAll(path, { sesion, maxFilas: 20000 }).then((r) => r.data || []).catch(() => []);
  const [nuevos, anulados] = await Promise.all([
    leer(`movimientos_stock?empresa_id=eq.${e}${filtro}&id=gt.${Number(incluidos.hasta)}&${cols}&order=id.asc`),
    incluidos.at
      ? leer(`movimientos_stock?empresa_id=eq.${e}${filtro}&id=lte.${Number(incluidos.hasta)}&anulado=eq.true&anulado_at=gt.${encodeURIComponent(incluidos.at)}&${cols}&order=id.asc`)
      : [],
  ]);
  return cambiosEnVivo(nuevos, anulados);
}

// GET /api/stock/variaciones?desde=YYYY-MM-DD&hasta=YYYY-MM-DD[&sku=…]
// 📈 Variaciones del stock e historial de un artículo (plan de control de
// inventario del 15/12, parte 4). Solo la oficina (muestra precios).
//
// Sin sku → informe de variaciones: por artículo, lo que había al inicio,
//   entradas, salidas, ajustes, lo que hay al final y lo "sin explicar".
// Con sku → historial (kardex) del artículo: cada movimiento con el saldo,
//   lo que decía la planilla cada noche que cambió y la diferencia final.
// Al inicio y al final salen de las fotos de cada noche (migración 196), como
// 📊 Inventario valorizado; si "hasta" es hoy, el stock en vivo. Reglas en
// app/lib/variacionesStock.js. Todo con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbGetAll } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { fechaValida, finDelDia } from "../../../lib/inventarioValorizado";
import { cantidadesAlDia } from "../../../lib/inventarioServidor";
import { cambiosDesdeSync } from "../../../lib/avisoSinStockServidor";
import { enLista } from "../../../lib/stockMotor";
import { CLAVE_STOCK_CSV } from "../../../lib/stock";
import { diaAnterior, inicioDeMes, kardex, variaciones } from "../../../lib/variacionesStock";

const leer = (sesion, path, maxFilas = 50000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const MAX_DIAS = 400;

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!["gerencial", "administrativo"].includes(sesion.rol)) {
      return NextResponse.json({ error: "Las variaciones del stock las ve la oficina" }, { status: 403 });
    }
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;

    const e = sesion.empresa_id;
    const hoy = hoyAr();
    const q = new URL(request.url).searchParams;
    let hasta = q.get("hasta") || hoy;
    const desde = q.get("desde") || inicioDeMes(hasta > hoy ? hoy : hasta);
    if (!fechaValida(desde) || !fechaValida(hasta)) return NextResponse.json({ error: "Fecha inválida" }, { status: 400 });
    if (hasta > hoy) hasta = hoy;
    if (desde > hasta) return NextResponse.json({ error: "La fecha de inicio es posterior a la de fin" }, { status: 400 });
    if ((new Date(hasta) - new Date(desde)) / 86400000 > MAX_DIAS) {
      return NextResponse.json({ error: `Elegí un período de hasta ${MAX_DIAS} días` }, { status: 400 });
    }
    const sku = (q.get("sku") || "").trim().slice(0, 60);
    const skus = sku ? encodeURIComponent(enLista([sku])) : null;
    const filtro = skus ? `&sku=${skus}` : "";

    const [articulos, cfg] = await Promise.all([
      leer(sesion, `articulos_stock?empresa_id=eq.${e}${filtro}&select=sku,nombre,unidad,division,familia,stock,ultimo_precio,activo&order=sku.asc`),
      sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_STOCK_CSV}&select=valor&limit=1`, { silent: true, fallback: [] }),
    ]);
    if (sku && !articulos.length) return NextResponse.json({ error: "No existe ese artículo" }, { status: 404 });
    const base = new Map(articulos.filter((a) => a.activo !== false || sku).map((a) => [a.sku, Number(a.stock) || 0]));

    const antes = diaAnterior(desde);
    const ini = await cantidadesAlDia(sesion, antes, base, { skus });
    let fin;
    if (hasta < hoy) fin = await cantidadesAlDia(sesion, hasta, base, { skus });
    else {
      // Hoy: el stock en vivo (planilla + lo cargado en Gypi después)
      const cambios = await cambiosDesdeSync(sesion, cfg?.[0]?.valor?.movs_incluidos, skus);
      const enVivo = new Map(base);
      for (const [s, c] of cambios) if (enVivo.has(s)) enVivo.set(s, Math.round((enVivo.get(s) + c) * 1000) / 1000);
      fin = { cantidades: enVivo, desde: "hoy", foto_de: null, movimientos_deshechos: 0, sin_fotos: ini.sin_fotos };
    }

    const cols = sku
      ? "id,tipo,sku,cantidad,anulado,fecha,created_at,empleado_nombre,ot,proveedor,notas"
      : "id,tipo,sku,cantidad,anulado,notas";
    const movimientos = await leer(
      sesion,
      `movimientos_stock?empresa_id=eq.${e}${filtro}&anulado=eq.false&created_at=gt.${encodeURIComponent(finDelDia(antes))}&created_at=lte.${encodeURIComponent(finDelDia(hasta))}&select=${cols}&order=id.asc`,
      100000
    ).catch(() => []);

    const info = { desde, hasta, hoy, inicio_desde: ini.desde, inicio_foto: ini.foto_de, final_desde: fin.desde, final_foto: fin.foto_de, sin_fotos: !!(ini.sin_fotos || fin.sin_fotos) };

    if (sku) {
      const a = articulos[0];
      const k = kardex({ inicial: ini.cantidades.get(sku) || 0, final: fin.cantidades.get(sku) || 0, movimientos });
      // Lo que decía la planilla cada noche que cambió (sin la 196, nada)
      let fotos = [];
      try {
        const serie = await leer(sesion, `stock_fotos?empresa_id=eq.${e}&sku=${skus}&fecha=gte.${antes}&fecha=lte.${hasta}&select=fecha,stock&order=fecha.asc`, 1000);
        let prev = null;
        for (const f of serie) {
          const v = Number(f.stock) || 0;
          if (prev === null || v !== prev) fotos.push({ fecha: f.fecha, stock: v, cambio: prev === null ? null : Math.round((v - prev) * 1000) / 1000 });
          prev = v;
        }
      } catch {
        fotos = [];
      }
      return NextResponse.json({ ok: true, ...info, articulo: { sku: a.sku, nombre: a.nombre, unidad: a.unidad, division: a.division }, ...k, fotos });
    }

    const precios = await leer(
      sesion,
      `v_precios_articulos?empresa_id=eq.${e}&fecha=lte.${hasta}&precio_ars=not.is.null&select=sku,fecha,precio_ars,origen,proveedor&order=sku.asc,fecha.asc,referencia.asc`,
      200000
    ).catch(() => []);
    const inf = variaciones({ desde, hasta, articulos, inicial: ini.cantidades, final: fin.cantidades, movimientos, precios });
    return NextResponse.json({ ok: true, ...info, ...inf });
  } catch (err) {
    logger.error("[stock/variaciones] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// /api/stock/a-revisar — 🧯 Stock a revisar (plan de control de inventario
// del 15/12, parte 3). Solo la oficina (Dueño y administrativos). Reglas en
// app/lib/stockARevisar.js.
//
// GET  → { negativos: [{ sku, nombre, unidad, hay, causa, repetido,
//          ultimo_ingreso, metros }], causas: { causa: cuántos } }: los
//          artículos en negativo (stock en vivo: planilla + lo cargado
//          después), cada uno con su causa más probable.
// POST { accion: "pasar", sku, desde } → pasa el stock del artículo repetido
//          (desde) a este, hasta dejarlo en cero y sin dejar al otro en
//          negativo: dos ajustes por el motor único (llegan a la planilla MRP).
// Todo con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { pasarRepetidoBody } from "../../../lib/schemas";
import { sbGet, sbGetAll } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { registrarMovimientos, quienCarga } from "../../../lib/stockMotor";
import { revisarStockEmpresa, cambiosDesdeSync } from "../../../lib/avisoSinStockServidor";
import { CLAVE_STOCK_CSV } from "../../../lib/stock";
import { hoyMovimiento } from "../../../lib/movimientosStock";
import { negativosConCausa, contarCausas, pasoDesdeRepetido } from "../../../lib/stockARevisar";

async function entrar(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { res: respuestaNoAutorizado() };
  if (!["gerencial", "administrativo"].includes(sesion.rol)) {
    return { res: NextResponse.json({ error: "El stock a revisar lo ve la oficina" }, { status: 403 }) };
  }
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { res: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "stock");
  if (sinModulo) return { res: sinModulo };
  return { sesion };
}

/** Todos los artículos activos con su stock en vivo. */
async function stockEnVivo(sesion) {
  const e = sesion.empresa_id;
  const [arts, cfg] = await Promise.all([
    sbGetAll(`articulos_stock?empresa_id=eq.${e}&activo=eq.true&select=sku,nombre,unidad,familia,stock&order=sku.asc`, { sesion, maxFilas: 20000 }).then((r) => r.data || []),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_STOCK_CSV}&select=valor&limit=1`, { silent: true, fallback: [] }),
  ]);
  const cambios = await cambiosDesdeSync(sesion, cfg?.[0]?.valor?.movs_incluidos, null);
  const hay = new Map(arts.map((a) => [a.sku, Math.round(((Number(a.stock) || 0) + (cambios.get(a.sku) || 0)) * 1000) / 1000]));
  return { arts, hay };
}

export async function GET(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const { arts, hay } = await stockEnVivo(sesion);
    // El último ingreso solo de los negativos (Gypi, planilla y facturas)
    const skusNeg = arts.filter((a) => hay.get(a.sku) < 0).map((a) => a.sku);
    const ultimos = new Map();
    for (let i = 0; i < skusNeg.length; i += 100) {
      const rev = await revisarStockEmpresa(sesion, skusNeg.slice(i, i + 100).map((sku) => ({ sku, cantidad: 0 })));
      for (const r of rev) if (r.ultimo_ingreso) ultimos.set(r.sku, r.ultimo_ingreso);
    }
    const negativos = negativosConCausa(arts, hay, ultimos);
    return NextResponse.json({ ok: true, negativos, causas: contarCausas(negativos) });
  } catch (err) {
    logger.error("[stock/a-revisar] GET error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(pasarRepetidoBody, raw);
    if (parsed.response) return parsed.response;
    const { sku, desde, op_id: opId } = parsed.data;
    if (sku === desde) return NextResponse.json({ error: "Elegí otro artículo" }, { status: 400 });

    const rev = await revisarStockEmpresa(sesion, [{ sku, cantidad: 0 }, { sku: desde, cantidad: 0 }]);
    const neg = rev.find((r) => r.sku === sku);
    const otro = rev.find((r) => r.sku === desde);
    if (!neg?.nombre || !otro?.nombre) return NextResponse.json({ error: "No encontré esos artículos en el stock" }, { status: 404 });
    const paso = pasoDesdeRepetido(neg, otro);
    if (!paso) return NextResponse.json({ error: "No hay nada para pasar: uno no está en negativo o el otro no tiene stock" }, { status: 409 });

    const quien = await quienCarga(sesion);
    const fecha = hoyMovimiento();
    const datos = new Map(rev.map((r) => [r.sku, r]));
    const filas = paso.ajustes.map((a) => ({
      tipo: "ajuste", sku: a.sku, nombre: datos.get(a.sku)?.nombre ?? null, unidad: datos.get(a.sku)?.unidad ?? null,
      cantidad: a.cantidad, ot: null, notas: a.notas, ...quien, fecha,
    }));
    const r = await registrarMovimientos(sesion, filas, { opIds: opId ? [`${opId}-1`, `${opId}-2`] : [] });
    return NextResponse.json({ ok: true, ya: r.ya, cantidad: paso.cantidad });
  } catch (err) {
    logger.error("[stock/a-revisar] POST error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

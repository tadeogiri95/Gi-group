// GET /api/stock/salud — 🩺 Salud del inventario (plan de control de
// inventario del 15/12, parte 6): negativos, % de consumos con OT, exactitud
// de los conteos, cuántos se contaron y quiénes cargan, semana a semana (las
// últimas 8), más lo de hoy. Solo la oficina. Reglas en
// app/lib/saludInventario.js. Todo con el pase del usuario ({ sesion }); lo
// que no se pueda leer (fotos 196, conteos 243) queda sin dato.
// 20/12 (P3 del manual): cada semana trae también los consumos sin OT por
// motivo (de las notas) y por persona.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGetAll } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { semanasHasta, saludPorSemana, saludHoy, consejos, METAS } from "../../../lib/saludInventario";

const leer = (sesion, path, maxFilas = 50000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []).catch(() => []);

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!["gerencial", "administrativo"].includes(sesion.rol)) {
      return NextResponse.json({ error: "La salud del inventario la ve la oficina" }, { status: 403 });
    }
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;

    const e = sesion.empresa_id;
    const hoy = hoyAr();
    const semanas = semanasHasta(hoy);
    const desde = semanas[0].desde;
    const desdeTs = encodeURIComponent(new Date(`${desde}T00:00:00-03:00`).toISOString());
    const [negativosFotos, movimientos, conteos, ultimoConteo] = await Promise.all([
      leer(sesion, `stock_fotos?empresa_id=eq.${e}&fecha=gte.${desde}&stock=lt.0&select=fecha,sku&order=fecha.asc`),
      leer(sesion, `movimientos_stock?empresa_id=eq.${e}&anulado=eq.false&created_at=gte.${desdeTs}&select=tipo,ot,empleado_nombre,notas,created_at,anulado&order=id.asc`, 100000),
      leer(sesion, `conteos_stock?empresa_id=eq.${e}&fecha=gte.${desde}&select=fecha,diferencia,created_at&order=id.asc`),
      leer(sesion, `conteos_stock?empresa_id=eq.${e}&select=fecha,created_at&order=id.desc&limit=1`, 1),
    ]);
    // El último movimiento aunque sea de antes de las 8 semanas
    const ultimoMov = movimientos.length ? [] : await leer(sesion, `movimientos_stock?empresa_id=eq.${e}&anulado=eq.false&select=created_at,anulado&order=id.desc&limit=1`, 1);

    const porSemana = saludPorSemana({ semanas, negativosFotos, movimientos, conteos });
    const deHoy = saludHoy({ movimientos: movimientos.length ? movimientos : ultimoMov, conteos: conteos.length ? conteos : ultimoConteo, hoy });
    // Esta semana recién empieza: los consejos miran la última semana con datos
    const ref = [...porSemana].reverse().find((s) => s.movimientos || s.negativos !== null) || porSemana[porSemana.length - 1];
    return NextResponse.json({ ok: true, hoy, semanas: porSemana, actual: deHoy, consejos: consejos(ref, deHoy), metas: METAS });
  } catch (err) {
    logger.error("[stock/salud] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

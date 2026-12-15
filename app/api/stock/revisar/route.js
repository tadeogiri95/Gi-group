// POST /api/stock/revisar — Antes de un retiro o un consumo, cuánto hay de
// cada artículo según Gypi (el stock de la planilla más lo cargado después) y
// su último ingreso (plan de control de inventario del 15/12, parte 1).
//
// Body: { renglones: [{ sku, cantidad }] } (cantidad 0 = solo mirar).
// Responde { ok, revision: [{ sku, nombre, unidad, hay, pide, falta,
// ultimo_ingreso: { fecha, proveedor, cantidad, origen } | null }] }.
// No graba nada. Cualquiera de la empresa (el operario retira). Reglas en
// app/lib/avisoSinStock.js; lectura en app/lib/avisoSinStockServidor.js.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { revisarStockBody } from "../../../lib/schemas";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { revisarStockEmpresa } from "../../../lib/avisoSinStockServidor";

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(revisarStockBody, raw);
    if (parsed.response) return parsed.response;
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;
    const revision = await revisarStockEmpresa(sesion, parsed.data.renglones);
    return NextResponse.json({ ok: true, revision });
  } catch (err) {
    logger.error("[stock/revisar] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

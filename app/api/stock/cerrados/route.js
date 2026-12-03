// /api/stock/cerrados — Fusible de etapas superadas (pedido de Tadeo, 03/12).
// Reglas en app/lib/fusibleEtapas.js.
//
// GET ?ot=<OT> → lo que el fusible apaga en esa OT (detalle de la OT).
// GET          → solo la oficina: todas las OT con obra sin terminar, para la
//                lista "Cerrado por etapa sin consumo" de Materiales. El
//                consumo se carga con /api/stock/movimientos (registrar_varios).
// Con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { leerCerrados } from "../../../lib/fusibleEtapasServidor";
import { logger } from "../../../lib/logger";

const OT_VALIDA = /^[\w .\-/]{1,40}$/;

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;
    const ot = (new URL(request.url).searchParams.get("ot") || "").trim();
    if (ot && !OT_VALIDA.test(ot)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    if (!ot && !ROLES_GESTION.has(sesion.rol)) {
      return NextResponse.json({ error: "La lista la ve la oficina" }, { status: 403 });
    }
    const { cerrados, articulos } = await leerCerrados(sesion.empresa_id, { sesion, ots: ot ? [ot] : null });
    return NextResponse.json({
      cerrados: cerrados.map((c) => {
        const a = articulos.get(c.sku);
        return { ...c, nombre: a?.nombre || c.sku, unidad: a?.unidad || null };
      }),
    });
  } catch (err) {
    logger.error("[stock/cerrados] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// GET /api/stock/ot-sugerida?sku=… — ⭐ Las OT que más probablemente llevan
// este artículo, para elegirla de un toque al retirar material (plan de
// control de inventario del 15/12, parte 5). No graba nada. Cualquiera de la
// empresa (el operario retira). Reglas en app/lib/otSugerida.js.
//
// Responde { ok, sugeridas: [{ ot, cliente, obra, fecha_entrega, necesario,
// retirado, falta, en_planta, ultima_actividad }] (hasta 3),
// ots_con_falta: [ot] } (todas las OT activas a las que les falta retirarlo).
// Todo con el pase del usuario ({ sesion }); si algo no se puede leer, sin
// sugerencias (nunca frena el retiro).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGetAll } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { enLista } from "../../../lib/stockMotor";
import { sugerirOts, ultimaActividad, DIAS_EN_PLANTA, MAX_SUGERIDAS } from "../../../lib/otSugerida";

const leer = (sesion, path, maxFilas = 20000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []).catch(() => []);

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sku = (new URL(request.url).searchParams.get("sku") || "").trim().slice(0, 60);
    if (!sku) return NextResponse.json({ error: "Falta el artículo" }, { status: 400 });
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;

    const e = sesion.empresa_id;
    const s = encodeURIComponent(enLista([sku]));
    const [necesidades, cambios, movimientos] = await Promise.all([
      leer(sesion, `necesidades_stock?empresa_id=eq.${e}&sku=${s}&select=ot,sku,cantidad,obra_terminada`),
      leer(sesion, `necesidades_cambios?empresa_id=eq.${e}&sku=${s}&select=id,ot,sku,cantidad,created_at`),
      leer(sesion, `movimientos_stock?empresa_id=eq.${e}&sku=${s}&ot=not.is.null&anulado=eq.false&tipo=in.(consumo,devolucion)&select=ot,sku,tipo,cantidad,anulado`),
    ]);
    const ots = [...new Set(necesidades.filter((n) => n.obra_terminada !== true).map((n) => String(n.ot ?? "").trim()).filter(Boolean))];
    if (!ots.length) return NextResponse.json({ ok: true, sugeridas: [], ots_con_falta: [] });

    const hoy = hoyAr();
    const d = new Date(`${hoy}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - DIAS_EN_PLANTA);
    const desde = encodeURIComponent(d.toISOString());
    const activas = [];
    const pasos = [];
    const avances = [];
    for (let i = 0; i < ots.length; i += 100) {
      const lista = encodeURIComponent(enLista(ots.slice(i, i + 100)));
      const [a, p, v] = await Promise.all([
        leer(sesion, `proyectos?empresa_id=eq.${e}&estado=eq.activo&ot=${lista}&select=ot,cliente,obra,fecha_entrega`),
        leer(sesion, `pasos_pieza?empresa_id=eq.${e}&ot=${lista}&created_at=gte.${desde}&select=ot,created_at&order=created_at.desc`),
        leer(sesion, `avance_etapas?empresa_id=eq.${e}&ot=${lista}&updated_at=gte.${desde}&select=ot,updated_at`),
      ]);
      activas.push(...a);
      pasos.push(...p);
      avances.push(...v);
    }
    const todas = sugerirOts({ sku, necesidades, cambios, movimientos, activas, actividad: ultimaActividad(pasos, avances), hoy });
    return NextResponse.json({ ok: true, sugeridas: todas.slice(0, MAX_SUGERIDAS), ots_con_falta: todas.map((t) => t.ot) });
  } catch (err) {
    logger.error("[stock/ot-sugerida] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

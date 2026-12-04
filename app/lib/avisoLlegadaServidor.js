// app/lib/avisoLlegadaServidor.js — Manda los avisos de app/lib/avisoLlegada.js
// (auditoría 04/12, D3). Solo servidor. Nunca hace fallar la recepción.
import { sbGet, sbPost } from "./sbHelpers";
import { enviarPushLegajos } from "./pushGerencia";
import { logger } from "./logger";
import { avisosDeLlegada } from "./avisoLlegada";

const lista = (ids) => [...new Set(ids.filter(Boolean))].join(",");

/** Avisa a quienes pidieron lo que llegó. Devuelve cuántas personas avisó. */
export async function avisarLlegada(sesion, { oc, lineas, items }, { messaging } = {}) {
  try {
    const e = sesion.empresa_id;
    const opts = { sesion, silent: true, fallback: [] };
    const porId = new Map((items || []).map((it) => [it.id, it]));
    const idsPedidos = lista((lineas || []).map((l) => porId.get(l.item_id)?.pedido_id));
    if (!idsPedidos) return 0;
    const pedidos = (await sbGet(`pedidos_compra?empresa_id=eq.${e}&id=in.(${idsPedidos})&select=id,sku,descripcion,unidad,ot,empleado_id`, opts)) || [];
    const idsEmp = lista(pedidos.map((p) => p.empleado_id));
    if (!idsEmp) return 0;
    const empleados = (await sbGet(`empleados?empresa_id=eq.${e}&id=in.(${idsEmp})&select=id,legajo`, opts)) || [];
    const avisos = avisosDeLlegada({ oc, lineas, items, pedidos, empleados, recibe: sesion.empleado_id || null });
    for (const a of avisos) {
      await sbPost("notificaciones", { destinatario_rol: String(a.legajo), tipo: "info", asunto: a.asunto, detalle: a.detalle, urgencia: "normal", empresa_id: e }, { sesion })
        .catch((err) => logger.error("[aviso-llegada] bandeja", err));
      await enviarPushLegajos(e, [a.legajo], { title: a.asunto, body: a.detalle.slice(0, 180), data: { tipo: "compra_llego" } }, { messaging })
        .catch((err) => logger.error("[aviso-llegada] push", err));
    }
    return avisos.length;
  } catch (err) {
    logger.error("[aviso-llegada]", err);
    return 0;
  }
}

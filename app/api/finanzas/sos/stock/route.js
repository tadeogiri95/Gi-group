// /api/finanzas/sos/stock — "¿Entró al depósito?" (I1, auditoría 25/12): las
// facturas de materiales importadas del S.O.S que no sumaron al stock.
// Reglas en app/lib/facturasAlStock.js. Sin migración.
//
//   GET  → { desde, facturas: [{ id, clave, fecha, comprobante, proveedor_id,
//          proveedor, neto, sugeridos: [{ sku, nombre, unidad, precio, fecha }],
//          pedidos: los de compra sin cerrar que puede traer (I2, pedidosDeFactura.js) }] }
//   POST { accion: "descartar" | "volver", id } → "No es para el depósito",
//        o deshacerlo.
//
// El ingreso se guarda con /api/stock/movimientos (registrar_varios), que
// frena el comprobante repetido y el doble toque. Solo el rol Dueño, como
// todo lo del S.O.S. Sin el módulo de stock no pregunta nada.
import { NextResponse } from "next/server";
import { sbGet, sbPatch, sbPost } from "../../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../../lib/accesosServidor";
import { sesionDueno, errorFinanzas } from "../../../../lib/finanzasApi";
import { validateBody } from "../../../../lib/validate";
import { facturaAlStockBody } from "../../../../lib/schemas";
import { ORIGEN_SOS } from "../../../../lib/finanzasSos";
import { CLAVE_FACTURAS_SIN_STOCK, cambiarDescartada, leerDescartadas } from "../../../../lib/facturasAlStock";
import { leerFacturasAlStock } from "../../../../lib/facturasAlStockServidor";

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  try {
    if (await requireModuloSesion(sesion, "stock")) return NextResponse.json({ desde: null, facturas: [] });
    return NextResponse.json(await leerFacturasAlStock(sesion));
  } catch (err) {
    return errorFinanzas(err, "sos/stock GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const { data: d, response: mal } = validateBody(facturaAlStockBody, await request.json().catch(() => null));
  if (mal) return mal;
  const e = sesion.empresa_id;
  try {
    const [op] = (await sbGet(`fin_operaciones?empresa_id=eq.${e}&id=eq.${d.id}&origen=eq.${ORIGEN_SOS}&select=id&limit=1`, { sesion })) || [];
    if (!op) return NextResponse.json({ error: "No encontré esa factura" }, { status: 404 });
    const filtro = `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_FACTURAS_SIN_STOCK}`;
    const [ya] = (await sbGet(`${filtro}&select=valor&limit=1`, { sesion })) || [];
    const valor = { ids: cambiarDescartada(leerDescartadas(ya?.valor), d.id, d.accion === "descartar") };
    if (ya) await sbPatch(filtro, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_FACTURAS_SIN_STOCK, valor }, { sesion });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorFinanzas(err, `sos/stock ${d.accion}`);
  }
}

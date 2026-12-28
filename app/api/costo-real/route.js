// /api/costo-real — Costo previsto y real de una OT (auditoría 12/11, parte 3;
// sin migración; app/lib/costoReal.js).
//
//   GET ?ot=M-7471 → renglones previsto/real (materiales del MRP, retirado de
//       más o fuera del MRP, compras sin stock, mano de obra en planta,
//       retrabajo, instalación, gastos de Finanzas con la OT), totales, avisos
//       y el detalle de lo que suma fuera del MRP. Con el precio de la OT,
//       el margen real y el previsto contra el mínimo (parte 4). Si la OT
//       lleva lustrado tercerizado, su renglón: precio acordado contra las
//       facturas del lustrador (29/11).
//   POST { ot, precio_lustrado } → guarda el precio acordado con el lustrador
//       (precios_lustrado_ot, migración 223; null lo borra).
//
// Solo el Dueño y el Supervisor (comoDueno). Lee con la clave del servidor
// después de verificarlo acá, filtrando siempre por su empresa.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { safeErrorMessage } from "../../lib/validate";
import { comoDueno } from "../../lib/alcance";
import { logger } from "../../lib/logger";
import { faltaMigracionCosto } from "../../lib/costoMaterialesServidor";
import { costoRealDeOt, preciosYMinimo } from "../../lib/costoRealServidor";
import { margen } from "../../lib/margenOt";
import { sbGet, sbHeaders } from "../../lib/sbHelpers";
import { validarPrecioLustrado, AVISO_MIGRACION_223 } from "../../lib/lustradoOt";
import { CLAVE_DESGLOSE, leerDesglose } from "../../lib/costoHoraDesglose";
import { rechazarSiPerfil } from "../../lib/perfilServidor";

export const maxDuration = 30;

const OT_VALIDA = /^[^"',()\\]{1,40}$/;

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!(await comoDueno(sesion))) return NextResponse.json({ error: "Solo el dueño y los supervisores ven el costo de las OT" }, { status: 403 });
    const sinPerfil = await rechazarSiPerfil(sesion, "costos");
    if (sinPerfil) return sinPerfil;
    const ot = new URL(request.url).searchParams.get("ot") || "";
    if (!OT_VALIDA.test(ot)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    try {
      const r = await costoRealDeOt(sesion.empresa_id, ot);
      if (!r) return NextResponse.json({ error: "No se encontró la OT" }, { status: 404 });
      const { fuera, compras, gastos, retrabajo, instalacion, lustrado } = r.extras;
      // Margen (parte 4): precio del Plan contra el costo real y el previsto
      const { precios, minimo } = await preciosYMinimo(sesion.empresa_id, [ot]);
      const precio = precios.get(ot) ?? null;
      // La hora en sus tres partes (parte 10), para repartir la mano de obra
      const [cfg] = (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_DESGLOSE}&select=valor&limit=1`, { silent: true, fallback: [] }).catch(() => [])) || [];
      return NextResponse.json({
        ok: true, ot, ...r.comparativa,
        precio, margen_minimo: minimo,
        margen: margen({ precio, costo: r.comparativa.real, minimo }),
        margen_previsto: margen({ precio, costo: r.comparativa.previsto, minimo }),
        fuera: fuera?.filas || [], compras: compras?.filas || [], gastos: gastos?.filas || [],
        retrabajo_horas: retrabajo || 0, instalacion: instalacion || null,
        lustrado: lustrado ? { precio: lustrado.precio, facturas: lustrado.filas || [], total: lustrado.total || 0, tandas: lustrado.tandas, volvio: lustrado.volvio } : null,
        hora: { desglose: leerDesglose(cfg?.valor) },
      });
    } catch (err) {
      const falta = faltaMigracionCosto(err);
      if (falta) return NextResponse.json({ ok: false, falta_migracion: falta });
      throw err;
    }
  } catch (err) {
    logger.error("[costo-real] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!(await comoDueno(sesion))) return NextResponse.json({ error: "Solo el dueño y los supervisores cargan el precio del lustrador" }, { status: 403 });
    const sinPerfil = await rechazarSiPerfil(sesion, "costos");
    if (sinPerfil) return sinPerfil;
    const body = await request.json().catch(() => null);
    const ot = String(body?.ot || "");
    if (!OT_VALIDA.test(ot)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    const err = validarPrecioLustrado(body?.precio_lustrado);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    const precio = body.precio_lustrado === null || body.precio_lustrado === "" ? null : Math.round(Number(body.precio_lustrado) * 100) / 100;
    const e = sesion.empresa_id;
    const [p] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(ot)}&select=ot&limit=1`)) || [];
    if (!p) return NextResponse.json({ error: "No se encontró la OT" }, { status: 404 });
    const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { silent: true, fallback: [] })) || [];
    const fila = { empresa_id: e, ot, precio, actualizado_nombre: emp?.nombre ? String(emp.nombre).slice(0, 120) : null, updated_at: new Date().toISOString() };
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/precios_lustrado_ot?on_conflict=empresa_id,ot`, {
      method: "POST",
      headers: await sbHeaders({}, { Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(fila),
    });
    if (!r.ok) {
      const txt = await r.text();
      if (/precios_lustrado_ot/.test(txt) && /exist|PGRST205|42P01|find/i.test(txt)) return NextResponse.json({ error: AVISO_MIGRACION_223 }, { status: 409 });
      throw new Error(`precios_lustrado_ot: ${txt}`);
    }
    return NextResponse.json({ ok: true, ot, precio });
  } catch (err) {
    logger.error("[costo-real] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// /api/stock/ingresos-planilla — 📥 Ingresos solo en Gypi (plan de control
// de inventario del 15/12, parte 7; decisión de Tadeo del 16/12). Reglas en
// app/lib/ingresosSoloGypi.js.
//
// GET  (oficina) → { activo, desde, cargados: [...] }: si rige, los ingresos
//      cargados a mano en la planilla MRP desde ese día.
// POST { accion: "activar" | "desactivar" } (Dueño y Supervisor) → guarda o
//      saca la fecha desde la que rige (config_sistema "ingresos_solo_gypi").
// Los precios (precios_articulos) son de gestión: se leen con el pase del
// usuario de la oficina, sin el precio.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { ingresosPlanillaBody } from "../../../lib/schemas";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { comoDueno } from "../../../lib/alcance";
import { logger } from "../../../lib/logger";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { CLAVE_INGRESOS_SOLO_GYPI, cargadosEnPlanilla, desdeSoloGypi } from "../../../lib/ingresosSoloGypi";

async function entrar(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { res: respuestaNoAutorizado() };
  if (!["gerencial", "administrativo"].includes(sesion.rol)) {
    return { res: NextResponse.json({ error: "Los ingresos los ve la oficina" }, { status: 403 }) };
  }
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { res: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "stock");
  if (sinModulo) return { res: sinModulo };
  return { sesion };
}

const filtroCfg = (e) => `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_INGRESOS_SOLO_GYPI}`;

export async function GET(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    const e = sesion.empresa_id;
    const [cfg] = (await sbGet(`${filtroCfg(e)}&select=valor&limit=1`, { silent: true, fallback: [] })) || [];
    const desde = desdeSoloGypi(cfg?.valor);
    if (!desde) return NextResponse.json({ ok: true, activo: false, desde: null, cargados: [] });
    const desdeTs = encodeURIComponent(new Date(`${desde}T00:00:00-03:00`).toISOString());
    const precios = await sbGetAll(
      `precios_articulos?empresa_id=eq.${e}&origen=eq.mrp&cantidad=gt.0&created_at=gte.${desdeTs}&select=sku,nombre,proveedor,comprobante,cantidad,fecha,origen,referencia,created_at&order=created_at.desc`,
      { sesion, maxFilas: 5000 }
    ).then((r) => r.data || []).catch(() => []);
    return NextResponse.json({ ok: true, activo: true, desde, cargados: cargadosEnPlanilla(precios, desde) });
  } catch (err) {
    logger.error("[stock/ingresos-planilla] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    if (!(await comoDueno(sesion))) return NextResponse.json({ error: "Solo el dueño y los supervisores cambian dónde se cargan los ingresos" }, { status: 403 });
    const parsed = validateBody(ingresosPlanillaBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const d = parsed.data;
    const e = sesion.empresa_id;
    const valor = d.accion === "activar" ? { desde: hoyAr() } : { desde: null };
    const ya = await sbGet(`${filtroCfg(e)}&select=clave&limit=1`, { silent: true, fallback: [] });
    if (ya?.length) await sbPatch(filtroCfg(e), { valor });
    else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_INGRESOS_SOLO_GYPI, valor });
    return NextResponse.json({ ok: true, activo: !!valor.desde, desde: valor.desde });
  } catch (err) {
    logger.error("[stock/ingresos-planilla] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

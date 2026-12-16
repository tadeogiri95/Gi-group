// /api/stock/unidades — 📏 Unidad de compra de cada artículo (plan de control
// de inventario del 15/12, parte 8; migración 244). Reglas en
// app/lib/unidadesCompra.js.
//
// GET  (todos los del módulo Stock) → { unidades: [{ sku, unidad, factor }],
//      falta_migracion }: las equivalencias que guardó la oficina. Las que
//      salen del nombre ("... 6MT") las arma cada pantalla.
// POST (Dueño y Administración)
//      { accion: "guardar", sku, unidad, factor } → guarda o cambia la del artículo.
//      { accion: "sacar", sku }                    → vuelve a la del nombre (o ninguna).
// Todo con el pase del usuario ({ sesion }). Sin la 244, el GET devuelve la
// lista vacía y el POST 409 sin tocar nada.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { unidadesCompraBody } from "../../../lib/schemas";
import { sbDelete, sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { logger } from "../../../lib/logger";
import { quienCarga } from "../../../lib/stockMotor";
import { validarEquivalencia } from "../../../lib/unidadesCompra";

const falta244 = (err) => /unidades_compra/.test(String(err?.message)) && /42P01|does not exist|PGRST205|schema cache/.test(String(err?.message));
const AVISO_244 = "Para guardar la unidad de compra falta correr la migración 244 en Supabase.";

async function entrar(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { res: respuestaNoAutorizado() };
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { res: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "stock");
  if (sinModulo) return { res: sinModulo };
  return { sesion };
}

export async function GET(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    try {
      const { data } = await sbGetAll(`unidades_compra?empresa_id=eq.${sesion.empresa_id}&select=sku,unidad,factor&order=sku.asc`, { sesion, maxFilas: 20000 });
      return NextResponse.json({ ok: true, unidades: (data || []).map((u) => ({ ...u, factor: Number(u.factor) })), falta_migracion: false });
    } catch (err) {
      if (falta244(err)) return NextResponse.json({ ok: true, unidades: [], falta_migracion: true });
      throw err;
    }
  } catch (err) {
    logger.error("[stock/unidades] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, res } = await entrar(request);
    if (res) return res;
    if (!["gerencial", "administrativo"].includes(sesion.rol)) {
      return NextResponse.json({ error: "La unidad de compra la cambia la oficina" }, { status: 403 });
    }
    const parsed = validateBody(unidadesCompraBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const d = parsed.data;
    const e = sesion.empresa_id;
    const opts = { sesion };
    const [art] = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(d.sku)}&select=sku,unidad&limit=1`, opts)) || [];
    if (!art) return NextResponse.json({ error: "No encontré ese artículo" }, { status: 404 });
    const filtro = `unidades_compra?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(d.sku)}`;
    try {
      if (d.accion === "sacar") {
        await sbDelete(filtro, opts);
        return NextResponse.json({ ok: true, sku: d.sku, unidad: null });
      }
      const eq = validarEquivalencia({ unidad: d.unidad, factor: d.factor }, art.unidad);
      if (eq.error) return NextResponse.json({ error: eq.error }, { status: 400 });
      const { empleado_nombre } = await quienCarga(sesion);
      const fila = { unidad: eq.unidad, factor: eq.factor, empleado_nombre, updated_at: new Date().toISOString() };
      const ya = await sbGet(`${filtro}&select=sku&limit=1`, opts);
      if (ya?.length) await sbPatch(filtro, fila, opts);
      else await sbPost("unidades_compra", { empresa_id: e, sku: d.sku, ...fila }, opts);
      return NextResponse.json({ ok: true, sku: d.sku, unidad: eq.unidad, factor: eq.factor });
    } catch (err) {
      if (falta244(err)) return NextResponse.json({ error: AVISO_244, falta_migracion: true }, { status: 409 });
      throw err;
    }
  } catch (err) {
    logger.error("[stock/unidades] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

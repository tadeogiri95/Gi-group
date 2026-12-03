// /api/avisos — 📣 Cartelera de avisos de la empresa (03/12, mejora del
// operario en el celular, parte 4; migración 226).
//
// GET  → los avisos vigentes (sin fecha de fin o con fin hoy o después),
//        fijados primero. Los lee cualquiera de la empresa.
// POST { accion: "crear", titulo, texto?, fijado?, hasta? } → publica (solo la oficina).
//      { accion: "borrar", id } → lo saca de la cartelera (solo la oficina).
// Con el pase del usuario ({ sesion }): cada empresa ve solo lo suyo (RLS).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { avisosEmpresaBody } from "../../lib/schemas";
import { sbGet, sbPost, sbDelete } from "../../lib/sbHelpers";
import { ROLES_GESTION } from "../../lib/dataPolicy";
import { hoyArg } from "../../lib/dates";
import { avisosVigentes, falta226 } from "../../lib/avisosEmpresa";
import { logger } from "../../lib/logger";

const SIN_226 = "Falta correr la migración 226 (cartelera de avisos) en Supabase.";

export async function GET(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  try {
    const hoy = hoyArg();
    const filas = await sbGet(`avisos_empresa?empresa_id=eq.${sesion.empresa_id}&or=(hasta.is.null,hasta.gte.${hoy})&order=created_at.desc,id.desc&limit=50`, { sesion });
    return NextResponse.json({ ok: true, avisos: avisosVigentes(filas || [], hoy) });
  } catch (e) {
    if (falta226(e)) return NextResponse.json({ ok: true, avisos: [], falta: 226 });
    logger.error("avisos GET", e);
    return NextResponse.json({ error: safeErrorMessage(e) }, { status: 500 });
  }
}

export async function POST(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  if (!ROLES_GESTION.has(sesion.rol)) return NextResponse.json({ error: "Los avisos los publica la oficina" }, { status: 403 });
  const v = validateBody(avisosEmpresaBody, await request.json().catch(() => null));
  if (v.response) return v.response;
  const b = v.data;
  try {
    if (b.accion === "borrar") {
      await sbDelete(`avisos_empresa?id=eq.${b.id}&empresa_id=eq.${sesion.empresa_id}`, { sesion });
      return NextResponse.json({ ok: true });
    }
    const yo = await sbGet(`empleados?id=eq.${sesion.empleado_id}&select=nombre,apodo`, { sesion, silent: true, fallback: [] });
    const autor = (yo?.[0]?.apodo || yo?.[0]?.nombre || "").slice(0, 80) || null;
    const [aviso] = await sbPost("avisos_empresa", {
      empresa_id: sesion.empresa_id, titulo: b.titulo, texto: b.texto || null, autor,
      creado_por: sesion.empleado_id || null, fijado: !!b.fijado, hasta: b.hasta || null,
    }, { sesion });
    return NextResponse.json({ ok: true, aviso });
  } catch (e) {
    if (falta226(e)) return NextResponse.json({ error: SIN_226 }, { status: 409 });
    logger.error("avisos POST", e);
    return NextResponse.json({ error: safeErrorMessage(e) }, { status: 500 });
  }
}

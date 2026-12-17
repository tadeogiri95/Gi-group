// /api/finanzas/repetidos-libro — A6 de la auditoría del 17/12: lo cargado en
// el libro de Google y también en Gypi (reglas en app/lib/finanzasRepetidosLibro.js).
// Sin migración. Se ve en Finanzas → 📆 Devengamiento, debajo de "Asientos
// para ordenar".
//
//   GET → { parejas, libro: { conectado, solo_lectura_at } }: cada pareja con
//       el renglón del libro y la operación de Gypi. Anular la copia del libro
//       se hace con POST /api/finanzas/operaciones accion "anular_varias" (lo
//       del libro anulado no vuelve al pasar el histórico). Sin parejas y con
//       el libro conectado, la pantalla ofrece pasarlo a copia de Gypi (POST
//       /api/finanzas/libro accion "espejo_completo").
//   POST { accion: "no_es", libro_id, gypi_id } → "No es lo mismo": la pareja
//       no vuelve a aparecer.
//
// Solo el rol Dueño, con el pase del usuario.
import { NextResponse } from "next/server";
import { sbGet, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { CLAVE_REPETIDOS_LIBRO, conRevisada, leerRevisadas } from "../../../lib/finanzasRepetidosLibro";
import { leerConfig, leerRepetidosLibro } from "../../../lib/finanzasRepetidosLibroServidor";

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  try {
    const { parejas, libro } = await leerRepetidosLibro(sesion);
    return NextResponse.json({ ok: true, parejas, libro });
  } catch (err) {
    return errorFinanzas(err, "repetidos-libro GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (d?.accion !== "no_es") return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const libroId = Number(d.libro_id);
  const gypiId = Number(d.gypi_id);
  if (![libroId, gypiId].every((n) => Number.isInteger(n) && n > 0) || libroId === gypiId) {
    return NextResponse.json({ error: "Faltan las dos operaciones" }, { status: 400 });
  }
  const e = sesion.empresa_id;
  try {
    const ops = (await sbGet(`fin_operaciones?empresa_id=eq.${e}&id=in.(${libroId},${gypiId})&select=id,origen`, { sesion, silent: true, fallback: [] })) || [];
    const libro = ops.find((o) => o.id === libroId);
    if (!libro || !ops.some((o) => o.id === gypiId)) return NextResponse.json({ error: "No encontré esas operaciones" }, { status: 404 });
    if (libro.origen !== "libro") return NextResponse.json({ error: "La primera tiene que ser la copiada del libro" }, { status: 400 });
    const cfg = await leerConfig(sesion, CLAVE_REPETIDOS_LIBRO);
    const base = cfg.valor && typeof cfg.valor === "object" && !Array.isArray(cfg.valor) ? cfg.valor : {};
    const valor = { ...base, no_son: conRevisada(leerRevisadas(base), libroId, gypiId) };
    if (cfg.existe) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_REPETIDOS_LIBRO}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_REPETIDOS_LIBRO, valor }, { sesion });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorFinanzas(err, "repetidos-libro POST");
  }
}

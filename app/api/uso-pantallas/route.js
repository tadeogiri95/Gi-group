// app/api/uso-pantallas — Qué pantallas abre cada persona de la oficina
// (29/12, punto 4 del plan para simplificar Gypi; migración 268; reglas en
// app/lib/usoPantallas.js).
//   POST { pantalla } → anota que quien entra la abrió hoy (oficina; una vez por día)
//   GET  ?dias=30     → { filas: [{ empleado_id, pantalla, dias }], nombres, sin_268 } (solo el Dueño)
// La tabla no tiene políticas: va con la service key y siempre con la empresa de la sesión.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { sbGet, sbGetAll } from "../../lib/sbHelpers";
import { hoyArg } from "../../lib/dates";
import { sumarDias } from "../../lib/cargaPlanta";
import { contarDias } from "../../lib/usoPantallas";

const sb = () => ({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const oficina = (rol) => rol === "gerencial" || rol === "administrativo";
const falta268 = (texto) => /uso_pantallas|42P01|PGRST20[05]|schema cache/.test(String(texto || ""));

async function sesionDe(request) {
  const sesion = await validarToken(request);
  return sesion?.empresa_id && sesion.empleado_id ? sesion : null;
}

export async function POST(request) {
  const sesion = await sesionDe(request);
  if (!sesion) return respuestaNoAutorizado();
  if (!oficina(sesion.rol)) return json({ ok: true, anotada: false });
  const body = await request.json().catch(() => null);
  const pantalla = body?.pantalla;
  if (typeof pantalla !== "string" || !/^[a-z0-9_:-]{1,60}$/.test(pantalla)) return json({ error: "Pantalla inválida" }, 400);
  try {
    const r = await fetch(`${sb().url}/rest/v1/uso_pantallas?on_conflict=empresa_id,empleado_id,fecha,pantalla`, {
      method: "POST",
      headers: { apikey: sb().key, Authorization: `Bearer ${sb().key}`, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ empresa_id: sesion.empresa_id, empleado_id: sesion.empleado_id, fecha: hoyArg(), pantalla }),
    });
    if (!r.ok) {
      const texto = await r.text().catch(() => "");
      return json({ ok: false, sin_268: falta268(texto) });
    }
    return json({ ok: true, anotada: true });
  } catch {
    return json({ ok: false });
  }
}

export async function GET(request) {
  const sesion = await sesionDe(request);
  if (!sesion) return respuestaNoAutorizado();
  if (sesion.rol !== "gerencial") return json({ error: "Lo ve gerencia" }, 403);
  const pedidos = Number(new URL(request.url).searchParams.get("dias"));
  const dias = [7, 30, 90].includes(pedidos) ? pedidos : 30;
  const desde = sumarDias(hoyArg(), -(dias - 1));
  const e = sesion.empresa_id;
  try {
    const { data, truncado } = await sbGetAll(`uso_pantallas?empresa_id=eq.${e}&fecha=gte.${desde}&select=empleado_id,pantalla,fecha&order=id.asc`);
    const gente = (await sbGet(`empleados?empresa_id=eq.${e}&select=id,nombre`, { silent: true, fallback: [] })) || [];
    const nombres = Object.fromEntries(gente.map((g) => [g.id, g.nombre]));
    return json({ ok: true, dias, desde, filas: contarDias(data), nombres, ...(truncado ? { truncado: true } : {}) });
  } catch (err) {
    if (falta268(err?.message)) return json({ ok: true, dias, desde, filas: [], nombres: {}, sin_268: true });
    return json({ error: "No se pudo leer el uso de las pantallas" }, 500);
  }
}

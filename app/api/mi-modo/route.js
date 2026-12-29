// app/api/mi-modo — Modo "Lo esencial" de quien entra (29/12; reglas en
// app/lib/modoEsencial.js). Sin migración: va en config_sistema, una clave por persona.
//   GET  → { esencial: boolean }
//   POST { esencial: boolean } → lo guarda solo para sí mismo.
// Solo la oficina (el operario no tiene menú de gestión). Cada uno toca solo
// su propia clave: por eso va con la service key.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { claveModoEsencial } from "../../lib/modoEsencial";

const sb = () => ({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
const headers = (extra = {}) => ({ apikey: sb().key, Authorization: `Bearer ${sb().key}`, "Content-Type": "application/json", ...extra });
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const oficina = (rol) => rol === "gerencial" || rol === "administrativo";

async function sesionDe(request) {
  const sesion = await validarToken(request);
  return sesion?.empresa_id && sesion.empleado_id ? sesion : null;
}

export async function GET(request) {
  const sesion = await sesionDe(request);
  if (!sesion) return respuestaNoAutorizado();
  if (!oficina(sesion.rol)) return json({ esencial: false });
  try {
    const clave = encodeURIComponent(claveModoEsencial(sesion.empleado_id));
    const r = await fetch(`${sb().url}/rest/v1/config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${clave}&select=valor&limit=1`, { headers: headers() });
    if (!r.ok) return json({ esencial: false });
    const valor = (await r.json())?.[0]?.valor;
    return json({ esencial: valor === true || valor?.activo === true });
  } catch {
    return json({ esencial: false });
  }
}

export async function POST(request) {
  const sesion = await sesionDe(request);
  if (!sesion) return respuestaNoAutorizado();
  if (!oficina(sesion.rol)) return json({ error: "El modo Lo esencial es para la oficina" }, 403);
  const body = await request.json().catch(() => null);
  if (typeof body?.esencial !== "boolean") return json({ error: "Falta decir si se prende o se apaga" }, 400);
  try {
    const r = await fetch(`${sb().url}/rest/v1/config_sistema?on_conflict=empresa_id,clave`, {
      method: "POST",
      headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify({ empresa_id: sesion.empresa_id, clave: claveModoEsencial(sesion.empleado_id), valor: { activo: body.esencial }, updated_at: new Date().toISOString() }),
    });
    if (!r.ok) return json({ error: "No se pudo guardar" }, 500);
    return json({ ok: true, esencial: body.esencial });
  } catch {
    return json({ error: "No se pudo guardar" }, 500);
  }
}

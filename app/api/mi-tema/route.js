// app/api/mi-tema — El tema de colores de quien entra (28/12, cambio 16;
// migración 267; reglas en app/lib/theme.js).
//   GET  → { tema } (null = el de la empresa; sin la 267 también null)
//   POST { tema: "oscuro" | null } → lo guarda solo para sí mismo.
// Cualquiera con sesión, y solo su propia fila: por eso va con la service key.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { esTemaValido } from "../../lib/theme";

const FALTA_267 = "Para elegir tu tema falta correr la migración 267 en Supabase.";
const sb = () => ({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
const headers = (extra = {}) => ({ apikey: sb().key, Authorization: `Bearer ${sb().key}`, "Content-Type": "application/json", ...extra });
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const faltaColumna = (status, texto) => (status === 400 || status === 404) && /tema|42703|PGRST20[04]|schema cache/.test(texto);
const fila = (sesion) => `empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}`;

async function sesionDe(request) {
  const sesion = await validarToken(request);
  return sesion?.empresa_id && sesion.empleado_id ? sesion : null;
}

export async function GET(request) {
  const sesion = await sesionDe(request);
  if (!sesion) return respuestaNoAutorizado();
  try {
    const r = await fetch(`${sb().url}/rest/v1/${fila(sesion)}&select=tema&limit=1`, { headers: headers() });
    if (!r.ok) return json({ tema: null, sin_267: faltaColumna(r.status, await r.text().catch(() => "")) });
    const tema = (await r.json())?.[0]?.tema ?? null;
    return json({ tema: esTemaValido(tema) ? tema : null });
  } catch {
    return json({ tema: null });
  }
}

export async function POST(request) {
  const sesion = await sesionDe(request);
  if (!sesion) return respuestaNoAutorizado();
  const body = await request.json().catch(() => null);
  const tema = body?.tema ?? null;
  if (tema !== null && !esTemaValido(tema)) return json({ error: "Ese tema no existe" }, 400);
  try {
    const r = await fetch(`${sb().url}/rest/v1/${fila(sesion)}`, { method: "PATCH", headers: headers({ Prefer: "return=minimal" }), body: JSON.stringify({ tema }) });
    if (!r.ok) {
      const texto = await r.text().catch(() => "");
      if (faltaColumna(r.status, texto)) return json({ error: FALTA_267, falta_migracion: 267 }, 409);
      return json({ error: "No se pudo guardar el tema" }, 500);
    }
    return json({ ok: true, tema });
  } catch {
    return json({ error: "No se pudo guardar el tema" }, 500);
  }
}

// app/api/puestos/mio — El puesto de quien entra, para armar su Inicio
// (28/12, cambio 15; reglas en app/lib/inicioPorPuesto.js).
//   GET → { puesto, area, etapa_codigo } o { puesto: null } (sin puesto o sin la 249/250).
// Lo puede pedir cualquiera con sesión, solo para sí mismo: por eso se lee con
// la service key filtrando por su propio empleado.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";

const sb = () => ({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
const leer = async (path) => {
  const r = await fetch(`${sb().url}/rest/v1/${path}`, { headers: { apikey: sb().key, Authorization: `Bearer ${sb().key}` } });
  return r.ok ? r.json() : null;
};
const json = (body) => NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });

export async function GET(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id || !sesion.empleado_id) return respuestaNoAutorizado();
  try {
    const e = sesion.empresa_id;
    const yo = (await leer(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=puesto_id&limit=1`))?.[0];
    if (!yo?.puesto_id) return json({ puesto: null });
    const p = (await leer(`puestos_trabajo?id=eq.${yo.puesto_id}&empresa_id=eq.${e}&select=nombre,area_id,etapa_codigo&limit=1`))?.[0];
    if (!p) return json({ puesto: null });
    const a = p.area_id ? (await leer(`areas_trabajo?id=eq.${p.area_id}&empresa_id=eq.${e}&select=nombre&limit=1`))?.[0] : null;
    return json({ puesto: p.nombre, area: a?.nombre || null, etapa_codigo: p.etapa_codigo || null });
  } catch {
    return json({ puesto: null });
  }
}

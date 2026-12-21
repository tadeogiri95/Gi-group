// app/api/polivalencia — 🧩 Polivalencia con grados de 0 a 3 (parte 3 de
// puestos de trabajo, 21/12; migración 251; reglas en app/lib/polivalencia.js).
//   GET  → { filas } grados de la empresa (sin fila = 0).
//   POST { filas: [{ empleado_id, puesto_id, grado }] } → guarda (grado 0 borra), con quién y cuándo
//        { accion: "meta", puesto_id, meta }            → cuántas personas con grado 2 o más debería tener
// Lo lleva la oficina (Dueño, Supervisor y Administración), con el pase del usuario.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { isUUID, safeErrorMessage } from "../../lib/validate";
import { sbGet, sbHeaders, sbDelete, sbPatch } from "../../lib/sbHelpers";
import { logger } from "../../lib/logger";
import { nombreEmpleado } from "../../lib/comprasRecepcion";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ROLES_OK = new Set(["gerencial", "administrativo"]);
const MAX_FILAS = 500;
const FALTA_251 = "Para la polivalencia con grados falta correr la migración 251 en Supabase.";
const falta251 = (err) => /polivalencia|meta_polivalencia/.test(String(err?.message)) && /does not exist|42P01|42703|PGRST20[045]|schema cache/.test(String(err?.message));
const error = (msg, status = 400) => NextResponse.json({ error: msg }, { status });

async function sesionOficina(req) {
  const sesion = await validarToken(req);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_OK.has(sesion.rol)) return { response: error("La polivalencia la lleva la oficina", 403) };
  return { sesion };
}

export async function GET(req) {
  try {
    const { sesion, response } = await sesionOficina(req);
    if (response) return response;
    try {
      const filas = await sbGet(`polivalencia?empresa_id=eq.${sesion.empresa_id}&select=empleado_id,puesto_id,grado,evaluado_at,evaluado_por`, { sesion });
      return NextResponse.json({ ok: true, filas: filas || [] });
    } catch (err) {
      if (falta251(err)) return NextResponse.json({ ok: false, error: FALTA_251, falta_migracion: 251 });
      throw err;
    }
  } catch (err) {
    logger.error("[polivalencia] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

/** Los ids de la lista que son de la empresa. */
async function deLaEmpresa(sesion, tabla, ids) {
  if (!ids.length) return new Set();
  const filas = await sbGet(`${tabla}?empresa_id=eq.${sesion.empresa_id}&id=in.(${ids.join(",")})&select=id`, { sesion });
  return new Set((filas || []).map((f) => f.id));
}

async function guardarGrados(sesion, filas) {
  if (!Array.isArray(filas) || !filas.length) return error("No hay grados para guardar");
  if (filas.length > MAX_FILAS) return error(`Como mucho ${MAX_FILAS} por vez`);
  const limpias = [];
  for (const f of filas) {
    const grado = Number(f?.grado);
    if (!isUUID(f?.empleado_id) || !isUUID(f?.puesto_id) || !Number.isInteger(grado) || grado < 0 || grado > 3) return error("Grado inválido: va de 0 a 3");
    limpias.push({ empleado_id: f.empleado_id, puesto_id: f.puesto_id, grado });
  }
  const [emps, puestos] = await Promise.all([
    deLaEmpresa(sesion, "empleados", [...new Set(limpias.map((f) => f.empleado_id))]),
    deLaEmpresa(sesion, "puestos_trabajo", [...new Set(limpias.map((f) => f.puesto_id))]),
  ]);
  if (limpias.some((f) => !emps.has(f.empleado_id) || !puestos.has(f.puesto_id))) return error("Esa persona o ese puesto no es de la empresa", 404);
  const e = sesion.empresa_id;
  const quien = (await nombreEmpleado(sesion)) || "Gerencia";
  const ahora = new Date().toISOString();
  // Grado 0 = no lo hace: se borra la fila
  for (const f of limpias.filter((x) => x.grado === 0)) {
    await sbDelete(`polivalencia?empresa_id=eq.${e}&empleado_id=eq.${f.empleado_id}&puesto_id=eq.${f.puesto_id}`, { sesion });
  }
  const conGrado = limpias.filter((x) => x.grado > 0).map((f) => ({ ...f, empresa_id: e, evaluado_at: ahora, evaluado_por: quien }));
  if (conGrado.length) {
    const r = await fetch(`${SB_URL}/rest/v1/polivalencia?on_conflict=empresa_id,empleado_id,puesto_id`, {
      method: "POST",
      headers: await sbHeaders({ sesion }, { Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(conGrado),
    });
    if (!r.ok) throw new Error(`POST polivalencia: ${await r.text()}`);
  }
  return NextResponse.json({ ok: true, guardadas: limpias.length, filas: limpias.map((f) => ({ ...f, evaluado_at: f.grado ? ahora : null, evaluado_por: f.grado ? quien : null })) });
}

async function guardarMeta(sesion, d) {
  if (!isUUID(d?.puesto_id)) return error("Puesto inválido");
  const meta = d.meta === null || d.meta === "" ? null : Number(d.meta);
  if (meta !== null && (!Number.isInteger(meta) || meta < 0 || meta > 99)) return error("La meta va de 0 a 99");
  const [fila] = (await sbPatch(`puestos_trabajo?id=eq.${d.puesto_id}&empresa_id=eq.${sesion.empresa_id}`, { meta_polivalencia: meta }, { sesion })) || [];
  if (!fila) return error("No encontré ese puesto", 404);
  return NextResponse.json({ ok: true, puesto_id: fila.id, meta: fila.meta_polivalencia ?? null });
}

export async function POST(req) {
  try {
    const { sesion, response } = await sesionOficina(req);
    if (response) return response;
    const d = await req.json().catch(() => null);
    try {
      if (d?.accion === "meta") return await guardarMeta(sesion, d);
      return await guardarGrados(sesion, d?.filas);
    } catch (err) {
      if (falta251(err)) return NextResponse.json({ error: FALTA_251, falta_migracion: 251 }, { status: 409 });
      throw err;
    }
  } catch (err) {
    logger.error("[polivalencia] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// app/api/induccion — 🎓 Inducción por puesto (sugerencia H1 del manual de
// gerencia, 20/12; migración 247; reglas en app/lib/induccion.js).
//   GET → las inducciones de la empresa (una fila por persona).
//   POST { empleado_id, plantilla?, paso?, hecho?, firmar? } → cambia la
//       plantilla, tilda o destilda un paso, o la firma el jefe (con todos los
//       pasos hechos). Firmada, cambiar un paso borra la firma.
// Solo gerencial o administrativo, con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { isUUID, safeErrorMessage } from "../../lib/validate";
import { sbGet, sbHeaders } from "../../lib/sbHelpers";
import { logger } from "../../lib/logger";
import { ID_PLANTILLAS, avance, pasosDe, pasosDePuesto, plantillaPropuesta } from "../../lib/induccion";
import { getModulosEmpresa } from "../../lib/planEnforcement";
import { nombreEmpleado } from "../../lib/comprasRecepcion";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ROLES_OK = new Set(["gerencial", "administrativo"]);
const FALTA_247 = "Para usar la inducción falta correr la migración 247 en Supabase.";
const falta247 = (err) => /induccion_empleado/.test(String(err?.message)) && /does not exist|42P01|PGRST20[05]|schema cache/.test(String(err?.message));
const faltaMigracion = () => NextResponse.json({ error: FALTA_247, falta_migracion: 247 }, { status: 409 });

async function sesionOficina(req) {
  const sesion = await validarToken(req);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_OK.has(sesion.rol)) return { response: NextResponse.json({ error: "La inducción la lleva la oficina" }, { status: 403 }) };
  return { sesion };
}

export async function GET(req) {
  try {
    const { sesion, response } = await sesionOficina(req);
    if (response) return response;
    try {
      const filas = await sbGet(`induccion_empleado?empresa_id=eq.${sesion.empresa_id}&select=*`, { sesion });
      return NextResponse.json({ ok: true, filas: filas || [] });
    } catch (err) {
      if (falta247(err)) return NextResponse.json({ ok: false, error: FALTA_247, falta_migracion: 247 });
      throw err;
    }
  } catch (err) {
    logger.error("[induccion] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const { sesion, response } = await sesionOficina(req);
    if (response) return response;
    const d = await req.json().catch(() => null);
    if (!isUUID(d?.empleado_id)) return NextResponse.json({ error: "empleado_id inválido" }, { status: 400 });
    if (d.plantilla !== undefined && !ID_PLANTILLAS.includes(d.plantilla)) return NextResponse.json({ error: "Ese puesto no tiene inducción" }, { status: 400 });
    const e = sesion.empresa_id;
    const base = `empleados?id=eq.${d.empleado_id}&empresa_id=eq.${e}&limit=1&select=id,rol,area,es_instalador,es_mantenimiento`;
    // Con el puesto del catálogo (migraciones 249/250), su inducción se suma a la plantilla
    const [emp] = (await sbGet(`${base},puesto_id`, { sesion, silent: true })) || (await sbGet(base, { sesion })) || [];
    if (!emp) return NextResponse.json({ error: "No encontré a esa persona" }, { status: 404 });
    const [puesto] = emp.puesto_id
      ? (await sbGet(`puestos_trabajo?id=eq.${emp.puesto_id}&empresa_id=eq.${e}&select=nombre,induccion,area_id&limit=1`, { sesion, silent: true, fallback: [] })) || []
      : [];
    const extra = pasosDePuesto(puesto);
    let actual;
    try {
      [actual] = (await sbGet(`induccion_empleado?empresa_id=eq.${e}&empleado_id=eq.${emp.id}&select=*&limit=1`, { sesion })) || [];
    } catch (err) {
      if (falta247(err)) return faltaMigracion();
      throw err;
    }
    const plantilla = d.plantilla || actual?.plantilla || plantillaPropuesta(emp, { puesto: puesto?.nombre });
    const pasos = { ...(actual?.pasos || {}) };
    let firma = { firmada_por_nombre: actual?.firmada_por_nombre ?? null, firmada_at: actual?.firmada_at ?? null };
    const quien = await nombreEmpleado(sesion);
    if (d.paso !== undefined) {
      if (!pasosDe(plantilla, extra).some((p) => p.id === d.paso)) return NextResponse.json({ error: "Ese paso no es de esta inducción" }, { status: 400 });
      if (d.hecho) pasos[d.paso] = { at: new Date().toISOString(), por: quien };
      else delete pasos[d.paso];
      firma = { firmada_por_nombre: null, firmada_at: null };
    }
    if (d.plantilla !== undefined && d.plantilla !== actual?.plantilla) firma = { firmada_por_nombre: null, firmada_at: null };
    if (d.firmar) {
      // Con el Fichaje apagado ese paso no se muestra: tampoco se exige
      const sinFichaje = (await getModulosEmpresa(e)).apagados.includes("fichaje");
      if (!avance({ pasos }, plantilla, extra, { sinFichaje }).completa) return NextResponse.json({ error: "Faltan pasos: tildá todo lo que ya sabe antes de firmar" }, { status: 409 });
      firma = { firmada_por_nombre: quien || "Gerencia", firmada_at: new Date().toISOString() };
    }
    const fila = { empresa_id: e, empleado_id: emp.id, plantilla, pasos, ...firma, updated_at: new Date().toISOString() };
    try {
      // Una fila por persona: la crea o la reemplaza
      const r = await fetch(`${SB_URL}/rest/v1/induccion_empleado?on_conflict=empresa_id,empleado_id`, {
        method: "POST",
        headers: await sbHeaders({ sesion }, { Prefer: "resolution=merge-duplicates,return=minimal" }),
        body: JSON.stringify(fila),
      });
      if (!r.ok) throw new Error(`POST induccion_empleado: ${await r.text()}`);
      return NextResponse.json({ ok: true, fila });
    } catch (err) {
      if (falta247(err)) return faltaMigracion();
      throw err;
    }
  } catch (err) {
    logger.error("[induccion] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

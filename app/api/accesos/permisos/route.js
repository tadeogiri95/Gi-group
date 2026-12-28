// app/api/accesos/permisos/route.js — Permisos especiales por persona y "Ver
// Gypi como…" (28/12, cambio 13; migración 266; reglas en
// app/lib/permisosEspeciales.js). Solo el titular de la cuenta.
//
//   GET   → todo el personal activo con su rol, su nivel (y el perfil del
//           nivel), su acceso (lo que tiene oculto, si configura) y los
//           permisos tildados. sin_266: falta la migración.
//   PATCH { empleado_id, permisos: string[] } → los tildes de esa persona
//           (solo los que su nivel marca como "Permiso").
//   PATCH { aplicar: boolean } → prende o apaga que el servidor aplique el
//           perfil (cambio 14; config_sistema perfil_aplicado). GET trae
//           aplicado y conflictos (alta de proveedor + aprobó/pagó sus OP).
//
// accesos_personas solo la usa el servidor con la service key.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { accesoSesion, leerAccesos, invalidarCacheAccesos } from "../../../lib/accesosServidor";
import { accesoDe, esOficina } from "../../../lib/accesos";
import { perfilDe } from "../../../lib/perfilNivel";
import { limpiarPermisos, permisosPosibles } from "../../../lib/permisosEspeciales";
import { logAudit } from "../../../lib/audit";
import { CLAVE_PERFIL_APLICADO, conflictosDeEmpresa, invalidarCachePerfil, perfilAplicado } from "../../../lib/perfilServidor";
import { ipCliente } from "../../../lib/ip";
import { isUUID, safeErrorMessage } from "../../../lib/validate";

const FALTA_266 = "Para guardar los permisos especiales falta correr la migración 266 en Supabase.";
const FALTA_181 = "Para elegir los accesos de cada persona falta correr la migración 181 en Supabase.";

const sb = () => ({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
const headers = (extra = {}) => ({ apikey: sb().key, Authorization: `Bearer ${sb().key}`, "Content-Type": "application/json", ...extra });
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const leer = async (path) => {
  const r = await fetch(`${sb().url}/rest/v1/${path}`, { headers: headers() });
  if (!r.ok) return { ok: false, status: r.status, texto: await r.text().catch(() => "") };
  return { ok: true, data: await r.json() };
};
const faltaColumna = (r) => !r.ok && (r.status === 400 || r.status === 404) && /permisos|42703|PGRST20[04]|schema cache/.test(r.texto);

async function sesionTitular(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  const acceso = await accesoSesion(sesion);
  if (acceso.sin_migracion) return { response: json({ error: FALTA_181, falta_migracion: true }, 409) };
  if (!acceso.titular) return { response: json({ error: "Los permisos los da solo el titular de la cuenta." }, 403) };
  return { sesion };
}

/** El personal activo, probando de la más completa a la más corta (puesto 250, marcas 116/133). */
async function personal(e) {
  const base = "id,nombre,apodo,legajo,rol,solo_su_division";
  for (const extra of [",puesto_id,es_instalador,es_mantenimiento", ",es_instalador", ""]) {
    const r = await leer(`empleados?empresa_id=eq.${e}&activo=eq.true&select=${base}${extra}&order=nombre.asc`);
    if (r.ok) return r.data;
  }
  throw new Error("No se pudo leer el personal");
}

/** Mapa puesto → nivel (con su perfil, 265; sin la 265, la base). */
async function nivelesDePuestos(e) {
  const [p, n1] = await Promise.all([
    leer(`puestos_trabajo?empresa_id=eq.${e}&select=id,nivel_id`),
    leer(`niveles_puesto?empresa_id=eq.${e}&select=id,nombre,orden,perfil`),
  ]);
  const n = n1.ok ? n1 : await leer(`niveles_puesto?empresa_id=eq.${e}&select=id,nombre,orden`);
  if (!p.ok || !n.ok) return new Map();
  const niveles = new Map(n.data.map((x) => [x.id, x]));
  return new Map(p.data.map((x) => [x.id, niveles.get(x.nivel_id) || null]));
}

/** empleado_id → permisos tildados; null si falta la 266. */
async function permisosGuardados(e) {
  const r = await leer(`accesos_personas?empresa_id=eq.${e}&select=empleado_id,permisos`);
  if (faltaColumna(r)) return null;
  if (!r.ok) throw new Error(`No se pudieron leer los permisos (HTTP ${r.status})`);
  return new Map(r.data.map((f) => [f.empleado_id, limpiarPermisos(f.permisos)]));
}

async function estado(e) {
  const [gente, niveles, { filas, titularId }, permisos, aplicado] = await Promise.all([personal(e), nivelesDePuestos(e), leerAccesos(e), permisosGuardados(e), perfilAplicado(e)]);
  const personas = gente.map((p) => {
    const nivel = p.puesto_id ? niveles.get(p.puesto_id) || null : null;
    const a = accesoDe({ rol: p.rol, fila: filas.get(p.id) || null, titular: p.id === titularId });
    return {
      id: p.id, nombre: p.nombre, apodo: p.apodo || null, legajo: p.legajo, rol: p.rol,
      solo_su_division: !!p.solo_su_division, es_instalador: !!p.es_instalador, es_mantenimiento: !!p.es_mantenimiento,
      nivel: nivel ? { nombre: nivel.nombre, orden: nivel.orden, perfil: perfilDe(nivel) } : null,
      acceso: { titular: a.titular, puede_configurar: a.puede_configurar, ocultos: a.ocultos, contable: !!a.contable },
      permisos: permisos?.get(p.id) || [],
    };
  });
  personas.sort((x, y) => Number(y.acceso.titular) - Number(x.acceso.titular));
  const conflictos = await conflictosDeEmpresa(e, gente).catch(() => []);
  return { personas, sin_266: permisos === null, aplicado, conflictos };
}

export async function GET(request) {
  try {
    const { sesion, response } = await sesionTitular(request);
    if (response) return response;
    return json(await estado(sesion.empresa_id));
  } catch (err) {
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function PATCH(request) {
  try {
    const { sesion, response } = await sesionTitular(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const body = await request.json().catch(() => null);
    if (typeof body?.aplicar === "boolean") return await cambiarAplicado(request, sesion, body.aplicar);
    const empleadoId = typeof body?.empleado_id === "string" ? body.empleado_id : "";
    if (!isUUID(empleadoId)) return json({ error: "Persona inválida" }, 400);
    if (empleadoId === sesion.empleado_id) return json({ error: "Como titular ya podés todo: tus permisos no se cambian." }, 400);
    if (!Array.isArray(body?.permisos)) return json({ error: "Faltan los permisos" }, 400);
    const { personas, sin_266 } = await estado(e);
    if (sin_266) return json({ error: FALTA_266, falta_migracion: 266 }, 409);
    const persona = personas.find((p) => p.id === empleadoId);
    if (!persona) return json({ error: "Esa persona no es del personal activo de la empresa" }, 404);
    if (!persona.nivel) return json({ error: "Esa persona no tiene puesto: elegile uno en su ficha para ver qué permisos le corresponden." }, 400);
    const posibles = new Set(permisosPosibles(persona.nivel.perfil).map((p) => p.id));
    const permisos = limpiarPermisos(body.permisos).filter((id) => posibles.has(id));

    const { filas } = await leerAccesos(e);
    const antes = filas.get(empleadoId) || null;
    // Sin fila todavía: se guarda con lo que ya valía (oficina sin fila = no ve Finanzas, no configura)
    const a = accesoDe({ rol: persona.rol, fila: antes });
    const fila = antes
      ? { empleado_id: empleadoId, permisos, actualizado_por: sesion.empleado_id }
      : { empleado_id: empleadoId, es_titular: false, puede_configurar: esOficina(persona.rol) ? a.puede_configurar : false, modulos_ocultos: esOficina(persona.rol) ? a.ocultos : ["finanzas"], permisos, actualizado_por: sesion.empleado_id };
    const r = await fetch(`${sb().url}/rest/v1/accesos_personas?on_conflict=empresa_id,empleado_id`, {
      method: "POST",
      headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify({ ...fila, empresa_id: e, actualizado_en: new Date().toISOString() }),
    });
    if (!r.ok) {
      const texto = await r.text().catch(() => "");
      if (faltaColumna({ ok: false, status: r.status, texto })) return json({ error: FALTA_266, falta_migracion: 266 }, 409);
      throw new Error(`No se pudieron guardar los permisos (HTTP ${r.status})`);
    }
    invalidarCacheAccesos(e);
    logAudit({
      empresa_id: e, actor_id: sesion.empleado_id, actor_legajo: sesion.legajo, actor_rol: sesion.rol,
      accion: "cambiar_permisos", entidad: "accesos_personas", entidad_id: empleadoId,
      datos_antes: { permisos: persona.permisos }, datos_despues: { permisos }, ip: ipCliente(request),
    });
    return json({ ok: true, ...(await estado(e)) });
  } catch (err) {
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

/** Prende o apaga el perfil aplicado por el servidor. */
async function cambiarAplicado(request, sesion, activo) {
  const e = sesion.empresa_id;
  const r = await fetch(`${sb().url}/rest/v1/config_sistema?on_conflict=empresa_id,clave`, {
    method: "POST",
    headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify({ empresa_id: e, clave: CLAVE_PERFIL_APLICADO, valor: { activo, por: sesion.empleado_id, desde: new Date().toISOString() } }),
  });
  if (!r.ok) throw new Error(`No se pudo guardar (HTTP ${r.status})`);
  invalidarCachePerfil(e);
  logAudit({
    empresa_id: e, actor_id: sesion.empleado_id, actor_legajo: sesion.legajo, actor_rol: sesion.rol,
    accion: activo ? "perfil_aplicado_prender" : "perfil_aplicado_apagar", entidad: "config_sistema", entidad_id: CLAVE_PERFIL_APLICADO,
    datos_despues: { activo }, ip: ipCliente(request),
  });
  return json({ ok: true, ...(await estado(e)) });
}

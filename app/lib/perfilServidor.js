// app/lib/perfilServidor.js — El servidor aplica el perfil del nivel y los
// permisos especiales (28/12, cambio 14 del plan de integración; perfil en
// perfilNivel.js (265), permisos en permisosEspeciales.js (266)).
//
//   - Se prende por empresa: config_sistema "perfil_aplicado" { activo }. Lo
//     prende el titular en Accesos, después de mirar con "Ver Gypi como…".
//     Apagado, todo sigue como antes (rol, Accesos y marcas).
//   - Prendido, el perfil solo SACA: una ruta que el rol ya deja usar se
//     corta si el perfil del nivel dice "No", o "Permiso" sin el tilde. Nunca
//     da más de lo que da el rol (Finanzas sigue siendo del rol Dueño por la
//     base, migración 171). "Su área" deja pasar: lo de la división ya lo
//     limita "solo su división".
//   - No se le aplica al titular ni a quien no tiene puesto con nivel.
//   - Se guarda un minuto por empresa (como los accesos).
import { NextResponse } from "next/server";
import { leerAccesos } from "./accesosServidor";
import { PERMISOS_PERFIL, perfilDe } from "./perfilNivel";
import { limpiarPermisos } from "./permisosEspeciales";
import { logAudit } from "./audit";

export const CLAVE_PERFIL_APLICADO = "perfil_aplicado";
const CACHE_MS = 60 * 1000;
const cache = new Map(); // empresa_id → { ts, activo, nivelDe: Map(empleado → nivel), permisos: Map }

export function invalidarCachePerfil(empresaId) {
  if (empresaId) cache.delete(empresaId);
  else cache.clear();
}

const sb = () => ({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY });
async function leer(path) {
  const r = await fetch(`${sb().url}/rest/v1/${path}`, { headers: { apikey: sb().key, Authorization: `Bearer ${sb().key}` } });
  return r.ok ? r.json() : null;
}

/** ¿Está prendido el perfil en la empresa? (sin leer nada más) */
export async function perfilAplicado(empresaId) {
  const filas = await leer(`config_sistema?empresa_id=eq.${empresaId}&clave=eq.${CLAVE_PERFIL_APLICADO}&select=valor&limit=1`).catch(() => null);
  return filas?.[0]?.valor?.activo === true;
}

async function datos(empresaId) {
  const guardado = cache.get(empresaId);
  if (guardado && Date.now() - guardado.ts < CACHE_MS) return guardado;
  let dato = { ts: Date.now(), activo: false, nivelDe: new Map(), permisos: new Map() };
  if (await perfilAplicado(empresaId)) {
    const [gente, puestos, niveles, permisos] = await Promise.all([
      leer(`empleados?empresa_id=eq.${empresaId}&activo=eq.true&puesto_id=not.is.null&select=id,puesto_id`),
      leer(`puestos_trabajo?empresa_id=eq.${empresaId}&select=id,nivel_id`),
      leer(`niveles_puesto?empresa_id=eq.${empresaId}&select=id,orden,perfil`).then((n) => n || leer(`niveles_puesto?empresa_id=eq.${empresaId}&select=id,orden`)),
      leer(`accesos_personas?empresa_id=eq.${empresaId}&select=empleado_id,permisos`),
    ]);
    const nivelDePuesto = new Map((puestos || []).map((p) => [p.id, (niveles || []).find((n) => n.id === p.nivel_id) || null]));
    dato = {
      ts: Date.now(), activo: true,
      nivelDe: new Map((gente || []).map((g) => [g.id, nivelDePuesto.get(g.puesto_id) || null]).filter(([, n]) => n)),
      permisos: new Map((permisos || []).map((f) => [f.empleado_id, new Set(limpiarPermisos(f.permisos))])),
    };
  }
  if (cache.size > 1000) cache.delete(cache.keys().next().value);
  cache.set(empresaId, dato);
  return dato;
}

/**
 * ¿El perfil deja a esta sesión hacer esto? true si el perfil está apagado,
 * es el titular, no tiene puesto con nivel, o su nivel dice Sí / Su área /
 * Permiso con el tilde.
 */
export async function perfilDeja(sesion, permiso) {
  if (!sesion?.empresa_id || !sesion.empleado_id) return true;
  const d = await datos(sesion.empresa_id).catch(() => null);
  if (!d?.activo) return true;
  const nivel = d.nivelDe.get(sesion.empleado_id);
  if (!nivel) return true;
  const { titularId } = await leerAccesos(sesion.empresa_id).catch(() => ({ titularId: null }));
  if (titularId && titularId === sesion.empleado_id) return true;
  const v = perfilDe(nivel)[permiso];
  if (v === "si" || v === "area") return true;
  if (v === "permiso") return !!d.permisos.get(sesion.empleado_id)?.has(permiso);
  return false;
}

const TEXTO = new Map(PERMISOS_PERFIL.map((p) => [p.id, p.texto]));

/** null si puede; si no, la respuesta 403 con el porqué. */
export async function rechazarSiPerfil(sesion, permiso) {
  if (await perfilDeja(sesion, permiso)) return null;
  return NextResponse.json({
    ok: false, tipo: "sin_permiso_perfil", permiso,
    error: `El perfil de tu puesto no incluye "${TEXTO.get(permiso) || permiso}". Si lo necesitás, pedile el permiso especial al titular de la cuenta.`,
  }, { status: 403 });
}

// ─── Aviso de funciones que no conviene juntar (28/12, cambio 14) ───
// Quien da de alta un proveedor y después le aprueba o le paga una orden de
// pago: no se bloquea (en una empresa chica a veces es la misma persona), se
// avisa en Accesos para que el titular lo mire.
export const ACCION_CREAR_PROVEEDOR = "crear_proveedor";

/** Deja anotado quién dio de alta el proveedor (no bloquea si falla). */
export function anotarProveedorNuevo(sesion, proveedor) {
  if (!sesion?.empresa_id || !proveedor?.id) return;
  logAudit({
    empresa_id: sesion.empresa_id, actor_id: sesion.empleado_id || null, actor_legajo: sesion.legajo ?? null, actor_rol: sesion.rol || null,
    accion: ACCION_CREAR_PROVEEDOR, entidad: "proveedores", entidad_id: String(proveedor.id),
    datos_despues: { nombre: String(proveedor.nombre || "").slice(0, 120) },
  }).catch(() => {});
}

const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Personas que dieron de alta un proveedor y además le aprobaron o pagaron
 * una orden de pago. Puro: altas [{actor_id, entidad_id, nombre}], ordenes
 * [{proveedor_id, pagada_por_nombre, decidida_por_nombre}], gente [{id, nombre}].
 * → [{ empleado_id, nombre, proveedores: [{ id, nombre, que: "aprobó"|"pagó"|"aprobó y pagó" }] }]
 */
export function conflictosProveedores({ altas = [], ordenes = [], gente = [] }) {
  const nombreDe = new Map(gente.map((g) => [g.id, norm(g.nombre)]));
  const porPersona = new Map();
  for (const a of altas) {
    const yo = nombreDe.get(a.actor_id);
    if (!yo) continue;
    const ops = ordenes.filter((o) => String(o.proveedor_id) === String(a.entidad_id));
    const aprobo = ops.some((o) => norm(o.decidida_por_nombre) === yo);
    const pago = ops.some((o) => norm(o.pagada_por_nombre) === yo);
    if (!aprobo && !pago) continue;
    const lista = porPersona.get(a.actor_id) || [];
    if (!lista.some((p) => String(p.id) === String(a.entidad_id))) {
      lista.push({ id: a.entidad_id, nombre: a.nombre || "", que: aprobo && pago ? "aprobó y pagó" : aprobo ? "aprobó" : "pagó" });
    }
    porPersona.set(a.actor_id, lista);
  }
  return [...porPersona].map(([id, proveedores]) => ({ empleado_id: id, nombre: gente.find((g) => g.id === id)?.nombre || "", proveedores }));
}

/** Lee lo necesario y arma la lista (últimos 12 meses de altas). */
export async function conflictosDeEmpresa(empresaId, gente) {
  const desde = new Date(Date.now() - 365 * 864e5).toISOString();
  const altas = (await leer(`audit_log?empresa_id=eq.${empresaId}&accion=eq.${ACCION_CREAR_PROVEEDOR}&created_at=gte.${encodeURIComponent(desde)}&select=actor_id,entidad_id,datos_despues&limit=1000`).catch(() => null)) || [];
  if (!altas.length) return [];
  const ids = [...new Set(altas.map((a) => Number(a.entidad_id)).filter(Boolean))].slice(0, 300);
  if (!ids.length) return [];
  const ordenes = (await leer(`fin_ordenes_pago?empresa_id=eq.${empresaId}&proveedor_id=in.(${ids.join(",")})&select=proveedor_id,pagada_por_nombre,decidida_por_nombre&limit=5000`).catch(() => null)) || [];
  return conflictosProveedores({ altas: altas.map((a) => ({ ...a, nombre: a.datos_despues?.nombre })), ordenes, gente });
}

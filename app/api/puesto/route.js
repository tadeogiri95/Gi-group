// app/api/puesto/route.js — Celular fijo de un puesto (U9, 25/12).
//
// POST   { etapa } (gestión con sesión) → este celular queda fijo en la etapa.
// GET    → si este celular es de un puesto: empresa, etapa y operarios para elegir.
// GET    ?lista=1 (gestión) → los celulares activos de la empresa.
// DELETE → desactiva este celular.
// DELETE ?id= (gestión) → quita otro celular de la empresa (perdido, roto…).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { signPuestoToken } from "../../lib/jwt";
import { registrarKiosco, revocarKiosco, opcionesCookieKiosco } from "../../lib/kiosco";
import { validarPuesto, personasDelPuesto, COOKIE_PUESTO } from "../../lib/puestoFijo";
import { sbGet, sbPatch } from "../../lib/sbHelpers";
import { ROLES_GESTION } from "../../lib/dataPolicy";
import { requireModuloSesion } from "../../lib/accesosServidor";
import { puestoActivarBody } from "../../lib/schemas";
import { validateBody, isUUID } from "../../lib/validate";
import { logAudit } from "../../lib/audit";
import { logger } from "../../lib/logger";
import { ipCliente } from "../../lib/ip";

const SIN_CACHE = { headers: { "Cache-Control": "private, no-store" } };
const CAMPOS_EMPRESA = "nombre,nombre_corto,slug,logo_url,color_primario,color_secundario";
const CAMPOS_ETAPA = "codigo,nombre,icon,orden,activa,por_pieza,columna_pieza";

const fallo = (que, e, error) => {
  logger.error(`puesto: ${que}`, e);
  return NextResponse.json({ error }, { status: 500 });
};

/** La sesión de gestión, o la respuesta de error. */
async function gestion(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_GESTION.has(sesion.rol) || sesion.imp) {
    return { response: NextResponse.json({ error: "Solo gestión puede manejar los celulares de los puestos" }, { status: 403 }) };
  }
  return { sesion };
}

const auditar = (request, sesion, accion, datos) => logAudit({
  empresa_id: sesion.empresa_id, actor_id: sesion.empleado_id, actor_legajo: sesion.legajo, actor_rol: sesion.rol,
  accion, entidad: "puesto", datos_despues: datos, ip: ipCliente(request),
});

export async function POST(request) {
  const { sesion, response } = await gestion(request);
  if (response) return response;
  try {
    const parsed = validateBody(puestoActivarBody, await request.json().catch(() => ({})));
    if (parsed.response) return parsed.response;
    const sinModulo = await requireModuloSesion(sesion, "actividad");
    if (sinModulo) return sinModulo;
    const e = sesion.empresa_id;
    const [etapa] = (await sbGet(`etapas?empresa_id=eq.${e}&codigo=eq.${parsed.data.etapa}&activa=eq.true&por_pieza=eq.true&select=codigo,nombre&limit=1`)) || [];
    if (!etapa) return NextResponse.json({ error: "Esa etapa no se escanea por pieza." }, { status: 400 });
    const { token, jti } = await signPuestoToken({ empresaId: e, activadoPor: sesion.empleado_id, etapa: Number(etapa.codigo) });
    await registrarKiosco({
      tipo: "puesto", jti, gerente: sesion, nombre: etapa.nombre, ip: ipCliente(request),
      userAgent: request.headers.get("user-agent")?.slice(0, 150),
    });
    auditar(request, sesion, "puesto_activado", { etapa: etapa.nombre });
    const res = NextResponse.json({ ok: true });
    res.cookies.set({ ...opcionesCookieKiosco(undefined, COOKIE_PUESTO), value: token });
    return res;
  } catch (e) {
    return fallo("error al activar", e, "No se pudo activar el celular. Probá de nuevo.");
  }
}

async function listar(request) {
  const { sesion, response } = await gestion(request);
  if (response) return response;
  const filas = (await sbGet(`sesiones?empresa_id=eq.${sesion.empresa_id}&revocada=eq.false&device_info=like.puesto:*&expira_en=gt.${new Date().toISOString()}&select=id,device_info,created_at&order=created_at.desc`)) || [];
  return NextResponse.json({
    ok: true,
    celulares: filas.map((f) => ({ id: f.id, etapa: String(f.device_info).split(" | ")[0].replace(/^puesto: /, ""), desde: f.created_at })),
  }, SIN_CACHE);
}

export async function GET(request) {
  try {
    if (new URL(request.url).searchParams.get("lista")) return await listar(request);
    const puesto = await validarPuesto(request);
    if (!puesto) return NextResponse.json({ activo: false }, SIN_CACHE);
    const e = puesto.empresa_id;
    const [[empresa], [etapa], puestos, empleados] = await Promise.all([
      sbGet(`empresa?id=eq.${e}&select=${CAMPOS_EMPRESA}&limit=1`),
      sbGet(`etapas?empresa_id=eq.${e}&codigo=eq.${puesto.etapa}&select=${CAMPOS_ETAPA}&limit=1`),
      sbGet(`puestos_trabajo?empresa_id=eq.${e}&etapa_codigo=eq.${puesto.etapa}&activo=eq.true&select=id`, { silent: true, fallback: [] }),
      sbGet(`empleados?empresa_id=eq.${e}&activo=eq.true&rol=eq.operativo&select=id,nombre,puesto_id,puesto_2_id,puesto_3_id&order=nombre.asc,id.asc`),
    ]);
    return NextResponse.json({ activo: true, empresa: empresa || null, etapa: etapa || null, personas: personasDelPuesto(empleados, puestos) }, SIN_CACHE);
  } catch (e) {
    return fallo("error al leer", e, "No se pudo cargar. Probá de nuevo.");
  }
}

export async function DELETE(request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (id) {
      const { sesion, response } = await gestion(request);
      if (response) return response;
      if (!isUUID(id)) return NextResponse.json({ error: "Celular inválido" }, { status: 400 });
      const filas = await sbPatch(`sesiones?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&device_info=like.puesto:*`, { revocada: true });
      if (!filas?.length) return NextResponse.json({ error: "Ese celular ya no está" }, { status: 404 });
      auditar(request, sesion, "puesto_quitado", { celular: id });
      return NextResponse.json({ ok: true });
    }
    const puesto = await validarPuesto(request);
    if (puesto) await revocarKiosco(puesto.jti);
    const res = NextResponse.json({ ok: true });
    res.cookies.set({ ...opcionesCookieKiosco(0, COOKIE_PUESTO), value: "" });
    return res;
  } catch (e) {
    return fallo("error al desactivar", e, "No se pudo desactivar. Probá de nuevo.");
  }
}

// /api/proyectos/cerrar — Cerrar OT pidiendo el acta de instalación firmada
// (Tadeo, 03/12; app/lib/cerrarOt.js). Es el único camino para cerrar una OT
// desde la app: /api/data rechaza el PATCH con estado "cerrado".
//
//   GET  ?ot=M-7471 → { firmada, puedeForzar } para armar la ventana de cerrar.
//   GET             → { cierres: [{ ot, at, quien, motivo, sinActa }] }: el
//                     último cierre de cada OT, para mostrarlo en la Lista.
//   POST { ids: [...], motivo? } → cierra las OT. Con el acta firmada, siempre;
//        sin el acta, solo el Dueño o un supervisor y con motivo. Devuelve
//        { cerradas, rechazadas: [{ ot, error }] }.
//
// Solo gestión (los mismos que podían cerrar antes). Desde K3 (07/12) lee y
// escribe con el pase del usuario ({ sesion }); solo el registro de cambios
// (audit_log, que la 008 cierra a los usuarios) va con la llave del servidor.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbGetAll, sbPatch } from "../../../lib/sbHelpers";
import { comoDueno } from "../../../lib/alcance";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { logAuditVarios } from "../../../lib/audit";
import { ACCION_CAMBIO_OT } from "../../../lib/historialOt";
import { logger } from "../../../lib/logger";
import { anotarCorrecciones } from "../../../lib/otCorregida";
import { MAX_OT_POR_VEZ, camposCierre, cierresPorOt, puedeCerrar } from "../../../lib/cerrarOt";

const OT_VALIDA = /^[^"',()\\]{1,40}$/;
const ID_VALIDO = /^[A-Za-z0-9-]{1,64}$/;
const lista = (xs) => xs.map((x) => encodeURIComponent(`"${String(x).replace(/"/g, '\\"')}"`)).join(",");

async function sesionGestion(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_GESTION.has(sesion.rol)) {
    return { response: NextResponse.json({ error: "Tu rol no tiene permiso para cerrar OT" }, { status: 403 }) };
  }
  return { sesion };
}

/** OT (de la lista) que tienen el acta de instalación firmada. */
async function conActaFirmada(sesion, ots) {
  const e = sesion.empresa_id;
  const out = new Set();
  for (let i = 0; i < ots.length; i += 100) {
    const tanda = ots.slice(i, i + 100);
    const filas = (await sbGet(`actas_ot?empresa_id=eq.${e}&ot=in.(${lista(tanda)})&firmada_at=not.is.null&select=ot`, { sesion, silent: true, fallback: [] })) || [];
    for (const f of filas) out.add(String(f.ot));
  }
  return out;
}

async function cierres(sesion) {
  const e = sesion.empresa_id;
  // E1 (auditoría 24/12): sbGetAll devuelve { data, truncado }; antes se le
  // pasaba el objeto entero a cierresPorOt y la Lista nunca mostraba quién
  // cerró cada OT ("(e || []) is not iterable" desde el 04/12).
  const { data: filas } = await sbGetAll(`audit_log?empresa_id=eq.${e}&accion=eq.${ACCION_CAMBIO_OT}&entidad=eq.proyectos&datos_despues->campos->>estado=eq.cerrado&select=created_at,actor_id,actor_rol,entidad_id,datos_despues&order=created_at.desc`, { maxFilas: 10000 });
  const porOt = cierresPorOt(filas);
  const ids = [...new Set([...porOt.values()].map((c) => c.actor_id).filter(Boolean))];
  const nombres = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const emp = (await sbGet(`empleados?empresa_id=eq.${e}&id=in.(${ids.slice(i, i + 100).join(",")})&select=id,nombre`, { sesion, silent: true, fallback: [] })) || [];
    for (const x of emp) nombres.set(String(x.id), x.nombre);
  }
  return [...porOt].map(([ot, c]) => ({
    ot, at: c.at, motivo: c.motivo, sinActa: c.sinActa,
    quien: (c.actor_id && nombres.get(String(c.actor_id))) || (c.actor_rol === "gerencial" ? "el Dueño" : null),
  }));
}

export async function GET(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const ot = new URL(request.url).searchParams.get("ot");
    if (ot == null) return NextResponse.json({ cierres: await cierres(sesion) });
    if (!OT_VALIDA.test(ot)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    const firmada = (await conActaFirmada(sesion, [ot])).has(ot);
    return NextResponse.json({ firmada, puedeForzar: await comoDueno(sesion) });
  } catch (err) {
    logger.error("[proyectos/cerrar] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const d = await request.json().catch(() => null);
    const ids = Array.isArray(d?.ids) ? [...new Set(d.ids.map(String))] : [];
    if (!ids.length || ids.length > MAX_OT_POR_VEZ || !ids.every((id) => ID_VALIDO.test(id))) {
      return NextResponse.json({ error: "OT inválidas" }, { status: 400 });
    }
    const proyectos = (await sbGet(`proyectos?empresa_id=eq.${e}&id=in.(${ids.join(",")})&estado=neq.cerrado&select=*`, { sesion })) || [];
    if (!proyectos.length) return NextResponse.json({ cerradas: 0, rechazadas: [] });
    const firmadas = await conActaFirmada(sesion, proyectos.map((p) => String(p.ot)));
    const dueno = await comoDueno(sesion);
    const cerrar = [], rechazadas = [];
    for (const p of proyectos) {
      const r = puedeCerrar({ firmada: firmadas.has(String(p.ot)), comoDueno: dueno, motivo: d?.motivo });
      if (r.ok) cerrar.push({ p, campos: camposCierre({ sinActa: r.sinActa, motivo: d?.motivo }) });
      else rechazadas.push({ ot: String(p.ot), error: r.error });
    }
    if (cerrar.length) {
      await sbPatch(`proyectos?empresa_id=eq.${e}&id=in.(${cerrar.map((c) => c.p.id).join(",")})`, { estado: "cerrado" }, { sesion });
      // La planilla dice que no está terminada: queda anotado que en Gypi sí
      // (228), así la próxima sincronización no la vuelve a abrir
      for (const { p } of cerrar) {
        if (p.terminado_planilla !== false || !("correcciones_app" in p)) continue;
        await sbPatch(`proyectos?empresa_id=eq.${e}&id=eq.${p.id}`, {
          terminado_planilla: true,
          correcciones_app: anotarCorrecciones(p, { terminado_planilla: true }, { por: sesion.empleado_id || null }),
        }, { sesion, silent: true });
      }
      logAuditVarios(cerrar.map(({ p, campos }) => ({
        empresa_id: e,
        actor_id: sesion.empleado_id || null,
        actor_legajo: sesion.legajo ?? undefined,
        actor_rol: sesion.rol || undefined,
        accion: ACCION_CAMBIO_OT,
        entidad: "proyectos",
        entidad_id: String(p.ot),
        datos_antes: { estado: "activo" },
        datos_despues: { metodo: "PATCH", id: p.id, campos },
      }))).catch(() => {});
    }
    return NextResponse.json({ cerradas: cerrar.length, rechazadas });
  } catch (err) {
    logger.error("[proyectos/cerrar] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

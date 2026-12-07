// GET /api/historial?doc=<documento>&id=<id> — 🕓 Historial único de un
// documento (plan de canales únicos, K1; 07/12): cuándo se cargó, cada
// corrección (qué cambió y quién) y la anulación, salga de la columna
// historial de la fila o del registro de auditoría. Solo gestión.
// La fila se lee con el pase del usuario ({ sesion }); audit_log solo la lee
// el servidor (la 008 la cierra a los usuarios), así que va con la llave del
// servidor y siempre filtrada por la empresa de la sesión.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { sbGet } from "../../lib/sbHelpers";
import { ROLES_GESTION } from "../../lib/dataPolicy";
import { DOCUMENTOS_HISTORIAL, armarHistorialDocumento, idValido } from "../../lib/historialDocumento";
import { logger } from "../../lib/logger";

const MAX = 300;

export async function GET(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return respuestaNoAutorizado();
  if (!ROLES_GESTION.has(sesion.rol)) return NextResponse.json({ error: "Solo gestión ve el historial" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const doc = params.get("doc") || "";
  const id = (params.get("id") || "").trim();
  const d = DOCUMENTOS_HISTORIAL[doc];
  if (!d || !idValido(doc, id)) return NextResponse.json({ error: "Documento inválido" }, { status: 400 });
  const e = sesion.empresa_id;
  const q = encodeURIComponent(id);
  try {
    const filtro = `${d.tabla}?empresa_id=eq.${e}&${d.clave}=eq.${q}&limit=1`;
    // Sin alguna columna (historial 199, created_at) se lee lo mínimo
    const [fila] = (await sbGet(`${filtro}&select=${d.select}`, { sesion })
      .catch(() => sbGet(`${filtro}&select=${d.clave}${d.audit?.porEmpleado ? ",empleado_id" : ""}`, { sesion }))) || [];
    if (!fila) return NextResponse.json({ error: `No encontré ese ${d.nombre}` }, { status: 404 });
    let audit = [];
    if (d.audit) {
      const entidadId = d.audit.porEmpleado ? fila.empleado_id : id;
      if (entidadId) {
        audit = (await sbGet(`audit_log?empresa_id=eq.${e}&entidad=eq.${d.audit.entidad}&entidad_id=eq.${encodeURIComponent(String(entidadId))}&select=created_at,actor_id,accion,datos_antes,datos_despues&order=created_at.asc&limit=${MAX}`, { silent: true, fallback: [] })) || [];
      }
    }
    const ids = [...new Set(audit.map((f) => f.actor_id).filter(Boolean))];
    const nombres = new Map();
    if (ids.length) {
      const emps = (await sbGet(`empleados?empresa_id=eq.${e}&id=in.(${ids.join(",")})&select=id,nombre,apodo`, { sesion, silent: true, fallback: [] })) || [];
      for (const x of emps) nombres.set(String(x.id), x.apodo || x.nombre);
    }
    return NextResponse.json({ ok: true, doc, id, historial: armarHistorialDocumento({ doc, fila, audit, nombres }).slice(-MAX) });
  } catch (err) {
    logger.error("[historial] error", err);
    return NextResponse.json({ error: "No se pudo leer el historial" }, { status: 500 });
  }
}

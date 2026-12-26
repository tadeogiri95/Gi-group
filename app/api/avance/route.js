// POST /api/avance — Avance de etapas por OT y liberación de la OT
// (Órdenes de Producción, parte 5; ítem 39; migración 100).
//
// Body: { accion, ot, etapa?, liberacion?, puntos_criticos? }
//   terminar   → cualquiera: "Terminé esta etapa" (queda cerrada; 26/12 sin firma)
//   aprobar    → gestión: (en desuso desde 26/12, ya no hay botón de firma)
//   no_aplica  → gestión: la etapa no corresponde a esta OT
//   reabrir    → gestión: vuelve la etapa a pendiente
//   liberar    → gestión: libera la OT con lo tildado del checklist
//   desliberar → gestión: le quita la liberación
//   puntos     → gestión: guarda los puntos críticos de la OT
// Con RLS_RUTAS=on todo va con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { avanceBody } from "../../lib/schemas";
import { sbGet, sbPatch } from "../../lib/sbHelpers";
import { marcarEtapa, reabrirEtapa, guardarAvanceManual } from "../../lib/avanceMotor";
import { ROLES_GESTION } from "../../lib/dataPolicy";
import { broadcastRefresh } from "../../lib/broadcast";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import { requireModuloSesion } from "../../lib/accesosServidor";
import { logger } from "../../lib/logger";
import { filaDeAvance } from "../../lib/historialOt";
import { logAudit } from "../../lib/audit";

const SOLO_GESTION = new Set(["aprobar", "no_aplica", "reabrir", "liberar", "desliberar", "puntos", "manual"]);

function faltaMigracion(err) {
  const m = String(err?.message);
  return m.includes("avance_etapas") || m.includes("liberada_at") || m.includes("puntos_criticos") || m.includes("liberacion");
}

async function procesar(sesion, datos) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const ahora = new Date().toISOString();
  const { accion, ot } = datos;

  const [proyecto] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(ot)}&select=id,ot${accion === "manual" ? ",avance_manual" : ""}&limit=1`, opts)) || [];
  if (!proyecto) return NextResponse.json({ error: "No encontré esa OT" }, { status: 404 });

  if (accion === "liberar" || accion === "desliberar" || accion === "puntos") {
    const cambios = {};
    if (accion === "liberar") Object.assign(cambios, { liberada_at: ahora, liberada_por: sesion.empleado_id, liberacion: { items: datos.liberacion || [] } });
    if (accion === "desliberar") Object.assign(cambios, { liberada_at: null, liberada_por: null, liberacion: null });
    if (datos.puntos_criticos !== undefined) cambios.puntos_criticos = datos.puntos_criticos || null;
    const [act] = (await sbPatch(`proyectos?id=eq.${proyecto.id}&empresa_id=eq.${e}`, cambios, opts)) || [];
    broadcastRefresh(e, "proyectos");
    return NextResponse.json({ ok: true, proyecto: act || null });
  }

  // P1 (07/12): ✍ Checkeo manual con "Completar a mano", por el registro único de avance
  if (accion === "manual") {
    const etapas = datos.activo ? datos.etapas || {} : {};
    const valor = { activo: datos.activo, etapas, por: await nombreDe(sesion), at: ahora };
    const r = await guardarAvanceManual(sesion, { proyecto, valor, terminar: datos.activo ? datos.terminar || [] : [], reabrir: datos.reabrir || [] });
    return NextResponse.json({ ok: true, valor, proyecto: r.proyecto, fallaron: r.fallaron });
  }

  // P1: terminar, firmar, "no aplica" y reabrir por el registro único de avance
  if (accion === "reabrir") return NextResponse.json({ ok: true, avance: (await reabrirEtapa(sesion, { ot: proyecto.ot, etapa: datos.etapa })).avance });
  const estado = accion === "terminar" ? "terminada" : accion === "aprobar" ? "aprobada" : "no_aplica";
  const { avance } = await marcarEtapa(sesion, { ot: proyecto.ot, etapa: datos.etapa, estado });
  return NextResponse.json({ ok: true, avance });
}

/** El nombre corto de quien carga (apodo o nombre), para el checkeo manual. */
async function nombreDe(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre,apodo&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return emp ? String(emp.apodo || emp.nombre || "").slice(0, 80) || null : null;
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(avanceBody, raw);
    if (parsed.response) return parsed.response;
    if (SOLO_GESTION.has(parsed.data.accion) && !ROLES_GESTION.has(sesion.rol)) {
      return NextResponse.json({ error: "Solo el responsable puede firmar o liberar" }, { status: 403 });
    }
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const sinModulo = await requireModuloSesion(sesion, "actividad");
    if (sinModulo) return sinModulo;
    try {
      const res = await procesar(sesion, parsed.data);
      // Historial de la OT: quién firmó, liberó o reabrió y cuándo
      // (el checkeo manual lo anota el registro único de avance, con sus %)
      if (res.status === 200 && parsed.data.accion !== "manual") logAudit(filaDeAvance({ sesion, ot: parsed.data.ot, accion: parsed.data.accion, etapa: parsed.data.etapa ?? null })).catch(() => {});
      return res;
    } catch (err) {
      if (faltaMigracion(err)) {
        return NextResponse.json({ error: "Para guardar el avance falta correr la migración 100 en Supabase." }, { status: 409 });
      }
      throw err;
    }
  } catch (err) {
    logger.error("[avance] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

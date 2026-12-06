// /api/proyectos/precio — Corregir el PRECIO de una OT en Gypi sin que la
// sincronización del Plan de trabajo lo pise (Tadeo, 06/12; migración 229,
// misma regla que el resto de la OT: app/lib/otCorregida.js).
//
//   GET  ?ot=M-7471 → { precio, planilla, corregido }
//   POST { ot, precio }  → guarda el precio corregido
//   POST { ot, volver: true } → vuelve al precio de la planilla
//
// Solo gestión (los que ven precios). precios_ot solo deja leer a gerencial y
// administrativo y la escribe el servidor: acá va con la clave del servidor,
// después de verificar el rol, siempre filtrando por su empresa.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbHeaders } from "../../../lib/sbHelpers";
import { ROLES_GESTION } from "../../../lib/dataPolicy";
import { logAudit } from "../../../lib/audit";
import { ACCION_CAMBIO_OT } from "../../../lib/historialOt";
import { logger } from "../../../lib/logger";
import { anotarCorrecciones, volverAPlanilla } from "../../../lib/otCorregida";
import { sincronizarVentasOt } from "../../../lib/finanzasVentas";

const OT_VALIDA = /^[^"',()\\]{1,40}$/;
const sinMigracion = (err) => /correccion_app/.test(String(err?.message));

async function sesionGestion(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_GESTION.has(sesion.rol)) return { response: NextResponse.json({ error: "Tu rol no puede ver ni corregir precios" }, { status: 403 }) };
  return { sesion };
}

async function leerFila(e, ot) {
  const [fila] = (await sbGet(`precios_ot?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(ot)}&select=*&limit=1`)) || [];
  return fila || null;
}

/** Guarda la fila de precios_ot (upsert por empresa y OT). */
async function guardar(fila) {
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/precios_ot?on_conflict=empresa_id,ot`, {
    method: "POST",
    headers: await sbHeaders({}, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(fila),
  });
  if (!r.ok) throw new Error(`POST precios_ot: ${await r.text()}`);
}

/** La fila de precios_ot como la entiende otCorregida (un solo campo: precio). */
const comoOt = (fila) => ({ precio: fila?.precio ?? null, correcciones_app: fila?.correccion_app ? { precio: fila.correccion_app } : null });

export async function GET(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const ot = new URL(request.url).searchParams.get("ot") || "";
    if (!OT_VALIDA.test(ot)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    const fila = await leerFila(sesion.empresa_id, ot);
    const c = fila?.correccion_app || null;
    return NextResponse.json({
      precio: fila?.precio != null ? Number(fila.precio) : null,
      planilla: c ? (c.planilla != null ? Number(c.planilla) : null) : fila?.precio != null ? Number(fila.precio) : null,
      corregido: !!c,
      conMigracion: !fila || "correccion_app" in fila,
    });
  } catch (err) {
    logger.error("[proyectos/precio] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { sesion, response } = await sesionGestion(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const d = await request.json().catch(() => null);
    const ot = String(d?.ot || "");
    if (!OT_VALIDA.test(ot)) return NextResponse.json({ error: "OT inválida" }, { status: 400 });
    const fila = await leerFila(e, ot);
    const previa = comoOt(fila);

    let precio, correccion;
    if (d?.volver) {
      const v = volverAPlanilla(previa, "precio");
      if (!v) return NextResponse.json({ error: "El precio no estaba corregido" }, { status: 409 });
      precio = v.cambios.precio;
      correccion = null;
    } else {
      const t = d?.precio;
      const n = t == null || t === "" ? null : Number(String(t).replace(",", "."));
      if (n != null && (!Number.isFinite(n) || n < 0 || n > 1e13)) return NextResponse.json({ error: "Precio inválido" }, { status: 400 });
      precio = n == null ? null : Math.round(n * 100) / 100;
      correccion = anotarCorrecciones(previa, { precio }, { campos: ["precio"], por: sesion.empleado_id || null })?.precio || null;
    }

    const base = { empresa_id: e, ot, precio, updated_at: new Date().toISOString() };
    let aviso;
    try {
      await guardar({ ...base, correccion_app: correccion });
    } catch (err) {
      if (!sinMigracion(err)) throw err;
      await guardar(base);
      aviso = "falta_migracion";
    }
    logAudit({
      empresa_id: e,
      actor_id: sesion.empleado_id || null,
      actor_legajo: sesion.legajo ?? undefined,
      actor_rol: sesion.rol || undefined,
      accion: ACCION_CAMBIO_OT,
      entidad: "precios_ot",
      entidad_id: ot,
      datos_antes: { precio: fila?.precio ?? null },
      datos_despues: { metodo: "PATCH", campos: { precio, ...(d?.volver ? { volver_a_planilla: "precio" } : {}) } },
    }).catch(() => {});
    // La venta de la OT en Finanzas sigue al precio (nunca corta)
    await sincronizarVentasOt(e).catch(() => null);
    return NextResponse.json({ precio, corregido: !!correccion, ...(aviso ? { aviso } : {}) });
  } catch (err) {
    logger.error("[proyectos/precio] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

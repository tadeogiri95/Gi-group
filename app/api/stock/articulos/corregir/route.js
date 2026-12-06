// /api/stock/articulos/corregir — Corregir el nombre, la familia, el tipo, la
// unidad, la marca o el color de un artículo en Gypi sin que la planilla MRP
// lo pise en la próxima sincronización (Tadeo, 06/12; migración 229, misma
// regla que la OT: app/lib/otCorregida.js).
//
//   POST { sku, cambios: { nombre?, familia?, tipo?, unidad?, marca?, color? } }
//   POST { sku, volver: "<campo>" } → vuelve ese dato a lo que dice la planilla
//   → { articulo, aviso? } (aviso "falta_migracion": sin la 229 la planilla lo vuelve a pisar)
//
// Dueños y administradores. Con RLS_RUTAS=on va con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../../lib/auth";
import { safeErrorMessage, validateBody } from "../../../../lib/validate";
import { corregirArticuloBody } from "../../../../lib/schemas";
import { ROLES_GESTION } from "../../../../lib/dataPolicy";
import { sbGet, sbPatch } from "../../../../lib/sbHelpers";
import { broadcastRefresh } from "../../../../lib/broadcast";
import { requireModuloSesion } from "../../../../lib/accesosServidor";
import { logAudit } from "../../../../lib/audit";
import { logger } from "../../../../lib/logger";
import { CAMPOS_ARTICULO_CORREGIBLES, anotarCorrecciones, volverAPlanilla } from "../../../../lib/otCorregida";

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!ROLES_GESTION.has(sesion.rol)) return NextResponse.json({ error: "Los artículos los corrigen los dueños y administradores" }, { status: 403 });
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;
    const e = sesion.empresa_id;
    const parsed = validateBody(corregirArticuloBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const d = parsed.data;
    const sku = d.sku;
    const [previa] = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(sku)}&select=*&limit=1`, { sesion })) || [];
    if (!previa) return NextResponse.json({ error: "No encontré ese artículo" }, { status: 404 });
    const conMigracion = "correcciones_app" in previa;

    let cambios, correcciones;
    if (d?.volver != null) {
      if (!CAMPOS_ARTICULO_CORREGIBLES.includes(d.volver)) return NextResponse.json({ error: "Dato inválido" }, { status: 400 });
      const v = volverAPlanilla(previa, d.volver);
      if (!v) return NextResponse.json({ error: "Ese dato no estaba corregido" }, { status: 409 });
      ({ cambios } = v);
      correcciones = v.correcciones_app;
    } else {
      const c = d?.cambios;
      if (!c || typeof c !== "object" || Array.isArray(c)) return NextResponse.json({ error: "Faltan los cambios" }, { status: 400 });
      cambios = {};
      for (const [k, v] of Object.entries(c)) {
        if (!CAMPOS_ARTICULO_CORREGIBLES.includes(k)) return NextResponse.json({ error: `No se puede cambiar ${k}` }, { status: 400 });
        if (v != null && (typeof v !== "string" || v.length > 200)) return NextResponse.json({ error: `${k} inválido` }, { status: 400 });
        cambios[k] = v == null || !v.trim() ? null : v.trim();
      }
      if (!cambios.nombre && "nombre" in cambios) return NextResponse.json({ error: "El artículo tiene que tener nombre" }, { status: 400 });
      // Solo los de la planilla necesitan recordar la corrección
      correcciones = previa.origen === "planilla"
        ? anotarCorrecciones(previa, cambios, { campos: CAMPOS_ARTICULO_CORREGIBLES, por: sesion.empleado_id || null })
        : previa.correcciones_app ?? null;
    }
    if (!Object.keys(cambios).length) return NextResponse.json({ articulo: previa });

    const cuerpo = conMigracion ? { ...cambios, correcciones_app: correcciones } : cambios;
    const filas = await sbPatch(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(sku)}`, cuerpo, { sesion });
    const articulo = filas?.[0] || { ...previa, ...cuerpo };
    logAudit({
      empresa_id: e,
      actor_id: sesion.empleado_id || null,
      actor_legajo: sesion.legajo ?? undefined,
      actor_rol: sesion.rol || undefined,
      accion: "articulo.corregir",
      entidad: "articulos_stock",
      entidad_id: sku,
      datos_antes: Object.fromEntries(Object.keys(cambios).map((k) => [k, previa[k] ?? null])),
      datos_despues: { ...cambios, ...(d?.volver != null ? { volver_a_planilla: d.volver } : {}) },
    }).catch(() => {});
    broadcastRefresh(e, "articulos_stock");
    return NextResponse.json({ articulo, ...(conMigracion ? {} : { aviso: "falta_migracion" }) });
  } catch (err) {
    logger.error("[stock/articulos/corregir] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

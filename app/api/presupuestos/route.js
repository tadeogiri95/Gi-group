// /api/presupuestos — 🧮 Presupuestero (pedido de Tadeo, 10/12; migración 233;
// reglas en app/lib/presupuestos.js).
//
//   GET              → { presupuestos, siguiente: { anio, numero } } la lista
//                      (sin los ítems) y el número que sigue en el año.
//   GET ?id=N        → { presupuesto } entero, con sus ítems.
//   GET ?articulos=1 → { articulos } los artículos del MRP con su familia,
//                      unidad y último precio (para computar).
//   POST  { numero, cliente, fecha } → crea P-AAAA-numero (409 si ya existe).
//   PATCH { id, cliente, fecha, items } → guarda el presupuesto entero.
//
// Entran la oficina (Dueño, Supervisor y Administración) y las personas del
// área Diseño, que pueden ser operarios. Por eso todo va con la clave del
// servidor, después de controlar acá quién pregunta y filtrando siempre por
// su empresa: la tabla (233) no se deja leer con el pase del usuario, y los
// precios (164) con el pase solo los ve la oficina.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { presupuestoCrearBody, presupuestoGuardarBody } from "../../lib/schemas";
import { sbGet, sbGetAll, sbPost, sbPatch } from "../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import { requireModuloSesion } from "../../lib/accesosServidor";
import { ultimosPrecios } from "../../lib/preciosArticulos";
import { hoyArg } from "../../lib/dates";
import { logger } from "../../lib/logger";
import {
  puedePresupuestar, codigoPresupuesto, siguienteNumero, totalesPresupuesto, AVISO_MIGRACION_233,
} from "../../lib/presupuestos";

const json = (body, status = 200) => NextResponse.json(body, { status });
const CAMPOS_LISTA = "id,codigo,anio,numero,version,cliente,fecha,estado,total,creado_nombre,actualizado_nombre,updated_at";

/** ¿Falta la migración 233? */
const falta233 = (err) => /presupuestos/.test(String(err?.message)) && /does not exist|could not find|PGRST20[45]|42P01|schema cache/i.test(String(err?.message));

async function permiso(request) {
  const sesion = await validarToken(request);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return { response: sinPlan };
  const sinModulo = await requireModuloSesion(sesion, "presupuestos");
  if (sinModulo) return { response: sinModulo };
  const [yo] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=id,nombre,rol,area&limit=1`, { silent: true, fallback: [] })) || []
    : [];
  if (!puedePresupuestar({ rol: sesion.rol, area: yo?.area })) {
    return { response: json({ error: "El Presupuestero es de la oficina y del área Diseño" }, 403) };
  }
  return { sesion, yo: yo || null };
}

/** Artículos del MRP con su último precio (compra más nueva o el de la planilla). */
async function articulosConPrecio(e) {
  const [arts, precios] = await Promise.all([
    sbGetAll(`articulos_stock?empresa_id=eq.${e}&select=sku,nombre,familia,unidad,activo,ultimo_precio&order=sku.asc`, { maxFilas: 20000 }),
    sbGetAll(`v_precios_articulos?empresa_id=eq.${e}&precio_ars=not.is.null&select=sku,fecha,precio,moneda,precio_ars,origen,proveedor&order=fecha.desc`, { maxFilas: 100000 })
      .catch(() => ({ data: [] })),
  ]);
  const ultimos = ultimosPrecios(precios.data || [], arts.data || []);
  return (arts.data || []).map((a) => {
    const u = ultimos.get(a.sku);
    return {
      sku: a.sku, nombre: a.nombre, familia: a.familia, unidad: a.unidad, activo: a.activo !== false,
      ultimo: u ? { precio: u.precio, fecha: u.fecha } : null,
    };
  });
}

export async function GET(request) {
  try {
    const { sesion, response } = await permiso(request);
    if (response) return response;
    const e = sesion.empresa_id;
    const url = new URL(request.url);
    if (url.searchParams.get("articulos")) return json({ ok: true, articulos: await articulosConPrecio(e) });
    try {
      const id = Number(url.searchParams.get("id"));
      if (id) {
        const [p] = (await sbGet(`presupuestos?id=eq.${id}&empresa_id=eq.${e}&select=*&limit=1`)) || [];
        if (!p) return json({ error: "No encontré ese presupuesto" }, 404);
        return json({ ok: true, presupuesto: p });
      }
      const { data } = await sbGetAll(`presupuestos?empresa_id=eq.${e}&select=${CAMPOS_LISTA}&order=fecha.desc,id.desc`, { maxFilas: 20000 });
      const anio = Number(hoyArg().slice(0, 4));
      return json({ ok: true, presupuestos: data || [], siguiente: { anio, numero: siguienteNumero(data || [], anio) } });
    } catch (err) {
      if (falta233(err)) return json({ ok: true, presupuestos: [], falta_migracion: true, aviso: AVISO_MIGRACION_233 });
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] GET", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function POST(request) {
  try {
    const { sesion, yo, response } = await permiso(request);
    if (response) return response;
    const parsed = validateBody(presupuestoCrearBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const { numero, cliente, fecha } = parsed.data;
    const e = sesion.empresa_id;
    const anio = Number(fecha.slice(0, 4));
    const codigo = codigoPresupuesto({ anio, numero, version: 0 });
    try {
      const [ya] = (await sbGet(`presupuestos?empresa_id=eq.${e}&anio=eq.${anio}&numero=eq.${numero}&select=id&limit=1`)) || [];
      if (ya) return json({ error: `El número ${codigo} ya está usado. Elegí otro.` }, 409);
      const [nuevo] = await sbPost("presupuestos", {
        empresa_id: e, anio, numero, version: 0, codigo, cliente: cliente || null, fecha,
        creado_por: yo?.id || null, creado_nombre: yo?.nombre || null, actualizado_nombre: yo?.nombre || null,
      });
      return json({ ok: true, presupuesto: nuevo });
    } catch (err) {
      if (falta233(err)) return json({ error: AVISO_MIGRACION_233 }, 503);
      if (/23505|duplicate key/i.test(String(err?.message))) return json({ error: `El número ${codigo} ya está usado. Elegí otro.` }, 409);
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] POST", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function PATCH(request) {
  try {
    const { sesion, yo, response } = await permiso(request);
    if (response) return response;
    const parsed = validateBody(presupuestoGuardarBody, await request.json().catch(() => null));
    if (parsed.response) return parsed.response;
    const { id, cliente, fecha, items } = parsed.data;
    const e = sesion.empresa_id;
    try {
      const filas = await sbPatch(`presupuestos?id=eq.${id}&empresa_id=eq.${e}`, {
        cliente: cliente || null, fecha, items,
        total: totalesPresupuesto({ items }).total,
        actualizado_nombre: yo?.nombre || null, updated_at: new Date().toISOString(),
      });
      if (!filas?.length) return json({ error: "No encontré ese presupuesto" }, 404);
      return json({ ok: true, presupuesto: filas[0] });
    } catch (err) {
      if (falta233(err)) return json({ error: AVISO_MIGRACION_233 }, 503);
      throw err;
    }
  } catch (err) {
    logger.error("[presupuestos] PATCH", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

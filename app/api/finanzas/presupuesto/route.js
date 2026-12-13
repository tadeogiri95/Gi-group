// /api/finanzas/presupuesto — 📊 Presupuesto del Estado de Resultados
// (pedido de Tadeo, 13/12; migración 242; reglas en app/lib/finanzasPresupuesto.js).
//
//   GET → lo que hay cargado, por año (meses, entregas, resultado, cuándo).
//   GET ?desde=AAAA-MM&hasta=AAAA-MM → los renglones de esos meses (para
//       comparar con el real en los PR siguientes).
//   POST (FormData: file = el libro en .xlsx; guardar=1 para guardarlo) →
//       sin guardar, lo que trae (para revisarlo antes): la hoja BUDGET_EERR
//       con cada rubro reemplazado por su detalle de BUDGET_CMV y
//       BUDGET_GASTOS_OP (13/12, para no perder el desglose);
//       con guardar=1, reemplaza los meses que trae el libro.
//   POST { accion: "link", link } → guarda el link del libro publicado
//       (Publicar en la Web, documento completo) y lo importa; link "" lo saca.
//   POST { accion: "actualizar" } → vuelve a leer el link guardado y
//       reemplaza los meses que trae (la pantalla lo pide sola al abrir el
//       Estado de Resultados, así los cambios del libro llegan sin subir nada).
//   DELETE ?anio=AAAA → borra el presupuesto de ese año.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbDelete, sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno } from "../../../lib/finanzasApi";
import { hojasXlsx, leerHojaXlsx } from "../../../lib/leerXlsx";
import { CLAVE_LINK, HOJA_PRESUPUESTO, HOJAS_DESGLOSE, leerDesglose, leerPresupuesto, linkLibro, renglonesParaGuardar, resumenPorAnio } from "../../../lib/finanzasPresupuesto";
import { logger } from "../../../lib/logger";
import { safeErrorMessage } from "../../../lib/validate";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_BYTES_LINK = 15 * 1024 * 1024;
const ESPERA_LINK_MS = 20000;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const FALTA_242 = "Para el presupuesto falta correr la migración 242 en Supabase.";
const falta242 = (err) => /fin_presupuesto/.test(String(err?.message)) && /does not exist|42P01|PGRST20[045]|schema cache/.test(String(err?.message));

function error(err, donde) {
  if (falta242(err)) return NextResponse.json({ error: FALTA_242, falta_migracion: true }, { status: 409 });
  logger.error(`[finanzas] presupuesto ${donde}`, err);
  return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
}

async function leerLink(sesion) {
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_LINK}&select=valor&limit=1`, { sesion, silent: true, fallback: [] });
  const v = cfg?.[0]?.valor;
  return v && typeof v === "object" && v.link ? v : null;
}

async function guardarLink(sesion, valor) {
  const e = sesion.empresa_id;
  const ya = await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_LINK}&select=clave&limit=1`, { sesion, silent: true, fallback: [] });
  if (ya?.length) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_LINK}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_LINK, valor }, { sesion });
}

/** Reemplaza en la base los meses que trae el libro. */
async function guardarLeido(sesion, leido, archivo) {
  const e = sesion.empresa_id;
  const [yo] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || []
    : [];
  const renglones = renglonesParaGuardar(leido, { empresaId: e, archivo, nombre: yo?.nombre });
  await sbDelete(`fin_presupuesto?empresa_id=eq.${e}&mes=in.(${leido.meses.join(",")})`, { sesion });
  for (let i = 0; i < renglones.length; i += 500) await sbPost("fin_presupuesto", renglones.slice(i, i + 500), { sesion });
  return renglones.length;
}

/**
 * Lee el libro en Excel: BUDGET_EERR con el detalle de BUDGET_CMV y
 * BUDGET_GASTOS_OP. { leido } o { error } con un texto para el Dueño.
 */
function leerLibro(bytes) {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return { error: "Subí el libro en Excel (.xlsx): en Google Sheets, Archivo → Descargar → Microsoft Excel." };
  try {
    const hojas = hojasXlsx(bytes);
    const buscar = (nombre) => hojas.find((h) => h.trim().toUpperCase() === nombre);
    const hoja = buscar(HOJA_PRESUPUESTO);
    if (!hoja) return { error: `El libro no tiene la hoja ${HOJA_PRESUPUESTO}.` };
    const desglose = HOJAS_DESGLOSE.map(buscar).filter(Boolean).map((h) => leerDesglose(leerHojaXlsx(bytes, h, { maxFilas: 600, maxCols: 60 }) || []));
    const leido = leerPresupuesto(leerHojaXlsx(bytes, hoja, { maxFilas: 600, maxCols: 60 }) || [], { desglose });
    return leido.error ? { error: leido.error, avisos: leido.avisos } : { leido };
  } catch {
    return { error: "No pude leer el archivo. Probá descargarlo de nuevo en Excel (.xlsx)." };
  }
}

/** Baja el libro del link (solo docs.google.com, que redirige a googleusercontent) y lo lee. */
async function leerDelLink(url) {
  let bytes;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "docs.google.com") throw new Error("link inválido");
    const res = await fetch(url, { headers: { "User-Agent": "Gypi-Presupuesto/1.0", "Cache-Control": "no-cache" }, cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(ESPERA_LINK_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get("content-length") || 0) > MAX_BYTES_LINK) throw new Error("el libro pesa demasiado");
    bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES_LINK) throw new Error("el libro pesa demasiado");
  } catch (err) {
    const motivo = err?.name === "TimeoutError" ? "tardó demasiado" : String(err?.message || err).slice(0, 120);
    return { error: `No pude abrir el link (${motivo}). Revisá que el libro esté publicado en la Web (documento completo).` };
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return { error: "El link abre una página y no el libro: publicalo en la Web eligiendo \"Documento completo\" (Archivo → Compartir → Publicar en la Web)." };
  return leerLibro(bytes);
}

/** POST con JSON: guardar el link o volver a leerlo. */
async function conLink(sesion, d) {
  try {
    if (d?.accion === "link") {
      const pegado = String(d.link || "").trim().slice(0, 500);
      if (!pegado) {
        await guardarLink(sesion, {});
        return NextResponse.json({ ok: true, link: "" });
      }
      const descarga = linkLibro(pegado);
      if (!descarga) return NextResponse.json({ error: "Ese link no es de una planilla de Google Sheets." }, { status: 400 });
      const r = await leerDelLink(descarga);
      if (r.error) return NextResponse.json({ error: r.error, avisos: r.avisos || [] }, { status: 400 });
      const renglones = await guardarLeido(sesion, r.leido, "Link publicado");
      await guardarLink(sesion, { link: pegado, actualizado: new Date().toISOString() });
      return NextResponse.json({ ok: true, guardado: true, renglones, link: pegado, meses: r.leido.meses, resumen: r.leido.resumen, avisos: r.leido.avisos });
    }
    if (d?.accion === "actualizar") {
      const link = await leerLink(sesion);
      if (!link) return NextResponse.json({ ok: true, sin_link: true });
      const r = await leerDelLink(linkLibro(link.link) || "");
      if (r.error) {
        await guardarLink(sesion, { ...link, error: r.error });
        return NextResponse.json({ error: r.error, avisos: r.avisos || [] }, { status: 400 });
      }
      const renglones = await guardarLeido(sesion, r.leido, "Link publicado");
      const actualizado = new Date().toISOString();
      await guardarLink(sesion, { link: link.link, actualizado });
      return NextResponse.json({ ok: true, guardado: true, renglones, actualizado, meses: r.leido.meses, resumen: r.leido.resumen, avisos: r.leido.avisos });
    }
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    return error(err, d?.accion || "POST");
  }
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const q = new URL(request.url).searchParams;
  const desde = q.get("desde");
  const hasta = q.get("hasta");
  try {
    if (MES.test(String(desde || "")) && MES.test(String(hasta || ""))) {
      const { data } = await sbGetAll(`fin_presupuesto?empresa_id=eq.${e}&mes=gte.${desde}&mes=lte.${hasta}&select=mes,codigo,concepto,division,orden,monto&order=mes.asc,orden.asc,id.asc`, { sesion, maxFilas: 20000 });
      return NextResponse.json({ renglones: data || [] });
    }
    const [{ data }, link] = await Promise.all([
      sbGetAll(`fin_presupuesto?empresa_id=eq.${e}&select=mes,codigo,monto,archivo,importado_nombre,created_at&order=mes.asc,id.asc`, { sesion, maxFilas: 50000 }),
      leerLink(sesion),
    ]);
    return NextResponse.json({ anios: resumenPorAnio(data || []), link: link?.link || "", link_actualizado: link?.actualizado || null, link_error: link?.error || null });
  } catch (err) {
    return error(err, "GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  if (/application\/json/i.test(request.headers.get("content-type") || "")) return conLink(sesion, await request.json().catch(() => null));
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "Elegí el libro del presupuesto (.xlsx)" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "El archivo pesa más de 4 MB" }, { status: 413 });
  const r = leerLibro(new Uint8Array(await file.arrayBuffer()));
  if (r.error) return NextResponse.json({ error: r.error, avisos: r.avisos || [] }, { status: 400 });
  const leido = r.leido;
  const archivo = String(file.name || "").slice(0, 200) || null;
  const vista = { meses: leido.meses, filas: leido.filas, resumen: leido.resumen, avisos: leido.avisos, archivo };
  if (String(form.get("guardar") || "") !== "1") return NextResponse.json({ ok: true, ...vista });

  try {
    // Reemplaza los meses que trae el libro (los demás quedan como están)
    const renglones = await guardarLeido(sesion, leido, archivo);
    return NextResponse.json({ ok: true, guardado: true, renglones, ...vista });
  } catch (err) {
    return error(err, "POST");
  }
}

export async function DELETE(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const anio = new URL(request.url).searchParams.get("anio");
  if (!/^\d{4}$/.test(String(anio || ""))) return NextResponse.json({ error: "Falta el año" }, { status: 400 });
  try {
    await sbDelete(`fin_presupuesto?empresa_id=eq.${sesion.empresa_id}&mes=gte.${anio}-01&mes=lte.${anio}-12`, { sesion });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return error(err, "DELETE");
  }
}

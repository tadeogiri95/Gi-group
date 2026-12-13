// /api/finanzas/presupuesto — 📊 Presupuesto del Estado de Resultados
// (pedido de Tadeo, 13/12; migración 242; reglas en app/lib/finanzasPresupuesto.js).
//
//   GET → lo que hay cargado, por año (meses, entregas, resultado, cuándo).
//   GET ?desde=AAAA-MM&hasta=AAAA-MM → los renglones de esos meses (para
//       comparar con el real en los PR siguientes).
//   POST (FormData: file = el libro en .xlsx; guardar=1 para guardarlo) →
//       sin guardar, lo que trae la hoja BUDGET_EERR (para revisarlo antes);
//       con guardar=1, reemplaza los meses que trae el libro.
//   DELETE ?anio=AAAA → borra el presupuesto de ese año.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbDelete, sbGet, sbGetAll, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno } from "../../../lib/finanzasApi";
import { hojasXlsx, leerHojaXlsx } from "../../../lib/leerXlsx";
import { HOJA_PRESUPUESTO, leerPresupuesto, renglonesParaGuardar, resumenPorAnio } from "../../../lib/finanzasPresupuesto";
import { logger } from "../../../lib/logger";
import { safeErrorMessage } from "../../../lib/validate";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const FALTA_242 = "Para el presupuesto falta correr la migración 242 en Supabase.";
const falta242 = (err) => /fin_presupuesto/.test(String(err?.message)) && /does not exist|42P01|PGRST20[045]|schema cache/.test(String(err?.message));

function error(err, donde) {
  if (falta242(err)) return NextResponse.json({ error: FALTA_242, falta_migracion: true }, { status: 409 });
  logger.error(`[finanzas] presupuesto ${donde}`, err);
  return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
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
    const { data } = await sbGetAll(`fin_presupuesto?empresa_id=eq.${e}&select=mes,codigo,monto,archivo,importado_nombre,created_at&order=mes.asc,id.asc`, { sesion, maxFilas: 50000 });
    return NextResponse.json({ anios: resumenPorAnio(data || []) });
  } catch (err) {
    return error(err, "GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "Elegí el libro del presupuesto (.xlsx)" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "El archivo pesa más de 4 MB" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return NextResponse.json({ error: "Subí el libro en Excel (.xlsx): en Google Sheets, Archivo → Descargar → Microsoft Excel." }, { status: 400 });

  let leido;
  try {
    const hoja = hojasXlsx(bytes).find((h) => h.trim().toUpperCase() === HOJA_PRESUPUESTO);
    if (!hoja) return NextResponse.json({ error: `El libro no tiene la hoja ${HOJA_PRESUPUESTO}.` }, { status: 400 });
    leido = leerPresupuesto(leerHojaXlsx(bytes, hoja, { maxFilas: 600, maxCols: 60 }) || []);
  } catch {
    return NextResponse.json({ error: "No pude leer el archivo. Probá descargarlo de nuevo en Excel (.xlsx)." }, { status: 400 });
  }
  if (leido.error) return NextResponse.json({ error: leido.error, avisos: leido.avisos }, { status: 400 });
  const archivo = String(file.name || "").slice(0, 200) || null;
  const vista = { meses: leido.meses, filas: leido.filas, resumen: leido.resumen, avisos: leido.avisos, archivo };
  if (String(form.get("guardar") || "") !== "1") return NextResponse.json({ ok: true, ...vista });

  const e = sesion.empresa_id;
  try {
    const [yo] = sesion.empleado_id
      ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || []
      : [];
    const renglones = renglonesParaGuardar(leido, { empresaId: e, archivo, nombre: yo?.nombre });
    // Reemplaza los meses que trae el libro (los demás quedan como están)
    await sbDelete(`fin_presupuesto?empresa_id=eq.${e}&mes=in.(${leido.meses.join(",")})`, { sesion });
    for (let i = 0; i < renglones.length; i += 500) await sbPost("fin_presupuesto", renglones.slice(i, i + 500), { sesion });
    return NextResponse.json({ ok: true, guardado: true, renglones: renglones.length, ...vista });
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

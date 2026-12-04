// GET /api/cron/reporte-diario — Todos los días a las 2:00 UTC (23:00 en
// Argentina). Manda al dueño de cada empresa con plan vigente el reporte del
// día de producción e instalación (seguimiento de OT por escaneo, parte 26),
// y un aviso al celular a gerencial y administrativo que lo lleva a la app.
// Si ese día no hubo escaneos, etapas cerradas ni reportes de instalación,
// no manda nada. El mismo reporte se ve en Reportes → Del día.
// También el informe de producción del día (migración 146): después del
// último turno, se guarda en Reportes → 🏭 Producción, va por email a
// administración y al celular de gerencia (app/lib/informeProduccionServidor.js).
import { NextResponse } from "next/server";
import { sbGetAll } from "../../../lib/sbHelpers";
import { sendReporteDiario } from "../../../lib/email";
import { reporteVacio, fechaDelReporte, textoPushReporte, esFaltaConfigEmail } from "../../../lib/reporteDiario";
import { enviarPushGerencia } from "../../../lib/pushGerencia";
import { reporteDiarioDeEmpresa } from "../../../lib/reporteDiarioServidor";
import { getModulosEmpresa } from "../../../lib/planEnforcement";
import { logger } from "../../../lib/logger";
import { conMonitoreoCron } from "../../../lib/cronMonitor";
import { enviarInformeDelDia } from "../../../lib/informeProduccionServidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ejecutar(request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const fecha = fechaDelReporte();
  const { data: empresas } = await sbGetAll("empresa?activa=eq.true&plan_activo=neq.free&select=id,nombre,nombre_corto,slug,admin_email&order=id.asc");
  let enviados = 0, avisos = 0, vacios = 0, errores = 0, informes = 0, sinCanal = 0;
  let primerError = "";
  // F1b (auditoría 28/11): sin RESEND_API_KEY no hay email. Si además nadie
  // tiene el aviso al celular, no es una falla del cron: el reporte igual se ve
  // en Reportes → Del día. Antes contaba como error y el cron quedaba "atrasado".
  const hayEmail = Boolean(process.env.RESEND_API_KEY);
  for (const empresa of empresas) {
    // Informe de producción: con Proyectos (plan de producción), aparte del reporte
    try {
      const { modulos } = await getModulosEmpresa(empresa.id);
      if (modulos.includes("proyectos")) {
        const inf = await enviarInformeDelDia(empresa, fecha);
        if (!inf.vacio) informes++;
      }
    } catch (e) {
      logger.error(`[reporte-diario] informe de producción empresa ${empresa.id}`, e);
    }
    try {
      // Sin Producción en el plan no hay escaneos ni instalación que reportar
      const { modulos } = await getModulosEmpresa(empresa.id);
      if (!modulos.includes("actividad")) { vacios++; continue; }
      const reporte = await reporteDiarioDeEmpresa(empresa.id, fecha);
      if (reporteVacio(reporte)) { vacios++; continue; }
      // El aviso al celular no frena el email (ni al revés)
      const push = await enviarPushGerencia(empresa.id, {
        title: "Reporte del día",
        body: textoPushReporte(reporte),
        data: { tipo: "reporte_diario", fecha, url: `/${empresa.slug}` },
      }).catch((e) => { logger.error(`[reporte-diario] push empresa ${empresa.id}`, e); return 0; });
      avisos += push;
      if (!empresa.admin_email || !hayEmail) {
        if (push > 0) enviados++;
        else { sinCanal++; logger.warn(`[reporte-diario] empresa ${empresa.id}: sin email configurado ni celulares para avisar; queda en Reportes → Del día`); }
        continue;
      }
      const envio = await sendReporteDiario({
        to: empresa.admin_email,
        empresa: empresa.nombre_corto || empresa.nombre,
        slug: empresa.slug,
        reporte,
        empresaId: empresa.id,
      });
      if (!envio || envio.error) {
        if (push > 0) { enviados++; logger.warn(`[reporte-diario] empresa ${empresa.id}: email no salió, el aviso sí`); continue; }
        // A1 (auditoría 04/12): dominio sin verificar en Resend = falta configurar
        // el correo, no una falla; el reporte queda en Reportes → Del día
        if (esFaltaConfigEmail(envio?.error?.message)) {
          sinCanal++;
          logger.warn(`[reporte-diario] empresa ${empresa.id}: el correo no está configurado (${envio.error.message}); queda en Reportes → Del día`);
          continue;
        }
        throw new Error(envio?.error?.message || "email no configurado");
      }
      enviados++;
    } catch (e) {
      errores++;
      if (!primerError) primerError = String(e?.message || e).slice(0, 200);
      logger.error(`[reporte-diario] empresa ${empresa.id}`, e);
    }
  }
  if (errores > 0 && enviados === 0 && empresas.length > 0) {
    throw new Error(`reporte-diario: fallaron las ${errores} empresas (${primerError})`);
  }
  return NextResponse.json({ ok: true, fecha, empresas: empresas.length, enviados, avisos, vacios, errores, informes, sin_canal: sinCanal });
}

export const GET = conMonitoreoCron("reporte-diario", ejecutar);

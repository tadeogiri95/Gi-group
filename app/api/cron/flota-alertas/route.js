// GET /api/cron/flota-alertas — Todos los días a las 10:00 UTC (7:00 en
// Argentina). Revisa la flota de cada empresa con plan vigente y Flota
// (Mantenimiento, parte 30; migración 128): papeles, licencia del chofer,
// revisiones por checklist y service. Cuando aparece algo nuevo vencido o por
// vencer, avisa al celular del responsable del vehículo y manda a gerencia y
// Administración un resumen. Lo que ya se avisó no se repite (vehiculos.
// aviso_firma). Solo avisa: no bloquea nada. Desde la parte 34 (133) avisa
// también lo de la maquinaria (app/lib/maquinariaAlertasServidor.js) y lo de
// cada vehículo le llega a su responsable de mantenimiento y al suplente.
// Desde Finanzas F2b (174) también avisa a los Dueños los cheques que se
// debitan o vencen hasta mañana (app/lib/finanzasChequesAviso.js). Los lunes
// avisa a gerencia si pasó una semana sin contar stock (app/lib/conteoStockAviso.js).
// Los miércoles, a quien lleva una semana sin cargar nada, si gerencia lo
// prendió (app/lib/recordatorioUsoServidor.js).
import { NextResponse } from "next/server";
import { sbGetAll } from "../../../lib/sbHelpers";
import { getModulosEmpresa } from "../../../lib/planEnforcement";
import { revisarFlota } from "../../../lib/flotaAlertasServidor";
import { revisarMaquinaria } from "../../../lib/maquinariaAlertasServidor";
import { avisarCheques } from "../../../lib/finanzasChequesAviso";
import { avisarSinConteo } from "../../../lib/conteoStockAviso";
import { recordarUso } from "../../../lib/recordatorioUsoServidor";
import { hoyArg } from "../../../lib/dates";
import { logger } from "../../../lib/logger";
import { conMonitoreoCron } from "../../../lib/cronMonitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ejecutar(request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const hoy = hoyArg();
  const { data: empresas } = await sbGetAll("empresa?activa=eq.true&plan_activo=neq.free&select=id,slug&order=id.asc");
  let revisadas = 0, avisados = 0, push = 0, errores = 0;
  for (const empresa of empresas) {
    try {
      // Sin el módulo (no contratado o apagado) no hay alertas
      const { modulos } = await getModulosEmpresa(empresa.id);
      let alguna = false;
      if (modulos.includes("flota")) {
        const r = await revisarFlota(empresa, hoy);
        if (r.vehiculos) { alguna = true; avisados += r.avisados; push += r.push; }
      }
      if (modulos.includes("maquinaria")) {
        // Sin la 132 la maquinaria falla sola: la flota ya quedó avisada
        const r = await revisarMaquinaria(empresa, hoy).catch((err) => { logger.warn(`[flota-alertas] maquinaria empresa ${empresa.id}: ${err?.message}`); return null; });
        if (r?.maquinas) { alguna = true; avisados += r.avisados; push += r.push; }
      }
      if (modulos.includes("finanzas")) {
        // Sin la 174 falla sola: lo demás ya quedó avisado
        const r = await avisarCheques(empresa, hoy).catch((err) => { logger.warn(`[flota-alertas] cheques empresa ${empresa.id}: ${err?.message}`); return null; });
        if (r) { alguna = true; avisados += r.cheques; push += r.push; }
      }
      if (modulos.includes("stock")) {
        // Sin la 243 falla sola: lo demás ya quedó avisado
        const r = await avisarSinConteo(empresa, hoy).catch((err) => { logger.warn(`[flota-alertas] conteo empresa ${empresa.id}: ${err?.message}`); return null; });
        if (r?.avisado) { alguna = true; avisados++; push += r.push; }
      }
      const uso = await recordarUso(empresa, hoy).catch((err) => { logger.warn(`[flota-alertas] recordatorio de uso empresa ${empresa.id}: ${err?.message}`); return null; });
      if (uso?.avisado) { alguna = true; avisados++; push += uso.push; }
      if (alguna) revisadas++;
    } catch (e) {
      errores++;
      logger.error(`[flota-alertas] empresa ${empresa.id}`, e);
    }
  }
  if (errores > 0 && revisadas === 0 && empresas.length > 0) {
    throw new Error(`flota-alertas: fallaron las ${errores} empresas`);
  }
  return NextResponse.json({ ok: true, hoy, empresas: revisadas, avisados, push, errores });
}

export const GET = conMonitoreoCron("flota-alertas", ejecutar);

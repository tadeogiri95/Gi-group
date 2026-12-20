// app/api/reportes/indicadores-personal — 📈 Indicadores de personal de los
// últimos 6 meses (sugerencia H3 del manual de gerencia, 20/12): ausentismo,
// tardanzas, horas extra por división e ingresos. Reglas en
// app/lib/indicadoresPersonal.js. Solo gerencial o administrativo, con el
// módulo "reportes" (como la liquidación). Lee con el pase del usuario.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { sbGet, sbGetAll } from "../../../lib/sbHelpers";
import { safeErrorMessage } from "../../../lib/validate";
import { logger } from "../../../lib/logger";
import { hoyArg } from "../../../lib/dates";
import { FERIADOS_BANCARIOS } from "../../../lib/finanzasDiasHabiles";
import { CLAVE_PLANIFICACION, normalizarFeriados } from "../../../lib/planificacion";
import { indicadoresMes, mesesHasta } from "../../../lib/indicadoresPersonal";
import { buscarDivision } from "../../../lib/rutas";

const ROLES_PERMITIDOS = new Set(["gerencial", "administrativo"]);

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!ROLES_PERMITIDOS.has(sesion.rol)) return NextResponse.json({ error: "Los indicadores de personal los ve la oficina" }, { status: 403 });
    const sinModulo = await requireModuloSesion(sesion, "reportes");
    if (sinModulo) return sinModulo;

    const e = sesion.empresa_id;
    const meses = mesesHasta(hoyArg());
    const desde = meses[0].desde;
    const hasta = meses[meses.length - 1].hasta;
    const [emps, fichs, sols, config, divs] = await Promise.all([
      sbGetAll(`empleados?empresa_id=eq.${e}&activo=eq.true&select=legajo,division,created_at,diagrama&order=legajo.asc`, { sesion }),
      sbGetAll(`fichadas?empresa_id=eq.${e}&fecha=gte.${desde}&fecha=lte.${hasta}&select=legajo,fecha,llegada_tarde,horas_extra&order=fecha.asc,id.asc`, { sesion, maxFilas: 50000 }),
      sbGetAll(`solicitudes?empresa_id=eq.${e}&estado=eq.aprobado&tipo=eq.vacaciones&fecha=lte.${hasta}&or=(fecha_hasta.gte.${desde},and(fecha_hasta.is.null,fecha.gte.${desde}))&select=legajo,tipo,fecha,fecha_hasta&order=id.asc`, { sesion }),
      sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
      sbGet(`divisiones?empresa_id=eq.${e}&select=id,clave,label`, { sesion, silent: true, fallback: [] }),
    ]);
    // Feriados nacionales (sin los días solo bancarios) y los que cargó la empresa
    const feriados = new Set([
      ...FERIADOS_BANCARIOS.filter((f) => !/bancario/i.test(f.nombre)),
      ...normalizarFeriados(config?.[0]?.valor?.feriados),
    ].map((f) => f.fecha));
    const nombreDivision = (id) => (id ? buscarDivision(divs || [], id)?.label || String(id) : "Sin división");
    const filas = meses.map((mes) => indicadoresMes({ mes, empleados: emps.data || [], fichadas: fichs.data || [], solicitudes: sols.data || [], feriados, nombreDivision }));
    const truncado = emps.truncado || fichs.truncado || sols.truncado;
    return NextResponse.json({ ok: true, meses: filas, ...(truncado ? { truncado: true } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    logger.error("[reportes/indicadores-personal] Error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

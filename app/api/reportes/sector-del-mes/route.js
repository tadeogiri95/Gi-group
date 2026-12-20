// GET /api/reportes/sector-del-mes?mes=AAAA-MM — 🏆 Sector del mes (manual de
// gerencia, H5, 20/12; reglas en app/lib/sectorDelMes.js). Sin migración.
//
// Lo ve toda la empresa (también la planta): son números por sector, sin
// nombres de personas. Sin ?mes va el último mes completo; la oficina puede
// pedir el mes en curso. Todo con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sbGetAll } from "../../../lib/sbHelpers";
import { safeErrorMessage } from "../../../lib/validate";
import { hoyArg } from "../../../lib/dates";
import { logger } from "../../../lib/logger";
import { MES_RE, mesAnterior, rangoMes, resumenSectorDelMes } from "../../../lib/sectorDelMes";

const json = (body, status = 200) => NextResponse.json(body, { status });
const OFICINA = new Set(["gerencial", "administrativo"]);
// Lo que no se puede leer (tabla sin migrar) queda vacío: la tarjeta sale igual
const leer = (sesion, path) => sbGetAll(path, { sesion, maxFilas: 100000 }).then((r) => r.data || []).catch(() => []);

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const sinModulo = await requireModuloSesion(sesion, "proyectos");
    if (sinModulo) return sinModulo;

    const hoy = hoyArg();
    const actual = hoy.slice(0, 7);
    const pedido = new URL(request.url).searchParams.get("mes");
    const mes = pedido || mesAnterior(hoy);
    if (!MES_RE.test(mes)) return json({ error: "Mes inválido (AAAA-MM)" }, 400);
    if (mes > actual) return json({ error: "Ese mes todavía no llegó" }, 400);
    if (mes === actual && !OFICINA.has(sesion.rol)) return json({ error: "El mes en curso lo ve la oficina" }, 403);

    const e = sesion.empresa_id;
    const { desde, hasta } = rangoMes(mes);
    const d = encodeURIComponent(desde);
    const h = encodeURIComponent(hasta);
    const [etapas, pasos, avance, nc] = await Promise.all([
      leer(sesion, `etapas?empresa_id=eq.${e}&select=codigo,nombre&order=orden.asc`),
      leer(sesion, `pasos_pieza?empresa_id=eq.${e}&created_at=gte.${d}&created_at=lt.${h}&select=etapa`),
      leer(sesion, `avance_etapas?empresa_id=eq.${e}&terminada_at=gte.${d}&terminada_at=lt.${h}&select=etapa,estado`),
      leer(sesion, `no_conformidades?empresa_id=eq.${e}&created_at=gte.${d}&created_at=lt.${h}&select=etapa_origen,etapa_detecta,cantidad`),
    ]);
    return json({ ok: true, mes, en_curso: mes === actual, ...resumenSectorDelMes({ etapas, pasos, avance, nc }) });
  } catch (err) {
    logger.error("[reportes/sector-del-mes] GET", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

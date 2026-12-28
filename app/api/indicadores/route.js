// app/api/indicadores — Indicadores de gestión, K1 (28/12; reglas en
// app/lib/indicadores.js).
//
//   GET  → { metas, produccion: [tarjeta] }: producción a tiempo y plan
//          cumplido de la semana pasada (la última completa) y las 4
//          anteriores; para el Dueño y el Supervisor, primero el margen de
//          contribución por OT de los últimos 6 meses (K2). Gerencial y
//          administrativo, con OT.
//   POST { metas } → guarda las metas (solo el Dueño con permiso de
//          configurar) en config_sistema "indicadores_metas"; sin migración.
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { rechazarSiNoConfigura, requireModuloSesion } from "../../lib/accesosServidor";
import { panelDeEmpresa } from "../../lib/panelProduccionServidor";
import { sbGet, sbPatch, sbPost } from "../../lib/sbHelpers";
import { safeErrorMessage } from "../../lib/validate";
import { hoyArg } from "../../lib/dates";
import { logger } from "../../lib/logger";
import { CLAVE_METAS, fechaSemanaPasada, indicadorMargen, indicadoresProduccion, metasDe, metasParaGuardar } from "../../lib/indicadores";
import { margenDeEmpresa } from "../../lib/margenContribucionServidor";
import { comoDueno } from "../../lib/alcance";

const ROLES = new Set(["gerencial", "administrativo"]);
const json = (body, status = 200) => NextResponse.json(body, { status });
const leerFila = async (sesion) => (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_METAS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0] || null;

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!ROLES.has(sesion.rol)) return json({ error: "Solo gerencia y administración ven los indicadores" }, 403);
    const sinModulo = await requireModuloSesion(sesion, "proyectos");
    if (sinModulo) return sinModulo;
    // K2: el margen solo para quien ve costos y precios (Dueño y Supervisor)
    const conCostos = await comoDueno(sesion);
    const [fila, panel, meses] = await Promise.all([
      leerFila(sesion),
      panelDeEmpresa(sesion.empresa_id, fechaSemanaPasada(hoyArg()), { sesion, conPrecios: false }),
      conCostos ? margenDeEmpresa(sesion.empresa_id, hoyArg()).catch((err) => { logger.warn(`[indicadores] margen: ${err?.message}`); return []; }) : [],
    ]);
    const metas = metasDe(fila?.valor?.metas);
    const margen = conCostos ? indicadorMargen(meses, metas) : null;
    return json({ ok: true, metas, produccion: [...(margen ? [margen] : []), ...indicadoresProduccion(panel, metas)] });
  } catch (err) {
    logger.error("[indicadores] error", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (sesion.rol !== "gerencial") return json({ error: "Solo el Dueño cambia las metas" }, 403);
    const sinConfigurar = await rechazarSiNoConfigura(sesion);
    if (sinConfigurar) return sinConfigurar;
    const d = await request.json().catch(() => ({}));
    const metas = metasParaGuardar(d?.metas);
    const valor = { metas, actualizado_at: new Date().toISOString() };
    const fila = await leerFila(sesion);
    if (fila) await sbPatch(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_METAS}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_METAS, valor }, { sesion });
    return json({ ok: true, metas: metasDe(metas) });
  } catch (err) {
    logger.error("[indicadores] error al guardar", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

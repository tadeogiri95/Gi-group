// app/api/indicadores — Indicadores de gestión, K1 (28/12; reglas en
// app/lib/indicadores.js).
//
//   GET  → { metas, produccion: [tarjeta] }: producción a tiempo y plan
//          cumplido de la semana pasada (la última completa) y las 4
//          anteriores; para el Dueño (con Finanzas), primero el margen de
//          contribución por OT de los últimos 6 meses (K2; 31/12: el mismo
//          margen del mes de Finanzas, abierto por OT). Gerencial y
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
import { CLAVE_METAS, fechaSemanaPasada, indicadorHoras, indicadorMargen, indicadoresProduccion, metasDe, metasParaGuardar } from "../../lib/indicadores";
import { otsCerradas } from "../../lib/margenContribucionServidor";
import { margenPorOtDelEstado } from "../../lib/margenContribucion";
import { baseResultados } from "../../lib/finanzasResultadosServidor";
import { estadoResultados } from "../../lib/finanzasResultados";
import { MESES_VISTOS, mesesFinanzas } from "../../lib/indicadoresFinanzas";
import { esDuenoFinanzas } from "../../lib/finanzas";
import { horasDeOts } from "../../lib/horasOtServidor";
import { rendimientoPorMes } from "../../lib/rendimientoHoras";
import { comoDueno } from "../../lib/alcance";
import { perfilDeja, rechazarSiPerfil } from "../../lib/perfilServidor";

// 31/12: el margen lee el Estado de Resultados entero (como Finanzas)
export const maxDuration = 60;

const ROLES = new Set(["gerencial", "administrativo"]);
const json = (body, status = 200) => NextResponse.json(body, { status });
/** 31/12: el margen por OT de los mismos meses que lee el Inicio de Finanzas. */
async function margenDelEstado(sesion) {
  const hoy = hoyArg();
  const { base, config } = await baseResultados(sesion, mesesFinanzas(hoy));
  const estado = estadoResultados({ ...base, division: "" });
  const meses = margenPorOtDelEstado(estado, { marcas: config.comportamiento || {}, hoy }).slice(-MESES_VISTOS);
  return { meses, metodo: { metodo: estado.materiales_metodo, pct: config.materiales_pct } };
}

const leerFila = async (sesion) => (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_METAS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0] || null;

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    if (!ROLES.has(sesion.rol)) return json({ error: "Solo gerencia y administración ven los indicadores" }, 403);
    // K4: los indicadores de Finanzas se calculan en el Inicio; acá solo sus metas
    if (new URL(request.url).searchParams.get("solo") === "metas") return json({ ok: true, metas: metasDe((await leerFila(sesion))?.valor?.metas) });
    const sinModulo = await requireModuloSesion(sesion, "proyectos");
    if (sinModulo) return sinModulo;
    // K2: el margen solo para quien ve costos y precios. 31/12: sale del
    // Estado de Resultados (el mismo margen del mes de Finanzas, abierto por
    // OT), así que hace falta ver Finanzas: solo el Dueño, con el módulo.
    // Cambio 14: con el perfil prendido, también su nivel (ver costos y precios)
    const conCostos = (await comoDueno(sesion)) && (await perfilDeja(sesion, "costos")) && esDuenoFinanzas(sesion) && !(await requireModuloSesion(sesion, "finanzas")) && !(await rechazarSiPerfil(sesion, "finanzas_ver"));
    const e = sesion.empresa_id;
    const cerradas = otsCerradas(e, hoyArg()).catch((err) => { logger.warn(`[indicadores] cerradas: ${err?.message}`); return null; });
    const [fila, panel, margenRes, horas] = await Promise.all([
      leerFila(sesion),
      panelDeEmpresa(e, fechaSemanaPasada(hoyArg()), { sesion, conPrecios: false }),
      // 28/12: los materiales con el método del Estado de Resultados
      conCostos ? margenDelEstado(sesion).catch((err) => { logger.warn(`[indicadores] margen: ${err?.message}`); return null; }) : null,
      // K3: horas reales contra presupuestadas de las mismas OT cerradas
      cerradas.then(async (c) => {
        if (!c) return [];
        const h = await horasDeOts(e, c.proyectos);
        return rendimientoPorMes(c.proyectos.map((p) => ({ ot: String(p.ot), cliente: p.cliente || null, mes: c.mesDe.get(String(p.ot)), horas: h.get(String(p.ot)) || null })), c.meses);
      }).catch((err) => { logger.warn(`[indicadores] horas: ${err?.message}`); return []; }),
    ]);
    const metas = metasDe(fila?.valor?.metas);
    const margen = conCostos && margenRes ? indicadorMargen(margenRes.meses, metas, margenRes.metodo) : null;
    const rinde = indicadorHoras(horas, metas);
    return json({ ok: true, metas, produccion: [...(margen ? [margen] : []), ...indicadoresProduccion(panel, metas), ...(rinde ? [rinde] : [])] });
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
    const fila = await leerFila(sesion);
    // K4: cada sección guarda solo sus metas; las otras quedan como estaban
    const metas = metasParaGuardar({ ...metasDe(fila?.valor?.metas), ...(d?.metas && typeof d.metas === "object" ? d.metas : {}) });
    const valor = { metas, actualizado_at: new Date().toISOString() };
    if (fila) await sbPatch(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_METAS}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_METAS, valor }, { sesion });
    return json({ ok: true, metas: metasDe(metas) });
  } catch (err) {
    logger.error("[indicadores] error al guardar", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

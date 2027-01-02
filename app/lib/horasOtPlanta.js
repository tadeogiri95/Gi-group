// app/lib/horasOtPlanta.js — Cuánto trabajo pide cada OT en la planta: lo que
// falta de cada etapa, gabinetes, paneles y horas por etapa (horasOt). Salió de
// cargaPlanta.js (auditoría 01/01/2027, cambio 9: estaba en 946 líneas con el
// tope en 1000). Es el mismo código, sin cambios; cargaPlanta.js lo reexporta,
// así que se sigue pudiendo importar desde ahí.
import { ETAPAS_PLAN, MIN_PANEL, relacionesTipo } from "./planificacion";
import { tipoDeOt } from "./tipoProyecto";
import { materialProduccion } from "./materialMrp";
import { procesosDe, factorDosPersonas, aplicaATipo } from "./etapasProduccion";

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Qué parte de la etapa falta: 0 si está terminada, lo que falta escanear si se escanea por pieza, si no 1. */
export function pendienteEtapa({ ot, codigo, avance = [], piezas = [] }) {
  if (codigo == null) return 1;
  const fila = avance.find((a) => String(a.ot) === String(ot) && Number(a.etapa) === Number(codigo));
  if (fila && ["terminada", "aprobada", "no_aplica"].includes(fila.estado)) return 0;
  const p = piezas.find((x) => String(x.ot) === String(ot) && Number(x.etapa) === Number(codigo));
  if (p && Number(p.total) > 0) return Math.max(0, 1 - Math.min(Number(p.pasaron) || 0, Number(p.total)) / Number(p.total));
  return 1;
}

/**
 * Gabinetes de una OT: los módulos de la planilla, o las etiquetas de módulo
 * de Gypi, o placas × gabinetes por placa de su tipo. Lo usan el Armado y la
 * instalación (app/lib/instalacionPlan.js).
 * @returns {{ gabinetes: number, origen: "modulos"|"etiquetas"|"placas" }}
 */
export function gabinetesOt(proyecto, params, { modulosEtiquetas = null } = {}) {
  if (num(proyecto?.total_modulos)) return { gabinetes: num(proyecto.total_modulos), origen: "modulos" };
  if (modulosEtiquetas) return { gabinetes: modulosEtiquetas, origen: "etiquetas" };
  const mat = materialProduccion(proyecto);
  const placas = (mat.placas || 0) + (mat.fondos || 0);
  const rel = relacionesTipo(params, tipoDeOt(proyecto || {}).id);
  return { gabinetes: placas * (rel.gab || 0), origen: "placas" };
}

/**
 * Horas de una OT por etapa (horas de trabajo efectivas, antes de la eficiencia).
 * @returns {{ ot, tipo: string|null, sinDatos: boolean, paneles: ReturnType<typeof panelesOt>|null, delMrp: { placas: boolean, fondos: boolean, metros: boolean }, algunoDelMrp: boolean, placas, metros, mecanizados, origenMecanizados, gabinetes, origenGabinetes, etapas: Record<string,{gente:number, maquina:number, pendiente:number}>, total: number, completo: number }}
 */
/**
 * Piezas del despiece de cada OT para la equivalencia por paneles: cuántas
 * hay, cuántas van en un módulo, cuántas tienen lados con canto y, para cada
 * combinación de etapas (códigos de la empresa) y módulo sí/no, cuántas
 * piezas. `codigos` son las etapas que aparecen en alguna pieza de la
 * empresa: si una etapa no aparece en ninguna, no se escanea por pieza y ese
 * proceso se estima con la mezcla.
 * @param {{ ot: string, modulo?: string|null, etapas?: (string|number)[]|null, lados?: number|null }[]} piezas
 * @param {Record<string, number|null>|null} [etapasCodigo]  proceso → código de etapa (si no, los de params.etapas)
 * @returns {{ porOt: Map<string, { total: number, modulo: number, lados: number, grupos: { etapas: string[], modulo: boolean, n: number }[] }>, codigos: Set<string>, hayLados: boolean, etapasCodigo: Record<string, number|null>|null }}
 */
export function panelesPorOt(piezas, etapasCodigo = null) {
  const acum = new Map();
  const codigos = new Set();
  let hayLados = false;
  for (const p of piezas || []) {
    const k = String(p.ot);
    if (!acum.has(k)) acum.set(k, { total: 0, modulo: 0, lados: 0, grupos: new Map() });
    const o = acum.get(k);
    // Fila del resumen (piezas_plan_resumen, migración 260): ya viene sumada.
    const resumen = p.n != null;
    const n = resumen ? Number(p.n) || 0 : 1;
    const enModulo = resumen ? !!p.en_modulo : !!String(p.modulo || "").trim();
    const etapas = [...new Set((Array.isArray(p.etapas) ? p.etapas : []).map(String))].sort();
    for (const e of etapas) codigos.add(e);
    o.total += n;
    if (enModulo) o.modulo += n;
    if (resumen ? Number(p.con_lados) > 0 : p.lados != null) hayLados = true;
    o.lados += resumen ? Number(p.n_lados) || 0 : Number(p.lados) > 0 ? 1 : 0;
    const g = `${etapas.join(",")}|${enModulo ? 1 : 0}`;
    if (!o.grupos.has(g)) o.grupos.set(g, { etapas, modulo: enModulo, n: 0 });
    o.grupos.get(g).n += n;
  }
  const porOt = new Map([...acum].map(([k, o]) => [k, { ...o, grupos: [...o.grupos.values()] }]));
  return { porOt, codigos, hayLados, etapasCodigo };
}

const pctDe = (v) => Math.max(0, Math.min(100, Number(v) || 0)) / 100;

/**
 * Paneles que pasan por cada proceso (Tadeo, 02/12, como su archivo de
 * capacidad). Con despiece cargado se cuentan sus piezas; sin despiece,
 * paneles = (placas + fondos) × paneles por placa, y cada proceso el % de la
 * mezcla. Un proceso que no se escanea por pieza también va con el %.
 * Mecanizado = piezas con una etapa que no es corte ni canto (CNC o especial);
 * con el tilde de perforado de ensamble, también las que van en un módulo.
 * @returns {{ total: number, corte: number, canteado: number, mecanizado: number, armado: number, origen: "despiece"|"estimado" }}
 */
export function panelesOt(proyecto, params, paneles = null) {
  const d = paneles?.porOt?.get(String(proyecto?.ot));
  // Las etapas del plan (las elegidas o las que se reconocen por el nombre)
  const codigos = paneles?.etapasCodigo || params?.etapas || {};
  const codigo = (id) => (codigos[id] != null ? String(codigos[id]) : null);
  const seEscanea = (id) => codigo(id) != null && paneles.codigos.has(codigo(id));
  const perforado = params?.perforado_ensamble !== false;
  if (d && d.total > 0) {
    const total = d.total;
    const sumar = (cond) => d.grupos.reduce((s, g) => s + (cond(g) ? g.n : 0), 0);
    // Canto: la etapa de canteado, o los lados con canto (209) si no se escanea por pieza
    const canteado = seEscanea("canteado") ? sumar((g) => g.etapas.includes(codigo("canteado")))
      : paneles.hayLados ? d.lados : total * pctDe(params?.pct_paneles_canto);
    const fijas = new Set([codigo("corte"), codigo("canteado")].filter((c) => c != null));
    const otraEtapa = (g) => g.etapas.some((c) => !fijas.has(c));
    const mecanizado = seEscanea("mecanizado") ? sumar((g) => otraEtapa(g) || (perforado && g.modulo))
      : total * pctDe(params?.pct_paneles_mecanizado);
    const armado = d.modulo > 0 ? d.modulo : total * pctDe(params?.pct_paneles_armado);
    return { total, corte: total, canteado, mecanizado, armado, origen: "despiece" };
  }
  const mat = materialProduccion(proyecto);
  const total = ((mat.placas || 0) + (mat.fondos || 0)) * (Number(params?.paneles_por_placa) || 0);
  return {
    total,
    corte: total,
    canteado: total * pctDe(params?.pct_paneles_canto),
    mecanizado: total * pctDe(params?.pct_paneles_mecanizado),
    armado: total * pctDe(params?.pct_paneles_armado),
    origen: "estimado",
  };
}

export function horasOt(proyecto, params, { modulosEtiquetas = null, avance = [], piezas = [], paneles = null } = {}) {
  const mat = materialProduccion(proyecto);
  const placas = (mat.placas || 0) + (mat.fondos || 0);
  const metros = mat.metros || 0;
  const tipo = tipoDeOt(proyecto).id;
  const rel = relacionesTipo(params, tipo);
  // La columna MECANIZADOS de la planilla (placas_mecanizadas) es la cantidad de mecanizados
  const deLaPlanilla = num(proyecto.placas_mecanizadas);
  const pct = params.modo_mecanizado === "porcentaje" ? (params.pct_mecanizado || 0) / 100 : 1;
  const mecanizados = deLaPlanilla ?? placas * pct * (rel.mec || 0);
  const origenMecanizados = deLaPlanilla != null ? "planilla" : "tipo";
  const { gabinetes, origen: origenGabinetes } = gabinetesOt(proyecto, params, { modulosEtiquetas });
  const sinDatos = mat.placas == null && mat.fondos == null && mat.metros == null;

  const procesos = procesosDe(params);
  const configuradas = !procesos[0]?.legacy;
  const pend = (q) => pendienteEtapa({ ot: proyecto.ot, codigo: q.codigo ?? params.etapas?.[q.id], avance, piezas });
  const doble = params.personas_canteadora === 2;
  const factorCanteadora = doble ? (params.pct_tiempo_canteadora_2 || 100) / 100 : 1;

  // Paneles (02/12): con "Calcular por: Paneles" o si alguna etapa configurada se calcula por paneles
  const porPaneles = usaPaneles(params) ? panelesOt(proyecto, params, paneles) : null;
  // Minutos de cada proceso (de máquina o de puesto), lo hecho y lo que falta
  let base;
  if (configuradas) {
    // Etapas configuradas (09/12): unidades × minutos por unidad de cada etapa
    const DE_PANELES = { todos: "corte", con_canto: "canteado", con_mecanizado: "mecanizado", modulo: "armado" };
    const unidades = (q) => {
      // Una etapa solo de algunos tipos de OT (garlopa solo en Puertas, Tadeo 21/12)
      if (!aplicaATipo(q, tipo)) return 0;
      // Puertas: cada puerta con su marco es un panel (los módulos de la OT)
      if (q.calculo === "paneles" && q.paneles === "puertas") return gabinetes;
      if (q.calculo === "paneles") return porPaneles?.[DE_PANELES[q.paneles] || "corte"] || 0;
      if (q.calculo === "placas") return placas;
      if (q.calculo === "metros_canto") return metros;
      if (q.calculo === "mecanizados") return mecanizados;
      if (q.calculo === "gabinetes") return gabinetes;
      return 1; // tiempo fijo por OT
    };
    base = Object.fromEntries(procesos.map((q) => [q.id, unidades(q) * (q.min_unidad || 0)]));
  } else {
    base = params.modo_calculo === "paneles"
      ? Object.fromEntries(ETAPAS_PLAN.map(({ id }) => [id, (porPaneles[id] || 0) * (params[MIN_PANEL[id]] || 0)]))
      : {
        corte: placas * (params.min_placa || 0),
        canteado: metros * (params.min_metro_canto || 0),
        mecanizado: mecanizados * (params.min_mecanizado || 0),
        armado: gabinetes * (params.min_armado_gabinete || 0),
      };
  }
  const etapas = {};
  let completo = 0; // horas de gente de toda la OT, lo hecho y lo que falta (valorización, 142)
  for (const q of procesos) {
    // O2: lo que la empresa no hace no suma horas (y el plan lo saltea)
    // La canteadora con 2 personas tarda menos (13/12: en cualquier etapa de máquina con "Con 2 personas tarda")
    const b = q.activo === false ? 0 : (base[q.id] || 0) * (q.legacy && q.id === "canteado" ? factorCanteadora : factorDosPersonas(q));
    // Las máquinas ocupan a sus personas (la canteadora con 2 personas: el doble de horas de gente)
    const personas = q.tipo_puesto === "maquina" ? q.personas_maquina || 1 : 1;
    const pendiente = pend(q);
    completo += (b * personas) / 60;
    const maquina = b * pendiente;
    etapas[q.id] = { gente: (maquina * personas) / 60, maquina: maquina / 60, pendiente };
  }
  const total = Object.values(etapas).reduce((s, e) => s + e.gente, 0);
  return { ot: proyecto.ot, tipo, sinDatos: sinDatos && porPaneles?.origen !== "despiece", delMrp: mat.delMrp, algunoDelMrp: mat.algunoDelMrp, placas, metros, mecanizados, origenMecanizados, gabinetes, origenGabinetes, paneles: porPaneles, etapas, total, completo };
}

/** Si el cálculo cuenta paneles: "Calcular por: Paneles" o alguna etapa configurada por paneles. */
export const usaPaneles = (params) => params?.modo_calculo === "paneles" || procesosDe(params).some((q) => !q.legacy && q.calculo === "paneles");

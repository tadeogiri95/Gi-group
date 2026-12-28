// app/lib/etapasForm.js — Configuración → Etapas.
import { PLAN_VACIO, errorPlanEtapa, minutosDePorHora, normalizarPlanEtapa, porHoraDeMinutos } from "./etapasProduccion";

// Cómo viene cada campo cuando la etapa no lo tiene (o falta la migración)
const VACIO = { unidad: "", condicion_cierre: "", columna_pieza: "", por_pieza: false };

const texto = (n) => (n == null ? "" : String(n).replace(".", ","));
const leer = (t) => {
  const s = String(t ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Lo guardado en etapas.plan (231) → lo que muestra el formulario: los
 * números como texto (se escriben con coma) y el tiempo en minutos por unidad.
 */
export function formDePlan(valor) {
  const p = normalizarPlanEtapa(valor);
  return {
    planifica: p.planifica, calculo: p.calculo, paneles: p.paneles, tipo_puesto: p.tipo_puesto, id_plan: p.id_plan,
    tiempo: texto(p.min_unidad), tiempo_en: "min", tipos_ot: p.tipos_ot || [], tipos_modo: p.tipos_modo || "solo",
    puestos: texto(p.puestos), personas_maquina: texto(p.personas_maquina), max_por_ot: texto(p.max_por_ot), ot_a_la_vez: texto(p.ot_a_la_vez),
    pct_dos_personas: texto(p.pct_dos_personas), lote_paneles: texto(p.lote_paneles),
  };
}

/** Cambiar el tiempo entre "minutos por unidad" y "unidades por hora" sin perder lo escrito. */
export function cambiarTiempoEn(planForm, tiempoEn) {
  if (planForm.tiempo_en === tiempoEn) return planForm;
  const n = leer(planForm.tiempo);
  const convertido = n > 0 ? (tiempoEn === "hora" ? porHoraDeMinutos(n) : minutosDePorHora(n)) : null;
  return { ...planForm, tiempo_en: tiempoEn, tiempo: convertido == null ? planForm.tiempo : texto(convertido) };
}

/**
 * Lo del formulario → lo que se guarda en etapas.plan, o { error }. Sin el
 * tilde "Se planifica" se guarda igual lo cargado (para no perderlo si se
 * vuelve a tildar), pero no se exige nada.
 */
export function planDelForm(planForm) {
  if (!planForm) return { plan: null };
  const tiempo = leer(planForm.tiempo);
  const min = tiempo == null || Number.isNaN(tiempo) ? tiempo : planForm.tiempo_en === "hora" ? minutosDePorHora(tiempo) : tiempo;
  const crudo = {
    planifica: !!planForm.planifica, calculo: planForm.calculo, paneles: planForm.paneles, tipo_puesto: planForm.tipo_puesto,
    id_plan: planForm.id_plan || null, min_unidad: min,
    puestos: leer(planForm.puestos), personas_maquina: leer(planForm.personas_maquina),
    max_por_ot: leer(planForm.max_por_ot), ot_a_la_vez: leer(planForm.ot_a_la_vez),
    pct_dos_personas: leer(planForm.pct_dos_personas), lote_paneles: leer(planForm.lote_paneles),
    ...(planForm.tipos_ot?.length ? { tipos_ot: planForm.tipos_ot, tipos_modo: planForm.tipos_modo } : {}),
  };
  if (Number.isNaN(min) || (planForm.tiempo_en === "hora" && tiempo === 0)) {
    if (crudo.planifica) return { error: "Tiempo por unidad: escribí un número (ej: 1,5)." };
    crudo.min_unidad = null;
  }
  const error = errorPlanEtapa(crudo);
  if (error) return { error };
  // Lo vacío o inválido (sin tilde) vuelve al valor de siempre
  const plan = normalizarPlanEtapa(crudo);
  if (!plan.planifica && JSON.stringify(plan) === JSON.stringify(PLAN_VACIO)) return { plan: null };
  return { plan };
}

/** El formulario vacío de una etapa nueva. */
export const ETAPA_NUEVA = { icon: "📋", codigo: 1, nombre: "", color: "#4f8cff", unidad: "", condicion_cierre: "", por_pieza: false, columna_pieza: "", plan: formDePlan(null) };

/** Una etapa guardada → el formulario para editarla. */
export function formDeEtapa(etapa) {
  return {
    icon: etapa.icon, codigo: etapa.codigo, nombre: etapa.nombre, color: etapa.color,
    unidad: etapa.unidad || "", condicion_cierre: etapa.condicion_cierre || "",
    por_pieza: !!etapa.por_pieza, columna_pieza: etapa.columna_pieza || "",
    plan: formDePlan(etapa.plan),
  };
}

const mismoPlan = (a, b) => JSON.stringify(a ? normalizarPlanEtapa(a) : null) === JSON.stringify(b ? normalizarPlanEtapa(b) : null);

// Al editar se mandan solo los campos que cambiaron: así una etapa vieja con
// un ícono o color raro (cargado antes de que existiera esta pantalla) se
// puede renombrar sin que el servidor rechace lo que no se tocó.
// El plan (231) ya viene convertido con planDelForm (o undefined si no se tocó).
export function cambiosEtapa(original, form, plan) {
  const cambios = {};
  for (const k of ["icon", "codigo", "nombre", "color", "unidad", "condicion_cierre", "por_pieza", "columna_pieza"]) {
    const antes = k in VACIO ? (original?.[k] || VACIO[k]) : original?.[k];
    if (form[k] === undefined) continue;
    if (!original || form[k] !== antes) cambios[k] = form[k];
  }
  if (cambios.nombre !== undefined) cambios.nombre = cambios.nombre.trim();
  if (plan !== undefined && (!original || !mismoPlan(original.plan, plan))) cambios.plan = plan;
  return cambios;
}

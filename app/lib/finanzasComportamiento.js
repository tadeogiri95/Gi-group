// app/lib/finanzasComportamiento.js — Budget 2027, parte 3 (13/12, pedido de
// Tadeo): cada rubro de costo del Estado de Resultados se marca como
// Variable (se mueve con las entregas: materiales, terceros, impuestos sobre
// lo facturado…) o Fijo (se paga igual aunque se entregue menos: sueldos,
// alquileres, servicios…). Con esa marca, la parte 4 calcula el margen de
// contribución y el punto de equilibrio, real y presupuestado.
//
//   - La marca va por rubro (el código del libro sin el detalle: CMV_MAT,
//     GO_ADM, IMP_DEB…), igual para lo real y para el presupuesto.
//   - Se guarda en config_sistema "finanzas_resultados" → comportamiento
//     ({ "CMV_TER": "F", … }); solo lo que el Dueño cambió. Lo demás sale de
//     los valores de entrada (VARIABLES_DE_ENTRADA): los variables del Budget
//     2027 (materiales, terceros, comercio e industria, débitos y créditos,
//     comisiones bancarias) más reventa e ingresos brutos. La mano de obra
//     directa es fija (lo decidió Tadeo el 13/12).
//   - No se marcan los ingresos (entregas, descuentos, alquileres), los
//     intereses ganados ni el impuesto a las ganancias (va después del
//     resultado).
import { SECCIONES } from "./finanzasResultados";

export const VARIABLE = "V";
export const FIJO = "F";

/** Los rubros que arrancan como variables. */
export const VARIABLES_DE_ENTRADA = ["CMV_MAT", "CMV_REV", "CMV_TER", "IMP_IIBB", "IMP_CI", "IMP_DEB", "FIN_COM"];

/** Los que no se marcan: no son costos (o van después del resultado). */
const SIN_MARCA = new Set(["FIN_RENTA", "IMP_GAN"]);

/** Todos los rubros de costo que se pueden marcar, en el orden del libro, con su sección. */
export const RUBROS_COSTO = SECCIONES
  .filter((s) => !s.ingreso && !s.aparte)
  .flatMap((s) => Object.entries(s.grupos).map(([g, nombre]) => ({ clave: `${s.id}_${g}`, seccion: s.nombre, nombre })))
  .filter((r) => !SIN_MARCA.has(r.clave));

const CLAVES = new Set(RUBROS_COSTO.map((r) => r.clave));

/** "GO_ADM_SUE" o "GO_ADM" → "GO_ADM" (el rubro). */
export const rubroDe = (codigo) => String(codigo || "").toUpperCase().split("_").slice(0, 2).join("_");

/** ¿Se puede marcar este rubro? */
export const esRubroCosto = (codigo) => CLAVES.has(rubroDe(codigo));

/**
 * Lo que vino de la pantalla o de la base → { comportamiento } (solo lo que
 * difiere de los valores de entrada) o { error }.
 */
export function validarComportamiento(c) {
  if (c == null) return { comportamiento: {} };
  if (typeof c !== "object" || Array.isArray(c)) return { error: "La marca de variable o fijo no vino bien" };
  const comportamiento = {};
  for (const [k, v] of Object.entries(c)) {
    const clave = String(k || "").toUpperCase();
    if (!CLAVES.has(clave)) continue;
    if (v !== VARIABLE && v !== FIJO) return { error: `El rubro ${clave} tiene que ser Variable o Fijo` };
    const entrada = VARIABLES_DE_ENTRADA.includes(clave) ? VARIABLE : FIJO;
    if (v !== entrada) comportamiento[clave] = v;
  }
  return { comportamiento };
}

/** "V" o "F" para un código del libro (o su rubro); null si no se marca. */
export function comportamientoDe(codigo, guardado = {}) {
  const r = rubroDe(codigo);
  if (!CLAVES.has(r)) return null;
  const v = guardado?.[r];
  if (v === VARIABLE || v === FIJO) return v;
  return VARIABLES_DE_ENTRADA.includes(r) ? VARIABLE : FIJO;
}

/** Todos los rubros con su marca, para la pantalla. */
export function marcasCompletas(guardado = {}) {
  return Object.fromEntries(RUBROS_COSTO.map((r) => [r.clave, comportamientoDe(r.clave, guardado)]));
}

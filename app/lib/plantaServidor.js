// app/lib/plantaServidor.js — Del lado del servidor: el puesto 1°, 2° y 3° de
// la planta (empleados.puesto_planta, _2, _3) sale de los puestos del
// catálogo de la persona (puesto_id, puesto_2_id, puesto_3_id; migraciones
// 250 y 252). Usa la misma línea que la ficha de Equipo: las etapas de
// Configuración → Etapas (etapasDePlanta sin Parámetros) y todos los puestos
// de la planta (puestosPlanta). Tadeo, 21/12.
import { sbGet } from "./sbHelpers";
import { etapasDePlanta } from "./etapasProduccion";
import { puestosPlanta } from "./cargaPlanta";
import { plantaDePuestos } from "./puestosTrabajo";

/**
 * Lo que hace falta para calcular la planta de una persona.
 * @param {any} sesion
 * @param {any[]|null} [puestos]  el catálogo, si ya se leyó
 */
export async function contextoPlanta(sesion, puestos = null) {
  const e = sesion.empresa_id;
  const base = `etapas?empresa_id=eq.${e}&order=orden.asc&select=id,codigo,nombre,orden,activa`;
  const [etapas, divisiones, cat] = await Promise.all([
    sbGet(`${base},plan`, { sesion, silent: true }).then((r) => r || sbGet(base, { sesion, silent: true, fallback: [] })),
    sbGet(`divisiones?empresa_id=eq.${e}&activa=eq.true&order=orden.asc`, { sesion, silent: true, fallback: [] }),
    puestos || sbGet(`puestos_trabajo?empresa_id=eq.${e}&select=id,nombre,etapa_codigo,maquina_id,orden,activo`, { sesion, silent: true, fallback: [] }),
  ]);
  const procesos = etapasDePlanta(etapas || [], null, divisiones || []);
  return { puestos: cat || [], procesos, lista: puestosPlanta(procesos, etapas || []) };
}

/** { puesto_planta, puesto_planta_2, puesto_planta_3 } o null (sin puesto 1° del catálogo). */
export const plantaPara = (emp, ctx) => plantaDePuestos(emp, ctx.puestos, ctx.procesos, ctx.lista);

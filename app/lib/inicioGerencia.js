// app/lib/inicioGerencia.js — Cuentas del Inicio de gerencia (Panel de control, 23/11):
// las OT que están de verdad en producción y los escaneos de piezas del día.
import { avancePorOt } from "./piezas";

/**
 * OT en curso en producción, según el avance real: piezas escaneadas o el %
 * cargado a mano (checkeo manual, 141). Entra la OT abierta que tiene algo de
 * avance y no llegó al 100 %. Las terminadas en la planilla no entran.
 * @param {object[]} proyectos OT abiertas (estado distinto de cerrado)
 * @param {object[]} piezas filas de v_avance_piezas con el manual encima (leerAvanceYHoras().piezas)
 * @returns {{ proyecto: object, porcentaje: number }[]} la más avanzada primero
 */
export function otEnProduccion(proyectos = [], piezas = []) {
  const avance = avancePorOt(piezas || []);
  const out = [];
  for (const p of proyectos || []) {
    if (!p || p.estado === "cerrado" || p.terminado_planilla) continue;
    const porcentaje = avance.get(String(p.ot))?.porcentaje;
    if (porcentaje == null || !(porcentaje > 0) || porcentaje >= 100) continue;
    out.push({ proyecto: p, porcentaje });
  }
  return out.sort((a, b) => b.porcentaje - a.porcentaje || String(a.proyecto.ot).localeCompare(String(b.proyecto.ot), "es", { numeric: true }));
}

/** Desde cuándo se leen los escaneos de hoy: la medianoche de Argentina del día dado. */
export function inicioDelDiaArg(hoy) {
  return `${hoy}T00:00:00-03:00`;
}

/**
 * Escaneos del día listos para mostrar, el último primero. Un módulo escaneado
 * de una vez (todas sus piezas con la misma hora) es un solo renglón. En Canto
 * por lados la pieza se anota recién con el último lado: hasta entonces va como
 * "en curso", con los lados que lleva, y no suma en las piezas hechas.
 * @param {object[]} filas pasos_pieza con piezas_ot(nombre,modulo) y empleados(nombre)
 * @param {object[]} etapas etapas de la empresa ({ codigo, nombre })
 * @param {{ lados?: object[] }} [extra] lados_pieza del día, con los mismos datos
 * @returns {{ id: string, ot: string, etapa: number, pieza: string, modulo: string|null, proceso: string, quien: string|null, hora: string, piezas: number, lados: number }[]}
 */
export function escaneosDelDia(filas = [], etapas = [], { lados = [] } = {}) {
  const nombres = new Map((etapas || []).filter((e) => e && e.codigo != null).map((e) => [Number(e.codigo), e.nombre]));
  const datos = (f) => ({
    ot: String(f.ot ?? ""),
    etapa: Number(f.etapa),
    pieza: f.piezas_ot?.nombre || "Pieza",
    modulo: f.piezas_ot?.modulo || null,
    proceso: nombres.get(Number(f.etapa)) || `Etapa ${f.etapa}`,
    quien: f.empleados?.nombre || null,
    hora: f.created_at,
  });
  const renglones = new Map();
  const hechas = new Set();
  for (const f of filas || []) {
    if (!f?.created_at) continue;
    if (f.pieza_id != null) hechas.add(`${f.pieza_id}|${f.etapa}`);
    const d = datos(f);
    const clave = d.modulo ? `m|${d.etapa}|${d.ot}|${d.modulo}|${d.hora}` : `p|${f.id}`;
    const ya = renglones.get(clave);
    if (ya) ya.piezas += 1;
    else renglones.set(clave, { id: clave, ...d, piezas: 1, lados: 0 });
  }
  for (const f of lados || []) {
    if (!f?.created_at || hechas.has(`${f.pieza_id}|${f.etapa}`)) continue;
    const clave = `l|${f.pieza_id}|${f.etapa}`;
    const ya = renglones.get(clave);
    if (!ya) renglones.set(clave, { id: clave, ...datos(f), piezas: 0, lados: 1 });
    else {
      ya.lados += 1;
      if (String(f.created_at) > String(ya.hora)) Object.assign(ya, { hora: f.created_at, quien: f.empleados?.nombre || null });
    }
  }
  return [...renglones.values()]
    .sort((a, b) => String(b.hora).localeCompare(String(a.hora)) || b.id.localeCompare(a.id, "es", { numeric: true }));
}

/**
 * Los escaneos repartidos por puesto (la etapa donde se escanea), en el orden
 * de la planta. Van todos los puestos que escanean por pieza, también los que
 * hoy no escanearon nada (con la lista vacía).
 * @param {ReturnType<typeof escaneosDelDia>} escaneos
 * @param {object[]} etapas etapas de la empresa ({ codigo, nombre, icon, orden, activa, por_pieza })
 */
export function escaneosPorPuesto(escaneos = [], etapas = []) {
  const puestos = new Map((etapas || [])
    .filter((e) => e?.codigo != null && e.por_pieza && e.activa !== false)
    .sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999))
    .map((e) => [Number(e.codigo), { etapa: Number(e.codigo), nombre: e.nombre, icon: e.icon || "", piezas: 0, escaneos: [] }]));
  for (const x of escaneos || []) {
    if (!puestos.has(x.etapa)) puestos.set(x.etapa, { etapa: x.etapa, nombre: x.proceso, icon: "", piezas: 0, escaneos: [] });
    const p = puestos.get(x.etapa);
    p.piezas += x.piezas;
    p.escaneos.push(x);
  }
  return [...puestos.values()];
}

/** Piezas hechas hoy por OT (para el resumen de arriba): [{ ot, cantidad }], la de más piezas primero. */
export function escaneosPorOt(escaneos = []) {
  const cuenta = new Map();
  for (const e of escaneos || []) cuenta.set(e.ot, (cuenta.get(e.ot) || 0) + (e.piezas ?? 1));
  return [...cuenta].map(([ot, cantidad]) => ({ ot, cantidad })).filter((x) => x.cantidad > 0)
    .sort((a, b) => b.cantidad - a.cantidad || a.ot.localeCompare(b.ot, "es", { numeric: true }));
}

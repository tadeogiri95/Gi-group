// app/lib/otIncompletas.js — OT activas a las que les falta un dato (D2,
// auditoría 25/12): sin semana no entran en la planificación ni en el Gantt, y
// sin cliente no suman en su cuenta corriente. También las que ya no vienen en
// la planilla, que suelen ser OT para cerrar. Funciones puras: la pantalla es
// app/components/OtIncompletas.jsx.
import { partesOt } from "./nombreOt";

const DIA = 86400000;
/** Días sin que la sincronización toque la OT para decir que no está en la planilla. */
export const DIAS_FUERA_PLANILLA = 2;

export const FALTANTES = [
  { id: "fecha", nombre: "Sin semana", nombreEntrega: "Sin fecha de entrega" },
  { id: "cliente", nombre: "Sin cliente" },
  { id: "planilla", nombre: "No están en la planilla" },
];

/**
 * OT activas con algo para completar.
 * La sincronización vuelve a guardar todas las OT de la planilla: si a una no
 * la toca desde hace más de dos días, ya no está ahí.
 * @param {object[]} proyectos
 * @param {{ modo?: string, ultimaSync?: string|null }} [opciones] modo: cómo se
 *   cuenta la fecha objetivo (semanaObjetivo.js); ultimaSync: última sincronización
 * @returns {{ p: object, faltan: ("fecha"|"cliente"|"planilla")[] }[]} "planilla"
 *   sola no alcanza: una OT completa que no está en la planilla no se lista
 */
export function otIncompletas(proyectos = [], { modo, ultimaSync = null } = {}) {
  // Sin Finanzas ninguna OT se une a un cliente de la agenda: ahí alcanza con el nombre
  const conAgenda = proyectos.some((p) => p?.cliente_id != null);
  const sync = Date.parse(ultimaSync || "");
  const out = [];
  for (const p of proyectos) {
    if (!p || p.estado !== "activo") continue;
    const faltan = [];
    if (modo === "entrega" ? !p.fecha_entrega : !p.fecha_objetivo) faltan.push("fecha");
    if (conAgenda ? p.cliente_id == null : !String(p.cliente || "").trim()) faltan.push("cliente");
    if (!faltan.length) continue;
    const tocada = Date.parse(p.updated_at || "");
    if (Number.isFinite(sync) && Number.isFinite(tocada) && sync - tocada > DIAS_FUERA_PLANILLA * DIA) faltan.push("planilla");
    out.push({ p, faltan });
  }
  return out;
}

/** "M-", "-": un renglón de la planilla que quedó sin número de OT. */
export const sinNumero = (p) => !/\d/.test(String(p?.ot ?? ""));

/** Las OT juntas por cliente y obra, los grupos más grandes primero. */
export function agruparPorObra(lista = []) {
  const grupos = new Map();
  for (const x of lista) {
    const { cliente, proyecto } = partesOt(x.p);
    const nombre = [cliente, proyecto].filter(Boolean).join(" · ") || "Sin cliente ni obra";
    if (!grupos.has(nombre)) grupos.set(nombre, []);
    grupos.get(nombre).push(x);
  }
  const porOt = (a, b) => String(a.p.ot).localeCompare(String(b.p.ot), "es", { numeric: true });
  return [...grupos].map(([nombre, ots]) => ({ nombre, ots: ots.sort(porOt) }))
    .sort((a, b) => b.ots.length - a.ots.length || a.nombre.localeCompare(b.nombre, "es"));
}

// app/lib/usoPantallas.js — Qué pantallas abre cada persona de la oficina
// (29/12, punto 4 del plan para simplificar Gypi; migración 268;
// /api/uso-pantallas). Gypi anota una vez por persona, pantalla y día; en
// Equipo → Uso de Gypi se ve qué se usa y qué no abre nadie, para esconder o
// sacar pantallas con datos y no a ojo.
//
// Ids de pantalla:
//   "home" | "equipo" | "solicitudes"   pantallas sueltas
//   "<boton>:<opcion>"                  pestaña de un botón (proyectos:panel, finanzas:fin-pagos)
//   "config:<seccion>"                  renglón de Más
//   "ot:<vista>"                        vista de Órdenes de trabajo (lista, etapas, gantt…)
import { BOTONES_GESTION, SECCIONES_MAS, opcionesBoton, seccionesMas } from "./menuGestion";
import { apiFetch } from "./supabase";
import { hoyArg } from "./dates";

export const PANTALLAS_SUELTAS = { home: "Inicio", equipo: "Equipo y horarios", solicitudes: "Permisos" };
export const VISTAS_OT = { lista: "Lista", tablero: "Tablero", etapas: "Trello", gantt: "Gantt", calidad: "No conformes", obra: "Reportes de obra" };

const valida = (id) => typeof id === "string" && /^[a-z0-9_:-]{1,60}$/.test(id);

/** El nombre de una pantalla para mostrar ("Producción → Panel de control"). */
export function nombrePantalla(id) {
  if (PANTALLAS_SUELTAS[id]) return PANTALLAS_SUELTAS[id];
  const [a, b] = String(id || "").split(":");
  if (a === "ot") return `Órdenes de trabajo → ${VISTAS_OT[b] || b}`;
  if (a === "config") return `Más → ${SECCIONES_MAS.find((s) => s.id === b)?.label || b}`;
  const boton = BOTONES_GESTION[a];
  const op = boton?.opciones.find((o) => o.id === b);
  return boton ? `${boton.label} → ${op?.label || b}` : String(id || "");
}

/** Todas las pantallas que esta empresa tiene para el Dueño (para "nadie la abrió"). */
export function catalogoPantallas(empresa) {
  const dueno = { rol: "gerencial" };
  const ids = Object.keys(PANTALLAS_SUELTAS);
  for (const b of Object.keys(BOTONES_GESTION)) {
    for (const o of opcionesBoton(b, empresa, dueno)) if (o.enMenu !== false) ids.push(`${b}:${o.id}`);
  }
  for (const v of Object.keys(VISTAS_OT)) ids.push(`ot:${v}`);
  for (const s of seccionesMas({ empresa, usuario: dueno })) if (!s.pantalla && s.id !== "facturacion") ids.push(`config:${s.id}`);
  return [...new Set(ids)];
}

/**
 * Junta las filas del servidor ({ pantalla, empleado_id, dias }) por pantalla.
 * → { usadas: [{ id, nombre, personas: [{ nombre, dias }], dias }], nadie: [{ id, nombre }] }
 * usadas va de la más usada (más personas, después más días) a la menos.
 */
export function resumenPantallas(filas = [], nombres = {}, catalogo = []) {
  const por = new Map();
  for (const f of filas) {
    if (!valida(f?.pantalla)) continue;
    const p = por.get(f.pantalla) || { id: f.pantalla, nombre: nombrePantalla(f.pantalla), personas: [], dias: 0 };
    p.personas.push({ nombre: nombres[f.empleado_id] || "Alguien que ya no está", dias: Number(f.dias) || 0 });
    p.dias += Number(f.dias) || 0;
    por.set(f.pantalla, p);
  }
  const usadas = [...por.values()]
    .map((p) => ({ ...p, personas: p.personas.sort((a, b) => b.dias - a.dias || a.nombre.localeCompare(b.nombre)) }))
    .sort((a, b) => b.personas.length - a.personas.length || b.dias - a.dias || a.nombre.localeCompare(b.nombre));
  const nadie = catalogo.filter((id) => !por.has(id)).map((id) => ({ id, nombre: nombrePantalla(id) }));
  return { usadas, nadie };
}

/** Suma por persona y pantalla los días de las filas crudas ({ empleado_id, pantalla, fecha }). */
export function contarDias(filas = []) {
  const m = new Map();
  for (const f of filas) {
    if (!valida(f?.pantalla) || !f.empleado_id) continue;
    const k = `${f.empleado_id}|${f.pantalla}`;
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].map(([k, dias]) => { const [empleado_id, pantalla] = k.split("|"); return { empleado_id, pantalla, dias }; });
}

// ─── En el navegador: anotar una vez por día ───
let anotadas = { dia: null, ids: new Set() };

/** Anota que se abrió esta pantalla (una vez por día y aparato). No frena nada si falla. */
export function anotarPantalla(id) {
  if (!valida(id) || typeof window === "undefined") return;
  const dia = hoyArg();
  if (anotadas.dia !== dia) {
    let guardadas = [];
    // Lo de días anteriores ya no sirve
    try { for (const k of Object.keys(localStorage)) if (k.startsWith("gi-uso-") && k !== `gi-uso-${dia}`) localStorage.removeItem(k); } catch { /* sin almacenamiento */ }
    try { const v = JSON.parse(localStorage.getItem(`gi-uso-${dia}`) || "[]"); if (Array.isArray(v)) guardadas = v; } catch { /* sin almacenamiento */ }
    anotadas = { dia, ids: new Set(guardadas) };
  }
  if (anotadas.ids.has(id)) return;
  anotadas.ids.add(id);
  try { localStorage.setItem(`gi-uso-${dia}`, JSON.stringify([...anotadas.ids])); } catch { /* sin almacenamiento */ }
  try { apiFetch("/api/uso-pantallas", { method: "POST", body: JSON.stringify({ pantalla: id }) }).catch(() => {}); } catch { /* sin conexión */ }
}

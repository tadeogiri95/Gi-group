// app/components/personal/comun.js — constantes y ayudas de Equipo → Personal
// (salieron de gestion_personal_screen.jsx en la auditoría 24/12, C1).
import { AREAS_VIEJAS } from "../../lib/puestosTrabajo";

export const ROLES = ["operativo", "gerencial", "administrativo"];
// Sin catálogo de puestos (migración 249) siguen las 4 áreas de siempre; con
// catálogo, las áreas de Más → Configuración → Puestos de trabajo
export const AREAS = AREAS_VIEJAS;

export const AMBER = "var(--color-empresa-primary, #F97316)";
export const GREEN = "#16A34A";
export const RED   = "#DC2626";
export const CYAN  = "#0891B2";

/* ═══ PARSER CSV GENÉRICO ═══ */
export function parseEmpleadosCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const parseRow = (line) => {
    const out = []; let cur = ""; let inQ = false;
    for (const ch of line) {
      if (ch === '"') inQ = !inQ;
      else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseRow(lines[0]).map(h => h.toLowerCase().replace(/^﻿/, ""));
  const iNombre = headers.findIndex(h => h.includes("nombre"));
  const iLegajo = headers.findIndex(h => h.includes("legajo") || h.includes("dni"));
  const iDiv = headers.findIndex(h => h.includes("division") || h.includes("división"));
  const iRol = headers.findIndex(h => h.includes("rol"));
  const iArea = headers.findIndex(h => h.includes("area") || h.includes("área"));
  const iPuesto = headers.findIndex(h => h.includes("puesto"));
  const iEmail = headers.findIndex(h => h.includes("email") || h.includes("correo"));
  if (iNombre < 0) return [];
  return lines.slice(1).map(line => {
    const c = parseRow(line);
    return {
      nombre: c[iNombre] || "",
      legajo: iLegajo >= 0 ? c[iLegajo] || "" : "",
      division: iDiv >= 0 ? c[iDiv] || "" : "",
      rol: iRol >= 0 ? c[iRol] || "operativo" : "operativo",
      area: iArea >= 0 ? c[iArea] || "produccion" : "produccion",
      email: iEmail >= 0 ? c[iEmail] || "" : "",
      puesto: iPuesto >= 0 ? c[iPuesto] || "" : "",
    };
  }).filter(r => r.nombre.length > 2);
}

export function capitalizarNombre(str) {
  return str.split(" ").filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}
export function generarApodo(nombre) {
  const p = nombre.split(" ").filter(Boolean);
  return p.length >= 2 ? p[1] : p[0];
}
export function legajoProvisorio() {
  return Math.floor(Date.now() / 1000) % 900000 + 100000;
}

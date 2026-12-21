"use client";
// app/lib/usePuestosCatalogo.js — Los puestos de trabajo del catálogo
// (Configuración → Puestos de trabajo) para nombrarlos en avisos de
// Planificación y Balanceo (puestos en planta, parte 4). Se piden una vez por
// carga de la app. Sin la migración 249, o si el rol no los puede ver, null:
// los avisos siguen con el nombre de la etapa.
import { useEffect, useState } from "react";
import { apiFetch } from "./supabase";

let pedido = null;

function pedir() {
  if (!pedido) {
    pedido = apiFetch("/api/puestos")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.ok && Array.isArray(d.puestos) ? d.puestos : null))
      .catch(() => null);
  }
  return pedido;
}

/** @returns {any[] | null} */
export function usePuestosCatalogo() {
  const [puestos, setPuestos] = useState(null);
  useEffect(() => {
    let vivo = true;
    pedir().then((p) => { if (vivo) setPuestos(p); });
    return () => { vivo = false; };
  }, []);
  return puestos;
}

// app/lib/puestoCliente.js — El celular fijo de un puesto, en el navegador (U9).
import { apiFetch } from "./supabase";

const CLAVE = "gypi_puesto";

/** Este celular quedó fijo en un puesto: al abrir Gypi va directo a escanear. */
export function marcarPuesto(slug) {
  try {
    if (slug) localStorage.setItem(CLAVE, slug);
    else localStorage.removeItem(CLAVE);
  } catch { /* sin almacenamiento */ }
}

export function slugDelPuesto() {
  try { return localStorage.getItem(CLAVE) || null; } catch { return null; }
}

async function pedir(url, opts) {
  const r = await apiFetch(url, opts);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "No se pudo. Probá de nuevo.");
  return d;
}

export const leerPuesto = () => pedir("/api/puesto", { cache: "no-store" });
export const activarPuesto = (etapa) => pedir("/api/puesto", { method: "POST", body: JSON.stringify({ etapa }) });
export const desactivarPuesto = () => pedir("/api/puesto", { method: "DELETE" });
export const listarPuestos = () => pedir("/api/puesto?lista=1", { cache: "no-store" }).then((d) => d.celulares || []);
export const quitarPuesto = (id) => pedir(`/api/puesto?id=${encodeURIComponent(id)}`, { method: "DELETE" });

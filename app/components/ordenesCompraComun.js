// app/components/ordenesCompraComun.js — Lo que comparten las pantallas de
// Órdenes de compra (auditoría 01/01/2027, cambio 9: salió de OrdenesCompra.jsx).
import { apiFetch } from "../lib/supabase";

export const numTexto = (n) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
export const fechaCorta = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");

export async function postCompras(body) {
  const res = await apiFetch("/api/compras", { method: "POST", body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw Object.assign(new Error(data.error || "No se pudo guardar"), { repetida: !!data.repetida });
  return data;
}

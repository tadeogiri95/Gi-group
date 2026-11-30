// app/lib/buscarOt.js — El buscador "🔍 OT, cliente u obra" de Producción → OT.
// Lo usan la Lista, el Tablero y el 🗂️ Trello (Tadeo, 30/11: en el Trello no
// filtraba nada porque recibía todas las OT sin mirar la búsqueda).

/** true si la OT tiene el texto buscado en el número, cliente, obra, proyecto o descripción. */
export function coincideBusquedaOt(p, texto) {
  const q = String(texto || "").trim().toLowerCase();
  if (!q) return true;
  return [p?.ot, p?.cliente, p?.obra, p?.proyecto, p?.descripcion]
    .some((v) => v != null && String(v).toLowerCase().includes(q));
}

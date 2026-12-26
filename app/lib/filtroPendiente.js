// app/lib/filtroPendiente.js — El filtro que pide un renglón de "Para decidir
// hoy" para la pantalla a la que lleva (Tadeo, 26/12: "51 OT pasaron su
// semana" tiene que abrir esas 51 OT, no la lista entera). Como
// cargaPendiente.js: queda acá porque al cambiar de pestaña la pantalla se
// arma de nuevo, y se usa una sola vez.
//
// El filtro es "pantalla:valor" (ej. "ot:atrasadas", "stock:faltan"). Cada
// pantalla toma solo el suyo; si en 30 segundos nadie lo tomó, se olvida
// (para que no aparezca de golpe al entrar más tarde por el menú).
const VIGENCIA_MS = 30_000;
let pendiente = null;

/** Lo llama quien navega, justo antes de ir. null o "" lo borra. */
export function pedirFiltro(filtro) {
  pendiente = filtro ? { filtro: String(filtro), at: Date.now() } : null;
}

/**
 * La pantalla `pantalla` toma su filtro pendiente (y lo borra).
 * @returns {string|null} el valor después de "pantalla:", o null
 */
export function tomarFiltro(pantalla) {
  if (!pendiente) return null;
  if (Date.now() - pendiente.at > VIGENCIA_MS) { pendiente = null; return null; }
  const prefijo = `${pantalla}:`;
  if (!pendiente.filtro.startsWith(prefijo)) return null;
  const valor = pendiente.filtro.slice(prefijo.length);
  pendiente = null;
  return valor || null;
}

// app/lib/etiquetaBase.js — Una sola plantilla para las etiquetas de la planta
// (manual de gerencia, D2, 20/12): pieza, módulo, rótulo de bulto, artículo y
// máquina usan la misma letra, el mismo estilo de código y una marca negra con
// el tipo de etiqueta al principio (las impresoras de etiquetas imprimen en
// negro: el "color" de cada tipo es esa marca con su nombre). Cada etiqueta
// sigue con su tamaño y su armado.

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));

export const TIPOS_ETIQUETA = {
  pieza: "PIEZA",
  modulo: "MÓDULO",
  bulto: "BULTO",
  articulo: "ARTÍCULO",
  maquina: "MÁQUINA",
};

/** La misma letra para todas (la del sistema cambiaba según la computadora). */
export const LETRA_ETIQUETA = `"Helvetica Neue", Arial, Helvetica, sans-serif`;

/** El estilo común: va primero en el <style> de cada etiqueta. */
export function cssEtiquetaBase() {
  return `* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: ${LETRA_ETIQUETA}; color: #000; }
  .tipo { display: inline-block; background: #000; color: #fff; font-weight: 800; letter-spacing: .06em; padding: 0 .4em; border-radius: .2em; margin-right: .35em; line-height: 1.35; }
  .codigo { font-family: ui-monospace, Menlo, Consolas, monospace; }`;
}

/** La marca del tipo de etiqueta (va al principio del primer renglón). */
export function marcaTipo(tipo) {
  const t = TIPOS_ETIQUETA[tipo];
  return t ? `<span class="tipo" data-tipo="${esc(tipo)}">${esc(t)}</span>` : "";
}

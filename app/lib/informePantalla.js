// app/lib/informePantalla.js — 14/12 (pedido de Tadeo): el PDF del Estado de
// Resultados sale tal cual se ve en la pantalla, según la vista elegida
// (Real, Real vs Presupuesto o Equilibrio y márgenes): con las fechas, la
// división, los filtros, las secciones abiertas o cerradas y los gráficos.
// Se copia lo que se ve (sin los botones ni los controles), con los mismos
// estilos de la página, y pdfDeHtml.js lo dibuja. Cada bloque marcado con
// data-pdf-bloque empieza una hoja nueva.
import { dma, esc } from "./finanzasInformes";

/** Copia el nodo sin botones ni controles; las casillas de texto quedan como texto. */
export function clonarPantalla(nodo) {
  const clon = nodo.cloneNode(true);
  const originales = [...nodo.querySelectorAll("input, select, textarea")];
  const copias = [...clon.querySelectorAll("input, select, textarea")];
  copias.forEach((c, i) => {
    const o = originales[i];
    if (!o) return;
    const tipo = (o.getAttribute("type") || "").toLowerCase();
    if (tipo === "checkbox" || tipo === "radio") {
      if (o.checked) c.setAttribute("checked", "");
      else c.removeAttribute("checked");
      return;
    }
    if (tipo === "range" || tipo === "hidden") { c.remove(); return; }
    const span = clon.ownerDocument.createElement("span");
    span.className = "font-mono font-semibold";
    span.textContent = o.tagName === "SELECT" ? o.selectedOptions?.[0]?.textContent || o.value : o.value;
    c.replaceWith(span);
  });
  clon.querySelectorAll("header, [data-no-pdf], [role=dialog]").forEach((e) => e.remove());
  // N9 (17/12): las tablas de la PC tienen alto máximo con su barra; en el PDF van enteras
  clon.querySelectorAll("[data-tabla-pc]").forEach((e) => e.classList.remove("lg:max-h-[72vh]", "overflow-auto"));
  // Lo que está cerrado en la pantalla va cerrado: solo el título
  clon.querySelectorAll("details:not([open])").forEach((d) => {
    [...d.children].forEach((h) => { if (h.tagName !== "SUMMARY") h.remove(); });
  });
  // Los botones no van, salvo la opción elegida (chip prendido: "Presupuesto de enero")
  clon.querySelectorAll("button").forEach((b) => {
    if (b.getAttribute("aria-pressed") !== "true") { b.remove(); return; }
    const span = clon.ownerDocument.createElement("span");
    span.setAttribute("style", b.getAttribute("style") || "");
    span.className = b.className;
    span.innerHTML = b.innerHTML;
    b.replaceWith(span);
  });
  return clon;
}

/** La hoja HTML completa: estilos de la página + cabecera + lo que se ve. */
export function htmlDePantalla(nodo, { titulo, subtitulo = "", empresa = "" }) {
  const doc = nodo.ownerDocument;
  const estilos = [...doc.querySelectorAll('link[rel="stylesheet"], style')].map((n) => n.outerHTML).join("\n");
  const base = doc.defaultView?.location?.origin || "";
  const clon = clonarPantalla(nodo);
  return `<!doctype html><html lang="es" class="${esc(doc.documentElement.className)}"><head><meta charset="utf-8"><title>${esc(titulo)}</title>${base && base !== "null" ? `<base href="${esc(base)}/">` : ""}
${estilos}
<style>
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  html,body{height:auto!important;overflow:visible!important;background:#fff!important}
  body{margin:0;padding:16px}
  .overflow-x-auto,.overflow-y-auto{overflow:visible!important}
  [class*="max-h-"]{max-height:none!important}
  details>summary{list-style:none}
  .pdf-cabecera{background:linear-gradient(90deg,#0e7490,#1d4ed8);color:#fff;border-radius:10px;padding:12px 16px;margin-bottom:12px;font-family:system-ui,sans-serif}
  .pdf-cabecera h1{font-size:20px;margin:0}.pdf-cabecera p{margin:4px 0 0;opacity:.9;font-size:13px}
  .pdf-pie{margin-top:16px;font-size:10px;color:#6b7280;font-family:system-ui,sans-serif}
</style></head><body class="${esc(doc.body.className)}">
<div class="pdf-cabecera"><h1>${esc(titulo)}</h1><p>${esc([empresa, subtitulo].filter(Boolean).join(" · "))}</p></div>
${clon.innerHTML}
<p class="pdf-pie">Generado por Gypi el ${esc(dma(new Date().toISOString().slice(0, 10)))}.</p>
</body></html>`;
}

/**
 * El informe para BotonesExportar: el PDF es la pantalla; el Excel, el que
 * ya había (hojas).
 */
export function informePantalla({ nodo, titulo, subtitulo = "", empresa = "", hojas }) {
  if (!nodo) return null;
  return {
    titulo: `${titulo}${subtitulo ? ` - ${subtitulo.split(" · ")[0]}` : ""}`,
    apaisado: true,
    paginaPorBloque: "[data-pdf-bloque]",
    html: () => htmlDePantalla(nodo, { titulo, subtitulo, empresa }),
    hojas,
  };
}

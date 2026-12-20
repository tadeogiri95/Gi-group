// app/lib/identidadDocumento.js — La misma cara en todo lo que ve el cliente
// (manual de gerencia, D3, 20/12): presupuesto, estado de cuenta, remito y
// acta de instalación usan esta cabecera (franja con el color de la empresa,
// logo, nombre, CUIT y domicilio a la izquierda; el tipo de documento y su
// número a la derecha), la misma letra y paleta, y el mismo pie con los datos
// de la empresa. Cada documento sigue armando su contenido.

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));

/** Color de los documentos si la empresa no cargó el suyo (Más → Empresa). */
export const COLOR_DOCUMENTO = "rgb(31 41 55)"; // gris pizarra (#1f2937)

/** Solo colores #rgb/#rrggbb. */
export const colorDocumento = (c) => (typeof c === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim()) ? c.trim() : null);
/** Solo imágenes por https (el logo subido por la app). */
const urlSegura = (u) => (/^https:\/\/[^\s"'<>]{1,500}$/.test(String(u ?? "").trim()) ? String(u).trim() : null);

/**
 * Los datos de la empresa para el documento, vengan como vengan (cada pantalla
 * los trae con nombres distintos: logo o logo_url, color o color_primario…).
 * Un texto solo es el nombre.
 * @param {object|string|null} e
 */
export function empresaDocumento(e) {
  if (typeof e === "string") e = { nombre: e };
  e = e || {};
  const cuit = String(e.cuit || "").trim();
  return {
    nombre: String(e.nombre || e.razon_social || e.nombre_corto || "").trim(),
    logo: urlSegura(e.logo_url || e.logo),
    color: colorDocumento(e.color_primario || e.color) || COLOR_DOCUMENTO,
    cuit: cuit ? (/^\d{11}$/.test(cuit) ? `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}` : cuit) : "",
    domicilio: String(e.domicilio || e.domicilio_fiscal || "").trim(),
  };
}

/** Lo que va debajo del nombre y en el pie: "CUIT … · domicilio". */
export const datosEmpresaTexto = (emp) => [emp.cuit ? `CUIT ${emp.cuit}` : "", emp.domicilio].filter(Boolean).join(" · ");

/**
 * El estilo común (va primero en el <style> de cada documento; lo propio de
 * cada uno va después y puede pisarlo). Clases con "doc-" para no chocar.
 * @param {ReturnType<typeof empresaDocumento>} emp
 */
export function cssIdentidad(emp) {
  return `:root { --marca: ${emp.color}; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Helvetica Neue", Arial, Helvetica, sans-serif; color: #1f2937; font-size: 11px; background: #fff; }
  .doc-franja { height: 6px; background: var(--marca); border-radius: 3px; margin-bottom: 14px; }
  .doc-cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; border-bottom: 2px solid var(--marca); padding-bottom: 10px; margin-bottom: 14px; }
  .doc-marca { display: flex; gap: 12px; align-items: center; min-width: 0; }
  .doc-marca img { max-height: 56px; max-width: 160px; object-fit: contain; display: block; }
  .doc-marca b { font-size: 16px; color: var(--marca); display: block; }
  .doc-gris { color: #6b7280; font-size: 10px; line-height: 1.6; }
  .doc-tit { text-align: right; }
  .doc-tit h1 { margin: 0 0 2px; font-size: 18px; color: var(--marca); letter-spacing: .5px; text-transform: uppercase; }
  .doc-num { font-size: 14px; font-weight: 700; margin-bottom: 2px; }
  .doc-pie { display: flex; justify-content: space-between; gap: 12px; margin-top: 22px; padding-top: 7px; border-top: 1.5px solid var(--marca); color: #6b7280; font-size: 9.5px; }
  .doc-pie b { color: #374151; }`;
}

/**
 * La cabecera común: franja, logo + nombre + datos, y a la derecha el título.
 * @param {ReturnType<typeof empresaDocumento>} emp
 * @param {{ titulo: string, numero?: string, lineas?: string[], etiqueta?: string }} doc
 *   lineas: datos chicos debajo del título (fecha, cliente…). etiqueta: "div" o "section"
 *   (el remito usa section para que el PDF no la parta).
 */
export function cabeceraDocumento(emp, { titulo, numero = "", lineas = [], etiqueta = "div" }) {
  const datos = datosEmpresaTexto(emp);
  const ls = lineas.filter(Boolean);
  return `<div class="doc-franja"></div>
  <${etiqueta} class="cabecera doc-cab">
    <div class="doc-marca">${emp.logo ? `<img src="${esc(emp.logo)}" alt="" crossorigin="anonymous">` : ""}<div>${emp.nombre ? `<b>${esc(emp.nombre)}</b>` : ""}${datos ? `<div class="doc-gris">${esc(datos)}</div>` : ""}</div></div>
    <div class="doc-tit"><h1>${esc(titulo)}</h1>${numero ? `<div class="doc-num">${esc(numero)}</div>` : ""}${ls.length ? `<div class="doc-gris">${ls.map(esc).join("<br>")}</div>` : ""}</div>
  </${etiqueta}>`;
}

/**
 * El pie común: la empresa y sus datos a la izquierda; a la derecha el documento.
 * @param {ReturnType<typeof empresaDocumento>} emp
 * @param {string} [derecha]  p. ej. "Presupuesto P-2026-230"
 */
export function pieDocumento(emp, derecha = "") {
  const datos = datosEmpresaTexto(emp);
  if (!emp.nombre && !datos && !derecha) return "";
  return `<div class="doc-pie"><span>${emp.nombre ? `<b>${esc(emp.nombre)}</b>` : ""}${emp.nombre && datos ? " · " : ""}${esc(datos)}</span><span>${esc(derecha)}</span></div>`;
}

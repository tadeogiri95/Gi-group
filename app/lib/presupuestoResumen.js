// app/lib/presupuestoResumen.js — 🧮 Presupuestero, parte 4 (10/12): el
// resumen para el cliente en PDF, "P-2026-226-Cliente", copiado de la hoja
// RESUMEN de los Excel de GI:
//   - arriba el logo y el nombre de la empresa; a la derecha el número de
//     presupuesto, el cliente y la fecha;
//   - la tabla Ítem · Descripción · Precio unit. · Cant. · Total, con el
//     nombre del ítem y su descripción larga abajo. Los precios son finales
//     (con la rentabilidad, el descuento y el IVA adentro: como en el Excel);
//   - los ítems alternativos (misma "opción") van 3.1, 3.2 y hay un total por
//     cada opción ("Total con Mesada Op 2");
//   - el contacto de la empresa (teléfono, mail, CUIT) y las condiciones
//     (forma de pago, validez, instalación).
// No lleva costos, horas ni rentabilidad: eso queda en el cómputo.
import { totalesPresupuesto, numeracionResumen, fotosDeItem, pesos, numeroTexto, fechaTexto } from "./presupuestos";

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));
/** Solo se muestran imágenes por https (el logo subido por la app). */
const urlSegura = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
const cuitTexto = (c) => (c ? String(c).replace(/\D/g, "").replace(/^(\d{2})(\d{8})(\d)$/, "$1-$2-$3") : "");
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** "P-2026-226-Aguilar Cecilia" (el nombre que pidió Tadeo), sin caracteres que los archivos no aceptan. */
export function nombreResumen(p) {
  const cliente = String(p?.cliente || "").trim();
  return [p?.codigo, cliente].filter(Boolean).join("-").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

/**
 * Lo que va en el resumen, ya calculado.
 * @param {object} p el presupuesto (codigo, cliente, fecha, items, ajustes)
 * @param {number|null} costoHora
 */
export function datosResumen(p, costoHora = null) {
  const totales = totalesPresupuesto(p, costoHora);
  const numeros = numeracionResumen(p?.items || []);
  const items = (p?.items || []).map((it, i) => {
    const t = totales.items[i];
    return {
      id: it.id,
      numero: numeros.get(it.id),
      nombre: it.nombre || "Ítem sin nombre",
      descripcion: it.descripcion || "",
      fotos: fotosDeItem(it),
      opcion: t.opcion,
      cantidad: t.cantidad,
      // Precio final de una unidad: el total con IVA dividido la cantidad
      unitario: centavos(t.total / t.cantidad),
      total: t.total,
    };
  });
  const sinNombre = (n) => n || "Ítem sin nombre";
  const totalesCliente = totales.opciones.length
    ? totales.opciones.map((o) => ({ texto: `con ${o.nombres.map(sinNombre).join(" + ")}`, total: o.total }))
    : [{ texto: "", total: totales.total }];
  const aj = totales.ajustes;
  return {
    codigo: p?.codigo || "", cliente: p?.cliente || "", fecha: p?.fecha || "",
    items, totales: totalesCliente, iva: aj.iva,
    contacto: String(aj.contacto || "").split("\n").map((l) => l.trim()).filter(Boolean),
    condiciones: String(aj.condiciones || "").split("\n").map((l) => l.trim()).filter(Boolean),
  };
}

/**
 * La hoja A4 del resumen para el cliente.
 * @param {ReturnType<typeof datosResumen>} d
 * @param {{ nombre?: string, nombre_corto?: string, razon_social?: string, cuit?: string, logo_url?: string }|null} [empresa]
 */
export function htmlResumen(d, empresa = null) {
  const logo = urlSegura(empresa?.logo_url);
  const nombreEmpresa = empresa?.nombre || empresa?.razon_social || empresa?.nombre_corto || "";
  const cuit = cuitTexto(empresa?.cuit);
  const contacto = [...d.contacto, ...(cuit && !d.contacto.some((l) => /cuit/i.test(l)) ? [`CUIT: ${cuit}`] : [])];
  const filas = d.items.map((it) => `<tbody class="item">
      <tr class="titulo"><td class="n">${esc(it.numero)}</td><td><b>${esc(it.nombre)}</b></td><td class="v">${pesos(it.unitario)}</td><td class="v">${esc(numeroTexto(it.cantidad))}</td><td class="v"><b>${pesos(it.total)}</b></td></tr>
      ${it.descripcion ? `<tr class="desc"><td></td><td colspan="4">${esc(it.descripcion)}</td></tr>` : ""}
      ${it.fotos.length ? `<tr class="fotos"><td></td><td colspan="4">${it.fotos.map((f) => `<img src="${esc(f)}" alt="" crossorigin="anonymous">`).join("")}</td></tr>` : ""}
    </tbody>`).join("");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombreResumen(d))}</title><style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1f2937; font-size: 12px; background: white; }
    .cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 14px; border-bottom: 2px solid #1f2937; margin-bottom: 16px; }
    .marca { display: flex; align-items: center; gap: 14px; }
    .marca img { max-height: 72px; max-width: 170px; object-fit: contain; display: block; }
    .marca h1 { margin: 0; font-size: 22px; letter-spacing: .5px; text-transform: uppercase; }
    .datos { border-collapse: collapse; font-size: 12px; }
    .datos td { padding: 2px 0 2px 12px; }
    .datos td.k { color: #6b7280; text-align: right; }
    .datos td.c { font-weight: bold; font-size: 14px; }
    table.items { width: 100%; border-collapse: collapse; }
    .items th { text-align: left; font-size: 11px; color: #6b7280; text-transform: uppercase; border-bottom: 1.5px solid #1f2937; padding: 5px 6px; }
    .items td { padding: 6px; vertical-align: top; }
    .items .titulo td { border-top: 1px solid #e5e7eb; font-size: 13px; }
    .items .desc td { padding-top: 0; color: #6b7280; font-size: 10.5px; line-height: 1.45; white-space: pre-wrap; }
    .items .fotos td { padding-top: 2px; }
    .items .fotos img { width: 31.5%; height: 150px; object-fit: cover; border-radius: 6px; border: 1px solid #e5e7eb; margin: 0 1.5% 6px 0; vertical-align: top; }
    .n { width: 38px; font-weight: bold; }
    .v { text-align: right; white-space: nowrap; }
    th.v { text-align: right; }
    .pie { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-top: 18px; padding-top: 12px; border-top: 2px solid #1f2937; }
    .contacto p { margin: 0 0 2px; }
    .contacto b { display: block; margin-bottom: 4px; }
    .totales { border-collapse: collapse; }
    .totales td { padding: 3px 0 3px 16px; }
    .totales .t { font-size: 16px; font-weight: bold; text-align: right; white-space: nowrap; }
    .totales .k { text-align: right; }
    .totales .k span { display: block; font-size: 11px; color: #6b7280; }
    .iva { text-align: right; font-size: 11px; color: #6b7280; margin-top: 2px; }
    .condiciones { margin-top: 20px; text-align: center; color: #374151; }
    .condiciones p { margin: 0 0 3px; }
  </style></head><body>
    <div class="cabecera">
      <div class="marca">${logo ? `<img src="${esc(logo)}" alt="" crossorigin="anonymous">` : ""}${nombreEmpresa ? `<h1>${esc(nombreEmpresa)}</h1>` : ""}</div>
      <table class="datos">
        <tr><td class="k">Presupuesto #</td><td class="c">${esc(d.codigo)}</td></tr>
        <tr><td class="k">Cliente:</td><td>${esc(d.cliente)}</td></tr>
        <tr><td class="k">Fecha:</td><td>${esc(fechaTexto(d.fecha))}</td></tr>
      </table>
    </div>
    <table class="items">
      <thead><tr><th>Ítem</th><th>Descripción</th><th class="v">Precio unit.</th><th class="v">Cant.</th><th class="v">Total</th></tr></thead>
      ${filas || `<tbody><tr><td></td><td colspan="4">Todavía no tiene ítems.</td></tr></tbody>`}
    </table>
    <div class="pie">
      <div class="contacto">${contacto.length ? `<b>Contacto:</b>${contacto.map((l) => `<p>${esc(l)}</p>`).join("")}` : ""}</div>
      <div>
        <table class="totales">
          ${d.totales.map((t) => `<tr><td class="k">Total:${t.texto ? `<span>${esc(t.texto)}</span>` : ""}</td><td class="t">${pesos(t.total)}</td></tr>`).join("")}
        </table>
        ${d.iva > 0 ? `<div class="iva">Precios finales con IVA incluido</div>` : ""}
      </div>
    </div>
    ${d.condiciones.length ? `<div class="condiciones">${d.condiciones.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : ""}
  </body></html>`;
}

/**
 * Descarga el resumen para el cliente en PDF (solo en el navegador).
 * @param {object} p el presupuesto
 * @param {{ costoHora?: number|null, empresa?: object|null }} [opciones]
 */
export async function descargarResumen(p, { costoHora = null, empresa = null } = {}) {
  const d = datosResumen(p, costoHora);
  const { descargarPdfDeHtml } = await import("./pdfDeHtml");
  return descargarPdfDeHtml(htmlResumen(d, empresa), { archivo: `${nombreResumen(d)}.pdf`, bloques: ".cabecera, tbody.item, .pie, .condiciones" });
}

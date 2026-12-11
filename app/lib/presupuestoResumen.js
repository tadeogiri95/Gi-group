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

/** Solo colores #rgb/#rrggbb (el color de la empresa, Más → Empresa). */
export const colorMarca = (c) => (typeof c === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim()) ? c.trim() : null);

/**
 * La hoja A4 del resumen para el cliente (11/12: rediseño). Arriba una franja
 * con el color de la empresa, el logo y un recuadro con el número; cada ítem
 * con su número, nombre, detalle en letra chica y fotos; el total destacado;
 * al pie condiciones y contacto.
 * @param {ReturnType<typeof datosResumen>} d
 * @param {{ nombre?: string, nombre_corto?: string, razon_social?: string, cuit?: string, logo_url?: string, color_primario?: string }|null} [empresa]
 */
export function htmlResumen(d, empresa = null) {
  const logo = urlSegura(empresa?.logo_url);
  const color = colorMarca(empresa?.color_primario);
  const nombreEmpresa = empresa?.nombre || empresa?.razon_social || empresa?.nombre_corto || "";
  const cuit = cuitTexto(empresa?.cuit);
  const contacto = [...d.contacto, ...(cuit && !d.contacto.some((l) => /cuit/i.test(l)) ? [`CUIT: ${cuit}`] : [])];
  const items = d.items.map((it) => `<div class="item">
      <div class="fila">
        <div class="num">${esc(it.numero)}</div>
        <div class="nombre">${esc(it.nombre)}${it.cantidad !== 1 ? `<span class="cant">${esc(numeroTexto(it.cantidad))} × ${pesos(it.unitario)}</span>` : ""}</div>
        <div class="precio">${pesos(it.total)}</div>
      </div>
      ${it.descripcion ? `<div class="desc">${esc(it.descripcion)}</div>` : ""}
      ${it.fotos.length ? `<div class="fotos">${it.fotos.map((f) => `<img src="${esc(f)}" alt="" crossorigin="anonymous">`).join("")}</div>` : ""}
    </div>`).join("");
  const varios = d.totales.length > 1;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombreResumen(d))}</title><style>
    :root { --marca: #1f2937; }${color ? ` :root { --marca: ${color}; }` : ""}
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Helvetica Neue", Arial, Helvetica, sans-serif; color: #1f2937; font-size: 12px; background: white; }
    .franja { height: 6px; background: var(--marca); border-radius: 3px; margin-bottom: 18px; }
    .cabecera { display: flex; justify-content: space-between; align-items: center; gap: 24px; margin-bottom: 22px; }
    .marca { display: flex; align-items: center; gap: 14px; min-width: 0; }
    .marca img { max-height: 70px; max-width: 180px; object-fit: contain; display: block; }
    .marca h1 { margin: 0; font-size: 22px; letter-spacing: .5px; text-transform: uppercase; }
    .numero { border: 1.5px solid var(--marca); border-radius: 10px; padding: 10px 16px; min-width: 210px; }
    .numero .k { font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--marca); font-weight: bold; }
    .numero .c { font-size: 20px; font-weight: bold; margin: 2px 0 6px; white-space: nowrap; }
    .numero table { border-collapse: collapse; font-size: 12px; }
    .numero td { padding: 1px 0; }
    .numero td.k2 { color: #6b7280; padding-right: 10px; }
    .titulos { display: flex; justify-content: space-between; font-size: 10px; letter-spacing: 1px; text-transform: uppercase; color: #6b7280; padding: 0 4px 6px; border-bottom: 1.5px solid #1f2937; }
    .item { padding: 12px 4px; border-bottom: 1px solid #e5e7eb; }
    .fila { display: flex; align-items: baseline; gap: 12px; }
    .num { flex: 0 0 34px; width: 34px; height: 26px; border-radius: 13px; background: var(--marca); color: white; font-weight: bold; font-size: 12px; display: flex; align-items: center; justify-content: center; align-self: center; }
    .nombre { flex: 1; font-size: 14px; font-weight: bold; }
    .cant { display: block; font-size: 11px; font-weight: normal; color: #6b7280; margin-top: 1px; }
    .precio { font-size: 14px; font-weight: bold; white-space: nowrap; }
    .desc { margin: 5px 0 0 46px; color: #6b7280; font-size: 10.5px; line-height: 1.5; white-space: pre-wrap; }
    .fotos { margin: 8px 0 0 46px; display: flex; flex-wrap: wrap; gap: 8px; }
    .fotos img { width: calc((100% - 16px) / 3); height: 140px; object-fit: cover; border-radius: 8px; border: 1px solid #e5e7eb; display: block; }
    .vacio { padding: 14px 4px; color: #6b7280; }
    .totales { display: flex; justify-content: flex-end; margin-top: 16px; }
    .caja { background: #f3f4f6; border-left: 5px solid var(--marca); border-radius: 8px; padding: 12px 16px; min-width: 300px; }
    .caja .t { display: flex; justify-content: space-between; align-items: baseline; gap: 18px; }
    .caja .t + .t { margin-top: 8px; padding-top: 8px; border-top: 1px solid #d1d5db; }
    .caja .k { font-size: 11px; letter-spacing: 1px; text-transform: uppercase; color: #374151; font-weight: bold; }
    .caja .k span { display: block; font-size: 11px; letter-spacing: 0; text-transform: none; font-weight: normal; color: #6b7280; }
    .caja .v { font-size: ${varios ? 17 : 22}px; font-weight: bold; white-space: nowrap; }
    .iva { text-align: right; font-size: 10.5px; color: #6b7280; margin-top: 5px; }
    .pie { display: flex; gap: 24px; margin-top: 26px; }
    .pie > div { flex: 1; }
    .pie h3 { margin: 0 0 6px; font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--marca); }
    .pie p { margin: 0 0 3px; line-height: 1.45; }
    .pie ul { margin: 0; padding-left: 16px; }
    .pie li { margin-bottom: 3px; line-height: 1.45; }
  </style></head><body>
    <div class="franja"></div>
    <div class="cabecera">
      <div class="marca">${logo ? `<img src="${esc(logo)}" alt="" crossorigin="anonymous">` : ""}${nombreEmpresa && !logo ? `<div><h1>${esc(nombreEmpresa)}</h1></div>` : ""}</div>
      <div class="numero">
        <div class="k">Presupuesto</div>
        <div class="c">${esc(d.codigo)}</div>
        <table>
          <tr><td class="k2">Cliente</td><td>${esc(d.cliente) || "—"}</td></tr>
          <tr><td class="k2">Fecha</td><td>${esc(fechaTexto(d.fecha))}</td></tr>
        </table>
      </div>
    </div>
    <div class="titulos"><span>Ítem</span><span>Total</span></div>
    ${items || `<div class="item vacio">Todavía no tiene ítems.</div>`}
    <div class="totales"><div class="caja">
      ${d.totales.map((t) => `<div class="t"><div class="k">Total${t.texto ? `<span>${esc(t.texto)}</span>` : ""}</div><div class="v">${pesos(t.total)}</div></div>`).join("")}
    </div></div>
    ${d.iva > 0 ? `<div class="iva">Precios finales con IVA incluido</div>` : ""}
    <div class="pie">
      ${d.condiciones.length ? `<div><h3>Condiciones</h3><ul>${d.condiciones.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>` : ""}
      ${contacto.length || nombreEmpresa ? `<div><h3>Contacto</h3>${nombreEmpresa ? `<p><b>${esc(nombreEmpresa)}</b></p>` : ""}${contacto.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : ""}
    </div>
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
  return descargarPdfDeHtml(htmlResumen(d, empresa), { archivo: `${nombreResumen(d)}.pdf`, bloques: ".cabecera, .item, .totales, .pie" });
}

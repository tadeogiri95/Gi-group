// app/lib/presupuestoExportar.js — 🧮 Presupuestero, parte 3 (10/12): el
// cómputo de un presupuesto en PDF y en Excel, como la hoja "Computo" de los
// Excel de GI: por ítem, los materiales agrupados por familia, la mano de
// obra, los otros ítems y tercerizados con su rentabilidad y las cuentas; al
// final el resumen con el total. Es el papel de trabajo (lleva costos y
// rentabilidad): NO es lo que se le manda al cliente (eso es el resumen, parte 4).
import { ESTILO, armarXlsx } from "./xlsxSimple";
import { ESTADOS, porFamilia, totalesPresupuesto, totalRenglon, numeroTexto, pesos, fechaTexto, SIN_FAMILIA } from "./presupuestos";

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));
const num = (n) => (n === null || n === undefined || n === "" || !Number.isFinite(Number(n)) ? "" : Number(n));
const pct = (n) => `${numeroTexto(n) || 0} %`;

/** "P-2026-226 - Cecilia Aguilar - Computo" (sin caracteres que los archivos no aceptan). */
export function nombreArchivo(p, sufijo = "Computo") {
  const partes = [p?.codigo, String(p?.cliente || "").trim(), sufijo].filter(Boolean);
  return partes.join(" - ").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

/**
 * Todo lo que va en el cómputo, ya calculado (lo usan el PDF y el Excel).
 * @param {object} p el presupuesto (codigo, cliente, fecha, estado, items, ajustes)
 * @param {number|null} costoHora el valor hora de la empresa (si el presupuesto no tiene el suyo)
 */
export function datosComputo(p, costoHora = null) {
  const totales = totalesPresupuesto(p, costoHora);
  const items = (p?.items || []).map((it, i) => ({
    numero: i + 1,
    nombre: it.nombre || "Ítem sin nombre",
    descripcion: it.descripcion || "",
    grupos: porFamilia(it.materiales).map((g) => ({ ...g, familia: g.familia === SIN_FAMILIA ? "Sin familia" : g.familia })),
    otros: (it.otros || []).map((r, k) => ({ ...r, ...totales.items[i].otros.filas[k] })),
    tercerizados: (it.tercerizados || []).map((r, k) => ({ ...r, ...totales.items[i].tercerizados.filas[k] })),
    t: totales.items[i],
  }));
  return { codigo: p?.codigo || "", cliente: p?.cliente || "", fecha: p?.fecha || "", estado: (ESTADOS[p?.estado] || ESTADOS.borrador).texto, items, totales };
}

// ── Excel ──────────────────────────────────────────────────────────────────
const N = (v) => ({ v: num(v), estilo: ESTILO.numero });
const NB = (v) => ({ v: num(v), estilo: ESTILO.numeroNegrita });
const B = (v) => ({ v, estilo: ESTILO.negrita });

/**
 * El .xlsx con dos hojas: "Computo" (todo el detalle) y "Resumen" (un renglón por ítem).
 * Columnas del cómputo: Familia · Artículo · Código · Unidad · Cantidad · Precio unit. · Rent. % · Total.
 * @param {ReturnType<typeof datosComputo>} d
 * @param {{ empresa?: string }} [opciones]
 * @returns {Uint8Array}
 */
export function xlsxComputo(d, { empresa = "" } = {}) {
  const aj = d.totales.ajustes;
  const filas = [
    [{ v: `Cómputo ${d.codigo}`, estilo: ESTILO.titulo }],
    [B("Cliente"), d.cliente],
    [B("Fecha"), { v: d.fecha, estilo: ESTILO.fecha }],
    [B("Estado"), d.estado],
    ...(empresa ? [[B("Empresa"), empresa]] : []),
    [B("Valor hora"), N(aj.valor_hora), B("Rentabilidad %"), N(aj.rentabilidad), B("Descuento %"), N(aj.descuento), B("IVA %"), N(aj.iva)],
    [B("Rent. otros y tercerizados %"), N(aj.rentabilidad_otros)],
    [],
  ];
  const encabezado = ["Familia", "Artículo", "Código", "Unidad", "Cantidad", "Precio unit.", "Rent. %", "Total"].map(B);
  for (const it of d.items) {
    const t = it.t;
    filas.push([{ v: `${it.numero}. ${it.nombre}${t.cantidad !== 1 ? ` × ${numeroTexto(t.cantidad)}` : ""}`, estilo: ESTILO.titulo }]);
    if (it.descripcion) filas.push(["", it.descripcion]);
    filas.push(encabezado);
    for (const g of it.grupos) {
      for (const r of g.renglones) filas.push([g.familia, r.nombre, r.sku || "", r.unidad || "", N(r.cantidad), N(r.precio), "", N(totalRenglon(r))]);
      filas.push([B(`Total ${g.familia}`), "", "", "", "", "", "", NB(g.total)]);
    }
    filas.push([B("Materiales"), "", "", "", "", "", "", NB(t.materiales)]);
    filas.push(["MANO DE OBRA", "Producción", "", "horas", N(t.horas_produccion), N(aj.valor_hora), "", N(t.mo_produccion)]);
    filas.push(["MANO DE OBRA", "Instalación", "", "horas", N(t.horas_instalacion), N(aj.valor_hora), "", N(t.mo_instalacion)]);
    filas.push([B(`Rentabilidad ${pct(t.rentabilidad)}`), "", "", "", "", "", N(t.rentabilidad), NB(t.ganancia)]);
    for (const [titulo, lista] of [["OTROS ÍTEMS", it.otros], ["TERCERIZADOS", it.tercerizados]]) {
      for (const r of lista) filas.push([titulo, r.nombre, r.sku || "", r.unidad || "", N(r.cantidad), N(r.precio), N(r.rentabilidad), N(r.venta)]);
    }
    filas.push([B("Subtotal"), "", "", "", "", "", "", NB(t.subtotal)]);
    if (t.descuento > 0) filas.push([B(`Descuento ${pct(t.descuento_pct)}`), "", "", "", "", "", "", N(-t.descuento)]);
    if (t.cantidad !== 1) filas.push([B(`× ${numeroTexto(t.cantidad)} unidades`), "", "", "", "", "", "", N(t.neto)]);
    filas.push([B(`IVA ${pct(aj.iva)}`), "", "", "", "", "", "", N(t.iva)]);
    filas.push([B(`Total ${it.nombre}`), "", "", "", "", "", "", NB(t.total)]);
    filas.push([]);
  }
  const resumen = [
    [{ v: `Resumen ${d.codigo}`, estilo: ESTILO.titulo }],
    [B("Cliente"), d.cliente],
    [],
    ["Ítem", "Cantidad", "Costo directo", "Sin IVA", "IVA", "Total"].map(B),
    ...d.items.map((it) => [`${it.numero}. ${it.nombre}`, N(it.t.cantidad), N(it.t.costo), N(it.t.neto), N(it.t.iva), N(it.t.total)]),
    [B("Total"), "", NB(d.totales.costo), NB(d.totales.neto), NB(d.totales.iva), NB(d.totales.total)],
    [],
    [B("Ganancia (sin IVA − costo directo)"), "", "", NB(d.totales.ganancia)],
  ];
  return armarXlsx([
    { nombre: "Computo", filas, anchos: [24, 44, 14, 9, 11, 15, 9, 16] },
    { nombre: "Resumen", filas: resumen, anchos: [40, 10, 16, 16, 16, 16] },
  ]);
}

// ── PDF (hoja HTML que pdfDeHtml dibuja) ─────────────────────────────────
const fila = (celdas, clase = "") => `<tr${clase ? ` class="${clase}"` : ""}>${celdas.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const cuenta = (texto, valor, clase = "") => `<tr class="cuenta ${clase}"><td colspan="5">${esc(texto)}</td><td class="v">${valor}</td></tr>`;

/**
 * La hoja A4 del cómputo.
 * @param {ReturnType<typeof datosComputo>} d
 * @param {{ empresa?: string }} [opciones]
 */
export function htmlComputo(d, { empresa = "" } = {}) {
  const aj = d.totales.ajustes;
  const items = d.items.map((it) => {
    const t = it.t;
    const materiales = it.grupos.map((g) => `
      <tr class="familia"><td colspan="5">${esc(g.familia)}</td><td class="v">${pesos(g.total)}</td></tr>
      ${g.renglones.map((r) => fila([esc(r.nombre), esc(r.sku || "a mano"), `<span class="v">${esc(numeroTexto(r.cantidad))} ${esc(r.unidad || "")}</span>`, `<span class="v">${pesos(r.precio)}</span>`, "", `<span class="v">${pesos(totalRenglon(r))}</span>`])).join("")}`).join("");
    const conRent = (titulo, lista) => (lista.length ? `
      <tr class="familia"><td colspan="5">${titulo}</td><td class="v">${pesos(lista.reduce((s, r) => s + r.venta, 0))}</td></tr>
      ${lista.map((r) => fila([esc(r.nombre), esc(r.sku || ""), `<span class="v">${esc(numeroTexto(r.cantidad))}</span>`, `<span class="v">${pesos(r.precio)}</span>`, `<span class="v">${pct(r.rentabilidad)}</span>`, `<span class="v">${pesos(r.venta)}</span>`])).join("")}` : "");
    return `<section>
      <h2>${it.numero}. ${esc(it.nombre)}${t.cantidad !== 1 ? ` × ${esc(numeroTexto(t.cantidad))}` : ""}<span>${pesos(t.total)}</span></h2>
      ${it.descripcion ? `<p class="desc">${esc(it.descripcion)}</p>` : ""}
      <table>
        <thead><tr><th>Artículo</th><th>Código</th><th class="v">Cant.</th><th class="v">Precio unit.</th><th class="v">Rent.</th><th class="v">Total</th></tr></thead>
        <tbody>
          ${materiales || `<tr><td colspan="6" class="chico">Sin materiales.</td></tr>`}
          ${cuenta("Materiales", pesos(t.materiales), "fuerte")}
          <tr class="familia"><td colspan="5">Mano de obra</td><td class="v">${pesos(t.mano_obra)}</td></tr>
          ${fila(["Producción", "", `<span class="v">${esc(numeroTexto(t.horas_produccion) || 0)} h</span>`, `<span class="v">${pesos(aj.valor_hora)}</span>`, "", `<span class="v">${pesos(t.mo_produccion)}</span>`])}
          ${fila(["Instalación", "", `<span class="v">${esc(numeroTexto(t.horas_instalacion) || 0)} h</span>`, `<span class="v">${pesos(aj.valor_hora)}</span>`, "", `<span class="v">${pesos(t.mo_instalacion)}</span>`])}
          ${cuenta(`Rentabilidad ${pct(t.rentabilidad)} sobre materiales y mano de obra`, pesos(t.ganancia))}
          ${conRent("Otros ítems", it.otros)}
          ${conRent("Servicios tercerizados", it.tercerizados)}
          ${cuenta("Subtotal", pesos(t.subtotal), "fuerte")}
          ${t.descuento > 0 ? cuenta(`Descuento ${pct(t.descuento_pct)}`, `− ${pesos(t.descuento)}`) : ""}
          ${t.cantidad !== 1 ? cuenta(`× ${numeroTexto(t.cantidad)} unidades`, pesos(t.neto)) : ""}
          ${cuenta(`IVA ${pct(aj.iva)}`, pesos(t.iva))}
          ${cuenta(`Total ${it.nombre}`, pesos(t.total), "fuerte")}
        </tbody>
      </table>
    </section>`;
  }).join("");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombreArchivo(d))}</title><style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1f2937; font-size: 11px; background: white; }
    .cabecera { border-bottom: 2px solid #1f2937; padding-bottom: 8px; margin-bottom: 10px; }
    .cabecera h1 { margin: 0; font-size: 20px; }
    .cabecera p { margin: 2px 0 0; color: #4b5563; }
    .valores { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; }
    .valores b { color: #1f2937; }
    section { margin-bottom: 14px; }
    h2 { display: flex; justify-content: space-between; margin: 0 0 4px; padding: 5px 8px; font-size: 14px; background: #1f2937; color: white; border-radius: 4px; }
    .desc { margin: 0 0 4px; white-space: pre-wrap; color: #4b5563; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-size: 10px; color: #6b7280; text-transform: uppercase; border-bottom: 1px solid #d1d5db; padding: 3px 4px; }
    td { padding: 2px 4px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    .v { text-align: right; white-space: nowrap; display: block; }
    th.v, td.v { display: table-cell; }
    .familia td { background: #eef2f7; font-weight: bold; text-transform: uppercase; font-size: 10px; }
    .cuenta td { font-weight: 600; }
    .fuerte td { border-top: 1px solid #9ca3af; font-weight: bold; }
    .chico { color: #6b7280; }
    .total { margin-top: 6px; border: 2px solid #1f2937; border-radius: 6px; padding: 8px 10px; }
    .total table td { border: none; font-size: 12px; }
    .total .fuerte td { font-size: 15px; border-top: 1px solid #1f2937; }
  </style></head><body>
    <div class="cabecera">
      <h1>Cómputo ${esc(d.codigo)}</h1>
      <p>${esc(d.cliente || "Sin cliente")} · ${esc(fechaTexto(d.fecha))} · ${esc(d.estado)}${empresa ? ` · ${esc(empresa)}` : ""}</p>
      <div class="valores">
        <span>Valor hora <b>${pesos(aj.valor_hora)}</b></span>
        <span>Rentabilidad <b>${pct(aj.rentabilidad)}</b></span>
        <span>Otros y tercerizados <b>${pct(aj.rentabilidad_otros)}</b></span>
        <span>Descuento <b>${pct(aj.descuento)}</b></span>
        <span>IVA <b>${pct(aj.iva)}</b></span>
      </div>
    </div>
    ${items || `<p class="chico">Todavía no tiene ítems.</p>`}
    <section class="total">
      <table>
        ${d.items.map((it) => `<tr><td>${it.numero}. ${esc(it.nombre)}</td><td class="v">${pesos(it.t.total)}</td></tr>`).join("")}
        <tr class="fuerte"><td>Subtotal sin IVA</td><td class="v">${pesos(d.totales.neto)}</td></tr>
        <tr><td>IVA ${pct(aj.iva)}</td><td class="v">${pesos(d.totales.iva)}</td></tr>
        <tr class="fuerte"><td>Total del presupuesto</td><td class="v">${pesos(d.totales.total)}</td></tr>
        <tr><td class="chico">Costo directo ${pesos(d.totales.costo)} · Ganancia ${pesos(d.totales.ganancia)}</td><td></td></tr>
      </table>
    </section>
  </body></html>`;
}

/**
 * Descarga el cómputo (solo en el navegador).
 * @param {object} p el presupuesto
 * @param {"pdf"|"xlsx"} formato
 * @param {{ costoHora?: number|null, empresa?: string }} [opciones]
 */
export async function descargarComputo(p, formato, { costoHora = null, empresa = "" } = {}) {
  const d = datosComputo(p, costoHora);
  const nombre = nombreArchivo(d);
  if (formato === "pdf") {
    const { descargarPdfDeHtml } = await import("./pdfDeHtml");
    return descargarPdfDeHtml(htmlComputo(d, { empresa }), { archivo: `${nombre}.pdf`, bloques: ".cabecera, h2, tr, .total" });
  }
  const blob = new Blob([xlsxComputo(d, { empresa })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nombre}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return undefined;
}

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
const urlSegura = (u) => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);
const colorSeguro = (c) => (typeof c === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim()) ? c.trim() : null);

/**
 * La hoja A4 del cómputo (11/12: rediseño con el logo y el color de la empresa).
 * @param {ReturnType<typeof datosComputo>} d
 * @param {{ empresa?: string, marca?: { logo_url?: string, color_primario?: string }|null }} [opciones]
 */
export function htmlComputo(d, { empresa = "", marca = null } = {}) {
  const aj = d.totales.ajustes;
  const color = colorSeguro(marca?.color_primario);
  const logo = urlSegura(marca?.logo_url);
  const items = d.items.map((it) => {
    const t = it.t;
    const materiales = it.grupos.map((g) => `
      <tr class="familia"><td colspan="5">${esc(g.familia)}</td><td class="v">${pesos(g.total)}</td></tr>
      ${g.renglones.map((r) => fila([esc(r.nombre), `<span class="sku">${esc(r.sku || "a mano")}</span>`, `<span class="v">${esc(numeroTexto(r.cantidad))} ${esc(r.unidad || "")}</span>`, `<span class="v">${pesos(r.precio)}</span>`, "", `<span class="v">${pesos(totalRenglon(r))}</span>`], "r")).join("")}`).join("");
    const conRent = (titulo, lista) => (lista.length ? `
      <tr class="familia"><td colspan="5">${titulo}</td><td class="v">${pesos(lista.reduce((s, r) => s + r.venta, 0))}</td></tr>
      ${lista.map((r) => fila([esc(r.nombre), `<span class="sku">${esc(r.sku || "")}</span>`, `<span class="v">${esc(numeroTexto(r.cantidad))}</span>`, `<span class="v">${pesos(r.precio)}</span>`, `<span class="v">${pct(r.rentabilidad)}</span>`, `<span class="v">${pesos(r.venta)}</span>`], "r")).join("")}` : "");
    return `<section>
      <h2><span class="n">${it.numero}</span><span class="t">${esc(it.nombre)}${t.cantidad !== 1 ? ` × ${esc(numeroTexto(t.cantidad))}` : ""}</span><span class="m">${pesos(t.total)}</span></h2>
      ${it.descripcion ? `<p class="desc">${esc(it.descripcion)}</p>` : ""}
      <div class="mini">
        <div><span>Materiales</span><b>${pesos(t.materiales)}</b></div>
        <div><span>Mano de obra</span><b>${pesos(t.mano_obra)}</b></div>
        <div><span>Rentabilidad ${pct(t.rentabilidad)}</span><b>${pesos(t.ganancia)}</b></div>
        <div><span>Sin IVA</span><b>${pesos(t.neto)}</b></div>
      </div>
      <table>
        <thead><tr><th>Artículo</th><th>Código</th><th class="v">Cant.</th><th class="v">Precio unit.</th><th class="v">Rent.</th><th class="v">Total</th></tr></thead>
        <tbody>
          ${materiales || `<tr><td colspan="6" class="chico">Sin materiales.</td></tr>`}
          ${cuenta("Materiales", pesos(t.materiales), "fuerte")}
          <tr class="familia"><td colspan="5">Mano de obra</td><td class="v">${pesos(t.mano_obra)}</td></tr>
          ${fila(["Producción", "", `<span class="v">${esc(numeroTexto(t.horas_produccion) || 0)} h</span>`, `<span class="v">${pesos(aj.valor_hora)}</span>`, "", `<span class="v">${pesos(t.mo_produccion)}</span>`], "r")}
          ${fila(["Instalación", "", `<span class="v">${esc(numeroTexto(t.horas_instalacion) || 0)} h</span>`, `<span class="v">${pesos(aj.valor_hora)}</span>`, "", `<span class="v">${pesos(t.mo_instalacion)}</span>`], "r")}
          ${cuenta(`Rentabilidad ${pct(t.rentabilidad)} sobre materiales y mano de obra`, pesos(t.ganancia))}
          ${conRent("Otros ítems", it.otros)}
          ${conRent("Servicios tercerizados", it.tercerizados)}
          ${cuenta("Subtotal", pesos(t.subtotal), "fuerte")}
          ${t.descuento > 0 ? cuenta(`Descuento ${pct(t.descuento_pct)}`, `− ${pesos(t.descuento)}`) : ""}
          ${t.cantidad !== 1 ? cuenta(`× ${numeroTexto(t.cantidad)} unidades`, pesos(t.neto)) : ""}
          ${cuenta(`IVA ${pct(aj.iva)}`, pesos(t.iva))}
          ${cuenta(`Total ${it.nombre}`, pesos(t.total), "final")}
        </tbody>
      </table>
    </section>`;
  }).join("");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombreArchivo(d))}</title><style>
    :root { --marca: #1f2937; }${color ? ` :root { --marca: ${color}; }` : ""}
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Helvetica Neue", Arial, Helvetica, sans-serif; color: #1f2937; font-size: 10.5px; background: white; }
    .franja { height: 5px; background: var(--marca); border-radius: 3px; margin-bottom: 12px; }
    .cabecera { margin-bottom: 14px; }
    .arriba { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
    .arriba img { max-height: 46px; max-width: 140px; object-fit: contain; display: block; }
    .arriba .k { font-size: 9px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--marca); font-weight: bold; }
    .arriba h1 { margin: 1px 0 0; font-size: 20px; }
    .arriba p { margin: 2px 0 0; color: #4b5563; font-size: 11px; }
    .interno { font-size: 9px; letter-spacing: 1px; text-transform: uppercase; color: #9a3412; background: #ffedd5; border-radius: 10px; padding: 3px 8px; white-space: nowrap; }
    .valores { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .valores span { background: #f3f4f6; border-radius: 12px; padding: 3px 10px; color: #4b5563; }
    .valores b { color: #1f2937; }
    section { margin-bottom: 16px; }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; padding: 6px 10px; font-size: 13px; background: var(--marca); color: white; border-radius: 6px; }
    h2 .n { background: rgba(255,255,255,.22); border-radius: 10px; min-width: 20px; padding: 1px 6px; text-align: center; font-size: 11px; }
    h2 .t { flex: 1; }
    .desc { margin: 0 0 6px; white-space: pre-wrap; color: #6b7280; font-size: 10px; line-height: 1.45; }
    .mini { display: flex; gap: 6px; margin-bottom: 6px; }
    .mini div { flex: 1; border: 1px solid #e5e7eb; border-radius: 6px; padding: 4px 8px; }
    .mini span { display: block; font-size: 9px; color: #6b7280; text-transform: uppercase; letter-spacing: .5px; }
    .mini b { font-size: 11.5px; }
    table { width: 100%; border-collapse: collapse; }
    section > table { table-layout: fixed; }
    section > table th:nth-child(2) { width: 64px; }
    section > table th:nth-child(3) { width: 64px; }
    section > table th:nth-child(4) { width: 92px; }
    section > table th:nth-child(5) { width: 48px; }
    section > table th:nth-child(6) { width: 100px; }
    th { text-align: left; font-size: 9px; letter-spacing: .5px; color: #6b7280; text-transform: uppercase; border-bottom: 1.5px solid #1f2937; padding: 4px; }
    td { padding: 3px 4px; vertical-align: top; }
    tr.r:nth-of-type(even) td { background: #fafafa; }
    .sku { color: #6b7280; font-size: 9.5px; }
    .v { text-align: right; white-space: nowrap; display: block; }
    th.v, td.v { display: table-cell; }
    .familia td { background: #eef2f7; color: #374151; font-weight: bold; text-transform: uppercase; font-size: 9.5px; letter-spacing: .5px; padding-top: 4px; padding-bottom: 4px; }
    .cuenta td { font-weight: 600; }
    .fuerte td { border-top: 1px solid #9ca3af; font-weight: bold; }
    .final td { border-top: 1.5px solid #1f2937; font-weight: bold; font-size: 12px; padding-top: 5px; }
    .chico { color: #6b7280; }
    .total { margin-top: 8px; border: 1.5px solid var(--marca); border-radius: 8px; padding: 10px 12px; }
    .total h3 { margin: 0 0 6px; font-size: 9px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--marca); }
    .total table td { font-size: 11px; padding: 3px 4px; border-bottom: 1px solid #f1f5f9; }
    .total .fuerte td { font-size: 12px; border-top: 1px solid #9ca3af; border-bottom: none; }
    .total .final td { font-size: 15px; border-bottom: none; }
    .ganancia { display: flex; gap: 8px; margin-top: 8px; }
    .ganancia div { flex: 1; background: #f3f4f6; border-radius: 6px; padding: 6px 10px; }
    .ganancia span { display: block; font-size: 9px; color: #6b7280; text-transform: uppercase; letter-spacing: .5px; }
    .ganancia b { font-size: 13px; }
  </style></head><body>
    <div class="cabecera">
      <div class="franja"></div>
      <div class="arriba">
        <div>
          <div class="k">Cómputo${empresa ? ` · ${esc(empresa)}` : ""}</div>
          <h1>Cómputo ${esc(d.codigo)}</h1>
          <p>${esc(d.cliente || "Sin cliente")} · ${esc(fechaTexto(d.fecha))} · ${esc(d.estado)}</p>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">${logo ? `<img src="${esc(logo)}" alt="" crossorigin="anonymous">` : ""}<span class="interno">Uso interno · no enviar al cliente</span></div>
      </div>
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
      <h3>Resumen del presupuesto</h3>
      <table>
        ${d.items.map((it) => `<tr><td>${it.numero}. ${esc(it.nombre)}</td><td class="v">${pesos(it.t.total)}</td></tr>`).join("")}
        <tr class="fuerte"><td>Subtotal sin IVA</td><td class="v">${pesos(d.totales.neto)}</td></tr>
        <tr><td>IVA ${pct(aj.iva)}</td><td class="v">${pesos(d.totales.iva)}</td></tr>
        <tr class="final"><td>Total del presupuesto</td><td class="v">${pesos(d.totales.total)}</td></tr>
      </table>
      <div class="ganancia">
        <div><span>Costo directo</span><b>${pesos(d.totales.costo)}</b></div>
        <div><span>Ganancia</span><b>${pesos(d.totales.ganancia)}</b></div>
        <div><span>Margen sobre venta sin IVA</span><b>${d.totales.neto > 0 ? pct(Math.round((d.totales.ganancia / d.totales.neto) * 1000) / 10) : "—"}</b></div>
      </div>
    </section>
  </body></html>`;
}

/**
 * Descarga el cómputo (solo en el navegador).
 * @param {object} p el presupuesto
 * @param {"pdf"|"xlsx"} formato
 * @param {{ costoHora?: number|null, empresa?: string, marca?: object|null }} [opciones]
 */
export async function descargarComputo(p, formato, { costoHora = null, empresa = "", marca = null } = {}) {
  const d = datosComputo(p, costoHora);
  const nombre = nombreArchivo(d);
  if (formato === "pdf") {
    const { descargarPdfDeHtml } = await import("./pdfDeHtml");
    return descargarPdfDeHtml(htmlComputo(d, { empresa, marca }), { archivo: `${nombre}.pdf`, bloques: ".cabecera, h2, .mini, tr, .total" });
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

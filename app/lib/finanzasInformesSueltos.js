// app/lib/finanzasInformesSueltos.js — Finanzas: cada informe por separado en
// PDF o Excel (pedido de Tadeo del 19/11). Sin migración.
//
// Arma { titulo, html, hojas } de lo mismo que se ve en cada pantalla, sin
// volver a pedir nada al servidor:
//   📊 Resultados (filas de estadoResultados), 💵 Flujo de caja (flujoReal),
//   ⚖️ Situación patrimonial, 🏦 Flujo de cheques (calendarioCheques y la
//   lista de cheques vivos). Cuentas a cobrar y a pagar están en
//   finanzasCuentasPagarCobrar.js (informeCuentas).
import { efectoDe, importeVisible, nombreMes } from "./finanzasResultados";
import { $, B, F, N, NB, T, dma, esc, hojaInforme } from "./finanzasInformes";
import { ESTILO } from "./xlsxSimple";
import { NOMBRES_CUADRE, efectoFlujo, filasVisiblesFlujo, importeFlujo } from "./finanzasFlujo";

const miles = (n) => Math.round(Number(n) || 0).toLocaleString("es-AR");
const pctTxt = (n) => (n == null ? "" : `${String(n).replace(".", ",")} %`);
const rojo = (n) => (Number(n) < 0 ? " rojo" : "");
const CLASE = { seccion: "sec", resultado: "tot", grupo: "", linea: "sub", pct: "sub", cuenta: "sub" };

const deMes = (meses) => (meses.length ? `${nombreMes(meses[0])} a ${nombreMes(meses[meses.length - 1])}` : "");

/** Las filas del cuadro resumido: secciones, resultados y sus % (26/11). */
const RESUMIDO = new Set(["seccion", "resultado", "pct"]);

/** El cuadro del Estado de Resultados con los colores de la pantalla (26/11): verde suma, rojo resta. */
function tablaResultados({ meses, filas, conPct = false }) {
  const celda = (f, v) => {
    if (v == null) return "";
    if (f.tipo === "pct") return esc(pctTxt(v));
    const ver = importeVisible(f, v);
    return Math.abs(ver) >= 0.5 ? miles(ver) : "–";
  };
  const clase = (f, v) => ({ suma: " verde", resta: " rojo" })[efectoDe(f, v)] || "";
  // 13/12: con conPct, al lado de cada mes y del total, el % sobre las entregas
  const colPct = (v) => (conPct ? `<td class="n dim">${esc(pctTxt(v))}</td>` : "");
  const thPct = conPct ? '<th class="n dim">%</th>' : "";
  return `<table><thead><tr><th>Concepto</th>${meses.map((m) => `<th class="n">${esc(nombreMes(m))}</th>${thPct}`).join("")}<th class="n">Total</th>${thPct}</tr></thead><tbody>
${filas.map((f) => `<tr class="${CLASE[f.tipo] ?? "sub"}"><td>${esc(f.nombre)}</td>${f.valores.map((v, i) => `<td class="n${clase(f, v)}">${celda(f, v)}</td>${colPct(f.pct_entregas?.[i])}`).join("")}<td class="n${clase(f, f.total)}"><b>${celda(f, f.total)}</b></td>${colPct(f.pct_entregas_total)}</tr>`).join("\n")}
</tbody></table>`;
}

function hojaResultados(nombre, titulo, subtitulo, { meses, filas, conPct = false }) {
  const fuerte = (f) => f.tipo === "seccion" || f.tipo === "resultado";
  const val = (f, v) => {
    if (v == null) return "";
    if (f.tipo === "pct") return `${String(v).replace(".", ",")} %`;
    const efecto = efectoDe(f, v);
    const estilo = efecto === "suma" ? (fuerte(f) ? ESTILO.numeroVerdeNegrita : ESTILO.numeroVerde)
      : efecto === "resta" ? (fuerte(f) ? ESTILO.numeroRojoNegrita : ESTILO.numeroRojo)
        : fuerte(f) ? ESTILO.numeroNegrita : ESTILO.numero;
    return { v: Math.round((Number(importeVisible(f, v)) || 0) * 100) / 100, estilo };
  };
  return {
    nombre,
    anchos: [44, ...meses.flatMap(() => (conPct ? [14, 8] : [14])), 16, ...(conPct ? [8] : [])],
    filas: [
      [T(titulo)], [subtitulo], [`Verde: suma al resultado · Rojo: resta${conPct ? " · %: sobre el total de entregas" : ""}`], [],
      [B("Concepto"), ...meses.flatMap((m) => (conPct ? [B(nombreMes(m)), B("%")] : [B(nombreMes(m))])), B("Total"), ...(conPct ? [B("%")] : [])],
      ...filas.map((f) => [
        fuerte(f) ? B(f.nombre) : `${f.tipo === "linea" || f.tipo === "pct" ? "    " : "  "}${f.nombre}`,
        ...f.valores.flatMap((v, i) => (conPct ? [val(f, v), pctTxt(f.pct_entregas?.[i])] : [val(f, v)])),
        val(f, f.total), ...(conPct ? [pctTxt(f.pct_entregas_total)] : []),
      ]),
    ],
  };
}

/**
 * 📊 Estado de Resultados, con lo que se ve en la pantalla (respuesta de
 * /api/finanzas/resultados), del lapso elegido con Desde/Hasta. 26/11
 * (pedido de Tadeo): el PDF trae primero el cuadro resumido y después el
 * completo, cada uno entero en su propia hoja (si no entra en una A4, la
 * hoja se alarga en vez de cortarlo); el Excel, una hoja de cada uno.
 */
export function informeResultados(d, { empresa = "", conPct = false } = {}) {
  const titulo = `Estado de Resultados${d.division ? ` · ${d.division}` : ""}`;
  const subtitulo = `${deMes(d.meses || [])} · devengado, en pesos y sin IVA`;
  const filas = (d.filas || []).map((f) => ({ tipo: f.tipo, id: f.id, seccion: f.seccion, nombre: `${f.nombre}${f.entrega_estimada ? " (estimado)" : ""}`, valores: f.valores || [], total: f.total, pct_entregas: f.pct_entregas, pct_entregas_total: f.pct_entregas_total }));
  const completo = { meses: d.meses || [], filas, conPct };
  const resumido = { meses: d.meses || [], filas: filas.filter((f) => RESUMIDO.has(f.tipo)), conPct };
  const nota = `<p class="dim">Verde: suma al resultado · Rojo: resta. Los resultados van con su signo (negativo = pérdida).${conPct ? " La columna % al lado de cada mes es cuánto representa la fila sobre el total de entregas de ese mes (en el Total, sobre las entregas de todo el lapso)." : ""}</p>`;
  return {
    titulo: `${titulo} - ${deMes(d.meses || [])}`,
    apaisado: true,
    paginaPorBloque: ".pagina",
    html: () => hojaInforme({
      titulo, subtitulo, empresa,
      // El concepto no se aprieta: si hay muchos meses, el PDF achica todo para que entre de costado
      cuerpo: `<style>.pagina th:first-child,.pagina td:first-child{min-width:240px}.pagina td.rojo{color:#c62828}.pagina td.verde{color:#15803d}</style><section class="pagina"><h2>Vista resumida</h2>${tablaResultados(resumido)}${nota}</section>`
        + `<section class="pagina"><h2>Vista completa</h2>${tablaResultados(completo)}${d.materiales_estimados ? '<p class="dim">* Materiales estimados: no hay costo real cargado.</p>' : ""}</section>`,
    }),
    hojas: () => [hojaResultados("Resumido", titulo, subtitulo, resumido), hojaResultados("Completo", titulo, subtitulo, completo)],
  };
}

/**
 * 💵 Flujo de caja de una moneda (respuesta de /api/finanzas/flujo), del
 * lapso elegido con Desde/Hasta. 30/11: con los colores de la pantalla,
 * como el Estado de Resultados (verde entra, rojo sale, sin signo; lo de
 * tesorería, neutro, en negro y con signo). 1/12: sale tal cual se ve en la
 * pantalla (secciones cerradas y "Abrir cada línea en sus cuentas"), y el
 * cuadro va entero en una sola hoja, sin cortes (si no entra, la hoja se
 * alarga, como en el Estado de Resultados).
 */
export function informeFlujo(d, moneda = "ARS", { empresa = "", cerradas, conDetalle, cerradasInd } = {}) {
  const m = d.monedas?.[moneda];
  const meses = d.meses || [];
  if (!m) return null;
  const neto = m.neto || [];
  const filas = [
    { tipo: "saldo", nombre: "Caja y bancos al empezar el mes", valores: meses.map((_, i) => (i ? m.cierre[i - 1] : m.apertura)), total: null },
    ...filasVisiblesFlujo(m.filas || [], { cerradas, conDetalle }).map((f) => ({ tipo: f.tipo, id: f.id, seccion: f.seccion, nombre: f.nombre, valores: f.valores || [], total: f.total })),
    { tipo: "resultado", nombre: "Flujo neto del mes", valores: neto, total: Math.round(neto.reduce((s, v) => s + v, 0) * 100) / 100 },
    { tipo: "saldo", nombre: "Caja y bancos al cerrar el mes", valores: m.cierre || [], total: null },
  ];
  const titulo = `Flujo de caja${moneda === "USD" ? " en dólares" : moneda === "TOTAL" ? " (todo en pesos)" : ""}`;
  const subtitulo = `${deMes(meses)} · lo que entró y salió de caja y bancos${moneda === "TOTAL" ? " (dólares a lo que costaron en pesos)" : ""}`;
  const t = { meses, filas };
  const nota = '<p class="dim">Verde: entró plata · Rojo: salió. En negro, lo neutro (movimientos entre cuentas propias), con su signo. La plata es solo caja y bancos: plazos fijos, FCI y títulos van en Inversiones.</p>';
  const cuadre = moneda === "TOTAL" ? null : d.cuadre?.monedas?.[moneda];
  // 3/12: del resultado a la caja, en su propia hoja (sin cortes)
  const ind = d.indirecto?.filas?.length ? { meses: d.indirecto.meses, filas: filasIndirecto(d.indirecto, { cerradas: cerradasInd, conDetalle }), conSigno: true } : null;
  // Parte 3: del resultado de gestión al del libro, arriba del cuadro
  const pte = ind && d.puente?.filas?.length ? { meses: d.puente.meses, filas: d.puente.filas, conSigno: true } : null;
  const htmlInd = ind ? `<section class="pagina flujo"><h2>Del resultado a la caja (todo en pesos)</h2>${pte ? `<h3>Del resultado de gestión al del libro</h3>${tablaFlujo(pte)}<p class="dim">${esc(NOTA_PUENTE)}</p>` : ""}${tablaFlujo(ind)}<p class="dim">${esc(NOTA_INDIRECTO)}</p><p class="${d.indirecto.control.cuadra ? "verde" : "rojo"}"><b>${esc(textoIndirecto(d.indirecto.control))}</b></p></section>` : "";
  return {
    titulo: `${titulo} - ${deMes(meses)}`,
    apaisado: true,
    paginaPorBloque: ".pagina",
    html: () => hojaInforme({ titulo, subtitulo, empresa, cuerpo: `<style>.flujo th:first-child,.flujo td:first-child{min-width:240px}.flujo td.rojo{color:#c62828}.flujo td.verde{color:#15803d}</style><section class="pagina flujo">${tablaFlujo(t)}${nota}${cuadre?.hay ? htmlCuadre(cuadre, d.cuadre.hoy) : ""}${htmlSinFondos(d.sin_fondos)}</section>${htmlInd}` }),
    hojas: () => [
      hojaFlujo("Flujo de caja", titulo, subtitulo, t),
      ...(cuadre?.hay ? [hojaCuadre(cuadre, d.cuadre.hoy)] : []),
      ...(d.sin_fondos?.filas?.length ? [hojaSinFondos(d.sin_fondos)] : []),
      ...(pte ? [hojaFlujo("Gestión vs libro", "Del resultado de gestión al del libro", deMes(meses), { ...pte, leyenda: NOTA_PUENTE })] : []),
      ...(ind ? [{ ...hojaFlujo("Del resultado a la caja", "Del resultado a la caja (todo en pesos)", `${deMes(meses)} · ${textoIndirecto(d.indirecto.control)}`, { ...ind, leyenda: NOTA_INDIRECTO }) }] : []),
    ],
  };
}

/** 04/12: operaciones sin movimiento de fondos (cliente que paga al proveedor, compensaciones). */
export const NOTA_SIN_FONDOS = "No pasaron por caja ni bancos, así que no están en el flujo: bajan a la vez lo que nos deben los clientes y lo que les debemos a los proveedores.";
function htmlSinFondos(sf) {
  if (!sf?.filas?.length) return "";
  const filas = sf.filas.map((f) => `<tr><td>${esc(dma(f.fecha))}</td><td>${esc(f.tipo)}</td><td>${esc(f.descripcion)}</td><td class="n">${esc(miles(f.importe))}</td></tr>`).join("");
  return `<h3>Operaciones sin movimiento de fondos</h3><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th class="n">Importe</th></tr></thead><tbody>${filas}<tr class="tot"><td colspan="3">Total</td><td class="n">${esc(miles(sf.total))}</td></tr></tbody></table><p class="dim">${esc(NOTA_SIN_FONDOS)}</p>`;
}
function hojaSinFondos(sf) {
  return {
    nombre: "Sin movimiento de fondos",
    anchos: [12, 28, 60, 18],
    filas: [
      [T("Operaciones sin movimiento de fondos")], [NOTA_SIN_FONDOS], [],
      [B("Fecha"), B("Tipo"), B("Detalle"), B("Importe")],
      ...sf.filas.map((f) => [dma(f.fecha), f.tipo, f.descripcion, N(f.importe)]),
      [B("Total"), "", "", NB(sf.total)],
    ],
  };
}

/** Los renglones del cuadre: caja y bancos, y aparte las inversiones que tienen algo. */
const filasCuadre = (c) => c.filas;
const inversionesCuadre = (c) => (c.inversiones || []).filter((f) => Math.abs(f.flujo) >= 0.5 || Math.abs(f.reporte) >= 0.5);
const sinCero = (n) => (Math.abs(Number(n) || 0) >= 0.5 ? miles(n) : "–");
const textoCuadra = (c) => (c.cuadra ? "✓ Cuadra: la caja y bancos de hoy del flujo es igual a la posición de fondos del Reporte de Tesorería." : "⚠ No cuadra todavía: arriba está qué explica la diferencia y qué hacer.");
const NOTA_CUADRE = "El saldo del flujo es la plata en caja y bancos. Las inversiones (FCI y plazos fijos) no son caja: van aparte, el libro contra el reporte. Los títulos no entran. Mismo criterio en los dos: operaciones confirmadas hasta hoy.";

/** ¿Cuadra con el Reporte de Tesorería? (1/12), en la misma hoja del PDF que el flujo. */
function htmlCuadre(c, hoy) {
  return `<h2>¿Cuadra con el Reporte de Tesorería? (a hoy ${esc(dma(hoy))})</h2>
<table style="max-width:720px"><thead><tr><th>Concepto</th><th class="n">Flujo / libro</th><th class="n">Reporte de Tesorería</th><th class="n">Diferencia</th></tr></thead><tbody>
${filasCuadre(c).map((f) => `<tr class="tot"><td>${esc(NOMBRES_CUADRE[f.id])}</td><td class="n">${miles(f.flujo)}</td><td class="n">${miles(f.reporte)}</td><td class="n">${sinCero(f.diferencia)}</td></tr>`).join("\n")}
${inversionesCuadre(c).length ? `<tr class="sec"><td colspan="4">Inversiones (aparte: no son caja)</td></tr>${inversionesCuadre(c).map((f) => `<tr><td>${esc(NOMBRES_CUADRE[f.id])}</td><td class="n">${sinCero(f.flujo)}</td><td class="n">${sinCero(f.reporte)}</td><td class="n">${sinCero(f.diferencia)}</td></tr>`).join("\n")}` : ""}
</tbody></table>
<p class="dim">${esc(NOTA_CUADRE)}</p>
${c.diferencias.map((x) => `<p class="dim">⚠ ${esc(x.texto)} (${miles(x.importe)})</p>`).join("")}
<p class="${c.cuadra ? "verde" : "rojo"}"><b>${esc(textoCuadra(c))}</b></p>`;
}

function hojaCuadre(c, hoy) {
  return {
    nombre: "Cuadre con Tesorería",
    anchos: [44, 18, 22, 16],
    filas: [
      [T(`¿Cuadra con el Reporte de Tesorería? (a hoy ${dma(hoy)})`)], [NOTA_CUADRE], [],
      [B("Concepto"), B("Flujo / libro"), B("Reporte de Tesorería"), B("Diferencia")],
      ...filasCuadre(c).map((f) => [B(NOMBRES_CUADRE[f.id]), NB(f.flujo), NB(f.reporte), NB(f.diferencia)]),
      ...(inversionesCuadre(c).length ? [[B("Inversiones (aparte: no son caja)")], ...inversionesCuadre(c).map((f) => [NOMBRES_CUADRE[f.id], N(f.flujo), N(f.reporte), N(f.diferencia)])] : []),
      [],
      ...c.diferencias.map((x) => [`${x.texto} (${miles(x.importe)})`]),
      [textoCuadra(c)],
    ],
  };
}

/** Clase de cada tipo de renglón del flujo en el PDF. */
const CLASE_FLUJO = { seccion: "sec", resultado: "tot", saldo: "", linea: "", forma: "sub", cuenta: "sub", centro: "sub", aviso: "rojo" };

/**
 * Del resultado a la caja (3/12, parte 2): los renglones como en la pantalla
 * (secciones cerradas y "Abrir cada línea"), con su signo.
 */
function filasIndirecto(ind, { cerradas, conDetalle }) {
  const c = ind.control;
  const meses = ind.meses || [];
  const suma = (xs) => Math.round(xs.reduce((s, v) => s + (Number(v) || 0), 0) * 100) / 100;
  return [
    { tipo: "saldo", nombre: "Caja y bancos al empezar el mes", valores: meses.map((_, i) => (i ? c.cierre[i - 1] : c.apertura)), total: null },
    ...filasVisiblesFlujo(ind.filas || [], { cerradas, conDetalle }).map((f) => ({ tipo: f.tipo, id: f.id, seccion: f.seccion, nombre: f.nombre, valores: f.valores, total: f.total })),
    { tipo: "resultado", nombre: "Variación de caja y bancos", valores: c.explicado, total: suma(c.explicado) },
    ...(c.cuadra ? [] : [{ tipo: "aviso", nombre: "⚠ Diferencia con el flujo", valores: c.diferencia, total: suma(c.diferencia) }]),
    { tipo: "saldo", nombre: "Caja y bancos al cerrar el mes", valores: c.cierre, total: null },
  ];
}
const NOTA_PUENTE = "El Estado de Resultados cuenta las entregas del Plan y estima el costo de materiales; el libro tiene lo cargado en Finanzas. Verde: el libro da más · Rojo: da menos.";
const NOTA_INDIRECTO = "Del resultado del libro a lo que cambió la caja y bancos (todo en pesos, los dólares a lo que costaron). Verde: suma caja · Rojo: resta.";
const textoIndirecto = (c) => (c.cuadra ? "✓ Cierra: el resultado, con sus ajustes, explica todo lo que cambió la caja y bancos." : "⚠ No cierra del todo: hay operaciones que mueven la caja con un asiento que no balancea. Revisalas en Finanzas → Mayor.");

function tablaFlujo({ meses, filas, conSigno = false }) {
  const celda = (f, v) => {
    if (v == null) return "";
    const n = Number(conSigno ? v : importeFlujo(f, v)) || 0;
    return Math.abs(n) >= 0.5 ? miles(n) : "–";
  };
  const clase = (f, v) => ({ entra: " verde", sale: " rojo" })[efectoFlujo(f, v)] || "";
  return `<table><thead><tr><th>Concepto</th>${meses.map((x) => `<th class="n">${esc(nombreMes(x))}</th>`).join("")}<th class="n">Total</th></tr></thead><tbody>
${filas.map((f) => `<tr class="${CLASE_FLUJO[f.tipo] ?? "sub"}"><td>${esc(f.nombre)}</td>${f.valores.map((v) => `<td class="n${clase(f, v)}">${celda(f, v)}</td>`).join("")}<td class="n${clase(f, f.total)}"><b>${celda(f, f.total)}</b></td></tr>`).join("\n")}
</tbody></table>`;
}

function hojaFlujo(nombre, titulo, subtitulo, { meses, filas, conSigno = false, leyenda = "Verde: entró plata · Rojo: salió · Negro: neutro (entre cuentas propias), con su signo" }) {
  const fuerte = (f) => f.tipo === "seccion" || f.tipo === "resultado";
  const val = (f, v) => {
    if (v == null) return "";
    const efecto = efectoFlujo(f, v);
    const estilo = efecto === "entra" ? (fuerte(f) ? ESTILO.numeroVerdeNegrita : ESTILO.numeroVerde)
      : efecto === "sale" ? (fuerte(f) ? ESTILO.numeroRojoNegrita : ESTILO.numeroRojo)
        : fuerte(f) ? ESTILO.numeroNegrita : ESTILO.numero;
    return { v: Math.round((Number(conSigno ? v : importeFlujo(f, v)) || 0) * 100) / 100, estilo };
  };
  const sangria = (f) => (fuerte(f) ? "" : f.tipo === "linea" || f.tipo === "saldo" ? "  " : "    ");
  return {
    nombre,
    anchos: [44, ...meses.map(() => 14), 16],
    filas: [
      [T(titulo)], [subtitulo], [leyenda], [],
      [B("Concepto"), ...meses.map((x) => B(nombreMes(x))), B("Total")],
      ...filas.map((f) => [fuerte(f) ? B(f.nombre) : `${sangria(f)}${f.nombre}`, ...f.valores.map((v) => val(f, v)), val(f, f.total)]),
    ],
  };
}

/** ⚖️ Situación patrimonial al día (datos.situacion de /api/finanzas/patrimonio). */
export function informePatrimonio(sit, hasta, { empresa = "" } = {}) {
  if (!sit) return null;
  const sec = (id) => sit.secciones.find((s) => s.id === id) || { nombre: "", total: 0, rubros: [] };
  const bloques = [
    { nombre: "Activo", secciones: [sec("AC"), sec("ANC")], total: ["Total del activo", sit.activo] },
    { nombre: "Pasivo", secciones: [sec("PC"), sec("PNC")], total: ["Total del pasivo", sit.pasivo] },
    { nombre: "Patrimonio neto", secciones: [sec("PN")], total: ["Pasivo + patrimonio neto", Math.round((sit.pasivo + sit.patrimonio) * 100) / 100] },
  ];
  const titulo = `Situación patrimonial al ${dma(hasta)}`;
  return {
    titulo,
    html: () => hojaInforme({
      titulo, empresa, subtitulo: "En pesos, del libro de Gypi",
      cuerpo: bloques.map((b) => `<section><h2>${esc(b.nombre)}</h2><table><tbody>
${b.secciones.map((s) => `<tr class="sec"><td>${esc(s.nombre)}</td><td class="n${rojo(s.total)}">${$(s.total)}</td></tr>
${s.rubros.map((r) => `<tr class="sub"><td>${esc(r.nombre)}</td><td class="n${rojo(r.saldo)}">${$(r.saldo)}</td></tr>`).join("\n")}`).join("\n")}
<tr class="tot"><td>${esc(b.total[0])}</td><td class="n">${$(b.total[1])}</td></tr>
</tbody></table></section>`).join("\n")
        + (sit.cuadra ? '<p class="dim">✓ El activo es igual al pasivo más el patrimonio.</p>' : `<p class="rojo">⚠ No cuadra por ${$(sit.diferencia)}.</p>`),
    }),
    hojas: () => [{
      nombre: "Situación patrimonial",
      anchos: [50, 18],
      filas: [
        [T(titulo)], empresa ? [empresa] : [], [],
        ...bloques.flatMap((b) => [
          [B(b.nombre.toUpperCase())],
          ...b.secciones.flatMap((s) => [[B(s.nombre), NB(s.total)], ...s.rubros.map((r) => [`    ${r.nombre}`, N(r.saldo)])]),
          [B(b.total[0]), NB(b.total[1])],
          [],
        ]),
      ],
    }],
  };
}

/**
 * 🏦 Flujo de cheques: por semana lo que se debita y lo que se acredita, y la
 * lista de los cheques vivos (propios por debitar y de terceros en cartera).
 * @param {{ calendario: ReturnType<import("./finanzasCheques").calendarioCheques>, cheques: object[], hoy: string, quien?: (c) => string }} d
 */
export function informeCheques({ calendario = [], cheques = [], hoy, quien = (c) => c.beneficiario || c.librador || "" }, { empresa = "" } = {}) {
  const vivos = cheques
    .filter((c) => (c.clase === "propio" && c.estado === "pendiente") || (c.clase === "tercero" && c.estado === "en_cartera"))
    .sort((a, b) => String(a.fecha_pago).localeCompare(String(b.fecha_pago)));
  const tramos = calendario.filter((t) => t.cantidad);
  const suma = (k) => Math.round(calendario.reduce((s, t) => s + t[k], 0) * 100) / 100;
  const titulo = `Flujo de cheques al ${dma(hoy)}`;
  const tipo = (c) => (c.clase === "propio" ? "Propio (se debita)" : "De terceros (en cartera)");
  return {
    titulo,
    html: () => hojaInforme({
      titulo, empresa, subtitulo: "Cheques propios por debitar y de terceros en cartera",
      cuerpo: `<div class="kpis"><div class="kpi"><span>Se debita</span><b>${$(suma("debitar"))}</b></div><div class="kpi"><span>Se acredita</span><b>${$(suma("cobrar"))}</b></div><div class="kpi"><span>Neto</span><b class="${suma("cobrar") - suma("debitar") < 0 ? "rojo" : "verde"}">${$(Math.round((suma("cobrar") - suma("debitar")) * 100) / 100)}</b></div></div>
<section><h2>Por semana</h2><table><thead><tr><th>Cuándo</th><th class="n">Cheques</th><th class="n">Se debita</th><th class="n">Se acredita</th><th class="n">Neto</th></tr></thead><tbody>
${tramos.map((t) => `<tr${t.etiqueta === "Vencidos" ? ' class="rojo"' : ""}><td>${esc(t.etiqueta)}</td><td class="n">${t.cantidad}</td><td class="n">${t.debitar ? $(t.debitar) : "–"}</td><td class="n">${t.cobrar ? $(t.cobrar) : "–"}</td><td class="n${rojo(t.cobrar - t.debitar)}">${$(Math.round((t.cobrar - t.debitar) * 100) / 100)}</td></tr>`).join("\n")}
<tr class="tot"><td>Total</td><td class="n">${vivos.length}</td><td class="n">${$(suma("debitar"))}</td><td class="n">${$(suma("cobrar"))}</td><td class="n">${$(Math.round((suma("cobrar") - suma("debitar")) * 100) / 100)}</td></tr>
</tbody></table></section>
<section><h2>Cada cheque</h2><table><thead><tr><th>Vence</th><th>Tipo</th><th>Banco y número</th><th>De / para</th><th class="n">Importe</th></tr></thead><tbody>
${vivos.map((c) => `<tr${c.fecha_pago < hoy ? ' class="rojo"' : ""}><td>${esc(dma(c.fecha_pago))}</td><td>${esc(tipo(c))}</td><td>${esc([c.banco, c.numero ? `N° ${c.numero}` : ""].filter(Boolean).join(" "))}</td><td>${esc(quien(c))}</td><td class="n">${$(c.importe)}</td></tr>`).join("\n")}
</tbody></table></section>`,
    }),
    hojas: () => [
      {
        nombre: "Por semana",
        anchos: [22, 10, 18, 18, 18],
        filas: [
          [T(titulo)], empresa ? [empresa] : [], [],
          [B("Cuándo"), B("Cheques"), B("Se debita"), B("Se acredita"), B("Neto")],
          ...tramos.map((t) => [t.etiqueta, t.cantidad, N(t.debitar), N(t.cobrar), N(t.cobrar - t.debitar)]),
          [B("Total"), vivos.length, NB(suma("debitar")), NB(suma("cobrar")), NB(suma("cobrar") - suma("debitar"))],
        ],
      },
      {
        nombre: "Cheques",
        anchos: [12, 24, 26, 34, 16],
        filas: [
          [B("Vence"), B("Tipo"), B("Banco y número"), B("De / para"), B("Importe")],
          ...vivos.map((c) => [F(c.fecha_pago), tipo(c), [c.banco, c.numero ? `N° ${c.numero}` : ""].filter(Boolean).join(" "), quien(c), N(c.importe)]),
        ],
      },
    ],
  };
}

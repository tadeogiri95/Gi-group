// app/lib/piezas.js — Piezas de la OT con etiqueta QR (Órdenes de Producción,
// parte 17; diseño en notes/diseno-qr-piezas.md). Técnica pega la planilla
// técnica de la OT (hoja PLANILLA o CUT RITE) y Gypi arma una pieza por cada
// unidad física: un renglón con CANT 4 son 4 piezas, "1 de 4" … "4 de 4",
// cada una con su QR. En cada etapa (parte 18) se escanea la pieza.
import { textoLado, textoTipoCanto } from "./cantoLados";
import { filasTsv } from "./sueltos";
import { svgQR } from "./tarjetasQR";
import { textoDeQr, linkQr } from "./linkQr";
import { claveOt, leerBarrasPieza, leerBarrasPiezaNumero, svgBarras, textoBarrasPieza } from "./codigoBarras";
import { textoMotivoPausa } from "./pausaOt";
import { detalleOt, otCompleta, textoOt } from "./nombreOt";
import { cssEtiquetaBase, marcaTipo } from "./etiquetaBase";

/**
 * Las etapas que se escanean pieza por pieza son las de cada empresa: en
 * Configuración → Etapas se marca "Se escanea por pieza" y, si no pasan
 * todas las piezas, en qué columnas de la planilla técnica se fija Gypi
 * (migración 112). Una pieza guarda la lista de códigos de etapa por los que
 * pasa, en el orden de las etapas.
 */
export const MAX_COLUMNAS_REGLA = 12;

/** "Canto, L1A; L1B" → ["Canto", "L1A", "L1B"]. */
export function columnasDeTexto(texto) {
  return String(texto ?? "").split(/[,;\n]/).map((t) => t.trim()).filter(Boolean).slice(0, MAX_COLUMNAS_REGLA);
}

/**
 * Las etapas de la empresa que se escanean por pieza, en orden:
 * { codigo, nombre, icon, color, columnas } (columnas vacía = pasan todas).
 */
export function reglasPieza(etapas = []) {
  return (etapas || [])
    .filter((e) => e && e.por_pieza && e.activa !== false && Number(e.codigo) > 0)
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.codigo - b.codigo)
    .map((e) => ({
      codigo: Number(e.codigo),
      nombre: e.nombre,
      // Etapas viejas guardan el nombre de un dibujo ("Hammer"): no se muestra
      icon: e.icon && !/^[A-Za-z]/.test(e.icon) ? e.icon : null,
      color: e.color || null,
      columnas: columnasDeTexto(e.columna_pieza),
      porLados: etapaPorLados(columnasDeTexto(e.columna_pieza)),
    }));
}

/**
 * Lados del panel en la planilla técnica (25/11, Tadeo): los grupos L1 A,
 * L1 B, L2 A y L2 B. Un lado lleva canto si sus columnas E y COLOR son
 * distintas de 0.
 */
export const LADOS_PANEL = ["l1a", "l1b", "l2a", "l2b"];

/**
 * ¿La etapa cuenta por lados? Sí si entre sus columnas (Configuración →
 * Etapas) está alguno de los lados (L1A, L1B, L2A, L2B): en esa etapa una
 * pieza con 3 lados de canto se escanea 3 veces.
 */
export function etapaPorLados(columnas = []) {
  return (columnas || []).some((c) => LADOS_PANEL.includes(norm(c)));
}

/** "1 lado con canto" / "3 lados con canto". */
export const textoLados = (n) => `${n} ${Number(n) === 1 ? "lado" : "lados"} con canto`;

/** Cuántos escaneos lleva una pieza en una etapa: sus lados con canto si la etapa cuenta por lados, si no 1. */
export function escaneosPorPieza(pieza, porLados) {
  const n = Number(pieza?.lados);
  return porLados && Number.isInteger(n) && n > 1 ? n : 1;
}

/** código de etapa → nombre ("2" → "Canteado"), de todas las etapas de la empresa. */
export function nombresEtapas(etapas = []) {
  return Object.fromEntries((etapas || []).filter((e) => e && e.codigo != null).map((e) => [Number(e.codigo), e.nombre]));
}

export const MAX_RENGLONES = 1000;
export const MAX_POR_RENGLON = 500;
export const MAX_PIEZAS_OT = 3000;
export const LIMITES_PIEZA = { nombre: 80, modulo: 40, material: 120 };

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const esNumero = (s) => /^-?\d+([.,]\d+)?$/.test(String(s ?? "").trim());
const limpiar = (v, max) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return !s || s === "-" || s === "—" || s.startsWith("#") ? null : s.slice(0, max);
};

/** ¿La celda dice algo? "0", "-", "no" y los errores de Excel (#REF!) son vacío. */
export function tieneValor(celda) {
  const s = String(celda ?? "").trim();
  if (!s || s.startsWith("#")) return false;
  if (/^0+([.,]0+)?$/.test(s) || /^0+( 0+)*$/.test(s)) return false;
  return !["-", "—", "no", "false", "falso", "n/a"].includes(s.toLowerCase());
}

/** "1.234,5" / "402" / "402,5" → número; null si no se entiende. */
function leerMedida(texto) {
  const s = String(texto ?? "").trim();
  if (!esNumero(s)) return null;
  const n = Math.round(parseFloat(s.replace(",", ".")) * 10) / 10;
  return n > 0 && n < 100000 ? n : null;
}

/**
 * El módulo de una pieza: lo que va antes del primer guion ("M.izq-11" →
 * "M.izq"). Si el nombre no tiene guion, lo que va antes del primer punto,
 * como en muchas planillas de Técnica ("M1.11" → "M1", "CUBO.T1" → "CUBO"),
 * siempre que ahí haya alguna letra ("1.5" no es un módulo).
 */
export function moduloDe(nombre) {
  const s = String(nombre ?? "");
  const i = s.indexOf("-");
  if (i === 0) return null;
  if (i > 0) return s.slice(0, i).trim().slice(0, LIMITES_PIEZA.modulo) || null;
  const p = s.indexOf(".");
  if (p <= 0) return null;
  const antes = s.slice(0, p).trim();
  return /[a-záéíóúñ]/i.test(antes) ? antes.slice(0, LIMITES_PIEZA.modulo) : null;
}

// Una fila es de títulos mientras no tenga 3 números (las de piezas tienen
// medidas y cantidad). Las filas "Columna 1, Columna 2…" de las tablas de
// Excel no cuentan como títulos.
const esFilaDatos = (celdas) => celdas.filter(esNumero).length >= 3;
const esFilaColumnaN = (celdas) => celdas.every((c) => !c.trim() || /^columna\s*\d+$/i.test(c.trim()) || esNumero(c));

/**
 * Títulos de cada columna. Las filas de arriba son grupos (celdas combinadas
 * que se copian vacías a la derecha, por eso se arrastran); la última fila es
 * el título propio de la columna.
 */
function columnas(titulos) {
  const ancho = Math.max(0, ...titulos.map((f) => f.length));
  const arrastre = titulos.map(() => "");
  const cols = [];
  for (let c = 0; c < ancho; c++) {
    const grupos = [];
    const propios = [];
    titulos.forEach((fila, r) => {
      const v = norm(fila[c]);
      if (v) { propios.push(v); arrastre[r] = v; }
      if (r < titulos.length - 1 && arrastre[r]) grupos.push(arrastre[r]);
      else if (r === titulos.length - 1 && v) grupos.push(v);
    });
    cols.push({ propios, partes: grupos, hoja: norm(titulos.at(-1)[c]) });
  }
  return cols;
}

const NOMBRE = new Set(["panel", "pieza", "piezas", "nombre", "n", "na", "no", "nro", "numero"]);
const MATERIAL = new Set(["material", "mat", "materiales"]);
const CANTIDAD = new Set(["cant", "cantidad", "cantidades"]);

function buscarColumnas(cols) {
  const primera = (f, desde = 0) => cols.findIndex((c, i) => i >= desde && f(c));
  const nombre = primera((c) => c.propios.some((p) => NOMBRE.has(p)));
  const material = primera((c) => c.propios.some((p) => MATERIAL.has(p)));
  const cantidad = primera((c) => c.propios.some((p) => CANTIDAD.has(p)));
  const l1 = primera((c) => c.propios.some((p) => p === "l1" || p === "largo") && !c.partes.some((p) => p.includes("skp")));
  const l2 = primera((c) => c.propios.some((p) => p === "l2" || p === "ancho") && !c.partes.some((p) => p.includes("skp")), l1 + 1);
  return { nombre, material, cantidad, l1, l2 };
}

/**
 * Las columnas E y COLOR de cada lado del panel (L1 A, L1 B, L2 A, L2 B):
 * [{ lado, e, color }] con los índices de columna. Solo los lados que tienen
 * las dos columnas.
 */
function columnasLados(cols) {
  return LADOS_PANEL.map((lado) => {
    const del = (titulo) => cols.findIndex((c) => c.hoja === titulo && c.partes.includes(lado));
    return { lado, e: del("e"), color: del("color") };
  }).filter((l) => l.e >= 0 && l.color >= 0);
}

/** Lados con canto de un renglón: E y COLOR distintos de 0. */
const contarLados = (celdas, lados) => lados.filter((l) => tieneValor(celdas[l.e]) && tieneValor(celdas[l.color])).length;

/**
 * Consumo de canto (26/11, Tadeo): qué canto lleva cada lado, en el orden
 * L1 A, L1 B, L2 A, L2 B. [{ l, e, c, mm }]: l = el lado, e = el espesor
 * ("0.45-" → 0.45), c = el color ("GRAFITO"), mm = el largo del lado (L1 para
 * L1 A y L1 B, L2 para L2 A y L2 B). Un lado sin espesor que se entienda o sin
 * largo no va (no se puede medir).
 */
function cantosDeRenglon(celdas, lados, l1, l2) {
  const out = [];
  for (const l of lados) {
    if (!tieneValor(celdas[l.e]) || !tieneValor(celdas[l.color])) continue;
    const e = espesorCanto(celdas[l.e]);
    const mm = l.lado.startsWith("l1") ? l1 : l2;
    const c = String(celdas[l.color] ?? "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 60);
    if (e == null || !mm || !c) continue;
    out.push({ l: l.lado, e, c, mm });
  }
  return out;
}

/** Espesor del canto como lo escribe Técnica: "0.45-", "0,45", "2-" → 0.45, 2; null si no se entiende. */
export function espesorCanto(texto) {
  const m = String(texto ?? "").replace(",", ".").match(/\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return n > 0 && n < 10 ? Math.round(n * 100) / 100 : null;
}

/**
 * Columnas de la planilla que corresponden a los nombres que la empresa
 * escribió para una etapa. Una columna cuenta si su título, o el del grupo
 * de arriba, es uno de esos nombres (o empieza así, para nombres de 4 letras
 * o más: "Canto" toma "CANTOS"). Las columnas de totales y agregados no
 * cuentan: resumen lo de otras columnas.
 */
function columnasDeRegla(cols, columnas) {
  const terminos = columnas.map(norm).filter(Boolean);
  if (!terminos.length) return [];
  const coincide = (p, t) => p === t || (t.length >= 4 && p.startsWith(t));
  return cols.map((c, i) => {
    if (!c.hoja || c.partes.some((p) => p.includes("total") || p.includes("agregad"))) return -1;
    return terminos.some((t) => c.hoja === t || c.partes.some((p) => coincide(p, t))) ? i : -1;
  }).filter((i) => i >= 0);
}

/**
 * Lo pegado de la planilla técnica (hoja PLANILLA desde la fila PANEL, o la
 * hoja CUT RITE) → renglones de piezas.
 * Por qué etapas pasa cada pieza (reglas = reglasPieza(etapas)):
 *   - Etapa sin columnas: todas las piezas.
 *   - Etapa con columnas: las piezas que tienen algo en alguna de ellas. Si
 *     lo pegado no tiene ninguna de esas columnas, ninguna pieza (y avisa).
 *   - Etapa con los lados del panel entre sus columnas (L1A…L2B, la de
 *     canto): las piezas con algún lado con canto (E y COLOR distintos de 0).
 * Cada renglón trae lados: cuántos lados con canto tiene (null si lo pegado
 * no tiene las columnas de los lados), y cantos: el espesor, color y largo de
 * cada uno (consumo de canto, 26/11).
 * Se puede corregir a mano por renglón.
 * @param {string} texto
 * @param {object[]} reglas
 * @returns {{ renglones: object[], errores: { fila: number, motivo: string }[], avisos: string[],
 *   faltaColumnas: string[], sinColumna: object[] }}
 */
export function leerPiezas(texto, reglas = []) {
  const filas = filasTsv(texto).map((celdas, i) => ({ celdas, linea: i + 1 })).filter((f) => f.celdas.some((c) => c.trim()));
  const titulos = [];
  while (filas.length && !esFilaDatos(filas[0].celdas) && titulos.length < 6) {
    const { celdas } = filas.shift();
    if (!esFilaColumnaN(celdas)) titulos.push(celdas);
  }
  const vacio = { renglones: [], errores: [], avisos: [], sinColumna: [] };
  if (!titulos.length) return { ...vacio, faltaColumnas: ["títulos (copiá también la fila de PANEL, MATERIAL, L1…)"] };
  const cols = columnas(titulos);
  const col = buscarColumnas(cols);
  const faltaColumnas = [];
  if (col.nombre < 0) faltaColumnas.push("PANEL");
  if (col.cantidad < 0) faltaColumnas.push("CANT.");
  if (faltaColumnas.length) return { ...vacio, faltaColumnas };

  const lados = columnasLados(cols);
  const porRegla = reglas.map((r) => ({
    regla: r,
    indices: r.columnas.length ? columnasDeRegla(cols, r.columnas) : null,
    porLados: Boolean(r.porLados && lados.length),
  }));
  const sinColumna = porRegla.filter((x) => x.indices && !x.indices.length && !x.porLados).map((x) => x.regla);
  const algunaCon = (celdas, indices) => indices.some((i) => tieneValor(celdas[i]));
  const renglones = [];
  const errores = [];
  const avisos = [];
  const vistos = new Map();
  let piezas = 0;
  for (const { celdas, linea } of filas) {
    let nombre = limpiar(celdas[col.nombre], LIMITES_PIEZA.nombre);
    // Renglones vacíos de la planilla (fórmulas que dan 0) o filas de abajo
    if (!nombre || nombre === "0") continue;
    const cantTexto = String(celdas[col.cantidad] ?? "").trim();
    if (!tieneValor(cantTexto)) {
      errores.push({ fila: linea, motivo: `"${nombre}" no tiene cantidad` });
      continue;
    }
    const cantidad = Number(cantTexto.replace(",", "."));
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_POR_RENGLON) {
      errores.push({ fila: linea, motivo: `"${nombre}": no entiendo la cantidad "${cantTexto}"` });
      continue;
    }
    if (renglones.length >= MAX_RENGLONES || piezas + cantidad > MAX_PIEZAS_OT) {
      errores.push({ fila: linea, motivo: `Una OT puede tener hasta ${MAX_PIEZAS_OT} piezas` });
      break;
    }
    // Dos renglones con el mismo nombre: el segundo pasa a "nombre (2)"
    const clave = norm(nombre);
    const veces = (vistos.get(clave) || 0) + 1;
    vistos.set(clave, veces);
    if (veces > 1) {
      const nuevo = `${nombre.slice(0, LIMITES_PIEZA.nombre - 5)} (${veces})`;
      avisos.push(`"${nombre}" está repetido: el renglón de la fila ${linea} queda como "${nuevo}".`);
      nombre = nuevo;
    }
    const conCanto = lados.length ? contarLados(celdas, lados) : null;
    const l1 = col.l1 >= 0 ? leerMedida(celdas[col.l1]) : null;
    const l2 = col.l2 >= 0 ? leerMedida(celdas[col.l2]) : null;
    const etapas = porRegla.filter((x) => (x.porLados ? conCanto > 0 : !x.indices || algunaCon(celdas, x.indices))).map((x) => x.regla.codigo);
    renglones.push({
      nombre,
      modulo: moduloDe(nombre),
      material: col.material >= 0 ? limpiar(celdas[col.material], LIMITES_PIEZA.material) : null,
      l1,
      l2,
      cantidad,
      etapas,
      lados: conCanto,
      cantos: lados.length ? cantosDeRenglon(celdas, lados, l1, l2) : null,
    });
    piezas += cantidad;
  }
  return { renglones, errores, avisos, faltaColumnas, sinColumna };
}

/** Renglones → una pieza por unidad física ("2 de 4"), en el orden de la planilla. */
export function expandirPiezas(renglones = []) {
  const out = [];
  renglones.forEach((r, i) => {
    for (let u = 1; u <= r.cantidad; u++) {
      out.push({ renglon: i, nombre: r.nombre, modulo: r.modulo ?? null, material: r.material ?? null, l1: r.l1 ?? null, l2: r.l2 ?? null, unidad: u, de: r.cantidad, etapas: r.etapas, lados: r.lados ?? null, cantos: r.cantos ?? null });
    }
  });
  return out;
}

/** Piezas guardadas → renglones (para la lista), agrupando las unidades. */
export function agruparRenglones(piezas = []) {
  const porNombre = new Map();
  for (const p of piezas) {
    let r = porNombre.get(p.nombre);
    if (!r) {
      r = { nombre: p.nombre, modulo: p.modulo, material: p.material, l1: p.l1, l2: p.l2, renglon: p.renglon, etapas: p.etapas || [], lados: p.lados ?? null, piezas: [] };
      porNombre.set(p.nombre, r);
    }
    r.piezas.push(p);
  }
  const lista = [...porNombre.values()];
  lista.forEach((r) => r.piezas.sort((a, b) => a.unidad - b.unidad));
  return lista.sort((a, b) => (a.renglon ?? 0) - (b.renglon ?? 0));
}

/** Cuántas piezas se suman y cuántas se sacan al volver a pegar la planilla. */
export function cambiosAlReemplazar(actuales = [], nuevas = []) {
  const clave = (p) => `${p.nombre}\u0000${p.unidad}`;
  const viejas = new Set(actuales.map(clave));
  const quedan = new Set(nuevas.map(clave));
  return {
    nuevas: nuevas.filter((p) => !viejas.has(clave(p))).length,
    siguen: nuevas.filter((p) => viejas.has(clave(p))).length,
    salen: actuales.filter((p) => !quedan.has(clave(p))).length,
  };
}

/** "402 × 342" */
export function medidas(p) {
  const f = (n) => (n == null ? null : Number(n).toLocaleString("es-AR"));
  return [f(p.l1), f(p.l2)].filter(Boolean).join(" × ");
}

/** Lo que dice el QR de una pieza: "OT M-7495 - PIEZA - 1234". */
export function textoQrPieza(ot, id) {
  return `OT ${ot} - PIEZA - ${id}`;
}

/**
 * QR de una pieza de la planilla (04/11, Tadeo): el mismo QR para todas las
 * unidades del renglón, "OT M-7495 - PIEZA - M.izq-11". Cada escaneo en una
 * etapa anota la siguiente unidad que falta (7 escaneos = las 7 cortadas).
 * Se arma en Excel con el PANEL; Gypi lo pone en sus etiquetas de pieza.
 */
export function textoQrPiezaRenglon(ot, nombre) {
  return `OT ${ot} - PIEZA - ${nombre}`;
}

/**
 * QR de pieza →
 *   { ot, id }                    etiqueta vieja de Gypi (N° de cada unidad)
 *   { ot, nombre, unidad, de }    "OT X - PIEZA - nombre - 2 DE 4" (una unidad)
 *   { ot, nombre }                "OT X - PIEZA - nombre" (el renglón: suma de a una)
 *   { ot, nombre, otras? }        código de barras "M-7932_232-GB2P-31" o "M7819-GB2P-11" (el renglón;
 *                                 otras = otras lecturas posibles, con sub-OT)
 * o null si no es de una pieza. Un nombre que es solo un número ("11") llega
 * como { id }: el servidor, si no hay pieza con ese N° en la OT, lo busca por nombre.
 */
export function leerQrPieza(texto) {
  const s = textoDeQr(texto);
  let m = s.match(/^OT\s+([\w.-]{1,40})\s+-\s+PIEZA\s+-\s+(\d{1,15})$/i);
  if (m) return { ot: m[1], id: Number(m[2]) };
  // Igual que al pegar la planilla: espacios de más afuera, hasta 80 letras
  const limpio = (n) => n.replace(/\s+/g, " ").trim().slice(0, LIMITES_PIEZA.nombre);
  m = s.match(/^OT\s+([\w.-]{1,40})\s+-\s+PIEZA\s+-\s+(\S.{0,119}?)\s+-\s+(\d{1,4})\s+DE\s+(\d{1,4})$/i);
  if (m) {
    const unidad = Number(m[3]);
    const de = Number(m[4]);
    if (unidad < 1 || unidad > de) return null;
    return { ot: m[1], nombre: limpio(m[2]), unidad, de };
  }
  m = s.match(/^OT\s+([\w.-]{1,40})\s+-\s+PIEZA\s+-\s+(\S.{0,119})$/i);
  if (m) return { ot: m[1], nombre: limpio(m[2]) };
  // Código de barras de la máquina de etiquetas (06/11): "M7819-GB2P-11"
  const barras = leerBarrasPieza(s);
  if (!barras) return null;
  const [primera, ...otras] = barras.map((b) => ({ ot: b.ot, nombre: limpio(b.nombre) }));
  return otras.length ? { ...primera, otras } : primera;
}

/**
 * QR de la etiqueta de módulo (para escanear el módulo armado): "OT M-7495 -
 * MODULO - M.izq". Al escanearlo en una etapa, pasan por ella todas las
 * piezas de ese módulo.
 */
export function textoQrModulo(ot, modulo) {
  return `OT ${ot} - MODULO - ${modulo}`;
}

/** QR de módulo → { ot, modulo }, o null si no es de un módulo. */
export function leerQrModulo(texto) {
  const m = textoDeQr(texto).match(/^OT\s+([\w.-]{1,40})\s+-\s+MODULO\s+-\s+(\S.{0,39})$/i);
  return m ? { ot: m[1], modulo: m[2].trim() } : null;
}

/** Módulos de la OT para las etiquetas: [{ modulo, piezas }] (las piezas sin módulo no llevan). */
export function modulosConPiezas(piezas = []) {
  const m = new Map();
  for (const p of piezas) if (p.modulo) m.set(p.modulo, (m.get(p.modulo) || 0) + 1);
  return [...m].map(([modulo, n]) => ({ modulo, piezas: n })).sort((a, b) => a.modulo.localeCompare(b.modulo, "es", { numeric: true }));
}

const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&#39;"]]);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES.get(c));

/**
 * El QR de la etiqueta: con link = { origen, slug } va metido en un link de
 * Gypi (?qr=), así la cámara del celular abre la app; adentro de Gypi se lee
 * igual que el texto solo (app/lib/linkQr.js).
 */
const qrConLink = (texto, link) => (link?.origen && link?.slug ? linkQr(link.origen, link.slug, texto) : texto);

/**
 * Página con una etiqueta por pieza, del tamaño del rollo de la impresora de
 * etiquetas (una por página): OT, pieza, cantidad, medidas, material, módulo,
 * las etapas que le tocan y, abajo, el código de barras "M-7932_232-GB2P-31"
 * (06/11, Tadeo: el mismo que imprime la máquina de etiquetas). Si el nombre
 * tiene letras que no entran en un código de barras (ñ, tildes), va el QR.
 * @param {{ empresa?: string, ot: string, proyecto?: object | null, piezas: object[], tamano: { ancho: number, alto: number }, nombres?: Record<number, string> }} datos
 */
export async function htmlEtiquetasPiezas({ empresa = "", ot, proyecto = null, piezas, tamano, nombres = {}, link = null }) {
  const deLaOt = detalleOt(proyecto);
  const qrMm = Math.min(tamano.alto - 6, tamano.ancho * 0.45);
  const escala = Math.max(0.6, Math.min(1.4, tamano.alto / 50));
  const pt = (n) => `${Math.round(n * escala * 10) / 10}pt`;
  const barrasMm = Math.max(7, Math.min(14, tamano.alto * 0.3));
  const items = [];
  for (const p of piezas) {
    // El mismo código para todas las unidades del renglón (cada escaneo suma una)
    const codigo = textoBarrasPieza(ot, p.nombre);
    const barras = svgBarras(codigo);
    const ruta = (p.etapas || []).map((c) => nombres[c] || `Etapa ${c}`).join(" › ");
    const texto = `
    <div class="texto">
      <div class="ot">${marcaTipo("pieza")}${empresa ? `${esc(empresa)} · ` : ""}OT ${esc(ot)}</div>
      ${deLaOt ? `<div class="deot" data-de-la-ot>${esc(deLaOt)}</div>` : ""}
      <div class="pieza">${esc(p.nombre)}</div>
      <div class="unidad">${p.de > 1 ? `Cant. ${p.de}` : "Cant. 1"}${medidas(p) ? ` · ${esc(medidas(p))}` : ""}</div>
      ${p.material ? `<div class="chico">${esc(p.material)}</div>` : ""}
      ${p.modulo ? `<div class="chico${moduloDe(p.nombre) ? " mod" : ""}">Módulo ${esc(p.modulo)}</div>` : ""}
      ${ruta ? `<div class="ruta">${esc(ruta)} · N° ${p.id}</div>` : `<div class="ruta">N° ${p.id}</div>`}
    </div>`;
    if (barras) {
      items.push(`
  <div class="etiqueta con-barras">${texto}
    <div class="barras" data-barras="${esc(codigo)}">${barras}<div class="codigo">${esc(codigo)}</div></div>
  </div>`);
    } else {
      const qr = await svgQR(qrConLink(textoQrPiezaRenglon(ot, p.nombre), link));
      items.push(`
  <div class="etiqueta">${texto}
    <div class="qr">${qr}</div>
  </div>`);
    }
  }
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Piezas OT ${esc(ot)}</title>
<style>
  @page { size: ${tamano.ancho}mm ${tamano.alto}mm; margin: 0; }
  ${cssEtiquetaBase()}
  .etiqueta { width: ${tamano.ancho}mm; height: ${tamano.alto}mm; padding: 2.5mm; display: flex; gap: 2.5mm; align-items: center; overflow: hidden; page-break-after: always; break-after: page; }
  .etiqueta.con-barras { flex-direction: column; align-items: stretch; gap: 1mm; padding: 2mm 2.5mm; }
  .texto { flex: 1; min-width: 0; min-height: 0; overflow: hidden; }
  .ot { font-size: ${pt(8)}; font-weight: 700; text-transform: uppercase; }
  .deot { font-size: ${pt(6.5)}; line-height: 1.15; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .pieza { font-size: ${pt(15)}; font-weight: 800; line-height: 1.1; word-break: break-word; }
  .unidad { font-size: ${pt(10)}; font-weight: 700; margin-top: .5mm; }
  .chico { font-size: ${pt(7)}; margin-top: .3mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ruta { font-size: ${pt(7)}; margin-top: .8mm; border-top: .3mm solid #000; padding-top: .5mm; }
  .qr svg { width: ${qrMm}mm; height: ${qrMm}mm; display: block; }
  .con-barras .texto { display: flex; flex-direction: column; }
  .con-barras .texto > * { flex: none; }
  .con-barras .mod { display: none; } /* el módulo ya está en el nombre y en el código */
  .con-barras .ruta { order: -1; border-top: 0; padding-top: 0; margin-top: 0; }
  .con-barras .ot, .con-barras .deot { order: -2; }
  .barras { flex: none; border-top: .3mm solid #000; padding-top: .8mm; }
  .barras svg { width: 100%; height: ${barrasMm}mm; display: block; }
  .codigo { font-size: ${pt(8)}; font-weight: 700; text-align: center; letter-spacing: .05em; }
</style></head><body>${items.join("")}</body></html>`;
}

/** Código de barras de un módulo: (OT)-(Módulo), "M7819-GB2P" (07/11, Tadeo: módulo = bulto). */
export function textoBarrasModulo(ot, modulo) {
  return textoBarrasPieza(ot, modulo);
}

/**
 * Página con una etiqueta por módulo, mismo rollo que las de pieza: OT,
 * módulo, cuántas piezas y, abajo, el código de barras (OT)-(Módulo). Es la
 * etiqueta del bulto: en Armado pasan todas sus piezas juntas y en 🚚 Carga
 * tilda el bulto. Si el nombre no entra en un código de barras (ñ, tildes),
 * va el QR de antes.
 */
export async function htmlEtiquetasModulos({ empresa = "", ot, proyecto = null, modulos, tamano, link = null }) {
  const deLaOt = detalleOt(proyecto);
  const qrMm = Math.min(tamano.alto - 6, tamano.ancho * 0.45);
  const escala = Math.max(0.6, Math.min(1.4, tamano.alto / 50));
  const pt = (n) => `${Math.round(n * escala * 10) / 10}pt`;
  const barrasMm = Math.max(7, Math.min(14, tamano.alto * 0.3));
  const items = [];
  for (const [i, m] of modulos.entries()) {
    const texto = `
    <div class="texto">
      <div class="ot">${marcaTipo("modulo")}${empresa ? `${esc(empresa)} · ` : ""}OT ${esc(ot)}</div>
      ${deLaOt ? `<div class="deot" data-de-la-ot>${esc(deLaOt)}</div>` : ""}
      <div class="titulo">MÓDULO · BULTO ${i + 1} DE ${modulos.length}</div>
      <div class="modulo">${esc(m.modulo)}</div>
      <div class="chico">${m.piezas === 1 ? "1 pieza" : `${m.piezas} piezas`}</div>
    </div>`;
    const codigo = textoBarrasModulo(ot, m.modulo);
    const barras = svgBarras(codigo);
    if (barras) {
      items.push(`
  <div class="etiqueta con-barras">${texto}
    <div class="barras" data-barras="${esc(codigo)}">${barras}<div class="codigo">${esc(codigo)}</div></div>
  </div>`);
    } else {
      const qr = await svgQR(qrConLink(textoQrModulo(ot, m.modulo), link));
      items.push(`
  <div class="etiqueta">${texto}
    <div class="qr">${qr}</div>
  </div>`);
    }
  }
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Módulos OT ${esc(ot)}</title>
<style>
  @page { size: ${tamano.ancho}mm ${tamano.alto}mm; margin: 0; }
  ${cssEtiquetaBase()}
  .etiqueta { width: ${tamano.ancho}mm; height: ${tamano.alto}mm; padding: 2.5mm; display: flex; gap: 2.5mm; align-items: center; overflow: hidden; page-break-after: always; break-after: page; }
  .texto { flex: 1; min-width: 0; }
  .ot { font-size: ${pt(8)}; font-weight: 700; text-transform: uppercase; }
  .deot { font-size: ${pt(6.5)}; line-height: 1.15; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .titulo { font-size: ${pt(7.5)}; font-weight: 800; margin-top: .5mm; letter-spacing: .05em; }
  .modulo { font-size: ${pt(17)}; font-weight: 800; line-height: 1.1; word-break: break-word; }
  .chico { font-size: ${pt(8)}; margin-top: .5mm; }
  .qr svg { width: ${qrMm}mm; height: ${qrMm}mm; display: block; }
  .etiqueta.con-barras { flex-direction: column; align-items: stretch; gap: 1mm; padding: 2mm 2.5mm; }
  .con-barras .texto { min-height: 0; overflow: hidden; }
  .barras { flex: none; border-top: .3mm solid #000; padding-top: .8mm; }
  .barras svg { width: 100%; height: ${barrasMm}mm; display: block; }
  .codigo { font-size: ${pt(8)}; font-weight: 700; text-align: center; letter-spacing: .05em; }
</style></head><body>${items.join("")}</body></html>`;
}

/** Abre las etiquetas de módulo en una pestaña nueva con el diálogo de impresión. */
export async function imprimirEtiquetasModulos(datos) {
  const ventana = window.open("", "_blank");
  if (!ventana) throw new Error("El navegador bloqueó la ventana. Permití las ventanas emergentes e intentá de nuevo.");
  ventana.document.write(await htmlEtiquetasModulos(datos));
  ventana.document.close();
  ventana.focus();
  setTimeout(() => ventana.print(), 300);
}

/** Abre las etiquetas en una pestaña nueva con el diálogo de impresión. */
export async function imprimirEtiquetasPiezas(datos) {
  const ventana = window.open("", "_blank");
  if (!ventana) throw new Error("El navegador bloqueó la ventana. Permití las ventanas emergentes e intentá de nuevo.");
  ventana.document.write(await htmlEtiquetasPiezas(datos));
  ventana.document.close();
  ventana.focus();
  setTimeout(() => ventana.print(), 300);
}

// ─── Parte 18: escaneo de cada pieza en cada etapa ─────────────────────────

/** Etapas de la pieza anteriores a `etapa` (en su ruta) que todavía no tienen escaneo. */
export function etapasSalteadas(pieza, etapa, pasosDeLaPieza = []) {
  const hechas = new Set(pasosDeLaPieza.map((p) => Number(p.etapa)));
  const ruta = (pieza?.etapas || []).map(Number);
  const i = ruta.indexOf(Number(etapa));
  return i <= 0 ? [] : ruta.slice(0, i).filter((e) => !hechas.has(e));
}

/**
 * Avance de las piezas de una OT por etapa: cuántas piezas llevan esa etapa,
 * cuántas ya pasaron y cuáles faltan. En el orden de `orden` (códigos); las
 * etapas que no están ahí van al final.
 * @returns {{ codigo: number, total: number, pasaron: number, faltan: object[] }[]}
 */
export function avancePiezas(piezas = [], pasos = [], orden = []) {
  const hechos = new Set(pasos.map((p) => `${p.pieza_id}|${Number(p.etapa)}`));
  const codigos = [...orden.map(Number)];
  for (const p of piezas) for (const e of p.etapas || []) if (!codigos.includes(Number(e))) codigos.push(Number(e));
  return codigos.map((codigo) => {
    const llevan = piezas.filter((p) => (p.etapas || []).map(Number).includes(codigo));
    const faltan = llevan.filter((p) => !hechos.has(`${p.id}|${codigo}`));
    return { codigo, total: llevan.length, pasaron: llevan.length - faltan.length, faltan };
  }).filter((a) => a.total > 0);
}

/** "Corte 120 de 218 · Canto 80 de 190". */
export function textoAvancePiezas(avance, nombres = {}) {
  return avance.map((a) => `${nombres[a.codigo] || `Etapa ${a.codigo}`} ${a.pasaron} de ${a.total}`).join(" · ");
}

/**
 * % de avance de producción por escaneo (parte 25): cuenta piezas, no
 * superficie. Por etapa: piezas escaneadas / piezas que llevan la etapa. De la
 * OT: todas las escaneadas / todas las que hay que escanear, sumando etapas.
 * Se redondea para abajo: 100% solo cuando pasaron todas.
 */
export const pct = (pasaron, total) => (total > 0 ? Math.floor((Math.min(pasaron, total) / total) * 100) : null);

/** [{ codigo, total, pasaron }] → % de la OT (null si no hay piezas que escanear). */
export function porcentajeOt(avance = []) {
  const total = avance.reduce((s, a) => s + (Number(a.total) || 0), 0);
  const pasaron = avance.reduce((s, a) => s + Math.min(Number(a.pasaron) || 0, Number(a.total) || 0), 0);
  return pct(pasaron, total);
}

/**
 * Filas de la vista v_avance_piezas (migración 118) → por OT:
 * Map OT → { porcentaje, etapas: [{ codigo, total, pasaron, porcentaje }] },
 * con las etapas en el orden de la empresa (orden = códigos de reglasPieza).
 */
export function avancePorOt(filas = [], orden = []) {
  const pos = new Map(orden.map((c, i) => [Number(c), i]));
  const grupos = new Map();
  for (const f of filas || []) {
    const total = Number(f.total) || 0;
    if (total <= 0) continue;
    const ot = String(f.ot);
    if (!grupos.has(ot)) grupos.set(ot, []);
    const pasaron = Math.min(Number(f.pasaron) || 0, total);
    grupos.get(ot).push({ codigo: Number(f.etapa), total, pasaron, porcentaje: pct(pasaron, total) });
  }
  const res = new Map();
  for (const [ot, etapas] of grupos) {
    etapas.sort((a, b) => (pos.get(a.codigo) ?? 999) - (pos.get(b.codigo) ?? 999) || a.codigo - b.codigo);
    res.set(ot, { porcentaje: porcentajeOt(etapas), etapas });
  }
  return res;
}

/** Claves "OT|etapa" de las etapas con algún escaneo: cuentan como trabajo empezado ("en curso"). */
export function clavesEscaneadas(filas = []) {
  return (filas || []).filter((f) => Number(f.pasaron) > 0).map((f) => `${f.ot}|${Number(f.etapa)}`);
}

/**
 * Lo que se le muestra al operario después de escanear, a partir de la
 * respuesta de /api/piezas/paso.
 * @returns {{ tono: "verde"|"amarillo"|"rojo", texto: string, detalle: string|null }}
 */
export function mensajeEscaneo(r, nombres = {}, porOt = null) {
  const m = mensajeBase(r, nombres, porOt);
  // OT en pausa (151) o ya cerrada/terminada (27/11): se anota igual, con un
  // aviso amarillo para el operario
  if (m.tono === "rojo" || (!r?.pausa && !r?.otCerrada)) return m;
  const ot = r.modulo?.ot || r.pieza?.ot || "";
  const laOt = textoOt(otCompleta(ot, porOt)) || "OT";
  const avisos = [];
  if (r.otCerrada) avisos.push(`🔒 La ${laOt} ${r.otCerrada === "cerrada" ? "ya está cerrada" : "figura terminada en la planilla"}. Quedó anotado; si fue sin querer, tocá Deshacer.`);
  if (r.pausa) avisos.push(`⏸ La ${laOt} está en pausa (${textoMotivoPausa(r.pausa)}). Quedó anotado; avisale a tu jefe.`);
  const aviso = avisos.join(" ");
  return { tono: "amarillo", texto: m.texto, detalle: m.detalle ? `${aviso} ${m.detalle}` : aviso };
}

/** "M7819" / "m-7819" → "M-7819" (la OT escrita siempre igual, para comparar). */
export function otCanonica(ot) {
  return String(ot ?? "").trim().toUpperCase().replace(/^([A-Z]{1,3})-?(?=\d)/, "$1-");
}

/**
 * Las OT que puede ser el código escaneado (27/11), sin preguntarle al
 * servidor: etiqueta de pieza (QR o código de barras, con sub-OT puede ser
 * dos), de módulo, o pieza que se llama con un número ("M7541-32"). [] si no
 * se sabe (el N° escrito a mano, o un código que no es de pieza).
 */
export function otsDelCodigo(texto) {
  const modulo = leerQrModulo(texto);
  if (modulo) return [otCanonica(modulo.ot)];
  const pieza = leerQrPieza(texto);
  if (pieza?.ot) return [pieza, ...(pieza.otras || [])].map((l) => otCanonica(l.ot));
  const numero = leerBarrasPiezaNumero(textoDeQr(texto));
  return numero ? [otCanonica(numero.ot)] : [];
}

/**
 * ¿El código es de otra OT que la que se está trabajando? Una sub-OT
 * (M-7498-36 o M-7498_36) cuenta como de la misma OT (M-7498) y al revés. Sin OT en curso
 * o sin saber de qué OT es el código, no se frena.
 */
export function esDeOtraOt(ots, enCurso) {
  // "M-7932_232" y "M-7932-232" son la misma OT hija (03/12)
  const actual = claveOt(enCurso);
  if (!actual || !ots?.length) return false;
  const misma = (o) => {
    const ot = claveOt(o);
    return ot === actual || ot.startsWith(`${actual}-`) || actual.startsWith(`${ot}-`);
  };
  return !ots.some(misma);
}

function mensajeBase(r, nombres = {}, porOt = null) {
  // La OT completa si la pantalla tiene la lista de OT (02/11)
  const deLaOt = (ot) => textoOt(otCompleta(ot, porOt)) || `OT ${ot}`;
  const nombreEtapa = (c) => nombres[c] || (Number(c) === Number(r?.etapa) && r?.etapaNombre) || `Etapa ${c}`;
  if (!r?.ok) return { tono: "rojo", texto: r?.error || "No se pudo anotar la pieza.", detalle: null };
  if (r.modulo) {
    const m = r.modulo;
    const etapa = nombreEtapa(r.etapa);
    const progreso = r.progreso ? `${etapa}: ${r.progreso.pasaron} de ${r.progreso.total} piezas de la ${deLaOt(m.ot)}.` : null;
    const terminada = r.etapaTerminada ? ` ✅ Pasaron todas: la etapa ${r.etapaTerminada.nombre} quedó terminada.` : "";
    const detalle = progreso ? `${progreso}${terminada}` : null;
    if (r.ya) return { tono: "amarillo", texto: `El módulo ${m.nombre} ya estaba escaneado en ${etapa}.`, detalle };
    if (!m.requeridas) return { tono: "amarillo", texto: `El módulo ${m.nombre} quedó anotado en ${etapa}, pero según la planilla sus piezas no pasan por esa etapa.`, detalle };
    return { tono: "verde", texto: `Módulo ${m.nombre} listo en ${etapa}: ${m.nuevas === 1 ? "1 pieza" : `${m.nuevas} piezas`}.`, detalle };
  }
  const p = r.pieza || {};
  // 02/01 (auditoría para empleados): que diga que es una pieza y de qué módulo,
  // como el módulo dice "Módulo GB2P…"
  const modulo = moduloDe(p.nombre);
  const laPieza = `Pieza ${p.nombre}${modulo ? ` del módulo ${modulo}` : ""}`;
  const cual = `${laPieza}${p.de > 1 ? ` (${p.unidad} de ${p.de})` : ""}`;
  const etapa = nombreEtapa(r.etapa);
  const progreso = r.progreso ? `${etapa}: ${r.progreso.pasaron} de ${r.progreso.total} piezas de la ${deLaOt(p.ot)}.` : null;
  const terminada = r.etapaTerminada ? ` ✅ Pasaron todas: la etapa ${r.etapaTerminada.nombre} quedó terminada.` : "";
  const detalle = progreso ? `${progreso}${terminada}` : null;
  // Etapa que cuenta por lados (25/11): cada escaneo es un lado con canto
  if (r.lados && !r.ya) {
    const l = r.lados;
    // Con el canto de la máquina (27/11, 214): qué lado y qué canto se pegó
    const cual = l.nombre ? ` ${textoLado(l.nombre)}${l.canto ? ` (${textoTipoCanto(l.canto.tipo)})` : ""},` : "";
    const cuenta = `${laPieza}: ${p.de > 1 ? `unidad ${p.unidad} de ${p.de}, ` : ""}lado${cual} ${l.lado} de ${l.de} en ${etapa}`;
    const deCanto = l.canto && l.canto.total ? ` Canto ${textoTipoCanto(l.canto.tipo)}: ${l.canto.hechos} de ${l.canto.total} lados.` : "";
    const van = `${deCanto}${l.total > l.de ? ` Van ${l.hechos} de ${l.total} lados${r.conteo ? ` (${r.conteo.pasaron} de ${r.conteo.de} piezas completas)` : ""}.` : ""}`;
    const lista = l.lado >= l.de ? " ✔ Pieza completa." : "";
    const detalleLados = [`${lista}${van}`.trim(), detalle].filter(Boolean).join(" ") || null;
    if (!r.requerida) return { tono: "amarillo", texto: `${cuenta}, pero según la planilla no pasa por esa etapa.`, detalle: detalleLados };
    if (r.faltan?.length) return { tono: "amarillo", texto: `${cuenta}, pero no tiene escaneo de ${r.faltan.map(nombreEtapa).join(" ni ")}.`, detalle: detalleLados };
    return { tono: "verde", texto: `${cuenta}.`, detalle: detalleLados };
  }
  // QR del renglón: cuántas de la cantidad van en esta etapa
  if (r.conteo) {
    const c = r.conteo;
    if (r.ya) return { tono: "amarillo", texto: `${laPieza}: ya pasaron las ${c.de} por ${etapa}.`, detalle };
    const cuenta = `${laPieza}: ${c.pasaron} de ${c.de} en ${etapa}`;
    if (!r.requerida) return { tono: "amarillo", texto: `${cuenta}, pero según la planilla no pasa por esa etapa.`, detalle };
    if (r.faltan?.length) return { tono: "amarillo", texto: `${cuenta}, pero no tiene escaneo de ${r.faltan.map(nombreEtapa).join(" ni ")}.`, detalle };
    return { tono: "verde", texto: `${cuenta}.`, detalle };
  }
  if (r.ya) return { tono: "amarillo", texto: `${cual} ya estaba escaneada en ${etapa}.`, detalle };
  if (!r.requerida) return { tono: "amarillo", texto: `${cual} quedó anotada en ${etapa}, pero según la planilla no pasa por esa etapa.`, detalle };
  if (r.faltan?.length) {
    return { tono: "amarillo", texto: `${cual} pasó por ${etapa}, pero no tiene escaneo de ${r.faltan.map(nombreEtapa).join(" ni ")}.`, detalle };
  }
  return { tono: "verde", texto: `${cual} pasó por ${etapa}.`, detalle };
}

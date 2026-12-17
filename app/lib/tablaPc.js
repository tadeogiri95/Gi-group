// Tablas de Finanzas en la computadora (auditoría 17/12, N9): la primera
// columna fija al correr para el costado, los títulos fijos arriba y los
// totales siempre a la vista abajo (CSS .tabla-pc en globals.css), y un
// 📊 Excel que baja la tabla tal como se ve (las que no tenían cómo bajarse).
// Acá, las reglas sin pantalla: pasar las celdas a filas de Excel.
import { N, NB, B, nombreArchivo } from "./finanzasInformes";

// "$ 1.234,56" · "-1.234" · "(1.234,5)" · "US$ 20" · "USD 1.000" (el % queda como texto)
const NUMERO = /^(\()?\s*(-|−)?\s*(?:US\$|USD|\$)?\s*(-|−)?\s*(\d{1,3}(?:\.\d{3})+|\d+)(,\d+)?\s*(\))?$/;

/** El número de un texto con formato argentino, o null si no es un número. */
export function numeroDeTexto(texto) {
  const s = String(texto ?? "").replace(/\u00a0/g, " ").trim();
  const m = NUMERO.exec(s);
  if (!m) return null;
  if (Boolean(m[1]) !== Boolean(m[6])) return null;
  const n = Number(`${m[4].replace(/\./g, "")}${m[5] ? `.${m[5].slice(1)}` : ""}`);
  const negativo = Boolean(m[1]) || Boolean(m[2]) || Boolean(m[3]);
  return negativo ? -n : n;
}

/**
 * Las filas de la hoja de Excel a partir de las celdas de la tabla.
 * @param {{ seccion: "thead"|"tbody"|"tfoot", total?: boolean, celdas: { texto: string, colspan?: number }[] }[]} filas
 */
export function filasExcel(filas = []) {
  return filas.map((f) => {
    const negrita = f.seccion !== "tbody" || f.total;
    const out = [];
    for (const c of f.celdas || []) {
      const texto = String(c.texto ?? "").replace(/\s+/g, " ").trim();
      const n = f.seccion === "thead" ? null : numeroDeTexto(texto);
      out.push(n === null ? (negrita && texto ? B(texto) : texto) : negrita ? NB(n) : N(n));
      for (let i = 1; i < (Number(c.colspan) || 1); i++) out.push("");
    }
    return out;
  });
}

/** El informe para descargarInforme (solo Excel). */
export function informeTabla(titulo, filas) {
  return {
    titulo: nombreArchivo(titulo),
    html: () => "",
    hojas: () => [{ nombre: String(titulo || "Tabla").slice(0, 31), filas: filasExcel(filas) }],
  };
}

/** Lee una tabla de la pantalla (DOM) → filas con sus celdas. */
export function celdasDeTabla(tabla) {
  if (!tabla) return [];
  const out = [];
  for (const seccion of ["thead", "tbody", "tfoot"]) {
    for (const tr of tabla.querySelectorAll(`:scope > ${seccion} > tr`)) {
      out.push({
        seccion,
        total: tr.hasAttribute("data-total"),
        celdas: [...tr.children].map((c) => ({ texto: c.textContent || "", colspan: c.colSpan || 1 })),
      });
    }
  }
  return out;
}

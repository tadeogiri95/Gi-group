// app/lib/finanzasCierrePasos.js — A7 de la auditoría del 17/12: cerrar el mes
// guiado. Antes de "🔒 Cerrar el mes" (Finanzas → 📆 Devengamiento), Gypi
// muestra los pasos con su estado y un botón a donde se arregla cada uno:
//   1. 🏦 Extractos del banco subidos hasta fin de mes (solo los bancos que
//      tuvieron movimientos en el mes);
//   2. 📋 Nada "para revisar" con fecha del mes (Mi caja, entregas estimadas…);
//   3. 🧾 Lo que se carga todos los meses, cargado ("Falta este mes" vacío);
//   4. 🧹 Asientos para ordenar en cero (pagos sin factura, gastos que se
//      devengan pagados directo, repetidos con el libro);
//   5. 👷 Sueldos del mes liquidados (si la empresa liquida en Gypi).
// Ninguno frena el cierre: con pasos pendientes el botón dice "Cerrar igual".
// Sin migración. Datos de /api/finanzas/cierre-pasos.
import { finDeMes } from "./finanzasGastos";
import { nombreMes } from "./finanzasMeses";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** Días de margen para el extracto (fin de semana o feriado al final del mes). */
export const DIAS_MARGEN = 3;

const normal = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const restarDias = (f, d) => new Date(Date.parse(`${f}T12:00:00Z`) - d * 86400000).toISOString().slice(0, 10);
const plural = (n, uno, varios) => (n === 1 ? uno : varios.replace("N", String(n)));
const fechaDm = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : "");

/** El mes anterior ("2026-01" → "2025-12"). */
export function mesAnterior(mes) {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

/** Hasta qué día tiene que llegar el extracto: fin de mes (o hoy, si el mes no terminó) menos el margen. */
export function hastaExtracto(mes, hoy) {
  const fin = finDeMes(mes);
  return restarDias(fin > hoy ? hoy : fin, DIAS_MARGEN);
}

/**
 * ¿La liquidación es de ese mes? Por el período escrito ("Noviembre 2026",
 * "nov 2026", "11/2026", "2026-11").
 */
export function esDelMes(periodo, mes) {
  const p = normal(periodo);
  const [a, m] = mes.split("-");
  const nombre = MESES[Number(m) - 1];
  const palabras = p.split(/[^a-z0-9]+/).filter(Boolean);
  if (palabras.includes(a) && (palabras.includes(nombre) || palabras.includes(nombre.slice(0, 3)) || (nombre === "septiembre" && palabras.includes("setiembre")))) return true;
  // Con números: "11/2026", "2026-11" (el mes como palabra suelta, no "1" dentro de "11")
  return palabras.includes(a) && (palabras.includes(m) || palabras.includes(String(Number(m))));
}

/**
 * Los pasos del cierre.
 * @param {{ mes: string, hoy: string, bancos?: { cuenta: string, nombre: string, movimientos: number, hasta: string|null }[],
 *   paraRevisar?: number, falta?: number|null, paraOrdenar?: number, directos?: number, repetidosLibro?: number,
 *   liquidaciones?: { periodo: string, estado: string }[] }} d
 * @returns {{ id: string, icono: string, titulo: string, ok: boolean, texto: string, ir: string|null }[]}
 */
export function pasosCierre({ mes, hoy, bancos = [], paraRevisar = 0, falta = null, paraOrdenar = 0, directos = 0, repetidosLibro = 0, liquidaciones = [] }) {
  const pasos = [];
  const limite = hastaExtracto(mes, hoy);
  const usados = bancos.filter((b) => b.movimientos > 0);
  const atrasados = usados.filter((b) => !b.hasta || b.hasta < limite);
  pasos.push({
    id: "extractos", icono: "🏦", titulo: "Extractos del banco subidos", ok: !atrasados.length, ir: "fin-tesoreria",
    texto: !usados.length
      ? "Ningún banco tuvo movimientos en el mes."
      : atrasados.length
        ? `Falta subir el extracto de ${atrasados.map((b) => `${b.nombre} (${b.hasta ? `llega al ${fechaDm(b.hasta)}` : "nunca se subió"})`).join(", ")}.`
        : `${plural(usados.length, "El banco tiene", "Los N bancos tienen")} el extracto subido hasta fin de mes.`,
  });
  pasos.push({
    id: "revisar", icono: "📋", titulo: "Nada para revisar", ok: !paraRevisar, ir: "fin-tesoreria",
    texto: paraRevisar ? `${plural(paraRevisar, "Queda 1 movimiento", "Quedan N movimientos")} del mes para revisar (Mi caja, entregas estimadas…).` : "No queda nada del mes esperando revisión.",
  });
  if (falta !== null) {
    pasos.push({
      id: "falta", icono: "🧾", titulo: "Lo de todos los meses, cargado", ok: !falta, ir: null,
      texto: falta ? `${plural(falta, "Falta 1 cosa", "Faltan N cosas")} que se carga todos los meses: mirá "Falta este mes" en esta pantalla.` : "Está cargado todo lo que se carga todos los meses.",
    });
  }
  const ordenar = paraOrdenar + directos + repetidosLibro;
  pasos.push({
    id: "ordenar", icono: "🧹", titulo: "Asientos para ordenar en cero", ok: !ordenar, ir: null,
    texto: ordenar
      ? [paraOrdenar && plural(paraOrdenar, "1 proveedor cobró sin factura devengada", "N proveedores cobraron sin factura devengada"),
          directos && plural(directos, "1 gasto pagado directo de la caja", "N gastos pagados directo de la caja"),
          repetidosLibro && plural(repetidosLibro, "1 cargado en el libro y en Gypi", "N cargados en el libro y en Gypi")].filter(Boolean).join(" · ") + ": están arriba en esta pantalla."
      : "No queda nada para ordenar.",
  });
  const usaSueldos = liquidaciones.some((l) => l.estado !== "anulada");
  if (usaSueldos) {
    const delMes = liquidaciones.filter((l) => esDelMes(l.periodo, mes));
    const confirmada = delMes.some((l) => l.estado === "confirmada");
    pasos.push({
      id: "sueldos", icono: "👷", titulo: "Sueldos del mes liquidados", ok: confirmada, ir: "fin-sueldos",
      texto: confirmada ? `La liquidación de ${nombreMes(mes)} está confirmada.`
        : delMes.some((l) => l.estado !== "anulada") ? `La liquidación de ${nombreMes(mes)} está cargada pero sin confirmar.`
          : `Falta la liquidación de sueldos de ${nombreMes(mes)}.`,
    });
  }
  return pasos;
}

/** "Faltan 2 de 5 pasos" para el botón. */
export function resumenPasos(pasos = []) {
  const faltan = pasos.filter((p) => !p.ok).length;
  return { faltan, total: pasos.length, listo: !faltan };
}

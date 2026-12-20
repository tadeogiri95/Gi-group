// app/lib/vencimientosLegajo.js — 📅 Vencimientos en el legajo (sugerencia H2
// del manual de gerencia, 20/12; migración 246). Un tipo de documento puede
// tener vencimiento (licencia, apto médico, ART, cursos, ropa de seguridad
// entregada) y cada documento cargado, su fecha. Semáforo como en Flota:
// vencido (rojo), vence en 30 días o menos (ámbar), al día (verde), sin fecha.

export const DIAS_AVISO = 30;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const dias = (desde, hasta) => Math.round((new Date(`${hasta}T12:00:00Z`) - new Date(`${desde}T12:00:00Z`)) / 86400000);

/**
 * @param {string|null} venceEl AAAA-MM-DD
 * @param {string} hoy AAAA-MM-DD
 * @returns {{ estado: "vencido"|"pronto"|"ok"|"sin_fecha", dias: number|null, texto: string }}
 */
export function estadoVencimiento(venceEl, hoy) {
  if (!FECHA.test(String(venceEl || ""))) return { estado: "sin_fecha", dias: null, texto: "Falta la fecha de vencimiento" };
  const d = dias(hoy, venceEl);
  const fecha = venceEl.split("-").reverse().join("/");
  if (d < 0) return { estado: "vencido", dias: d, texto: `Venció el ${fecha} (hace ${-d} ${d === -1 ? "día" : "días"})` };
  if (d === 0) return { estado: "pronto", dias: 0, texto: `Vence hoy (${fecha})` };
  if (d <= DIAS_AVISO) return { estado: "pronto", dias: d, texto: `Vence el ${fecha} (en ${d} ${d === 1 ? "día" : "días"})` };
  return { estado: "ok", dias: d, texto: `Vence el ${fecha}` };
}

/** ¿Es una fecha válida para guardar (o vacía para borrarla)? */
export const fechaVencimientoValida = (v) => v === null || (FECHA.test(String(v)) && !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()));

/**
 * Lo que hay que mirar: documentos vencidos, por vencer y sin fecha, de los
 * tipos con vencimiento. Solo el último documento cargado de cada tipo.
 * @param {{ emp: object, detalle: { tipo: object, docs: object[] }[] }[]} cumplimiento
 */
export function resumenVencimientos(cumplimiento = [], hoy) {
  const out = { vencidos: [], pronto: [], sin_fecha: [] };
  for (const { emp, detalle } of cumplimiento) {
    for (const { tipo, docs } of detalle || []) {
      if (!tipo?.vence || !docs?.length) continue;
      const e = estadoVencimiento(docs[0].vence_el, hoy);
      const fila = { empleado: emp.nombre, tipo: tipo.nombre, ...e };
      if (e.estado === "vencido") out.vencidos.push(fila);
      else if (e.estado === "pronto") out.pronto.push(fila);
      else if (e.estado === "sin_fecha") out.sin_fecha.push(fila);
    }
  }
  out.vencidos.sort((a, b) => a.dias - b.dias);
  out.pronto.sort((a, b) => a.dias - b.dias);
  return out;
}

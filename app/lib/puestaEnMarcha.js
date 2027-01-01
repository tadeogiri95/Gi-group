// app/lib/puestaEnMarcha.js — 🚀 "Puesta en marcha" en el Inicio del titular
// (auditoría 01/01/2027, cambio 3). Junta en una sola lista lo que ya está
// hecho en Gypi pero todavía no se prendió o no se hizo, cada cosa con su
// estado y a dónde ir. La tarjeta se va vaciando sola: cuando todo está
// listo, no se ve más. Sin migración: lee lo que ya existe.
//
// Reglas (cada renglón queda "listo" cuando):
//   celulares   hay al menos 1 celular fijo por puesto activo
//   avisos      el 80 % o más del personal activo recibe avisos al celular
//   aviso12     el aviso de las 12 al supervisor está prendido
//   perfil      "Aplicar el perfil del puesto" está prendido (Accesos)
//   esencial    alguien de la oficina, además del titular, usa "Lo esencial"
//   negativos   no queda ningún artículo activo con stock en negativo
//   cierre      los 2 meses anteriores al actual están cerrados en Finanzas
//   cuit        el 80 % o más de los clientes activos tiene CUIT
// Lo que no se pudo leer (módulo apagado, tabla que falta) no se muestra.

export const META_AVISOS = 0.8;
export const META_CUIT = 0.8;

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1] || mes;

/** Los 2 meses anteriores al de `hoy` ("AAAA-MM-DD"), del más viejo al más nuevo. */
export function mesesACerrar(hoy) {
  let y = Number(hoy.slice(0, 4));
  let m = Number(hoy.slice(5, 7));
  const out = [];
  for (let i = 0; i < 2; i++) {
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
    out.unshift(`${y}-${String(m).padStart(2, "0")}`);
  }
  return out;
}

const plural = (n, uno, varios) => (n === 1 ? uno : varios.replace("N", String(n)));
const unir = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);

/**
 * Los renglones de la tarjeta. Cada dato en null = no se pudo leer → sin renglón.
 * @param {object} d
 * @param {number|null} d.celulares   celulares fijos por puesto activos
 * @param {{ con: number, total: number }|null} d.avisos  personas activas con celular anotado
 * @param {boolean|null} d.aviso12
 * @param {boolean|null} d.perfil
 * @param {{ con: number, total: number }|null} d.esencial  oficina sin el titular
 * @param {number|null} d.negativos
 * @param {{ cerrados: string[] }|null} d.cierre  meses ("AAAA-MM") cerrados
 * @param {{ con: number, total: number }|null} d.cuit
 * @param {string} hoy "AAAA-MM-DD"
 */
export function armarPuestaEnMarcha(d, hoy) {
  const r = [];
  const sumar = (x) => r.push(x);
  if (d.celulares != null) sumar({
    id: "celulares", icono: "📱", listo: d.celulares > 0, ir: "equipo",
    titulo: "Celular fijo en cada puesto",
    texto: d.celulares > 0 ? plural(d.celulares, "1 celular de puesto activo", "N celulares de puesto activos")
      : "Ningún puesto tiene su celular: el operario escanea sin usuario ni clave. Se activa en Equipo → Más acciones.",
  });
  if (d.avisos) {
    const { con, total } = d.avisos;
    sumar({
      id: "avisos", icono: "🔔", listo: total > 0 && con / total >= META_AVISOS, ir: "equipo:uso",
      titulo: "Avisos al celular",
      texto: `${con} de ${total} personas reciben los avisos de Gypi. Imprimí las tarjetas QR en Equipo → Uso de Gypi.`,
    });
  }
  if (d.aviso12 != null) sumar({
    id: "aviso12", icono: "⏰", listo: d.aviso12, ir: "equipo:uso",
    titulo: "Aviso de las 12 al supervisor",
    texto: d.aviso12 ? "Prendido: si una etapa no escaneó a la mañana, le avisa a su supervisor." : "Apagado: prendelo en Equipo → Uso de Gypi.",
  });
  if (d.perfil != null) sumar({
    id: "perfil", icono: "🔐", listo: d.perfil, ir: "config:accesos",
    titulo: "Cada uno ve lo de su puesto",
    texto: d.perfil ? "\"Aplicar el perfil del puesto\" está prendido." : "\"Aplicar el perfil del puesto\" está apagado: hoy todos los de la oficina con rol Dueño ven Finanzas y Sueldos. Se prende en Accesos.",
  });
  if (d.esencial) {
    const { con, total } = d.esencial;
    sumar({
      id: "esencial", icono: "🧭", listo: con > 0 || total === 0, ir: "config:privacidad",
      titulo: "\"Lo esencial\" para la oficina",
      texto: `${con} de ${total} personas de la oficina lo usan. Cada uno lo prende en su Mi cuenta: ve solo las pantallas de todos los días.`,
    });
  }
  if (d.negativos != null) sumar({
    id: "negativos", icono: "🧯", listo: d.negativos === 0, ir: "inventario:stock-a-revisar", filtro: "revisar:negativos",
    titulo: "Stock sin negativos",
    texto: d.negativos === 0 ? "Ningún artículo en negativo." : `${plural(d.negativos, "1 artículo", "N artículos")} en negativo. Contalos con "Corregir varios juntos".`,
  });
  if (d.cierre) {
    const faltan = mesesACerrar(hoy).filter((m) => !d.cierre.cerrados.includes(m));
    sumar({
      id: "cierre", icono: "📕", listo: faltan.length === 0, ir: "finanzas:fin-cierre",
      titulo: "Meses cerrados en Finanzas",
      texto: faltan.length === 0 ? "Los últimos 2 meses están cerrados." : `Falta cerrar ${unir(faltan.map(nombreMes))}. Con el mes cerrado, sus informes ya no cambian.`,
    });
  }
  if (d.cuit) {
    const { con, total } = d.cuit;
    sumar({
      id: "cuit", icono: "🪪", listo: total === 0 || con / total >= META_CUIT, ir: "finanzas:fin-sos",
      titulo: "CUIT de los clientes",
      texto: `${con} de ${total} clientes tienen CUIT. Se completa solo al subir el archivo de ventas del S.O.S.`,
    });
  }
  return r;
}

/** Cuántos están listos, para el título. */
export function resumenPuestaEnMarcha(renglones) {
  return { listos: renglones.filter((x) => x.listo).length, total: renglones.length };
}

// app/lib/ayudaPantallas.js — Ayuda corta arriba de cada pantalla (29/12,
// punto 2 del plan para simplificar Gypi; pedido de Tadeo). Dos líneas: para
// qué sirve y qué mirar primero. Reemplaza al manual justo donde uno se traba.
// Solo las pantallas de "Lo esencial" (app/lib/modoEsencial.js); las vistas de
// Órdenes de trabajo llevan la suya (clave "ot-<vista>").

export const AYUDA_PANTALLAS = {
  // Producción
  panel: { para: "La foto de la semana, con semáforo, contra las 4 semanas anteriores.", mira: "Empezá por lo rojo. Si un número no te cierra, tocá «¿Cómo se calcula?»." },
  planificacion: { para: "Acá se arma el plan de la semana: qué OT entran, en qué orden y cuánta carga tiene cada proceso.", mira: "Seguí los pasos 1 a 4. La planta ve el plan nuevo recién cuando tocás Confirmar." },
  reportes: { para: "Cómo vamos: hoy, esta semana y este mes, y los informes de cada área.", mira: "Empezá por Semana y lo que esté en rojo. En Producción, la nota sobre 10 y las OT más atrasadas." },
  "ot-lista": { para: "Todas las OT con su estado.", mira: "Buscá una OT y tocá la fila: ves el avance de cada etapa y si está en pausa." },
  "ot-tablero": { para: "El plan de producción que ve la planta: qué toca hoy en cada etapa.", mira: "Fijate que esté el material de lo que toca hoy." },
  "ot-etapas": { para: "En qué etapa está cada OT hoy.", mira: "Mirá primero las que dicen ⏳ esperando: el problema está en la etapa siguiente, no en la OT." },
  "ot-gantt": { para: "Cuándo empieza y termina cada OT, en producción y en instalación.", mira: "Rojo = termina después de su fecha. En 🔔 Avisos anotá por qué se corrió." },
  "ot-obra": { para: "Lo que cuentan los instaladores desde cada obra.", mira: "Leé los de hoy y los que avisan un problema." },
  // Logística
  "log-reparto": { para: "Quién va en cada vehículo hoy, quién maneja y a qué obras.", mira: "Completalo en la reunión de la mañana. Al guardar, Gypi arma solo los viajes." },
  "log-viajes": { para: "Los viajes con sus paradas y cómo van.", mira: "Los que salen del Reparto del día se arman solos; los cargados a mano no se tocan." },
  // Materiales
  stock: { para: "Cuánto hay de cada material.", mira: "Buscá por nombre o código y tocá un artículo para ver su ficha y sus movimientos." },
  compras: { para: "Lo que hay que pedir y las órdenes de compra.", mira: "Empezá por lo que falta pedir para las OT de esta semana." },
  // Mantenimiento
  flota: { para: "Los vehículos, sus vencimientos y sus services.", mira: "Mirá primero las alertas: papeles vencidos o services atrasados." },
  maquinaria: { para: "Las máquinas, su mantenimiento preventivo y las fallas.", mira: "Mirá primero las máquinas paradas y las fallas sin arreglar." },
};

const CLAVE = "gi-ayuda-cerrada";

/** Las ayudas que la persona cerró en este aparato. */
export function ayudasCerradas() {
  try { const v = JSON.parse(localStorage.getItem(CLAVE) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Cierra (o vuelve a abrir) la ayuda de una pantalla. Devuelve la lista nueva. */
export function marcarAyuda(id, cerrada) {
  const antes = ayudasCerradas().filter((x) => x !== id);
  const lista = cerrada ? [...antes, id] : antes;
  try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch { /* sin almacenamiento */ }
  return lista;
}

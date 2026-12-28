// app/lib/inicioPorPuesto.js — El Inicio del personal según su puesto (28/12,
// cambio 15 del plan de integración). Cada persona ve primero los botones que
// sirven para el área de su puesto; el resto queda atrás de "Ver todas las
// opciones". Sin puesto, o con un área que no se reconoce, se ve todo como
// antes. Lo que depende de algo suyo (sus viajes, su caja, lo que tiene a
// cargo, su vehículo, el conteo del día, sus planillas, Presupuestos de
// Diseño) se ve siempre: no pasa por acá.

/** Los botones del Inicio que se pueden filtrar. */
export const BOTONES_INICIO = ["escanear", "terminar", "piezas", "pdf", "retirar", "placas", "carga", "falla"];

const POR_GRUPO = {
  planta: ["escanear", "terminar", "piezas", "pdf", "retirar", "placas", "falla"],
  logistica: ["carga", "piezas", "pdf", "retirar", "falla"],
  instalacion: ["pdf", "piezas", "retirar", "falla"],
  diseno: ["pdf", "piezas"],
  comercial: ["pdf", "piezas"],
  compras: ["retirar", "pdf", "piezas"],
  mantenimiento: ["falla", "retirar", "pdf"],
};

const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** El grupo de botones que le corresponde por el nombre del área (y del puesto). */
export function grupoDePuesto({ area = "", puesto = "", es_instalador = false } = {}) {
  if (es_instalador || /instala/.test(norm(puesto))) return "instalacion";
  const a = norm(area);
  if (/produc|planta|fabrica/.test(a)) return "planta";
  if (/logist|deposit|expedic/.test(a)) return "logistica";
  if (/disen|tecnic|dyt|proyect/.test(a)) return "diseno";
  if (/comercial|venta/.test(a)) return "comercial";
  if (/compra|abastec/.test(a)) return "compras";
  if (/manten/.test(a)) return "mantenimiento";
  return null;
}

/**
 * Los botones que se ven de entrada, o null si se ve todo.
 * mio: { puesto, area, etapa_codigo } de GET /api/puestos/mio.
 */
export function botonesDelPuesto(mio, { es_instalador = false } = {}) {
  if (!mio?.puesto && !es_instalador) return null;
  const grupo = grupoDePuesto({ area: mio?.area, puesto: mio?.puesto, es_instalador });
  if (!grupo) return null;
  const set = new Set(POR_GRUPO[grupo]);
  // Placas cortadas: en planta, solo el corte (o si el puesto no tiene etapa)
  if (grupo === "planta" && mio?.etapa_codigo && !/corte|seccion|escuadr/.test(norm(mio.etapa_codigo))) set.delete("placas");
  return set;
}

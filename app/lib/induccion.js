// app/lib/induccion.js — 🎓 Inducción por puesto (sugerencia H1 del manual de
// gerencia, 20/12; migración 247; /api/induccion). Cada persona nueva tiene un
// checklist según su puesto con lo que tiene que aprender en Gypi y dónde está
// en el Manual del empleado (elegí su puesto arriba del manual). El jefe tilda
// lo que ya sabe y lo firma en la primera semana.

const P = (id, texto) => ({ id, texto });

/** Lo que aprende todo el mundo, primero. */
const COMUNES = [
  P("entrar", "Entrar a Gypi con su código y elegir PIN o contraseña"),
  P("instalar", "Instalar Gypi en el celular (tarjeta Instalar Gypi del Inicio)"),
  P("fichar", "Fichar entrada y salida, y qué pasa si llega tarde"),
  P("pedir", "Pedir permisos, vacaciones u horas extra (botón Pedir)"),
  P("avisos", "Dónde ver sus avisos y a quién preguntar"),
];

export const PLANTILLAS = {
  operario: { nombre: "Operario de planta", pasos: [
    P("tarea", "Empezar y terminar una tarea en su OT"),
    P("retirar", "Retirar material con la OT (o el motivo si no es para una OT)"),
    P("escanear", "Escanear piezas en su puesto"),
    P("falla", "Avisar una falla de máquina"),
    P("defecto", "Cargar un defecto o algo que salió mal (está bien registrarlo)"),
  ] },
  chofer: { nombre: "Chofer", pasos: [
    P("viajes", "Ver sus viajes del día"),
    P("paradas", "Cargar cada parada y hacer firmar el remito"),
    P("vehiculo", "Avisar una falla del vehículo"),
    P("combustible", "Cargar el combustible"),
  ] },
  instalador: { nombre: "Instalador", pasos: [
    P("instalaciones", "Ver sus instalaciones de la semana"),
    P("avance", "Cargar el avance y las fotos de la obra"),
    P("acta", "Hacer firmar el acta de instalación"),
    P("pendientes", "Anotar lo que quedó pendiente en la obra"),
  ] },
  diseno: { nombre: "Diseño", pasos: [
    P("planillas", "Abrir Mis planillas y el Plan de trabajo"),
    P("piezas", "Pasar las piezas desde Drive (Diseño y Técnica)"),
    P("presupuesto", "Armar un presupuesto en el Presupuestero"),
  ] },
  mantenimiento: { nombre: "Mantenimiento", pasos: [
    P("mi_mant", "Ver Mi mantenimiento (lo que toca hoy)"),
    P("arreglo", "Cerrar un arreglo con lo que se hizo y los repuestos"),
    P("preventivo", "Cargar el plan preventivo de una máquina"),
  ] },
  caja: { nombre: "Responsable de caja", pasos: [
    P("saldo", "Ver el saldo de Mi caja"),
    P("gaste", "Cargar un gasto con la foto del ticket (Gasté)"),
    P("recibi", "Cargar la plata que entra (Recibí plata)"),
  ] },
  oficina: { nombre: "Oficina", pasos: [
    P("buscar", "Buscar cualquier cosa con la 🔍 (o Ctrl + K)"),
    P("decidir", "Revisar Para decidir hoy cada mañana"),
    P("registrar", "Cargar con ➕ Registrar"),
  ] },
};
export const ID_PLANTILLAS = Object.keys(PLANTILLAS);
const MANUAL = P("manual", "Leyó el Manual del empleado de su puesto");

const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Lo que aprende en su puesto del catálogo (puestos de trabajo, parte 4,
 * 21/12): el campo "Inducción" de la ficha del puesto. Cada renglón es un
 * paso; su id sale del texto, así lo ya tildado sigue tildado aunque se
 * cambie el orden.
 */
export function pasosDePuesto(puesto) {
  const vistos = new Set();
  return (Array.isArray(puesto?.induccion) ? puesto.induccion : [])
    .map((t) => String(t || "").trim()).filter(Boolean)
    .map((texto) => P(`pu_${sinTildes(texto).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}`, texto))
    .filter((p) => p.id !== "pu_" && !vistos.has(p.id) && vistos.add(p.id));
}

/** Todos los pasos de una plantilla: los comunes (sin "fichar" si la empresa apagó el Fichaje), los del puesto (y los de su puesto del catálogo) y el manual. */
export function pasosDe(plantilla, extra = [], { sinFichaje = false } = {}) {
  return [...COMUNES.filter((p) => !(sinFichaje && p.id === "fichar")), ...(PLANTILLAS[plantilla]?.pasos || []), ...extra, MANUAL];
}

/**
 * La plantilla que se propone para una persona (se puede cambiar). Con el
 * puesto del catálogo, también por su área ("Instalación", "Diseño y Técnica"…).
 */
export function plantillaPropuesta(emp = {}, { area = "", puesto = "" } = {}) {
  if (emp.es_instalador) return "instalador";
  if (emp.es_mantenimiento) return "mantenimiento";
  const a = sinTildes(area || emp.area);
  const p = sinTildes(puesto);
  if (/^instala/.test(a)) return "instalador";
  if (/^mantenim/.test(a)) return "mantenimiento";
  if (/chofer/.test(p)) return "chofer";
  if (/caja/.test(p)) return "caja";
  if (/^(disen|tecnic)/.test(a)) return "diseno";
  if (emp.rol === "operativo") return "operario";
  return "oficina";
}

/** Cuánto lleva: hechos de total, y si ya la firmó el jefe. */
export function avance(fila, plantilla, extra = [], opciones = {}) {
  const pasos = pasosDe(plantilla, extra, opciones);
  const hechos = pasos.filter((p) => fila?.pasos?.[p.id]).length;
  return { hechos, total: pasos.length, completa: hechos === pasos.length, firmada: !!fila?.firmada_at };
}

/** Días desde que entró a Gypi (para mostrar primero a los nuevos). */
export const NUEVO_DIAS = 60;
export function esNuevo(emp, hoy) {
  const alta = String(emp?.created_at || "").slice(0, 10);
  if (!alta) return false;
  return (new Date(`${hoy}T12:00:00Z`) - new Date(`${alta}T12:00:00Z`)) / 86400000 <= NUEVO_DIAS;
}

// app/lib/identidadModulos.js — Un ícono y un color por módulo (manual de
// gerencia, D1, 20/12), los mismos del manual: la gente reconoce el módulo
// por el color antes de leer. Los colores son variables de app/globals.css
// (--color-mod-*); la clase "mod-<id>" deja el color del módulo en --mod y
// las clases mod-barra / mod-activo / mod-icono lo usan (menú de la
// computadora, barra de abajo y título de cada módulo).

export const IDENTIDAD_MODULOS = {
  presupuestos: { nombre: "Comercial", icono: "🧮", clase: "mod-comercial" },
  proyectos: { nombre: "Producción", icono: "🏭", clase: "mod-produccion" },
  inventario: { nombre: "Materiales", icono: "📦", clase: "mod-materiales" },
  logistica: { nombre: "Logística", icono: "🚚", clase: "mod-logistica" },
  finanzas: { nombre: "Finanzas", icono: "💰", clase: "mod-finanzas" },
  mantenimiento: { nombre: "Mantenimiento", icono: "🔧", clase: "mod-mantenimiento" },
  personal: { nombre: "Personal", icono: "👥", clase: "mod-personal" },
  config: { nombre: "Más", icono: "⚙️", clase: "mod-config" },
};

// Pantallas que no son un botón de gestión pero son de un módulo
const ALIAS = { equipo: "personal", solicitudes: "personal", "mis-sols": "personal", empresa: "config", cuenta: "config", instalaciones: "proyectos" };

/** La identidad de un módulo (o de una pantalla suya), o null. */
export function identidadModulo(id) {
  return IDENTIDAD_MODULOS[id] || IDENTIDAD_MODULOS[ALIAS[id]] || null;
}

/** La clase con el color del módulo ("" si no tiene). */
export const claseModulo = (id) => identidadModulo(id)?.clase || "";

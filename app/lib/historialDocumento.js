// app/lib/historialDocumento.js — 🕓 Historial único por documento (plan de
// canales únicos, K1; 07/12).
//
// Cada documento guardaba "qué le pasó" en un lugar distinto: las operaciones
// de Finanzas y los movimientos de stock en su columna historial (199), las
// facturas sueltas, los artículos, el precio de la OT y las tareas en el
// registro de auditoría (audit_log), cada uno con su forma. Acá se juntan en
// una sola lista con la misma forma de app/lib/historialCambios.js
// ({ at, por, accion, cambios, nota }), que se ve con el mismo 🕓 Historial en
// todas las pantallas (components/BotonHistorial.jsx, GET /api/historial).
import { historialDe } from "./historialCambios";

/**
 * Los documentos con historial: de qué tabla salen, cómo se busca la fila y
 * dónde quedan sus correcciones en audit_log.
 *   clave     → la columna que lo identifica (id, sku, ot)
 *   select    → lo que se lee de la fila
 *   audit     → { entidad, porEmpleado? } (porEmpleado: el audit va por empleado
 *               y la tarea se reconoce por datos_despues.tarea_id)
 */
export const DOCUMENTOS_HISTORIAL = {
  operacion:      { nombre: "operación",        tabla: "fin_operaciones",     clave: "id",  select: "id,created_at,cargada_por_nombre,anulada_at,anulada_por_nombre,historial" },
  movimiento:     { nombre: "movimiento",       tabla: "movimientos_stock",   clave: "id",  select: "id,created_at,empleado_nombre,anulado,anulado_at,historial" },
  factura_suelta: { nombre: "factura",          tabla: "facturas_sueltas",    clave: "id",  select: "id,created_at,cargada_por_nombre,anulada_at,anulada_por_nombre", audit: { entidad: "factura_suelta" } },
  articulo:       { nombre: "artículo",         tabla: "articulos_stock",     clave: "sku", select: "sku,created_at", audit: { entidad: "articulos_stock" } },
  precio_ot:      { nombre: "precio de la OT",  tabla: "precios_ot",          clave: "ot",  select: "ot,created_at", audit: { entidad: "precios_ot" } },
  tarea:          { nombre: "tarea",            tabla: "registro_actividades", clave: "id", select: "id,empleado_id,created_at", audit: { entidad: "registro_actividades", porEmpleado: true } },
};

const ID = /^\d{1,18}$/;
const SKU = /^[\w.\-/ ]{1,80}$/;
const OT = /^[\w.\-/ ]{1,40}$/;

/** ¿Es un id válido para ese documento? */
export function idValido(doc, id) {
  const d = DOCUMENTOS_HISTORIAL[doc];
  if (!d) return false;
  const v = String(id ?? "").trim();
  if (d.clave === "id") return ID.test(v);
  if (d.clave === "sku") return SKU.test(v);
  return OT.test(v);
}

/** Lo que no se muestra como cambio (marcas internas). */
const OCULTOS = new Set(["metodo", "motivo", "tarea_id", "fecha_tarea", "empresa_id", "updated_at", "correcciones_app"]);

/**
 * Una fila de audit_log como entrada de historial.
 * @param {{ created_at: string, actor_id?: string, accion?: string, datos_antes?: object, datos_despues?: object }} f
 * @param {Map<string, string>} nombres actor_id → nombre
 */
export function entradaDeAudit(f, nombres = new Map()) {
  const antes = f?.datos_antes && typeof f.datos_antes === "object" ? f.datos_antes : {};
  const bruto = f?.datos_despues && typeof f.datos_despues === "object" ? f.datos_despues : {};
  // El cambio de OT guarda { metodo, campos }
  const despues = bruto.campos && typeof bruto.campos === "object" ? bruto.campos : bruto;
  const claves = [...new Set([...Object.keys(antes), ...Object.keys(despues)])].filter((k) => !OCULTOS.has(k));
  const cambios = claves
    .filter((k) => k in despues && JSON.stringify(antes[k] ?? null) !== JSON.stringify(despues[k] ?? null))
    .map((k) => ({ campo: k, antes: antes[k] ?? null, despues: despues[k] ?? null }));
  const anulada = /anulad/.test(String(f?.accion || ""));
  return {
    at: f?.created_at || null,
    por: (f?.actor_id && nombres.get(String(f.actor_id))) || null,
    accion: anulada ? "anulada" : "corregida",
    cambios,
    ...(bruto.motivo ? { nota: String(bruto.motivo).slice(0, 200) } : {}),
  };
}

/** Las filas de audit de esa tarea (el audit de tareas va por empleado). */
export function auditDeTarea(filas = [], id) {
  return filas.filter((f) => String(f?.datos_despues?.tarea_id ?? "") === String(id));
}

/**
 * Todo lo que le pasó al documento, del más viejo al más nuevo.
 * @param {{ doc: string, fila: object|null, audit?: object[], nombres?: Map<string, string> }} d
 */
export function armarHistorialDocumento({ doc, fila, audit = [], nombres = new Map() }) {
  if (!fila) return [];
  const anuladaAt = fila.anulada_at || (fila.anulado ? fila.anulado_at : null) || null;
  const base = historialDe(fila, {
    anuladaAt,
    anuladaPor: fila.anulada_por_nombre || null,
    cargadaPor: fila.cargada_por_nombre || fila.empleado_nombre || null,
  });
  const delAudit = (doc === "tarea" ? auditDeTarea(audit, fila.id) : audit).map((f) => entradaDeAudit(f, nombres))
    // La anulación ya sale de la fila
    .filter((h) => !(h.accion === "anulada" && anuladaAt));
  return [...base, ...delAudit].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

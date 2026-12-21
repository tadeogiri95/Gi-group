// app/lib/finanzasContable.js — Qué hace Administración contable en Finanzas
// (P1 del manual de gerencia, 20/12, migración 248).
//
// Separar quién carga y quién paga: una persona de Administración que el
// titular tilda en Más → 🔐 Accesos carga facturas y gastos (sin pagarlos),
// cobros de clientes, extractos y arma órdenes de pago; no registra pagos, no
// anula ni corrige lo de otros, no toca la configuración ni el cierre. El Dueño
// aprueba con un toque. Cada operación queda con quién la cargó
// (cargada_por_nombre).
//
// Este archivo no habla con la base (lo usan las rutas y la app).

/** Las pantallas de Finanzas que ve (las demás no le aparecen). */
// Parte 2 (20/12): también las órdenes de pago (las arma y las manda, no las
// paga) y Cajas y bancos (sube los extractos)
export const PANTALLAS_CONTABLE = ["fin-pagos", "fin-tesoreria", "fin-cuentas"];

/** Las acciones que le abre cada ruta (las demás: "lo hace el Dueño"). */
export const ACCIONES_CONTABLE = {
  operaciones: ["crear", "gasto", "comprobantes", "leer_gasto", "proveedor_nuevo", "reimputar_ver"],
  proveedores: ["compra"],
  clientes: ["crear", "editar", "cobrar", "ver_cobro"],
  // Parte 2: arma, manda al CFO y adjunta; pagar, marcar pagada, anular y corregir, el Dueño
  pagos: ["crear", "mandar", "adjuntos", "comprobante", "resumen_crear", "resumen_mandar"],
  // El extracto se lee (multipart) y se confirma: es lo que el banco ya hizo. Deshacer una carga, el Dueño
  banco: ["leer", "confirmar", "aprender"],
  tesoreria: [],
};

/** ¿La puede hacer? (el Dueño, todo) */
export function accionContable(ruta, accion, sesion) {
  if (!sesion?.fin_carga) return true;
  return (ACCIONES_CONTABLE[ruta] || []).includes(accion);
}

/** ¿Es una caja o un banco? (las de Tesorería y todo el rubro 01.01.01) */
export const esCajaOBanco = (cuenta, cajas = new Set()) => !!cuenta && (cajas.has(cuenta) || String(cuenta).startsWith("01.01.01."));

/**
 * ¿Saca plata de una caja o un banco? Administración contable no puede: eso
 * es pagar, y lo hace el Dueño (aprobando la orden de pago).
 */
export function sacaPlata(op, cajas = new Set()) {
  return esCajaOBanco(op?.cuenta_haber, cajas);
}

export const MENSAJE_SACA_PLATA = "Administración contable no registra pagos: armá una orden de pago y el Dueño la aprueba.";

// ─── Parte 3: el Dueño aprueba ──────────────────────────────────────────────
// La orden que arma Administración contable queda marcada (generado.armada =
// "contable", sin migración). Al Dueño le aparece en Para decidir hoy y arriba
// de Órdenes de pago con ✅ Aprobar y pagar: un toque registra el pago.

export const MARCA_ARMADA = "contable";

/** ¿La armó Administración contable y espera al Dueño? */
export const esperaAlDueno = (o) => o?.generado?.armada === MARCA_ARMADA && !["pagada", "anulada"].includes(o?.estado);

/** Las que esperan al Dueño, las más viejas primero. */
export const ordenesParaAprobar = (ordenes = []) => ordenes.filter(esperaAlDueno).sort((a, b) => Number(a.numero || a.id) - Number(b.numero || b.id));

export const textoParaAprobar = (n) => (n === 1
  ? "1 orden de pago que armó Administración: aprobala y se paga"
  : `${n} órdenes de pago que armó Administración: aprobalas y se pagan`);

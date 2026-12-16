// app/lib/moverStock.js — 📦 Mover stock: el catálogo único de movimientos de
// stock (plan de canales únicos, etapa Stock, S2; 07/12).
//
// Como ➕ Cargar en Finanzas: cada movimiento tiene un solo formulario y todas
// las pantallas abren el mismo catálogo, con lo que ya se sabe (el artículo de
// su ficha, la OT de su detalle). Los formularios son los de siempre:
//   retiro, devolucion → Retirar material (de a un artículo, con el QR)
//   placas             → Placas cortadas (sin OT; la oficina las asigna)
//   consumo_ot         → Material de una OT (herrajes y accesorios en tanda)
//   conteo             → Contar stock (15/12, parte 2 del plan de inventario):
//                        se anota lo contado y Gypi ajusta solo
//   tanda, ingreso, ajuste, remito → la carga por tanda de Movimientos (oficina)
// Todo termina en el motor único de movimientos (app/lib/stockMotor.js).

export const DOCUMENTOS_STOCK = {
  retiro:     { id: "retiro",     icono: "📦", nombre: "Retiro",               detalle: "Sacás material para una OT, de a un artículo (con el QR)", gestion: false },
  devolucion: { id: "devolucion", icono: "↩️", nombre: "Devolución",           detalle: "Devolvés lo que sobró", gestion: false },
  placas:     { id: "placas",     icono: "🪚", nombre: "Placas cortadas",      detalle: "Las placas que cortaste; la oficina las asigna a cada OT", gestion: false },
  consumo_ot: { id: "consumo_ot", icono: "📋", nombre: "Material de una OT",   detalle: "Los herrajes y accesorios de una OT, todos juntos", gestion: false },
  conteo:     { id: "conteo",     icono: "🔢", nombre: "Contar stock",         detalle: "Contás lo que hay en el estante y Gypi se corrige solo", gestion: false },
  tanda:      { id: "tanda",      icono: "📤", nombre: "Consumo en tanda",     detalle: "Varios artículos de una vez, o pegados desde Excel", gestion: true },
  ingreso:    { id: "ingreso",    icono: "📥", nombre: "Ingreso",              detalle: "Lo que llegó sin orden de compra (las órdenes se reciben en Compras)", gestion: true },
  remito:     { id: "remito",     icono: "📷", nombre: "Remito con foto",      detalle: "Le sacás una foto al remito y Gypi lo lee", gestion: true },
  ajuste:     { id: "ajuste",     icono: "⚖️", nombre: "Ajuste de inventario", detalle: "Corregís el stock después de contar", gestion: true },
};

/** El orden en que se muestran. */
export const ORDEN_STOCK = ["retiro", "devolucion", "placas", "consumo_ot", "conteo", "tanda", "ingreso", "remito", "ajuste"];

/** Los que van a la carga por tanda de Movimientos, con el tipo que abren (remito: la pantalla, para la foto). */
export const TIPO_TANDA = { tanda: "consumo", ingreso: "ingreso", ajuste: "ajuste", remito: null };

export const esGestionStock = (rol) => rol === "gerencial" || rol === "administrativo";

/** Los movimientos que puede cargar este rol, en orden (solo los pedidos, si se pasa la lista). */
export function documentosStock(rol, lista = null) {
  const pedidos = lista ? ORDEN_STOCK.filter((id) => lista.includes(id)) : ORDEN_STOCK;
  return pedidos.filter((id) => !DOCUMENTOS_STOCK[id].gestion || esGestionStock(rol));
}

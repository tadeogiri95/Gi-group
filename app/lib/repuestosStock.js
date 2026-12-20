// app/lib/repuestosStock.js — Repuestos de mantenimiento conectados al stock
// (manual de gerencia, P6, 20/12). Al cargar el arreglo de una máquina o de un
// vehículo se eligen los repuestos del stock: se retiran solos (retiro sin OT
// con el motivo de mantenimiento y la máquina o el vehículo en las notas, que
// hace de centro de costo) y quedan escritos en "Repuestos" del arreglo.

export const MAX_REPUESTOS = 30;

const cant = (n) => String(Math.round(Number(n) * 100) / 100).replace(".", ",");

/** Suma o cambia un repuesto de la lista (el mismo artículo no se repite). */
export function sumarRepuesto(lista, articulo, cantidad = 1) {
  const sku = String(articulo?.sku || "");
  if (!sku) return lista;
  if (lista.some((r) => r.sku === sku)) return lista.map((r) => (r.sku === sku ? { ...r, cantidad: Math.round((r.cantidad + cantidad) * 100) / 100 } : r));
  if (lista.length >= MAX_REPUESTOS) return lista;
  return [...lista, { sku, nombre: articulo.nombre || sku, unidad: articulo.unidad || "", cantidad }];
}

/** "2 × Correa A-42, 1 L × Aceite" (lo que queda escrito en el arreglo). */
export function textoRepuestos(lista = [], escrito = "") {
  const delStock = lista.filter((r) => r.cantidad > 0).map((r) => `${cant(r.cantidad)}${r.unidad ? ` ${r.unidad}` : ""} × ${r.nombre}`);
  return [...delStock, String(escrito || "").trim()].filter(Boolean).join(", ").slice(0, 1000) || null;
}

/** ¿Hay alguna cantidad mal? (vacía, cero o negativa) */
export const repuestosValidos = (lista = []) => lista.every((r) => Number.isFinite(Number(r.cantidad)) && Number(r.cantidad) > 0);

/**
 * El retiro del stock (POST /api/stock/movimientos, registrar_varios).
 * @param {{ sku: string, cantidad: number }[]} lista
 * @param {{ tipo: "maquina"|"vehiculo", nombre: string, detalle?: string }} destino
 */
export function retiroRepuestos(lista, destino) {
  const quien = destino.tipo === "vehiculo" ? "Vehículo" : "Máquina";
  return {
    accion: "registrar_varios",
    tipo: "consumo",
    renglones: lista.filter((r) => r.cantidad > 0).map((r) => ({ sku: r.sku, cantidad: Number(r.cantidad) })),
    motivo_sin_ot: destino.tipo === "vehiculo" ? "Mantenimiento de vehículos" : "Mantenimiento de máquinas",
    notas: [`${quien} ${destino.nombre}`, destino.detalle].filter(Boolean).join(" · ").slice(0, 200),
  };
}

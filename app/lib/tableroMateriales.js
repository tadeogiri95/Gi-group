// app/lib/tableroMateriales.js — B3 (auditoría 17/12): el inicio de
// Materiales como tablero. Cuatro botones grandes (Retirar, Ingresar,
// Contar, Pedir), la salud del inventario en un anillo, cuatro números de
// colores que se tocan y "Para arreglar primero": los artículos más en
// negativo y los urgentes, con su foto y una barra.
//
// Aquí solo están las reglas (sin base de datos); la pantalla es
// app/components/TableroMateriales.jsx.
import { nivelSemaforo, stockNegativo } from "./stock";
import { cantidadParaPedir } from "./carritoCompras";

const r3 = (n) => Math.round(n * 1000) / 1000;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Urgente: semáforo rojo y no está en negativo (como el filtro 🔴 Urgentes). */
export const esUrgente = (a) => nivelSemaforo(a?.semaforo) === "rojo" && !stockNegativo(a);

/** Cuántos en negativo y cuántos urgentes (solo los activos). */
export function contadoresMateriales(articulos = []) {
  let negativos = 0;
  let urgentes = 0;
  for (const a of articulos || []) {
    if (!a || a.activo === false) continue;
    if (stockNegativo(a)) negativos += 1;
    else if (esUrgente(a)) urgentes += 1;
  }
  return { negativos, urgentes };
}

/**
 * Para arreglar primero: los más en negativo (de mayor a menor) y después
 * los urgentes (al menos 2 si hay), hasta `max`. Cada uno con su barra:
 *   negativo → toda roja (hay que contarlo o cargar el ingreso).
 *   urgente  → verde lo que hay sobre lo que hay + lo que falta pedir.
 * @returns {{ sku, nombre, unidad, foto_url, tipo: "negativo"|"urgente", valor: number, texto: string, verde: number }[]}
 */
export function paraArreglarPrimero(articulos = [], max = 5) {
  const activos = (articulos || []).filter((a) => a && a.activo !== false);
  const neg = activos.filter(stockNegativo).sort((x, y) => num(x.stock) - num(y.stock));
  const urg = activos.filter(esUrgente).sort((x, y) => num(x.disponible ?? x.stock) - num(y.disponible ?? y.stock) || String(x.nombre || x.sku).localeCompare(String(y.nombre || y.sku), "es"));
  const u = (a) => (a.unidad ? ` ${a.unidad}` : "");
  const fila = (a, tipo) => {
    if (tipo === "negativo") {
      const v = r3(num(a.stock));
      return { sku: a.sku, nombre: a.nombre || a.sku, unidad: a.unidad || null, foto_url: a.foto_url || null, tipo, valor: v, texto: `${fmt(v)}${u(a)}`, verde: 0 };
    }
    const hay = Math.max(0, r3(num(a.disponible ?? a.stock)));
    const falta = cantidadParaPedir(a);
    const total = hay + falta;
    return {
      sku: a.sku, nombre: a.nombre || a.sku, unidad: a.unidad || null, foto_url: a.foto_url || null, tipo, valor: hay,
      texto: falta > 0 ? `${fmt(hay)} / ${fmt(total)}${u(a)}` : `${fmt(hay)}${u(a)}`,
      verde: total > 0 ? Math.round((hay / total) * 100) : 0,
    };
  };
  // Si hay urgentes, se guardan hasta 2 lugares para ellos (no quedan tapados por los negativos)
  const n = urg.length ? Math.min(neg.length, max - Math.min(2, urg.length)) : max;
  return [...neg.slice(0, n).map((a) => fila(a, "negativo")), ...urg.map((a) => fila(a, "urgente"))].slice(0, max);
}

function fmt(n) {
  return Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 });
}

const diaUtc = (f) => Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));

/**
 * Órdenes de compra por llegar en los próximos 7 días (o ya atrasadas):
 * enviadas o recibidas en parte, con fecha prometida.
 * @returns {{ total: number, atrasadas: number }}
 */
export function porLlegar(ordenes = [], hoy) {
  const limite = diaUtc(hoy) + 7 * 86400000;
  let total = 0;
  let atrasadas = 0;
  for (const o of ordenes || []) {
    if (!o || !["enviada", "recibida_parcial"].includes(o.estado) || !o.fecha_prometida) continue;
    const f = diaUtc(String(o.fecha_prometida).slice(0, 10));
    if (f > limite) continue;
    total += 1;
    if (f < diaUtc(hoy)) atrasadas += 1;
  }
  return { total, atrasadas };
}

/** El texto del número de conteo: "Hoy se contó" / "5 días sin contar" / "Nunca se contó". */
export function textoSinContar(dias) {
  if (dias === null || dias === undefined) return "nunca se contó";
  if (dias === 0) return "hoy se contó";
  return dias === 1 ? "día sin contar" : "días sin contar";
}

/**
 * B4 (auditoría 17/12): cómo está un artículo en la lista de Stock, para su
 * barra y el color de la cantidad.
 *   rojo  → en negativo (barra toda roja: hay que contarlo o cargar el ingreso).
 *   ambar → hay que pedir: verde lo que hay sobre lo que hay + lo que falta.
 *   verde → alcanza.
 *   gris  → en cero y sin pedido sugerido.
 * @returns {{ tono: "rojo"|"ambar"|"verde"|"gris", verde: number, texto: string }}
 */
export function estadoArticulo(a) {
  if (stockNegativo(a)) return { tono: "rojo", verde: 0, texto: "En negativo: hay que contarlo o cargar el ingreso" };
  const hay = Math.max(0, r3(num(a?.disponible ?? a?.stock)));
  const falta = cantidadParaPedir(a);
  const nivel = nivelSemaforo(a?.semaforo);
  if (falta > 0 || nivel === "rojo" || nivel === "amarillo") {
    const total = hay + falta;
    const verde = total > 0 ? Math.round((hay / total) * 100) : 0;
    return { tono: "ambar", verde, texto: falta > 0 ? `Hay ${fmt(hay)}, faltan ${fmt(falta)} para pedir` : `Hay ${fmt(hay)}, está bajo` };
  }
  if (hay > 0) return { tono: "verde", verde: 100, texto: `Hay ${fmt(hay)}, alcanza` };
  return { tono: "gris", verde: 0, texto: "No hay" };
}

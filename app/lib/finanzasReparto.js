// app/lib/finanzasReparto.js — un ingreso repartido entre varios clientes
// (07/12, pedido de Tadeo: "una misma transferencia puede ser de 1 o más
// clientes distintos"). Sin migración.
//
// Por defecto el ingreso es de un cliente al 100%. Si se reparte, cada
// cliente lleva su porcentaje y Gypi guarda una operación por cliente con su
// parte en pesos (así la cuenta corriente de cada uno queda bien). Los
// centavos que sobran del redondeo van al último.
//
// En el extracto del banco la primera parte lleva la marca del renglón
// (origen_id) y las demás la misma marca con ":p2", ":p3"…: al volver a subir
// el extracto se reconocen juntas como ese renglón y no se repiten.

export const MAX_PARTES = 20;
const SUFIJO = /:p(\d{1,2})$/;
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Número escrito con coma o punto ("33,5" → 33.5). */
export const numeroPct = (v) => {
  const n = Number(String(v ?? "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : NaN;
};

/** La marca de la parte n (la 1 es la marca del renglón). */
export function marcaParte(marca, n) {
  return n <= 1 ? String(marca) : `${marca}:p${n}`;
}

/** La marca del renglón del banco, sin el ":pN" de la parte. */
export function marcaBase(origenId) {
  return String(origenId || "").replace(SUFIJO, "");
}

/** ¿Es la parte 2, 3… de un ingreso repartido? */
export function esParte(origenId) {
  return SUFIJO.test(String(origenId || ""));
}

/** Cuánto suman los porcentajes. */
export function sumaPct(partes = []) {
  return Math.round(partes.reduce((t, p) => t + (numeroPct(p.pct) || 0), 0) * 100) / 100;
}

/**
 * Qué está mal en el reparto, en castellano ("" si está bien).
 * @param {{ cliente_id?: number|string|null, pct: number|string }[]} partes
 */
export function problemaReparto(partes = []) {
  if (!Array.isArray(partes) || partes.length < 2) return "";
  if (partes.length > MAX_PARTES) return `Hasta ${MAX_PARTES} clientes por movimiento.`;
  if (partes.some((p) => !Number(p.cliente_id))) return "Elegí el cliente de cada parte.";
  const ids = partes.map((p) => Number(p.cliente_id));
  if (new Set(ids).size !== ids.length) return "Hay un cliente repetido: juntá sus porcentajes en una sola parte.";
  if (partes.some((p) => !(numeroPct(p.pct) > 0))) return "Cada cliente tiene que llevar más de 0%.";
  const suma = sumaPct(partes);
  if (Math.abs(suma - 100) >= 0.01) return `Los porcentajes suman ${suma.toLocaleString("es-AR")}%: tienen que sumar 100%.`;
  return "";
}

/**
 * El importe de cada parte: su porcentaje del total, en centavos; lo que
 * sobra del redondeo va a la última, así la suma da justo el total.
 * @returns {number[]}
 */
export function importesReparto(total, partes = []) {
  const t = centavos(Math.abs(total));
  if (partes.length < 2) return [t];
  // En centavos enteros, para que 0,1 + 0,2 no dé 0,30000000004
  const tc = Math.round(t * 100);
  const out = partes.map((p) => Math.floor((tc * numeroPct(p.pct)) / 100 + 1e-6));
  out[out.length - 1] += tc - out.reduce((s, x) => s + x, 0);
  return out.map((c) => c / 100);
}

/**
 * Las operaciones de un ingreso repartido: la misma operación, una por
 * cliente, con su parte del importe (y del total en pesos si es en dólares).
 * @param {object} op la operación entera (total, total_ars, origen_id…)
 * @param {{ cliente_id: number, nombre: string, pct: number|string }[]} partes
 * @returns {object[]}
 */
export function operacionesRepartidas(op, partes = []) {
  if (!Array.isArray(partes) || partes.length < 2) return [op];
  const totales = importesReparto(op.total, partes);
  const usd = op.moneda === "USD" && Number(op.tipo_cambio) > 0;
  const enPesos = usd ? null : importesReparto(op.total_ars ?? op.total, partes);
  return partes.map((p, i) => {
    const total = totales[i];
    return {
      ...op,
      cliente_id: Number(p.cliente_id), proveedor_id: null, entidad: String(p.nombre || "").slice(0, 120) || null,
      neto: total, iva: 0, otros_impuestos: 0, total,
      total_ars: usd ? centavos(total * Number(op.tipo_cambio)) : enPesos[i],
      descripcion: op.descripcion ? `${op.descripcion} (${String(numeroPct(p.pct)).replace(".", ",")}%)`.slice(0, 500) : `${String(numeroPct(p.pct)).replace(".", ",")}% del ingreso`,
      origen_id: op.origen_id ? marcaParte(op.origen_id, i + 1) : op.origen_id,
    };
  });
}

/**
 * Las partes que vino a guardar la pantalla, limpias y con el nombre del
 * cliente de la lista. null si no se repartió (un solo cliente).
 * @returns {{ partes: object[] | null, error: string }}
 */
export function partesDeLista(lista, clientes = []) {
  if (!Array.isArray(lista) || lista.length < 2) return { partes: null, error: "" };
  const partes = lista.map((p) => ({ cliente_id: Number(p?.cliente_id) || null, pct: numeroPct(p?.pct) }));
  const error = problemaReparto(partes);
  if (error) return { partes: null, error };
  const porId = new Map(clientes.map((c) => [Number(c.id), c]));
  const falta = partes.find((p) => !porId.has(p.cliente_id));
  if (falta) return { partes: null, error: "Uno de los clientes ya no está en la lista: volvé a elegirlo." };
  return { partes: partes.map((p) => ({ ...p, nombre: porId.get(p.cliente_id).nombre })), error: "" };
}

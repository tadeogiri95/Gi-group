// app/lib/stockMotor.js — Motor único de movimientos de stock (plan de canales
// únicos, etapa Stock, S1; 07/12).
//
// Como el motor de Finanzas (finanzasMotor.js) para el libro: es el único lugar
// del sistema que escribe en movimientos_stock. Retiros, devoluciones, ingresos,
// ajustes, consumo de OT en tanda, placas por asignar, canto usado, remito con
// foto y factura suelta mandada al stock lo llaman. La recepción de una orden
// de compra sigue entrando por la función de la base compras_recibir (130),
// que guarda todo junto en una transacción.
//
// Lo que hace igual para todos:
//   - quién lo cargó (empleado, legajo y nombre) si la fila no lo trae;
//   - la marca contra doble envío (op_id, migración 227): un pedido que llega
//     otra vez no se graba de nuevo y responde ya: true;
//   - sin una migración que agrega columna (192 proveedor_id, 197 fecha,
//     199 historial, 227 op_id) graba sin esa columna, como antes;
//   - anular es siempre la misma marca (anulado, anulado_por, anulado_at) y
//     solo sobre lo que sigue vivo, filtrado por la empresa;
//   - avisa a las pantallas abiertas (broadcastRefresh).
import { sbGet, sbPost, sbPatch } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { faltaColumna192 } from "./elegirDeLista";
import { falta199 } from "./historialCambios";

const TABLA = "movimientos_stock";

const sinColumna = (nombre) => (err) => {
  const m = String(err?.message);
  return m.includes(nombre) && /42703|does not exist|PGRST204|schema cache/.test(m);
};

/** Sin la migración 227 no está la columna op_id. */
export const faltaColumnaOpId = sinColumna("op_id");
/** Sin la migración 197 no está la columna fecha. */
export const faltaColumnaFecha = sinColumna("fecha");

/** Otro pedido con el mismo número de operación ganó la carrera (índice único de la 227). */
export const esOpRepetida = (err) => /23505|duplicate key/.test(String(err?.message)) && /op_id/.test(String(err?.message));

/** in.("a","b") para un filtro de PostgREST, sin repetidos. */
export const enLista = (vals) => `in.(${[...new Set(vals)].map((v) => `"${String(v).replace(/["\\]/g, "")}"`).join(",")})`;

/** El número de operación de cada renglón de una tanda: "<op_id>-1", "<op_id>-2"… */
export const opIdsTanda = (opId, n) => (opId ? Array.from({ length: n }, (_, i) => `${opId}-${i + 1}`) : []);

/** Los movimientos ya grabados con esos números de operación. Sin la columna todavía, ninguno. */
export async function movimientosConOpId(sesion, opIds) {
  if (!opIds?.length) return [];
  return (await sbGet(`${TABLA}?empresa_id=eq.${sesion.empresa_id}&op_id=${encodeURIComponent(enLista(opIds))}&select=*&order=id.asc`, { sesion, silent: true, fallback: [] })) || [];
}

/** Quién carga: empleado, legajo y nombre (el nombre se busca una vez). */
export async function quienCarga(sesion) {
  const [empleado] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || []
    : [];
  return {
    empleado_id: sesion.empleado_id || null,
    legajo: Number.isInteger(sesion.legajo) ? sesion.legajo : null,
    empleado_nombre: empleado?.nombre ? String(empleado.nombre).slice(0, 120) : null,
  };
}

/** La columna que falta (por una migración sin correr) y que estas filas traen, o null. */
function columnaQueFalta(err, lista) {
  const trae = (c) => lista.some((f) => c in f);
  if (faltaColumna192(err) && trae("proveedor_id")) return "proveedor_id";
  if (faltaColumnaOpId(err) && trae("op_id")) return "op_id";
  if (faltaColumnaFecha(err) && trae("fecha")) return "fecha";
  if (falta199(err) && trae("historial")) return "historial";
  return null;
}

/**
 * Graba movimientos (una fila o una lista: la base guarda todas o ninguna).
 * opciones:
 *   opIds    → un número de operación por fila (227): si alguno ya está, no
 *              graba y devuelve ya: true con lo grabado antes.
 *   avisar   → false para no avisar a las pantallas (lo hace quien llama).
 * Devuelve { filas, ya }.
 */
export async function registrarMovimientos(sesion, filas, { opIds = [], avisar = true } = {}) {
  const una = !Array.isArray(filas);
  let lista = (una ? [filas] : filas).map((f, i) => ({ empresa_id: sesion.empresa_id, ...f, ...(opIds[i] ? { op_id: opIds[i] } : {}) }));
  if (!lista.length) return { filas: [], ya: false };
  if (opIds.length) {
    const previos = await movimientosConOpId(sesion, opIds);
    if (previos.length) return { filas: previos, ya: true };
  }
  for (let intento = 0; ; intento++) {
    try {
      const creadas = (await sbPost(TABLA, una ? lista[0] : lista, { sesion })) || [];
      if (avisar) broadcastRefresh(sesion.empresa_id, TABLA);
      return { filas: creadas.length ? creadas : lista, ya: false };
    } catch (err) {
      if (opIds.length && esOpRepetida(err)) return { filas: await movimientosConOpId(sesion, opIds), ya: true };
      const campo = intento < 4 ? columnaQueFalta(err, lista) : null;
      if (!campo) throw err;
      lista = lista.map(({ [campo]: _sin, ...f }) => f);
    }
  }
}

/** La marca de anulado de un movimiento. */
export const marcaAnulado = (sesion, at = new Date().toISOString()) => ({ anulado: true, anulado_por: sesion.empleado_id || null, anulado_at: at });

/**
 * Anula los movimientos vivos que cumplen el filtro (texto de PostgREST, sin
 * la empresa: el motor la agrega). Devuelve los anulados.
 * opciones: { at, silent, avisar }
 */
export async function anularMovimientos(sesion, filtro, { at, silent = false, avisar = true } = {}) {
  const anulados = (await sbPatch(`${TABLA}?empresa_id=eq.${sesion.empresa_id}&${filtro}&anulado=eq.false`, marcaAnulado(sesion, at), silent ? { sesion, silent: true, fallback: [] } : { sesion })) || [];
  if (avisar && anulados.length) broadcastRefresh(sesion.empresa_id, TABLA);
  return anulados;
}

/** Vuelve a dejar vivos esos movimientos (cuando lo que seguía no se pudo grabar). */
export async function revivirMovimientos(sesion, ids, { silent = false } = {}) {
  if (!ids?.length) return [];
  return (await sbPatch(`${TABLA}?empresa_id=eq.${sesion.empresa_id}&id=in.(${ids.join(",")})`, { anulado: false, anulado_por: null, anulado_at: null }, silent ? { sesion, silent: true, fallback: [] } : { sesion })) || [];
}

/** Guarda el historial de correcciones de un movimiento (199). Nunca falla. */
export async function anotarHistorial(sesion, id, historial) {
  return sbPatch(`${TABLA}?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`, { historial }, { sesion, silent: true }).catch(() => null);
}

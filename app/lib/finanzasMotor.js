// app/lib/finanzasMotor.js — El motor único de Finanzas (H1, plan de canales
// únicos del 07/12; migración 230).
//
// Antes cada pantalla guardaba en el libro (fin_operaciones) por su cuenta: 20
// rutas, cada una con sus propios controles (el aviso de repetidos estaba en
// 3, la marca contra doble envío en ninguna). Ahora todas las cargas pasan por
// acá, que hace siempre lo mismo y en el mismo orden:
//   1. revisa la forma de cada renglón (fecha, debe y haber, importe);
//   2. si llega con número de operación (op_id) y ya se grabó, no graba otra
//      vez: devuelve lo que ya estaba (ya: true) — el doble toque o la señal
//      cortada no duplican un pago;
//   3. si se pide, busca repetidos en la misma caja o banco y frena con el
//      aviso de siempre (409), salvo que el usuario ya haya dicho que sigue;
//   4. completa empresa, quién la cargó y las fechas, y guarda;
//   5. avisa a las pantallas abiertas.
// Lo que arma cada documento (qué cuentas, qué importes) sigue en su lib
// (finanzasOperaciones, finanzasPagos, finanzasClientes…); el motor solo
// recibe los renglones ya armados. Las rutas se pasan de a una (H2a-H2f).
//
// Sin la migración 230 (columna op_id) guarda igual, sin la marca. Sin la 177
// (cliente_id) o la 187 (comprobantes) también, como hacía cada ruta.
import { NextResponse } from "next/server";
import { sbGet, sbPost } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { falta187 } from "./finanzasAdjuntos";
import { frenoRepetidos, repetidosEnBase } from "./finanzasRepetidosServidor";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const TANDA = 500;

/** Aviso de siempre cuando falta la 187 (los comprobantes no se pudieron guardar). */
export const AVISO_SIN_COMPROBANTES = "Se guardó, pero sin los comprobantes: para adjuntarlos falta correr la migración 187 en Supabase.";

/**
 * Lo mínimo que tiene que tener cualquier renglón del libro, venga de donde
 * venga. Las reglas de cada documento (tipo, caja en dólares, OT…) las revisa
 * su propia lib antes de llegar acá.
 * @returns {string | null} el problema, o null si está bien
 */
export function problemaDeForma(op) {
  if (!op || typeof op !== "object") return "Falta la operación.";
  const fecha = String(op.fecha ?? "").slice(0, 10);
  if (!FECHA.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`))) return "Falta la fecha.";
  const debe = String(op.cuenta_debe ?? "").trim();
  const haber = String(op.cuenta_haber ?? "").trim();
  if (!debe) return "Falta la cuenta del debe.";
  if (!haber) return "Falta la cuenta del haber.";
  if (debe === haber) return "El debe y el haber son la misma cuenta.";
  const total = Number(op.total);
  if (!Number.isFinite(total) || total < 0) return "El importe no es válido.";
  return null;
}

/** El número de operación de cada renglón: el mismo si es uno, "<op_id>-1", "<op_id>-2"… si son varios. */
export function opIdsDe(opId, n) {
  const id = String(opId ?? "").trim().slice(0, 80);
  if (!id || n <= 0) return [];
  return n === 1 ? [id] : Array.from({ length: n }, (_, i) => `${id}-${i + 1}`);
}

const mensaje = (err) => String(err?.message ?? err ?? "");
/** Sin la 230 no está la columna op_id. */
export const faltaOpId = (err) => /op_id/.test(mensaje(err)) && /42703|does not exist|PGRST204|schema cache/.test(mensaje(err));
/** Otro pedido igual ganó la carrera (índice único de la 230). */
export const esOpRepetida = (err) => /23505|duplicate key/.test(mensaje(err)) && /op_id/.test(mensaje(err));
/** Sin la 254 no está la columna hecho (la marca única de cada paso de un plazo fijo, 22/12). */
export const faltaHecho = (err) => /hecho/.test(mensaje(err)) && /42703|does not exist|PGRST204|schema cache/.test(mensaje(err));
/** Ese paso de ese plazo fijo ya está guardado (índice único de la 254). */
export const esHechoRepetido = (err) => /23505|duplicate key/.test(mensaje(err)) && /hecho/.test(mensaje(err));
const faltaClienteId = (err) => /cliente_id/.test(mensaje(err)) && /42703|does not exist|PGRST204|schema cache|column/.test(mensaje(err));

const enLista = (vals) => `in.(${[...new Set(vals)].map((v) => `"${String(v).replace(/["\\]/g, "")}"`).join(",")})`;

/** Los renglones ya grabados con esos números de operación (sin la 230, ninguno). */
async function yaGrabadas(sesion, opIds, opts) {
  if (!opIds.length) return [];
  const url = `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&op_id=${encodeURIComponent(enLista(opIds))}&select=*&order=id.asc`;
  return (await sbGet(url, { ...opts, silent: true, fallback: [] })) || [];
}

/** Lo vivo que ya tiene alguna de esas marcas de plazo fijo (sin la 254, nada). */
async function yaConHecho(sesion, hechos, opts) {
  if (!hechos.length) return [];
  const url = `fin_operaciones?empresa_id=eq.${sesion.empresa_id}&anulada_at=is.null&hecho=${encodeURIComponent(enLista(hechos))}&select=id,fecha,total,hecho,origen&order=id.asc`;
  const r = (await sbGet(url, { ...opts, silent: true, fallback: [] })) || [];
  const buscadas = new Set(hechos);
  return (Array.isArray(r) ? r : []).filter((o) => o?.hecho && buscadas.has(o.hecho) && !o.anulada_at);
}

const NOMBRE_PASO = { c: "la constitución", r: "el vencimiento", i: "el interés", ij: "el interés" };

/** El aviso cuando ese paso de ese plazo fijo ya está en Gypi. */
export function textoHechoRepetido(ya = []) {
  const partes = [...new Set(ya.map((o) => {
    const m = String(o.hecho || "").match(/^pf(.+):([a-z]+)$/);
    return m ? `${NOMBRE_PASO[m[2]] || "un paso"} del plazo fijo ${m[1]}` : null;
  }).filter(Boolean))];
  const que = partes.length ? partes.join(", ") : "ese paso del plazo fijo";
  return `Ya está en Gypi ${que}: no se carga dos veces. Si el importe o la fecha están mal, corregí el que ya está (Finanzas → Plazos fijos o Movimientos).`;
}

/**
 * Lo ya grabado con alguno de esos números de operación (para un documento que
 * además del libro guarda otras cosas, como el cheque de un cobro: se mira
 * antes de empezar, así un reintento no crea el cheque dos veces).
 */
export async function yaRegistradas(sesion, opIds, { llave = false } = {}) {
  const ids = (opIds || []).filter(Boolean);
  return ids.length ? yaGrabadas(sesion, ids, llave ? {} : { sesion }) : [];
}

/**
 * Guarda una tanda, sacando la columna que falte si la base todavía no la
 * tiene (op_id 230, cliente_id 177, comprobantes 187).
 */
async function insertar(filas, opts, suelta) {
  let lista = filas;
  let aviso = null;
  for (let intento = 0; ; intento++) {
    try {
      // suelta: una sola va como objeto (como hacía cada ruta que guardaba de a una)
      const r = await sbPost("fin_operaciones", suelta && lista.length === 1 ? lista[0] : lista, opts);
      return { filas: Array.isArray(r) ? r : r ? [r] : [], aviso };
    } catch (err) {
      if (intento >= 4 || esOpRepetida(err) || esHechoRepetido(err)) throw err;
      let quitar = null;
      if (faltaOpId(err) && lista.some((f) => "op_id" in f)) quitar = ["op_id"];
      else if (faltaHecho(err) && lista.some((f) => "hecho" in f)) quitar = ["hecho"];
      else if (faltaClienteId(err) && lista.some((f) => "cliente_id" in f)) quitar = ["cliente_id"];
      else if (falta187(err) && lista.some((f) => "comprobantes" in f)) {
        quitar = ["comprobantes", "comprobante_url"];
        aviso = AVISO_SIN_COMPROBANTES;
      }
      if (!quitar) throw err;
      lista = lista.map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !quitar.includes(k))));
    }
  }
}

/**
 * Registra en el libro uno o varios renglones de un mismo hecho (una factura y
 * su pago, un cobro con varias formas…). Todo o nada desde el punto de vista
 * del usuario: si algo no pasa la revisión, no se graba ninguno.
 *
 * @param {object} sesion la sesión de quien carga
 * @param {object[]} ops los renglones ya armados por la lib del documento
 * @param {{
 *   quien?: string | null,        cargada_por_nombre (si el renglón no trae el suyo)
 *   opId?: string | null,         número de operación del pedido (doble toque)
 *   repetidos?: boolean,          buscar repetidos en la misma caja o banco
 *   confirmarRepetido?: boolean,  el usuario ya vio el aviso y siguió
 *   tesoreria?: object[] | null,  cajas y bancos, si ya se leyeron
 *   excluir?: number[],           operaciones a no contar como repetidas (corregir)
 *   avisar?: boolean,             avisar a las pantallas (por defecto sí)
 *   llave?: boolean,              guardar con la llave del servidor (quien carga no ve Finanzas)
 *   suelta?: boolean,             si es una sola, mandarla como objeto y no como lista
 *   omitirMalas?: boolean,        importaciones (libro, extracto): el renglón mal formado se saltea
 *                                 y vuelve en omitidas, en vez de frenar toda la tanda
 * }} [opciones]
 * @returns {Promise<{ filas: object[], ya?: boolean, aviso?: string | null, error?: string, respuesta?: NextResponse, omitidas?: { op: object, problema: string }[] }>}
 *   respuesta: un 400 o un 409 listo para devolver tal cual (forma o repetidos)
 */
export async function registrarOperaciones(sesion, ops, opciones = {}) {
  const { quien = null, opId = null, repetidos = false, confirmarRepetido = false, tesoreria = null, excluir = [], avisar = true, llave = false, suelta = false, omitirMalas = false } = opciones;
  let lista = (Array.isArray(ops) ? ops : [ops]).filter(Boolean);
  if (!lista.length) return { filas: [] };
  const omitidas = [];
  if (omitirMalas) {
    lista = lista.filter((op) => {
      const problema = problemaDeForma(op);
      if (problema) omitidas.push({ op, problema });
      return !problema;
    });
    if (!lista.length) return { filas: [], omitidas };
  } else {
    for (const op of lista) {
      const problema = problemaDeForma(op);
      if (problema) return { filas: [], error: problema, respuesta: NextResponse.json({ error: problema, errores: [problema] }, { status: 400 }) };
    }
  }

  // 2. Doble toque o señal cortada: ya está grabado, se devuelve lo de antes
  const opts = llave ? {} : { sesion };
  const opIds = opIdsDe(opId, lista.length);
  if (opIds.length) {
    const ya = await yaGrabadas(sesion, opIds, opts);
    if (ya.length) return { filas: ya, ya: true };
  }

  // 2b. 22/12 (T1): el mismo paso del mismo plazo fijo no se guarda dos veces,
  // venga de la planilla, del extracto o de una carga a mano
  const hechos = [...new Set(lista.map((op) => op.hecho).filter(Boolean))];
  const freno = (ya) => {
    const error = textoHechoRepetido(ya);
    return { filas: [], error, respuesta: NextResponse.json({ error, hechos_repetidos: ya.map((o) => ({ id: o.id, hecho: o.hecho, fecha: o.fecha, total: o.total })) }, { status: 409 }) };
  };
  if (hechos.length) {
    const ya = await yaConHecho(sesion, hechos, opts);
    if (ya.length) return freno(ya);
  }

  // 3. Mismo importe en la misma caja, fecha cerca: se avisa antes de guardar
  if (repetidos && !confirmarRepetido) {
    const freno = frenoRepetidos(await repetidosEnBase(sesion, lista, { tesoreria, excluir }));
    if (freno) return { filas: [], respuesta: freno };
  }

  // 4. Guardar
  const e = sesion.empresa_id;
  const ahora = new Date().toISOString();
  const filas = lista.map((op, i) => ({
    ...op,
    empresa_id: e,
    cargada_por_nombre: op.cargada_por_nombre ?? quien ?? null,
    created_at: op.created_at || ahora,
    updated_at: ahora,
    ...(opIds.length ? { op_id: opIds[i] } : {}),
  }));
  const guardadas = [];
  let aviso = null;
  try {
    for (let i = 0; i < filas.length; i += TANDA) {
      const r = await insertar(filas.slice(i, i + TANDA), opts, suelta);
      guardadas.push(...r.filas);
      aviso = aviso || r.aviso;
    }
  } catch (err) {
    // Otro pedido con el mismo número llegó primero: lo de él es lo nuestro
    if (opIds.length && esOpRepetida(err)) {
      const ya = await yaGrabadas(sesion, opIds, opts);
      if (ya.length) return { filas: ya, ya: true };
    }
    if (hechos.length && esHechoRepetido(err)) {
      const ya = await yaConHecho(sesion, hechos, opts);
      return freno(ya.length ? ya : hechos.map((hecho) => ({ hecho })));
    }
    throw err;
  }

  // 5. Las pantallas abiertas se actualizan
  if (avisar) broadcastRefresh(e, "fin_operaciones");
  return omitirMalas ? { filas: guardadas, aviso, omitidas } : { filas: guardadas, aviso };
}

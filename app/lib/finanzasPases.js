// app/lib/finanzasPases.js — Mi caja: pasar plata de una persona a otra
// (pedido 10/11). Ezequiel anota "Le pasé $200.000 a Mayco"; a Mayco le
// llega un aviso y en su Mi caja confirma "Sí, la recibí" o "No la recibí".
//
//   - Mientras Mayco no confirma no se anota nada: ni cambia un saldo ni
//     baja al libro. El pase pendiente vive en config_sistema
//     (finanzas_pases_caja = { pases: [...] }), sin migración.
//   - Cuando Mayco confirma se crea la TRANSFERENCIA ENTRE CAJAS (la caja de
//     Mayco al debe, la de Ezequiel al haber), confirmada: los dos están de
//     acuerdo y no le queda al dueño para revisar.
//   - Si Mayco dice que no la recibió no se anota nada y se avisa a
//     Ezequiel y a los dueños. Ezequiel puede cancelar el suyo mientras
//     está pendiente.
//   - Solo entre cajas de la misma moneda y activas.
//
// K1 (22/12): también al revés, "Recibí de otra caja" (pedido: true). Lo anota
// el que recibe y confirma el responsable de la caja de donde salió. Una caja
// sin responsable (la Caja Fuerte) la confirma solo el titular de la cuenta.
// Si el que recibe es el mismo que tendría que confirmar, se anota directo.
// Los bancos quedan afuera: el retiro ya entra con el extracto.
// K2 (22/12): "Le pasé plata a…" también a la Caja Fuerte (confirma el titular)
// y entre dos cajas suyas (en el momento).
import { validarTransferencia } from "./finanzasTesoreria";

export const CLAVE_PASES = "finanzas_pases_caja";
export const ORIGEN_PASE = "mi_caja_pase";
// Los resueltos se guardan un tiempo para el historial; los pendientes, siempre
const MAX_RESUELTOS = 200;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** La lista guardada, limpia. */
export function leerPases(valor) {
  const lista = Array.isArray(valor?.pases) ? valor.pases : [];
  return lista.filter((p) => p && typeof p === "object" && p.id && p.desde && p.hacia);
}

/** Guarda la lista: todos los pendientes y los últimos resueltos. */
export function guardarPases(pases = []) {
  const pendientes = pases.filter((p) => p.estado === "pendiente");
  const resueltos = pases.filter((p) => p.estado !== "pendiente")
    .sort((a, b) => String(b.resuelto_at || "").localeCompare(String(a.resuelto_at || "")))
    .slice(0, MAX_RESUELTOS);
  return { pases: [...pendientes, ...resueltos] };
}

/** Quién dice que sí en una caja: su responsable o, si no tiene, el titular. */
const confirmaEn = (t, titularId) => t.responsable_id || (t.tipo === "caja" ? titularId : null);

/** La otra caja de un pase. directo: confirmaría él mismo, así que se anota en el momento. */
function otraCaja(t, { caja, nombre, titularId }) {
  const confirma = confirmaEn(t, titularId);
  return {
    cuenta: t.cuenta, nombre: t.nombre, confirma_id: confirma, persona: nombre.get(confirma) || t.nombre,
    directo: confirma === caja.responsable_id, sin_responsable: !t.responsable_id,
  };
}

const otrasCajas = (caja, tesoreria, titularId) => tesoreria.filter((t) => t.activa !== false && t.cuenta !== caja.cuenta
  && confirmaEn(t, titularId) && (t.moneda === "USD") === (caja.moneda === "USD"));

/**
 * A qué cajas le puede pasar plata, activas y de la misma moneda: las de otras
 * personas, las otras suyas y (K2, 22/12) las que no tienen responsable, como
 * la Caja Fuerte, que confirma el titular.
 * @param {string|null} titularId confirma lo de las cajas sin responsable (null: esas no se ofrecen)
 */
export function destinosPase(caja, tesoreria = [], personal = [], titularId = null) {
  if (!caja?.responsable_id) return [];
  const nombre = new Map(personal.map((p) => [p.id, p.nombre]));
  return otrasCajas(caja, tesoreria, titularId)
    .map((t) => {
      const o = otraCaja(t, { caja, nombre, titularId });
      return { ...o, etiqueta: o.sin_responsable ? t.nombre : o.directo ? `${t.nombre} (tuya)` : `${o.persona} (${t.nombre})` };
    })
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
}

/** De qué cajas puede haber recibido plata y quién lo confirma. Sin bancos: el retiro ya entra con el extracto. */
export function origenesPase(caja, tesoreria = [], personal = [], titularId = null) {
  if (!caja?.responsable_id) return [];
  const nombre = new Map(personal.map((p) => [p.id, p.nombre]));
  return otrasCajas(caja, tesoreria, titularId)
    .filter((t) => t.tipo === "caja")
    .map((t) => ({ ...otraCaja(t, { caja, nombre, titularId }), etiqueta: t.nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Las cajas de las que confirma lo que entra o sale: las suyas y, si es el titular, las que no tienen responsable. */
export function cajasQueConfirma(cajas = []) {
  return cajas.filter((c) => c.propia !== false || (c.tipo === "caja" && !c.responsable_id)).map((c) => c.cuenta);
}

/** Uno igual que todavía espera (las mismas cajas y el mismo importe). */
export function paseIgualPendiente(pases = [], pase) {
  return pases.find((p) => p.estado === "pendiente" && p.desde === pase.desde && p.hacia === pase.hacia && centavos(p.importe) === centavos(pase.importe)) || null;
}

/** Importe, fecha y tipo de cambio de un pase, con lo que esté mal. */
function datosDelPase(f, caja, hoy) {
  const errores = [];
  const importe = centavos(f.importe);
  if (!(importe > 0) || importe >= 1e11) errores.push("El importe tiene que ser mayor a cero");
  if (!FECHA.test(String(f.fecha || ""))) errores.push("Falta la fecha");
  else if (hoy && f.fecha > hoy) errores.push("La fecha no puede ser más adelante que hoy");
  const usd = caja?.moneda === "USD";
  const tc = usd ? Number(f.tipo_cambio) : null;
  if (usd && !(tc > 0)) errores.push("En dólares falta el tipo de cambio");
  return { errores, datos: { fecha: f.fecha, importe, moneda: usd ? "USD" : "ARS", tipo_cambio: tc, nota: txt(f.descripcion, 200) } };
}

/**
 * Un pase nuevo, pendiente de que el otro confirme (directo: no hay otro).
 * @returns {{ pase?: object, directo?: boolean, errores: string[] }}
 */
export function validarPase(f = {}, { caja, destinos = [], quien = null, hoy, id, ahora } = {}) {
  const errores = [];
  if (!caja) errores.push("Esa caja no está a tu cargo");
  const hacia = destinos.find((d) => d.cuenta === f.hacia);
  if (!hacia) errores.push("Elegí a quién le pasaste la plata");
  const r = datosDelPase(f, caja, hoy);
  errores.push(...r.errores);
  if (errores.length) return { errores };
  return {
    errores,
    directo: hacia.directo,
    pase: {
      id, estado: "pendiente", ...(hacia.sin_responsable ? { sin_responsable: true } : {}), ...r.datos,
      desde: caja.cuenta, desde_nombre: caja.nombre, de_id: caja.responsable_id || null, de_nombre: quien,
      hacia: hacia.cuenta, hacia_nombre: hacia.nombre, para_id: hacia.confirma_id, para_nombre: hacia.persona,
      creado_at: ahora,
    },
  };
}

/**
 * "Recibí de otra caja": lo anota el que recibe; confirma el de la otra caja.
 * @returns {{ pase?: object, directo?: boolean, errores: string[] }}
 */
export function validarRecibido(f = {}, { caja, origenes = [], quien = null, hoy, id, ahora } = {}) {
  const errores = [];
  if (!caja) errores.push("Esa caja no está a tu cargo");
  const desde = origenes.find((o) => o.cuenta === f.desde);
  if (!desde) errores.push("Elegí de qué caja vino la plata");
  const r = datosDelPase(f, caja, hoy);
  errores.push(...r.errores);
  if (errores.length) return { errores };
  return {
    errores,
    directo: desde.directo,
    pase: {
      id, estado: "pendiente", pedido: true, ...r.datos,
      desde: desde.cuenta, desde_nombre: desde.nombre, de_id: desde.confirma_id, de_nombre: desde.persona,
      hacia: caja.cuenta, hacia_nombre: caja.nombre, para_id: caja.responsable_id, para_nombre: quien || caja.nombre,
      creado_at: ahora,
    },
  };
}

/** La TRANSFERENCIA ENTRE CAJAS que queda cuando el que recibe confirma. */
export function operacionDePase(pase, tesoreria = []) {
  const { op, errores } = validarTransferencia({
    desde: pase.desde, hacia: pase.hacia, importe: pase.importe, fecha: pase.fecha, tipo_cambio: pase.tipo_cambio,
    descripcion: pase.nota || "",
  }, tesoreria);
  if (!op) return { errores };
  return { errores, op: { ...op, origen: ORIGEN_PASE, origen_id: String(pase.id).slice(0, 60), estado: "confirmada" } };
}

/**
 * Lo que ve cada uno: lo que espera su sí y lo que anotó él y espera al otro.
 * @param {string[]} cuentas las cajas a su cargo
 * @param {string[]} confirma las cajas de las que confirma lo que entra o sale (cajasQueConfirma)
 */
export function pasesDe(pases = [], cuentas = [], confirma = cuentas) {
  const mias = new Set(cuentas);
  const suyas = new Set(confirma);
  const pend = pases.filter((p) => p.estado === "pendiente");
  const vista = (p) => ({ id: p.id, fecha: p.fecha, importe: p.importe, moneda: p.moneda, nota: p.nota || "", de_nombre: p.de_nombre || p.desde_nombre, para_nombre: p.para_nombre || p.hacia_nombre, desde: p.desde, hacia: p.hacia, ...(p.pedido ? { pedido: true, desde_nombre: p.desde_nombre } : {}), ...(p.sin_responsable ? { sin_responsable: true, hacia_nombre: p.hacia_nombre } : {}) });
  return {
    para_confirmar: pend.filter((p) => suyas.has(p.pedido ? p.desde : p.hacia)).map(vista),
    esperando: pend.filter((p) => (p.pedido ? mias.has(p.hacia) && !suyas.has(p.desde) : mias.has(p.desde) && !suyas.has(p.hacia))).map(vista),
  };
}

// app/lib/finanzasAjusteSaldo.js — Ajuste de saldo de un cliente o un
// proveedor (pedido de Tadeo 19/11, punto 15 del plan). Sin migración.
//
// Cuando la cuenta corriente de alguien no da lo que tiene que dar (una
// diferencia vieja, un redondeo, algo que nunca se cargó), se deja en el
// saldo correcto con un asiento contra "Ajuste de resultados de ejercicios
// anteriores" (patrimonio neto, 03.03.01). Así:
//   - no toca ninguna caja ni banco (no es plata que entra o sale);
//   - no cambia el resultado del período (la cuenta es del patrimonio, no
//     está en el estado de resultados);
//   - queda en la cuenta corriente, con el motivo, y se puede anular.
// Si el plan de cuentas no tiene la cuenta, Gypi la crea (03.03.01.001.001 o
// el primer código libre de ese rubro).
//
// Cliente (Deudores por Ventas): saldo = lo que nos debe.
//   sube → Debe Deudores / Haber Ajuste;  baja → Debe Ajuste / Haber Deudores
// Proveedor (Proveedores): saldo = lo que le debemos.
//   sube → Debe Ajuste / Haber Proveedores;  baja → Debe Proveedores / Haber Ajuste

export const ORIGEN_AJUSTE_SALDO = "ajuste_saldo";
export const TIPO_AJUSTE_SALDO = "AJUSTE DE SALDO";
export const NOMBRE_CUENTA_AJUSTE = "Ajuste de resultados de ejercicios anteriores";
export const RUBRO_AJUSTE = "03.03.01";
export const MAX_MOTIVO_AJUSTE = 300;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const txt = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const CUENTA_AJUSTE_ANTERIORES = /^ajuste (de )?resultados? (de )?ejercicios? anteriores$/;

/** El código de la cuenta "Ajuste de resultados de ejercicios anteriores", o "". */
export function cuentaAjusteAnteriores(cuentas = []) {
  const c = cuentas.find((x) => x.activa !== false && CUENTA_AJUSTE_ANTERIORES.test(sinTildes(x.nombre)));
  return c?.codigo || "";
}

/** La cuenta para sumar al plan: primer código libre de 03.03.01.001.NNN. */
export function cuentaAjusteNueva(cuentas = []) {
  const usados = new Set(cuentas.map((c) => String(c.codigo || "").trim()));
  let n = 1;
  while (usados.has(`${RUBRO_AJUSTE}.001.${String(n).padStart(3, "0")}`) && n < 999) n++;
  return { codigo: `${RUBRO_AJUSTE}.001.${String(n).padStart(3, "0")}`, nombre: NOMBRE_CUENTA_AJUSTE, rubro: "PATRIMONIO NETO", naturaleza: "H", activa: true };
}

/** Lee un importe escrito ("1.234,56", "-500", "0"); null si no es un número. */
export function leerImporte(v) {
  if (typeof v === "number") return Number.isFinite(v) ? centavos(v) : null;
  let s = String(v ?? "").replace(/\s|\$/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? centavos(n) : null;
}

/**
 * 18/12: el origen_id de cada ajuste. Hay un índice único vivo por
 * (empresa, origen, origen_id): si fuera solo la clave ("p12"), el segundo
 * ajuste de la misma cuenta chocaba ("error interno"). Va la clave más una
 * marca distinta en cada ajuste.
 */
export function origenIdAjuste(clave, marca, { segunOt = false } = {}) {
  const m = String(marca || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`).replace(/[^a-z0-9-]/gi, "").slice(0, 14);
  return `${String(clave || "").slice(0, 45)}:${segunOt ? MARCA_SEGUN_OT : ""}${m}`;
}

/**
 * 18/12: el ajuste de un cliente con OT hecho desde su saldo según OT lleva
 * esta marca en el origen_id. Solo esos, si suben el saldo, suman en la
 * cuenta por OT (los ajustes viejos que subían el saldo del libro ya estaban
 * en el valor de las OT y se contarían dos veces). Los que bajan el saldo
 * cuentan siempre, como hasta ahora.
 */
export const MARCA_SEGUN_OT = "ot-";
export const esAjusteSegunOt = (op) => op?.origen === ORIGEN_AJUSTE_SALDO && new RegExp(`:${MARCA_SEGUN_OT}`).test(String(op.origen_id || ""));

/**
 * La operación del ajuste.
 * @param {{ lado: "cliente"|"proveedor", clave: string, nombre: string, saldoActual: number, saldoNuevo: any, fecha: string, motivo: string }} d
 *   clave: "c<id>" / "p<id>" de la lista, o "e<nombre>" si no está en la lista.
 * @param {{ cuentaCc: string, cuentaAjuste: string }} cuentas
 * @returns {{ op?: object, diferencia?: number, error?: string }}
 */
export function operacionAjusteSaldo(d = {}, { cuentaCc, cuentaAjuste } = {}) {
  const cliente = d.lado === "cliente";
  if (!cliente && d.lado !== "proveedor") return { error: "¿De un cliente o de un proveedor?" };
  if (!cuentaCc) return { error: cliente ? "Falta la cuenta \"Deudores por Ventas\" en el plan de cuentas" : "Falta la cuenta \"Proveedores\" en el plan de cuentas" };
  if (!cuentaAjuste) return { error: `Falta la cuenta "${NOMBRE_CUENTA_AJUSTE}"` };
  const nuevo = leerImporte(d.saldoNuevo);
  if (nuevo === null) return { error: "Escribí en cuánto tiene que quedar el saldo" };
  if (!FECHA.test(String(d.fecha || ""))) return { error: "La fecha no es válida" };
  const motivo = txt(d.motivo, MAX_MOTIVO_AJUSTE);
  if (motivo.length < 3) return { error: "Escribí el motivo del ajuste (queda en la cuenta corriente)" };
  const clave = String(d.clave || "");
  const m = /^([cpe])(.+)$/.exec(clave);
  if (!m || (m[1] === "c" && !cliente) || (m[1] === "p" && cliente)) return { error: cliente ? "No encontré ese cliente" : "No encontré ese proveedor" };
  const id = m[1] === "e" ? null : Number(m[2]);
  if (m[1] !== "e" && !Number.isInteger(id)) return { error: "No encontré a quién ajustar" };
  const nombre = txt(d.nombre, 120);
  if (m[1] === "e" && !nombre) return { error: "Falta el nombre" };
  const diferencia = centavos(nuevo - centavos(d.saldoActual));
  if (Math.abs(diferencia) < 0.01) return { error: "El saldo ya es ese: no hay nada que ajustar" };
  const total = Math.abs(diferencia);
  const sube = diferencia > 0;
  // Cliente: sube lo que nos debe = Deudores al debe. Proveedor: sube lo que le debemos = Proveedores al haber.
  const ccAlDebe = cliente ? sube : !sube;
  return {
    diferencia,
    op: {
      fecha: d.fecha, tipo: TIPO_AJUSTE_SALDO,
      proveedor_id: !cliente && id ? id : null,
      ...(cliente && id ? { cliente_id: id } : {}),
      entidad: nombre || null,
      proyecto_id: null, centro_costo: null,
      neto: total, iva: 0, otros_impuestos: 0, total, moneda: "ARS", tipo_cambio: null, total_ars: total,
      cuenta_debe: ccAlDebe ? cuentaCc : cuentaAjuste,
      cuenta_haber: ccAlDebe ? cuentaAjuste : cuentaCc,
      descripcion: `Ajuste de saldo · ${motivo}`.slice(0, 500),
      referencia: null, origen: ORIGEN_AJUSTE_SALDO, origen_id: origenIdAjuste(clave, d.marca, { segunOt: Boolean(d.segunOt) }), estado: "confirmada",
    },
  };
}

/* ─── Varios ajustes de una vez (18/12, pedido de Tadeo) ────────────────
 * Se tildan varias cuentas (clientes o proveedores), cada una con el saldo
 * en que tiene que quedar, y se anota un ajuste por cuenta, igual que el ⚖
 * de la ficha: misma fecha y mismo motivo para todos. Las que ya tienen ese
 * saldo se saltan (no es un error). Si alguna tiene un problema, no se anota
 * ninguna. */

export const MAX_AJUSTES_VARIOS = 300;

/**
 * @param {{ lado: "cliente"|"proveedor", items: {clave: string, saldoNuevo: any}[], saldos: Map<string, {nombre: string, saldo: number, porOt?: boolean}>, fecha: string, motivo: string }} d
 *   saldos: el saldo de hoy de cada cuenta (cliente = lo que nos debe; proveedor = lo que le debemos);
 *   porOt: true si el saldo del cliente salió de sus OT (el ajuste lleva MARCA_SEGUN_OT).
 * @param {{ cuentaCc: string, cuentaAjuste: string }} cuentas
 * @returns {{ ops: object[], diferencias: number[], sinCambio: string[], errores: string[] }}
 */
export function operacionesAjusteVarios(d = {}, cuentas = {}) {
  const items = Array.isArray(d.items) ? d.items : [];
  const r = { ops: [], diferencias: [], sinCambio: [], errores: [] };
  if (!items.length) { r.errores.push("Tildá al menos una cuenta"); return r; }
  if (items.length > MAX_AJUSTES_VARIOS) { r.errores.push(`Son muchas cuentas juntas: hasta ${MAX_AJUSTES_VARIOS} por vez`); return r; }
  const vistas = new Set();
  for (const it of items) {
    const clave = String(it?.clave || "");
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    const fila = d.saldos?.get?.(clave);
    if (!fila) { r.errores.push(`${clave}: ${d.lado === "cliente" ? "no encontré ese cliente" : "no encontré ese proveedor"}`); continue; }
    const nombre = fila.nombre || "Sin nombre";
    const nuevo = leerImporte(it?.saldoNuevo);
    if (nuevo !== null && Math.abs(centavos(nuevo - centavos(fila.saldo))) < 0.01) { r.sinCambio.push(nombre); continue; }
    const x = operacionAjusteSaldo({ lado: d.lado, clave, nombre: fila.nombre, saldoActual: fila.saldo, saldoNuevo: it?.saldoNuevo, fecha: d.fecha, motivo: d.motivo, segunOt: d.lado === "cliente" && Boolean(fila.porOt) }, cuentas);
    if (x.error) { r.errores.push(`${nombre}: ${x.error}`); continue; }
    r.ops.push(x.op);
    r.diferencias.push(x.diferencia);
  }
  if (!r.ops.length && !r.errores.length) r.errores.push("Todas las cuentas tildadas ya tienen ese saldo: no hay nada que ajustar");
  return r;
}

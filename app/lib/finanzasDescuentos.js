// app/lib/finanzasDescuentos.js — Descuentos a clientes (10/12, pedido de
// Tadeo: "cargar descuentos en la cuenta corriente de los clientes, ya sea
// por OT o a la cuenta en general"). Sin migración.
//
//   - Un descuento baja lo que debe el cliente: Descuentos otorgados al debe
//     contra Deudores por Ventas al haber (como una nota de crédito, tipo
//     "NC CLIENTE"). Con OT, baja lo que falta de esa OT; sin OT, la cuenta
//     del cliente en general (como un cobro sin OT).
//   - El importe es lo que baja la deuda. Si la OT lleva IVA (201), ese
//     importe ya incluye el IVA: el neto va a Descuentos otorgados y el 21 %
//     vuelve a IVA Débito Fiscal (asientoDe). En Resultados resta solo el
//     neto, en "Descuentos y notas de crédito" (ING_NC), como las entregas.
//   - Como es una operación contra Deudores, resta en todos lados donde se
//     calcula "lo pedido menos lo pagado" (ficha, lista, Cuentas corrientes,
//     Cuentas a cobrar, Reporte, estado de cuenta y flujo), pero se muestra
//     como "Descuento", no como cobro (cuentasPorOt lo marca).
//   - Si el plan de cuentas no tiene "Descuentos otorgados", se crea al lado
//     de Entregas Generales, con el renglón ING_NC del estado de resultados.
import { IVA_OT, ORIGEN_DESCUENTO } from "./finanzasOtClientes";
import { clienteDeOt, cuentasDeudores, indiceClientes } from "./finanzasClientes";

export { ORIGEN_DESCUENTO };
export const TIPO_DESCUENTO = "NC CLIENTE";
export const NOMBRE_CUENTA_DESCUENTOS = "Descuentos otorgados";
export const LINEA_DESCUENTOS = "ING_NC";
export const MAX_MOTIVO_DESCUENTO = 200;

const CUENTA_DESCUENTOS = /^(descuentos?|bonificaci[oó]n(es)?)( y bonificaciones)? (otorgad[oa]s|a clientes)$/i;
const CUENTA_ENTREGAS = /^entregas generales$/i;
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const limpio = (s) => String(s || "").normalize("NFC").replace(/\s+/g, " ").trim();

/** ¿La operación es un descuento a un cliente? */
export const esDescuento = (op) => op?.origen === ORIGEN_DESCUENTO;

/** El código de la cuenta de descuentos del plan, o "". */
export function cuentaDescuentos(cuentas = []) {
  const vivas = cuentas.filter((c) => c.activa !== false);
  const c = vivas.find((x) => CUENTA_DESCUENTOS.test(limpio(x.nombre)))
    || vivas.find((x) => String(x.linea_eerr || "").toUpperCase() === LINEA_DESCUENTOS);
  return c?.codigo || "";
}

/**
 * La cuenta para sumar al plan: al lado de Entregas Generales (mismo padre,
 * primer número libre); si no está, en 04.09.001.NNN.
 */
export function cuentaDescuentosNueva(cuentas = []) {
  const usados = new Set(cuentas.map((c) => String(c.codigo || "").trim()));
  const entregas = cuentas.find((c) => CUENTA_ENTREGAS.test(limpio(c.nombre)));
  const partes = String(entregas?.codigo || "").trim().split(".");
  const padre = partes.length > 1 && /^\d+$/.test(partes[partes.length - 1]) ? partes.slice(0, -1).join(".") : "04.09.001";
  const ancho = partes.length > 1 ? Math.max(3, partes[partes.length - 1].length) : 3;
  let n = 1;
  while (usados.has(`${padre}.${String(n).padStart(ancho, "0")}`) && n < 999) n++;
  return {
    codigo: `${padre}.${String(n).padStart(ancho, "0")}`, nombre: NOMBRE_CUENTA_DESCUENTOS,
    rubro: entregas?.rubro || "RESULTADO", naturaleza: "D", activa: true, linea_eerr: LINEA_DESCUENTOS,
  };
}

/** El importe de un % del valor de la OT (con su IVA). 0 si no se puede. */
export function importeDePct(valor, pct) {
  const v = Number(valor) || 0;
  const p = Number(pct) || 0;
  if (!(v > 0) || !(p > 0) || p > 100) return 0;
  return centavos(v * p / 100);
}

/**
 * Valida un descuento y arma la operación.
 * @param {{ fecha: string, importe: any, proyecto_id?: any, motivo?: string }} f
 * @param {{ cliente: object, cuentas: object[], proyectos?: object[], clientes?: object[], cuentaDesc: string, grupo: string }} ctx
 * @returns {{ errores: string[], op?: object }}
 */
export function armarDescuento(f = {}, { cliente, cuentas = [], proyectos = [], clientes = [], cuentaDesc, grupo }) {
  const errores = [];
  if (!cliente || cliente.activo === false) errores.push("Elegí el cliente");
  const fecha = String(f.fecha || "").slice(0, 10);
  if (!FECHA.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`))) errores.push("Falta la fecha");
  const deudores = [...cuentasDeudores(cuentas)][0];
  if (!deudores) errores.push("Falta la cuenta \"Deudores por Ventas\" en el plan de cuentas");
  if (!cuentaDesc) errores.push(`Falta la cuenta "${NOMBRE_CUENTA_DESCUENTOS}" en el plan de cuentas`);
  const total = centavos(f.importe);
  if (!(total > 0) || total >= 1e13) errores.push("El importe tiene que ser mayor a cero");
  const proyectoId = f.proyecto_id ? Number(f.proyecto_id) : null;
  const proyecto = proyectoId ? proyectos.find((p) => Number(p.id) === proyectoId) : null;
  if (proyectoId && !proyecto) errores.push("Esa OT no está en la lista");
  // Como el cobro: el descuento de una OT va al cliente de la OT
  if (proyecto && cliente && clientes.length) {
    const indice = indiceClientes(clientes);
    const deOt = clienteDeOt(proyecto, clientes, indice);
    if (deOt && deOt !== indice.destino(cliente.id)) {
      const nombre = clientes.find((c) => Number(c.id) === deOt)?.nombre || "otro cliente";
      errores.push(`La OT ${proyecto.ot} es de ${nombre}: cargá el descuento a ese cliente o sacá la OT`);
    }
  }
  if (errores.length) return { errores };
  // Con IVA: el importe ya lo incluye; el neto es lo que resta en Resultados
  const iva = proyecto?.lleva_iva ? centavos(total - total / (1 + IVA_OT)) : 0;
  const neto = centavos(total - iva);
  const motivo = txt(f.motivo, MAX_MOTIVO_DESCUENTO);
  const op = {
    fecha, tipo: TIPO_DESCUENTO, proveedor_id: null, cliente_id: Number(cliente.id), entidad: txt(cliente.nombre, 120),
    proyecto_id: proyectoId, neto, iva, otros_impuestos: 0, total, moneda: "ARS", tipo_cambio: null, total_ars: total,
    cuenta_debe: cuentaDesc, cuenta_haber: deudores, origen: ORIGEN_DESCUENTO, origen_id: grupo, estado: "confirmada", referencia: null,
    descripcion: txt(`Descuento a ${cliente.nombre}${proyecto ? ` · OT ${proyecto.ot}` : ""}${motivo ? ` · ${motivo}` : ""}`, 500),
  };
  return { errores, op };
}

/** El motivo escrito, sacado de la descripción ("Descuento a X · OT Y · motivo"). */
export function motivoDe(op) {
  const partes = String(op?.descripcion || "").split(" · ");
  const resto = partes.slice(1).filter((p) => !/^OT /.test(p));
  return resto.join(" · ");
}

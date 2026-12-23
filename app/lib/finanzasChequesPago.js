// app/lib/finanzasChequesPago.js — 22/12 (auditoría, Tesorería): e-cheq
// propios que están en Gypi pero sin su pago al proveedor. El listado del
// banco suma el cheque sin movimiento, y si nadie carga el pago (o se anuló el
// de la orden de pago) no figuran en "E-cheq diferidos a pagar" ni bajan la
// deuda. Acá se reconoce a cuáles les falta y cómo se registra sin correr un
// saldo de proveedor que ya se ajustó a mano. Reglas sin base.
import { emparejarProveedor } from "./finanzasProveedores";
import { gruposRepetidos } from "./finanzasChequesUnir";

const ORIGEN_AJUSTE = "ajuste_saldo";
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const mismoImporte = (a, b) => Math.abs(centavos(a) - centavos(b)) < 0.01;
const momento = (t) => (t ? Date.parse(t) || 0 : 0);
/** El día en Argentina de un momento guardado en UTC. */
const diaAr = (t) => new Date(momento(t) - 3 * 3600000).toISOString().slice(0, 10);

/** El ajuste que compensa el pago de un cheque (se anula junto con ese pago). */
export const origenCompensacion = (proveedorId, chequeId) => `p${Number(proveedorId)}:alta${Number(chequeId)}`;
/** Los ajustes que hizo Gypi para compensar; no son saldos que puso una persona. */
export const esCompensacion = (origenId) => /:(dup|alta|rep)\d+$/.test(String(origenId || ""));

/** La orden de pago pagada que tiene este e-cheq (mismo importe y fecha de pago). */
function ordenDe(ch, ordenes) {
  const van = ordenes.filter((o) => o.estado === "pagada" && (!ch.proveedor_id || Number(o.proveedor_id) === Number(ch.proveedor_id))
    && (o.formas || []).some((f) => f.forma === "echeq" && f.fecha_pago === ch.fecha_pago && mismoImporte(f.importe, ch.importe)));
  return new Set(van.map((o) => Number(o.proveedor_id))).size === 1 ? van[0] : null;
}

/**
 * Los cheques propios a los que les falta el pago al proveedor.
 *   - por debitar, sin pago;
 *   - ya debitado, si entró por el listado después de la primera vez que se
 *     subió (esa primera trae la historia, que viene del libro). No va si su
 *     débito se imputó directo al proveedor.
 * No van los que están cargados dos veces (primero se unen) ni los que ya
 * tienen ese pago en el libro.
 * @param {object[]} cheques todos, también los anulados
 * @param {{ pagosLibro?: object[], pagadosDirecto?: Set<number>, ordenes?: object[], proveedores?: object[] }} ctx
 *   pagadosDirecto = débitos del banco que no pasan por E-cheq diferidos
 *   pagosLibro = operaciones vivas Proveedores → E-cheq diferidos que no son de un cheque de Gypi
 * @returns {{ cheque: object, proveedor_id: number|null, fecha: string, desde: string }[]}
 *   desde = desde cuándo se sabía de ese pago
 */
export function chequesSinPago(cheques = [], { pagosLibro = [], pagadosDirecto = new Set(), ordenes = [], proveedores = [] } = {}) {
  const repetidos = new Set(gruposRepetidos(cheques).flat().map((c) => c.id));
  const primeraVez = cheques.filter((c) => c.origen === "listado" && c.created_at).map((c) => diaAr(c.created_at)).sort()[0] || "";
  const libres = [...pagosLibro];
  const out = [];
  for (const ch of cheques) {
    if (ch.clase !== "propio" || !["listado", "libro"].includes(ch.origen) || ch.op_alta_id || repetidos.has(ch.id)) continue;
    const debitado = ch.estado === "debitado" && ch.origen === "listado" && diaAr(ch.created_at) > primeraVez && !pagadosDirecto.has(Number(ch.op_cierre_id));
    if (ch.estado !== "pendiente" && !debitado) continue;
    const enLibro = libres.findIndex((o) => mismoImporte(o.total_ars ?? o.total, ch.importe));
    if (enLibro >= 0) { libres.splice(enLibro, 1); continue; }
    const orden = ordenDe(ch, ordenes);
    const proveedor = ch.proveedor_id || orden?.proveedor_id || emparejarProveedor(ch.beneficiario, proveedores)?.id || null;
    const desde = orden?.pagada_at && momento(orden.pagada_at) < momento(ch.created_at) ? orden.pagada_at : ch.created_at;
    out.push({ cheque: ch, proveedor_id: proveedor ? Number(proveedor) : null, fecha: orden?.pagada_fecha || ch.fecha_emision || diaAr(ch.created_at), desde });
  }
  return out;
}

/**
 * El pago baja la deuda. Si el saldo del proveedor se ajustó a mano cuando ese
 * pago ya existía, el saldo ajustado ya lo cuenta: va otro ajuste por el mismo
 * importe para el otro lado y la deuda queda igual.
 * @param {object} op el pago (Proveedores → E-cheq diferidos)
 * @param {{ chequeId: number, desde: string }} de
 * @param {object[]} ajustes ajustes de saldo vivos
 * @returns {object|null}
 */
export function compensarPago(op, { chequeId, desde }, ajustes = []) {
  const [aj] = ajustes.filter((a) => a.origen === ORIGEN_AJUSTE && !a.anulada_at && !esCompensacion(a.origen_id)
    && Number(a.proveedor_id) === Number(op.proveedor_id) && a.fecha >= op.fecha && momento(a.created_at) > momento(desde)
    && [a.cuenta_debe, a.cuenta_haber].includes(op.cuenta_debe))
    .sort((a, b) => momento(b.created_at) - momento(a.created_at));
  if (!aj) return null;
  const importe = centavos(op.total);
  return {
    fecha: aj.fecha, tipo: aj.tipo, proveedor_id: op.proveedor_id, entidad: aj.entidad || null, neto: importe, iva: 0, otros_impuestos: 0,
    total: importe, total_ars: importe, moneda: "ARS", tipo_cambio: null,
    cuenta_debe: aj.cuenta_debe === op.cuenta_debe ? aj.cuenta_haber : aj.cuenta_debe, cuenta_haber: op.cuenta_debe,
    descripcion: `Ajuste de saldo · E-cheq${op.referencia ? ` N° ${op.referencia}` : ""}: se registró su pago y el saldo ya estaba ajustado`,
    referencia: op.referencia || null, origen: ORIGEN_AJUSTE, origen_id: origenCompensacion(op.proveedor_id, chequeId), estado: "confirmada",
  };
}

/**
 * El cheque que ya lleva el pago de este e-cheq de una orden marcada pagada
 * sin registrar: al registrar la orden no se paga otra vez.
 */
export function chequeYaPagadoPara(nuevo, cheques = [], usados = new Set()) {
  return cheques.find((c) => !usados.has(Number(c.id)) && c.clase === "propio" && ["listado", "libro"].includes(c.origen) && c.op_alta_id
    && !["anulado", "rechazado"].includes(c.estado) && Number(c.proveedor_id) === Number(nuevo.proveedor_id)
    && c.fecha_pago === nuevo.fecha_pago && mismoImporte(c.importe, nuevo.importe)) || null;
}

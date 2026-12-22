// app/lib/finanzasChequesUnir.js — 22/12 (T4 de la auditoría: 8 cheques
// estaban cargados dos veces —a mano o copiados del libro, y otra vez por el
// listado de e-cheq— y cada copia movió plata: seis entregas bajaron dos veces
// la deuda del mismo proveedor). Reglas para reconocer el mismo cheque entre
// los distintos caminos y para unir los que ya están repetidos. Sin base.

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** "000 41204863" → "41204863". */
export const numeroCheque = (s) => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");
const mismoImporte = (a, b) => Math.abs(centavos(a) - centavos(b)) < 0.01;
const chocan = (a, b) => Boolean(a && b && Number(a) !== Number(b));

/** El cheque vivo de Gypi con la misma clase, el mismo número y el mismo importe, o null. */
export function chequeYaCargado(nuevo, cheques = []) {
  const n = numeroCheque(nuevo?.numero);
  if (!n) return null;
  return cheques.find((c) => c.estado !== "anulado" && c.clase === nuevo.clase && numeroCheque(c.numero) === n && mismoImporte(c.importe, nuevo.importe)) || null;
}

/**
 * ¿Es un cheque propio que entró por el listado del banco y al que le falta
 * el pago al proveedor? (el listado suma el cheque, pero sin movimiento). Ese
 * es el caso en que alguien lo cargaba de nuevo a mano para bajar la deuda.
 */
export function faltaElPago(c, proveedorId = null) {
  return c?.clase === "propio" && c.origen === "listado" && !c.op_alta_id && !["anulado", "rechazado"].includes(c.estado) && !chocan(c.proveedor_id, proveedorId);
}

/**
 * El cheque del listado que es este e-cheq de una orden de pago: por número
 * o, si la orden no lo tiene, por importe y fecha de pago.
 */
export function chequeDelListadoPara(nuevo, cheques = [], usados = new Set()) {
  const n = numeroCheque(nuevo?.numero);
  return cheques.find((c) => !usados.has(Number(c.id)) && faltaElPago(c, nuevo.proveedor_id) && mismoImporte(c.importe, nuevo.importe)
    && (n && numeroCheque(c.numero) ? numeroCheque(c.numero) === n : c.fecha_pago === nuevo.fecha_pago)) || null;
}

const clave = (c) => [c.clase, numeroCheque(c.numero), centavos(c.importe).toFixed(2), c.fecha_pago].join("|");

/** Los grupos de cheques vivos con la misma clase, número, importe y fecha de pago. */
export function gruposRepetidos(cheques = []) {
  const grupos = new Map();
  for (const c of cheques) {
    if (c.estado === "anulado" || !numeroCheque(c.numero)) continue;
    grupos.set(clave(c), [...(grupos.get(clave(c)) || []), c]);
  }
  return [...grupos.values()].filter((g) => {
    // Dos con distinto Id. del banco son dos cheques distintos
    const ids = g.map((c) => c.id_banco).filter(Boolean);
    return g.length > 1 && new Set(ids).size === ids.length && ids.length < g.length;
  });
}

/** Lo que puede ser el movimiento real de un cheque (y no otro pago de Gypi). */
const DE_AFUERA = new Set(["banco", "libro", "manual"]);

/**
 * Cómo se une cada par: cuál queda, con qué movimiento, y qué se anula. Si no
 * es seguro, va con "motivo" y no se toca. De un grupo de tres se une de a uno.
 * @param {object[]} cheques los de Gypi
 * @param {object[]} ops las operaciones de esos cheques (las suyas y las de cierre)
 * @param {object[]} ordenes órdenes de pago no anuladas (generado)
 * @returns {{ queda: object, sobra: object, cierre?: number|null, anular?: object[], motivo?: string }[]}
 */
export function unionesDeCheques(cheques = [], ops = [], ordenes = []) {
  const vivas = ops.filter((o) => !o.anulada_at);
  const porId = new Map(vivas.map((o) => [Number(o.id), o]));
  const enOrden = new Set(ordenes.flatMap((o) => [...(o.generado?.cheques_emitidos || []), ...(o.generado?.cheques_entregados || [])].map(Number)));
  const pasos = (c) => new Map(vivas.filter((o) => o.origen === "cheque" && String(o.origen_id).startsWith(`${c.id}:`))
    .map((o) => [String(o.origen_id).split(":")[1], o]));
  const peso = (c) => (enOrden.has(Number(c.id)) ? 2 : 0) + (c.op_alta_id ? 1 : 0);
  return gruposRepetidos(cheques).map((g) => {
    const [queda, ...resto] = [...g].sort((a, b) => peso(b) - peso(a) || a.id - b.id);
    // Con el del banco ya elegido, el otro que se une no puede traer otro Id.
    const sobra = resto.find((c) => !(queda.id_banco && c.id_banco)) || resto[0];
    const no = (motivo) => ({ queda, sobra, motivo });
    if (queda.estado !== sobra.estado) return no("están en distinto estado");
    if (enOrden.has(Number(sobra.id))) return no("los dos salen de una orden de pago");
    if (chocan(queda.proveedor_id, sobra.proveedor_id)) return no("figuran con distinto proveedor");
    if (chocan(queda.cliente_id, sobra.cliente_id)) return no("figuran con distinto cliente");
    const deQueda = pasos(queda);
    const deSobra = pasos(sobra);
    const suyo = (o, c) => o?.origen === "cheque" && String(o.origen_id).startsWith(`${c.id}:`);
    const kc = porId.get(Number(queda.op_cierre_id)) || null;
    const dc = porId.get(Number(sobra.op_cierre_id)) || null;
    const anular = [...deSobra.values()];
    let cierre = kc;
    if (dc && !suyo(dc, sobra) && dc.id !== kc?.id) {
      if (kc && !suyo(kc, queda)) {
        // Los dos unidos a un movimiento ajeno: vale el del extracto, si hay uno solo
        if ((kc.origen === "banco") === (dc.origen === "banco")) return no("cada uno está unido a un movimiento distinto");
        if (dc.origen === "banco") cierre = dc;
      } else if (DE_AFUERA.has(dc.origen)) {
        cierre = dc;
        if (kc) anular.push(kc);
      } else if (!kc) return no("no se sabe cuál es su movimiento");
    }
    // Lo que se anula tiene que quedar cubierto por el cheque que queda
    for (const paso of deSobra.keys()) {
      if (!deQueda.has(paso) && !(paso === sobra.estado && cierre)) return no("tienen movimientos distintos");
    }
    return { queda, sobra, cierre: cierre ? Number(cierre.id) : null, anular };
  });
}

const ORIGEN_AJUSTE = "ajuste_saldo";

/**
 * Lo que se anula baja o sube la deuda con el proveedor. Si después de esa
 * copia el saldo ya se ajustó a mano (Ajuste de saldo), el ajuste ya contó la
 * copia: anularla sola correría el saldo bueno. Por cada una va otro ajuste
 * igual, con la fecha del ajuste, así el saldo del proveedor no cambia.
 * @param {object[]} anular operaciones que se van a anular
 * @param {object[]} ajustes los ajustes de saldo vivos de esos proveedores
 * @returns {{ ops: object[], proveedores: number[] }}
 */
export function compensarAjustes(anular = [], ajustes = []) {
  const vivos = ajustes.filter((a) => a.origen === ORIGEN_AJUSTE && !a.anulada_at && a.proveedor_id);
  const yaHechos = new Set(vivos.map((a) => a.origen_id));
  const ops = [];
  const proveedores = new Set();
  for (const o of anular) {
    if (!o.proveedor_id) continue;
    const aj = vivos.filter((a) => Number(a.proveedor_id) === Number(o.proveedor_id) && !/:(dup|alta)\d+$/.test(String(a.origen_id))
      && a.fecha >= o.fecha && String(a.created_at) > String(o.created_at))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    if (!aj) continue;
    // La cuenta corriente es la que comparten el ajuste y la copia
    const cc = [aj.cuenta_debe, aj.cuenta_haber].find((c) => c === o.cuenta_debe || c === o.cuenta_haber);
    if (!cc) continue;
    proveedores.add(Number(o.proveedor_id));
    const origenId = `p${o.proveedor_id}:dup${o.id}`;
    if (yaHechos.has(origenId)) continue;
    const cuentaAjuste = aj.cuenta_debe === cc ? aj.cuenta_haber : aj.cuenta_debe;
    const importe = centavos(o.total_ars ?? o.total);
    ops.push({
      fecha: aj.fecha, tipo: aj.tipo, proveedor_id: o.proveedor_id, entidad: aj.entidad || null, neto: importe, iva: 0, otros_impuestos: 0,
      total: importe, total_ars: importe, moneda: "ARS", tipo_cambio: null,
      cuenta_debe: o.cuenta_debe === cc ? cc : cuentaAjuste, cuenta_haber: o.cuenta_haber === cc ? cc : cuentaAjuste,
      descripcion: `Ajuste de saldo · Cheque repetido${o.referencia ? ` N° ${o.referencia}` : ""}: se anuló la copia y el saldo ya estaba ajustado`,
      referencia: o.referencia || null, origen: ORIGEN_AJUSTE, origen_id: origenId, estado: "confirmada",
    });
  }
  return { ops, proveedores: [...proveedores] };
}

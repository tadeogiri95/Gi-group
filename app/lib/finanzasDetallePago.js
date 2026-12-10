// app/lib/finanzasDetallePago.js — la forma de pago con su detalle, para los
// resúmenes de cuenta de clientes y proveedores (10/12, pedido de Tadeo: "debe
// tener aclarada la forma de pago con el detalle, por ejemplo los dólares, la
// cantidad y el tipo de cambio").
//
//   - Dólares: "Dólares · USD 1.000 a $1.150 · Caja USD". Un cobro en dólares
//     se guarda en dos operaciones (los USD entran a la caja contra Ajuste De
//     Capital, y después el cliente baja en pesos): la que ve la cuenta del
//     cliente es la segunda, así que el detalle sale de su hermana (mismo
//     grupo, origen_id "…a" / "…b"). Si la operación misma está en dólares
//     (libro, carga a mano), sale de ella.
//   - Cheques: "E-cheq de pago diferido · Galicia N° 123 · vence 15/01/27"
//     (el cheque unido a la operación por op_alta_id u op_cierre_id).
//   - Efectivo: "Efectivo · Caja oficina". Transferencia: como antes.
// Sin la hermana ni el cheque, queda el medio de siempre (medioDePago).
import { medioDePago } from "./finanzasTipos";
import { TIPOS_CHEQUE } from "./finanzasCheques";

const num = (n, dec = 2) => Number(n).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: dec });
const limpio = (s, n = 40) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const fechaDma = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : "";
};

/** El origen_id de la hermana en dólares de un cobro ("g:0b" → "g:0a"). */
export function origenHermanaUsd(op) {
  const id = String(op?.origen_id || "");
  return /b$/.test(id) ? `${id.slice(0, -1)}a` : null;
}

/** Texto del cheque: tipo, banco, número y vencimiento. */
export function textoCheque(ch) {
  if (!ch) return "";
  const tipo = TIPOS_CHEQUE[ch.tipo] || "Cheque";
  const banco = limpio(ch.banco, 30);
  const numero = limpio(ch.numero, 20);
  const vence = fechaDma(ch.fecha_pago);
  return [tipo, [banco, numero ? `N° ${numero}` : ""].filter(Boolean).join(" "), vence ? `vence ${vence}` : ""].filter(Boolean).join(" · ");
}

/** Texto de dólares: "Dólares · USD 1.000 a $1.150 · Caja USD". */
export function textoDolares(op, tesoreria = []) {
  const usd = Number(op?.total);
  const tc = Number(op?.tipo_cambio);
  if (!(usd > 0)) return "";
  const caja = tesoreria.find((t) => t.cuenta === op.cuenta_debe || t.cuenta === op.cuenta_haber);
  return ["Dólares", `USD ${num(usd)}${tc > 0 ? ` a $${num(tc, 4)}` : ""}`, limpio(caja?.nombre)].filter(Boolean).join(" · ");
}

/**
 * Arma el contexto: las operaciones en dólares por origen_id y los cheques
 * por operación.
 * @param {{ tesoreria?: object[], cuentas?: object[], usd?: object[], cheques?: object[] }} d
 */
export function contextoDetalle({ tesoreria = [], cuentas = [], usd = [], cheques = [] } = {}) {
  const usdPorOrigen = new Map();
  for (const o of usd) if (o?.origen_id && !o.anulada_at && o.moneda === "USD") usdPorOrigen.set(`${o.origen || ""}|${o.origen_id}`, o);
  const chequesPorOp = new Map();
  const poner = (id, ch) => {
    if (!id) return;
    const k = Number(id);
    chequesPorOp.set(k, [...(chequesPorOp.get(k) || []), ch]);
  };
  for (const ch of cheques) {
    if (!ch || ch.estado === "anulado") continue;
    poner(ch.op_alta_id, ch);
    if (ch.op_cierre_id && Number(ch.op_cierre_id) !== Number(ch.op_alta_id)) poner(ch.op_cierre_id, ch);
  }
  return { tesoreria, cuentas, usdPorOrigen, chequesPorOp };
}

/**
 * La forma de pago con detalle de un cobro o un pago. Vacío si no hubo plata
 * de por medio (como medioDePago).
 * @param {object} op la operación que toca la cuenta del cliente o proveedor
 * @param {ReturnType<typeof contextoDetalle>} ctx
 */
export function detalleDePago(op, ctx = {}) {
  const tesoreria = ctx.tesoreria || [];
  if (op?.origen === "compensacion") return "Compensación";
  // La operación misma en dólares
  if (op?.moneda === "USD" && Number(op.total) > 0) return textoDolares(op, tesoreria);
  // La hermana en dólares (cobro de clientes en dos pasos)
  const hermana = origenHermanaUsd(op);
  const usd = hermana ? ctx.usdPorOrigen?.get(`${op.origen || ""}|${hermana}`) : null;
  if (usd) return textoDolares(usd, tesoreria);
  const cheques = op?.id != null ? ctx.chequesPorOp?.get(Number(op.id)) : null;
  if (cheques?.length) return cheques.map(textoCheque).filter(Boolean).join(" / ");
  const medio = medioDePago(op, { tesoreria, cuentas: ctx.cuentas || [] });
  if (medio === "Efectivo") {
    const caja = tesoreria.find((t) => t.cuenta === op.cuenta_debe || t.cuenta === op.cuenta_haber);
    const nombre = limpio(caja?.nombre);
    return nombre ? `Efectivo · ${nombre}` : medio;
  }
  return medio;
}

// app/lib/finanzasSinDevengar.js — A1 de la auditoría del 17/12: Gypi avisa
// cuando se paga a un proveedor algo que no está devengado, y deja devengarlo
// en el mismo registro. Sin migración.
//
// Lo correcto es primero el gasto contra la deuda (Electricidad a
// Proveedores) y después la deuda contra la caja (Proveedores a Banco). Si se
// paga sin la factura cargada, el proveedor queda con saldo a favor y el gasto
// no aparece en el mes en Resultados. Al 17/12 había 13 proveedores así.
//
// En ➕ Cargar → 💸 Pagos, por cada renglón:
//   - deuda = lo que Gypi dice que se le debe al proveedor hoy (GET
//     /api/finanzas/pagos la manda en cada proveedor). Si la deuda no vino
//     (algo falló al leer), no se avisa nada.
//   - Si el pago (sumando los renglones del mismo proveedor) pasa la deuda,
//     el sobrante es lo "sin devengar".
//   - Decisión de Tadeo (17/12): se pregunta en cada renglón si es un gasto
//     del mes (viene marcado) o un anticipo hasta que llegue la factura. El
//     gasto del mes se graba con POST /api/finanzas/operaciones accion
//     "gasto" (sin factura, sin pagar) antes del pago; el anticipo no graba
//     nada más: el pago queda a cuenta del proveedor.
import { numero } from "./finanzasOperaciones";
import { tiposDeGasto } from "./finanzasGastos";

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** Menos de un peso de diferencia no es un pago sin devengar (redondeos). */
const TOLERANCIA = 1;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

export const DESTINO_GASTO = "gasto";
export const DESTINO_ANTICIPO = "anticipo";

/** Cuánto se paga en el renglón: el importe escrito, o el del cheque de la cartera. */
function importeDe(r, cheques) {
  if (r.forma === "cheque_tercero") return centavos(cheques.find((c) => String(c.id) === String(r.cheque_id))?.importe);
  return centavos(numero(r.importe));
}

/**
 * Lo sin devengar de cada renglón. Los renglones del mismo proveedor se suman
 * en orden: el primero usa la deuda y lo que sobra cae en los siguientes.
 * Un renglón ya devengado (r.devengado) no vuelve a avisar.
 * @returns {({ deuda: number, falta: number }|null)[]} uno por renglón; null = nada que avisar
 */
export function sinDevengar(renglones = [], { proveedores = [], cheques = [] } = {}) {
  const deudas = new Map(proveedores
    .filter((p) => typeof p.deuda === "number" && Number.isFinite(p.deuda))
    .map((p) => [String(p.id), centavos(p.deuda)]));
  const usado = new Map();
  return renglones.map((r) => {
    if (!r?.proveedor || !deudas.has(String(r.proveedor))) return null;
    const importe = importeDe(r, cheques);
    if (!(importe > 0)) return null;
    const clave = String(r.proveedor);
    const deuda = deudas.get(clave);
    const antes = usado.get(clave) || 0;
    usado.set(clave, centavos(antes + importe));
    if (r.devengado) return null;
    const disponible = Math.max(0, centavos(deuda - antes));
    const falta = centavos(importe - disponible);
    return falta >= TOLERANCIA ? { deuda, falta } : null;
  });
}

/** Los conceptos de gasto que se pueden elegir (mismos que en 🧾 Factura o gasto). */
export function conceptosParaDevengar(tipos = [], tesoreria = []) {
  return tiposDeGasto(tipos, tesoreria).filter((t) => t.cuenta_debe);
}

/** El concepto que se propone: el que el proveedor ya usó antes, si sirve. */
export function conceptoPropuesto(proveedor, conceptos = []) {
  const t = proveedor?.fin_tipo;
  return t && conceptos.some((c) => c.codigo === t) ? t : "";
}

/** Lo que falta elegir para devengar ("Pago 2: elegí el concepto del gasto"). */
export function erroresDevengar(renglones = [], avisos = [], { tipos = [] } = {}) {
  const errores = [];
  renglones.forEach((r, i) => {
    if (!avisos[i] || r.destino === DESTINO_ANTICIPO) return;
    const n = `Pago ${i + 1}`;
    const tipo = tipos.find((t) => t.codigo === r.dev_tipo);
    if (!tipo) errores.push(`${n}: elegí el concepto del gasto para devengarlo, o marcá que es un anticipo`);
    else if (tipo.pide_cc && !r.dev_centro) errores.push(`${n}: ${tipo.nombre || tipo.codigo} pide centro de costo`);
    if (r.dev_mes && !MES.test(String(r.dev_mes))) errores.push(`${n}: el mes del gasto no es válido`);
  });
  return errores;
}

/**
 * El gasto a grabar antes del pago (POST /api/finanzas/operaciones accion
 * "gasto"): sin factura y sin pagar, del proveedor, por lo sin devengar.
 */
export function gastoParaDevengar(r, aviso, { fecha, tipos = [], descripcion = "Devengado al registrar el pago (llega sin factura)" } = {}) {
  const tipo = tipos.find((t) => t.codigo === r.dev_tipo);
  const mes = MES.test(String(r.dev_mes || "")) ? r.dev_mes : String(fecha || "").slice(0, 7);
  return {
    tipo: r.dev_tipo,
    fecha_factura: fecha,
    mes,
    con_factura: false,
    numero: "",
    proveedor_id: Number(r.proveedor),
    cuenta_gasto: tipo?.cuenta_debe || "",
    neto: aviso.falta,
    iva: 0,
    otros_impuestos: 0,
    ...(r.dev_centro ? { centro_costo: r.dev_centro } : {}),
    descripcion,
    pagado: false,
  };
}

/** La nota del pago cuando es un anticipo, para que se entienda en el libro. */
export function notaAnticipo(r, aviso) {
  if (!aviso || r.destino !== DESTINO_ANTICIPO) return r.nota || "";
  return [String(r.nota || "").trim(), "Anticipo: la factura llega después"].filter(Boolean).join(" · ");
}

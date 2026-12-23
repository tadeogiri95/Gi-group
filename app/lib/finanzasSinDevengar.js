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
//
// 23/12 (pedido de Tadeo): si la factura ya está cargada pero un ajuste de
// saldo la dejó en 0 (el ajuste masivo del 18/12 se comió facturas del
// S.O.S recién importadas), hay una tercera opción: "La factura ya está
// cargada". Se elige cuál y Gypi repone la deuda con un ajuste (POST
// /api/finanzas/pagos accion "reponer_facturas"), sin un gasto nuevo. Reglas
// en finanzasFacturaTapada.js. Si el proveedor tiene facturas tapadas, viene
// elegida esa opción.
import { numero, plata } from "./finanzasOperaciones";
import { tiposDeGasto } from "./finanzasGastos";
import { importeAReponer } from "./finanzasFacturaTapada";

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** Menos de un peso de diferencia no es un pago sin devengar (redondeos). */
const TOLERANCIA = 1;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

export const DESTINO_GASTO = "gasto";
export const DESTINO_ANTICIPO = "anticipo";
export const DESTINO_YA_CARGADA = "ya_cargada";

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
  const tapadas = new Map(proveedores.filter((p) => p.tapadas?.facturas?.length).map((p) => [String(p.id), p.tapadas]));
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
    if (falta < TOLERANCIA) return null;
    return tapadas.has(clave) ? { deuda, falta, tapadas: tapadas.get(clave) } : { deuda, falta };
  });
}

/** Qué se eligió en el renglón: si no eligió nada, "ya está cargada" cuando hay facturas tapadas, si no "es un gasto". */
export function destinoDe(r, aviso) {
  if ([DESTINO_GASTO, DESTINO_ANTICIPO].includes(r?.destino)) return r.destino;
  if (aviso?.tapadas?.facturas?.length) return DESTINO_YA_CARGADA;
  return DESTINO_GASTO;
}

/**
 * Las facturas tapadas elegidas en el renglón. Si no tocó nada, viene
 * elegida la única que tiene el mismo importe que lo que falta.
 */
export function facturasElegidas(r, aviso) {
  if (Array.isArray(r?.rep_ids)) return r.rep_ids.map(Number);
  const iguales = (aviso?.tapadas?.facturas || []).filter((f) => Math.abs(f.total - aviso.falta) <= TOLERANCIA);
  return iguales.length === 1 ? [iguales[0].op_id] : [];
}

/** El pedido para reponer las facturas elegidas (POST /api/finanzas/pagos). */
export function pedidoReponer(r, aviso, { fecha } = {}) {
  return { accion: "reponer_facturas", proveedor_id: Number(r.proveedor), ids: facturasElegidas(r, aviso), fecha };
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
    const aviso = avisos[i];
    const destino = destinoDe(r, aviso);
    if (!aviso || destino === DESTINO_ANTICIPO) return;
    const n = `Pago ${i + 1}`;
    if (destino === DESTINO_YA_CARGADA) {
      const ids = facturasElegidas(r, aviso);
      if (!aviso.tapadas) { errores.push(`${n}: este proveedor no tiene facturas tapadas por un ajuste: elegí si es un gasto o un anticipo`); return; }
      if (!ids.length) { errores.push(`${n}: elegí la factura que estás pagando`); return; }
      const cubre = importeAReponer(aviso.tapadas, ids);
      if (cubre + TOLERANCIA <= aviso.falta) errores.push(`${n}: las facturas elegidas reponen ${plata(cubre, "ARS")} y el pago deja ${plata(aviso.falta, "ARS")} sin factura: elegí más facturas o marcá que es un anticipo`);
      return;
    }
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

// app/lib/finanzasEstadoCuentaXlsx.js — el Estado de cuenta en Excel (01/12,
// pedido de Tadeo: "que los Estados de cuenta sean exportables tanto en PDF
// como en Excel"). Lo mismo que el PDF (app/lib/finanzasEstadoCuenta.js),
// con los importes como números y las fechas como fechas para poder sumar y
// filtrar:
//   - "Estado de cuenta": la cabecera (empresa, a quién, período, saldo) y
//     los movimientos con su saldo (si es cliente y proveedor, las dos
//     cuentas y el neto).
//   - "OT por obra" (cliente): las OT entregadas agrupadas por obra con el
//     subtotal de cada obra, y abajo las pendientes de entrega.
//   - "Pendiente de pago" (proveedor): los comprobantes que falta pagar.
// Las mismas reglas que el PDF: nada de costos, márgenes ni estimados.
import { ESTILO, armarXlsx } from "./xlsxSimple";
import { textoSaldo } from "./finanzasEstadoCuenta";

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const dma = (f) => (FECHA.test(String(f || "")) ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : "");
const N = (v) => ({ v: centavos(v), estilo: ESTILO.numero });
const NB = (v) => ({ v: centavos(v), estilo: ESTILO.numeroNegrita });
const B = (v) => ({ v, estilo: ESTILO.negrita });
const F = (v) => (FECHA.test(String(v || "")) && v !== "0000-00-00" ? { v, estilo: ESTILO.fecha } : "");

/** Los movimientos de una cuenta (cliente o proveedor), con su saldo. */
function movimientos(titulo, s, { desde }) {
  // "Forma de pago" en su columna (10/12), para poder filtrar
  const filas = [[B(titulo)], ["Fecha", "Concepto", "Detalle", "Forma de pago", s.columnas.cargo, s.columnas.abono, "Saldo"].map(B)];
  if (desde) filas.push([F(desde), "Saldo anterior", "", "", "", "", NB(s.anterior)]);
  for (const m of s.movimientos) filas.push([F(m.fecha), m.concepto, m.ref ?? m.detalle, m.medio || "", m.cargo ? N(m.cargo) : "", m.abono ? N(m.abono) : "", N(m.saldo)]);
  if (!s.movimientos.length) filas.push(["", `Sin movimientos${desde ? " en el período" : ""}.`]);
  filas.push(["", B(`Totales${desde ? " del período" : ""}`), "", "", NB(s.cargos), NB(s.abonos), NB(s.saldo)]);
  filas.push([]);
  return filas;
}

/** Las OT del cliente: entregadas por obra con su subtotal, y las pendientes de entrega. */
function hojaObras(c, { desde, corte }) {
  const e = c.entrega || {};
  const filas = [
    [{ v: `OT entregadas por obra${desde ? ` del ${dma(desde)}` : ""} al ${dma(corte)}`, estilo: ESTILO.titulo }],
    ["Obra", "Entrega", "OT", "Importe", "Pagado", "Falta", "Días"].map(B),
  ];
  for (const g of e.por_obra || []) {
    filas.push([B(`${g.obra} (${g.n} OT)`), "", B("Subtotal de la obra"), NB(g.importe), NB(g.pagado), NB(g.falta), ""]);
    for (const p of g.ots) {
      filas.push([g.obra, F(p.entrega), p.concepto, N(p.importe), N(p.pagado), N(p.falta), p.falta > 0.009 ? p.dias : ""]);
    }
  }
  if (!(e.por_obra || []).length) filas.push([`No hay OT entregadas${desde ? " en el período" : ""}.`]);
  else filas.push([B("Total"), "", "", NB(e.importe_por_obra), NB(e.pagado_por_obra), NB(e.falta_entregadas), ""]);
  filas.push([], [{ v: `OT pendientes de entrega al ${dma(corte)}`, estilo: ESTILO.titulo }]);
  if ((e.por_entregar || []).length) {
    filas.push(["Obra", "Fecha", "OT", "Importe", "Pagado", "Falta"].map(B));
    for (const p of e.por_entregar) filas.push([p.obra || "", F(p.fecha), p.concepto, N(p.importe), N(p.pagado), N(p.falta)]);
    filas.push([B("Total"), "", "", NB(e.importe_por_entregar), NB(e.pagado_por_entregar), NB(e.falta_por_entregar)]);
  } else filas.push(["No hay OT pendientes de entrega."]);
  if ((c.a_confirmar || []).length) {
    filas.push([], [{ v: "OT con monto a confirmar (no suman al saldo)", estilo: ESTILO.titulo }], ["Fecha", "OT", "Detalle"].map(B));
    for (const o of c.a_confirmar) filas.push([F(o.fecha), o.concepto, o.detalle || ""]);
  }
  return filas;
}

/** Lo que falta pagarle al proveedor. */
function hojaPendientesProveedor(p, { corte }) {
  const filas = [[{ v: `Pendiente de pago al ${dma(corte)}`, estilo: ESTILO.titulo }], ["Fecha", "Comprobante", "Importe", "Falta", "Días"].map(B)];
  for (const x of p.pendientes || []) filas.push([F(x.fecha), x.concepto, N(x.importe), N(x.falta), x.dias]);
  if (!(p.pendientes || []).length) filas.push(["", "No hay comprobantes pendientes de pago."]);
  else filas.push(["", B("Total"), NB((p.pendientes || []).reduce((t, x) => t + x.importe, 0)), NB((p.pendientes || []).reduce((t, x) => t + x.falta, 0)), ""]);
  return filas;
}

/**
 * El .xlsx del estado de cuenta, con los mismos datos que el PDF.
 * @param {{ empresa: object, nombre: string, cuit?: string, cliente?: object, proveedor?: object, desde?: string, hasta?: string, hoy: string }} d
 * @returns {Uint8Array}
 */
export function xlsxEstadoCuenta({ empresa = {}, nombre, cuit = "", cliente = null, proveedor = null, desde = "", hasta = "", hoy }) {
  const corte = hasta || hoy;
  const ambos = Boolean(cliente && proveedor);
  const lado = ambos ? "neto" : cliente ? "cliente" : "proveedor";
  const saldo = ambos ? centavos(cliente.saldo - proveedor.saldo) : (cliente || proveedor).saldo;
  const tipo = ambos ? "Cliente y proveedor" : cliente ? "Cliente" : "Proveedor";
  const periodo = desde || hasta ? `Período: ${desde ? dma(desde) : "desde el inicio"} al ${dma(corte)}` : `Todos los movimientos al ${dma(corte)}`;
  const iva = cliente ? (cliente.todas_con_iva ? "Importes de OT con IVA" : cliente.con_iva ? "Importes de OT sin IVA, salvo las que dicen \"con IVA\"" : "Importes de OT sin IVA") : "";
  const principal = [
    [{ v: `Estado de cuenta${empresa.nombre ? ` · ${empresa.nombre}` : ""}`, estilo: ESTILO.titulo }],
    [B(tipo), nombre || ""],
    ...(cuit ? [[B("CUIT"), cuit]] : []),
    [B("Emitido el"), F(hoy)],
    [periodo],
    ...(iva ? [[iva]] : []),
    [B(ambos ? (Math.abs(saldo) < 0.01 ? "Saldo neto" : `${textoSaldo("neto", saldo)} (neto)`) : textoSaldo(lado, saldo)), NB(Math.abs(saldo))],
    [],
    ...(cliente ? movimientos(ambos ? "Como cliente" : "Movimientos", cliente, { desde }) : []),
    ...(proveedor ? movimientos(ambos ? "Como proveedor" : "Movimientos", proveedor, { desde }) : []),
    ...(ambos ? [[B("Como cliente: " + textoSaldo("cliente", cliente.saldo).toLowerCase()), "", "", "", "", "", NB(Math.abs(cliente.saldo))],
      [B("Como proveedor: " + textoSaldo("proveedor", proveedor.saldo).toLowerCase()), "", "", "", "", "", NB(Math.abs(proveedor.saldo))]] : []),
  ];
  return armarXlsx([
    { nombre: "Estado de cuenta", filas: principal, anchos: [14, 34, 40, 44, 16, 16, 16] },
    ...(cliente ? [{ nombre: "OT por obra", filas: hojaObras(cliente, { desde, corte }), anchos: [30, 12, 50, 16, 16, 16, 8] }] : []),
    ...(proveedor ? [{ nombre: "Pendiente de pago", filas: hojaPendientesProveedor(proveedor, { corte }), anchos: [12, 50, 16, 16, 8] }] : []),
  ]);
}

/** Nombre del archivo, como el del PDF pero .xlsx. */
export const nombreArchivoXlsx = (pdf) => String(pdf).replace(/\.pdf$/, ".xlsx");

/** Descarga el Excel (solo en el navegador). */
export function descargarEstadoCuentaXlsx(datos, archivo) {
  const blob = new Blob([xlsxEstadoCuenta(datos)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = archivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

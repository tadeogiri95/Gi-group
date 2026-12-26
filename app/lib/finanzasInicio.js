// app/lib/finanzasInicio.js — Finanzas → 🏠 Inicio (parte 10 del plan del
// 11/11; /api/finanzas/inicio). Sin migración.
//
// La primera pantalla de Finanzas: cuánta plata hay, qué hay que hacer hoy
// (cada cosa con un botón que lleva a su pantalla) y el resto de Finanzas
// ordenado por tema, para no tener que buscar entre 13 pestañas.
import { fechaDebito } from "./finanzasDiasHabiles";
import { textoParaOrdenar } from "./finanzasParaOrdenar";
import { textoDirectos } from "./finanzasDevengarSiempre";
import { textoRepetidosLibro } from "./finanzasRepetidosLibro";
import { textoFacturasAlStock } from "./facturasAlStock";
import { esperaAlDueno, ordenesParaAprobar, textoParaAprobar } from "./finanzasContable";

/** Las pantallas de Finanzas agrupadas por tema, en el orden del menú. */
export const GRUPOS_FINANZAS = [
  // 19/11 (punto 17 del plan, pedido de Tadeo): por lo que se hace, no por
  // tema contable. ➕ Cargar va arriba del Inicio. Cuenta por OT queda adentro
  // de Clientes y Cliente y proveedor adentro de Agenda (sus botones de siempre).
  // N6 (auditoría 17/12): 5 grupos + Inicio = los 6 renglones del menú
  // (RENGLONES_JUNTOS en menuGestion.js usa los mismos nombres). "Saldos" se
  // partió en Tesorería (la plata) y Cuentas corrientes (lo que nos deben y debemos).
  // N10 (auditoría 24/12): los cheques están en 🏛 Banco (un solo lugar)
  { id: "pagar", titulo: "Pagar y cobrar", opciones: ["fin-pagos", "fin-sueldos"] },
  { id: "tesoreria", titulo: "Tesorería", opciones: ["fin-tesoreria", "fin-banco", "fin-inversiones"] },
  { id: "cuentas", titulo: "Cuentas corrientes", opciones: ["fin-cuentas", "fin-personas"] },
  // N11 (auditoría 24/12): 4 informes; los otros 3 son pestañas adentro de estos
  { id: "informes", titulo: "Informes", opciones: ["fin-resultados", "fin-patrimonio", "fin-flujo", "fin-mayor"] },
  { id: "cierre", titulo: "Cierre y ajustes", opciones: ["fin-cierre", "fin-devengamiento", "fin-libro", "fin-sos", "fin-config"] },
];

/** Para qué sirve cada pantalla, en una línea (las tarjetas del Inicio). */
export const DETALLE_FINANZAS = {
  "fin-tesoreria": "Cajas y bancos con su saldo y todo lo que se cargó; cargar, corregir o anular",
  "fin-banco": "El banco al día: subir el extracto, cheques, plazos fijos y lo que hay para arreglar",
  "fin-pagos": "Órdenes de pago: armar, aprobar y pagar",
  "fin-cuentas": "Clientes y proveedores juntos: cuánto nos debe y cuánto le debemos a cada uno",
  "fin-sueldos": "Liquidar y pagar sueldos",
  "fin-personas": "Clientes, proveedores y empleados, cada uno una vez; quién es cliente y proveedor",
  "fin-mayor": "Movimientos y saldo de cada cuenta contable; asientos de registro y de ajuste",
  "fin-devengamiento": "Lo que hay que devengar cada mes, lo que falta y las provisiones",
  "fin-resultados": "Ganancia o pérdida por mes, y el resumen para el contador o los socios",
  "fin-patrimonio": "Lo que tiene y lo que debe la empresa, la liquidez, de dónde salió la plata y cuánto nos deben y debemos",
  "fin-flujo": "Cuánta plata entra y sale, lo que viene, y la plata de hoy en cajas, bancos e inversiones",
  "fin-cierre": "Control: Gypi contra el libro y stock valorizado",
  "fin-libro": "Lo cargado a mano en el libro de Google: incorporarlo a Gypi o ignorarlo",
  "fin-config": "Plan de cuentas, tipos y revisión contable",
  "fin-inversiones": "Plazos fijos, FCI y títulos",
  "fin-cuenta-ot": "Lo vendido, cobrado y lo que falta de cada OT",
  "fin-unificados": "Quien es cliente y proveedor a la vez: lo que se debe de cada lado",
  "fin-sos": "Facturas de compra y venta del CSV del S.O.S Contador",
};

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sumarDias = (fecha, n) => { const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Lo que hay que hacer, de lo más urgente a lo menos. Cada uno lleva a su
 * pantalla (ir) y dice cuántos son y por cuánto.
 * filtro (26/12): lo que la pantalla muestra ya filtrado al llegar (app/lib/filtroPendiente.js).
 * @returns {{ id, texto, ir, filtro?, cantidad, importe?, tono: "rojo"|"ambar"|"normal" }[]}
 */
export function pendientesFinanzas({ hoy, revisar = [], ordenes = [], cheques = [], costos = 0, costosTotal = 0, plazosVencidos = 0, feriados = null, sinFactura = 0, libroManual = 0, cuentasSinPlan = [], paraOrdenar = 0, pagosDirectos = 0, repetidosLibro = 0, facturasAlStock = 0 }) {
  const out = [];
  const plural = (n, uno, varios) => (n === 1 ? uno : varios.replace("N", String(n)));
  const miCaja = revisar.filter((o) => o.origen === "mi_caja");
  // Etapa 5 (14/11): las entregas estimadas de OT sin precio, con su aviso propio
  const estimadas = revisar.filter((o) => o.origen === "entrega_estimada");
  const otras = revisar.filter((o) => o.origen !== "mi_caja" && o.origen !== "entrega_estimada");
  const enSemana = sumarDias(hoy, 7);

  const propios = cheques.filter((c) => c.clase === "propio" && c.estado === "pendiente" && (fechaDebito(c.fecha_pago, feriados) || c.fecha_pago) <= enSemana);
  const vencidosPropios = propios.filter((c) => (fechaDebito(c.fecha_pago, feriados) || c.fecha_pago) < hoy);
  if (propios.length) {
    out.push({
      id: "cheques_propios", ir: "fin-cheques", filtro: "cheques:propios", cantidad: propios.length, importe: centavos(propios.reduce((s, c) => s + Number(c.importe || 0), 0)), tono: vencidosPropios.length ? "rojo" : "ambar",
      texto: plural(propios.length, "1 e-cheq o cheque propio se debita esta semana: que haya plata en el banco", "N e-cheq o cheques propios se debitan esta semana: que haya plata en el banco"),
    });
  }
  const terceros = cheques.filter((c) => c.clase === "tercero" && c.estado === "en_cartera" && c.fecha_pago <= hoy);
  if (terceros.length) {
    out.push({
      id: "cheques_terceros", ir: "fin-cheques", filtro: "cheques:cartera", cantidad: terceros.length, importe: centavos(terceros.reduce((s, c) => s + Number(c.importe || 0), 0)), tono: "ambar",
      texto: plural(terceros.length, "1 cheque de terceros ya se puede depositar", "N cheques de terceros ya se pueden depositar"),
    });
  }
  // P1 parte 3 (20/12): las que armó Administración contable, primero y aparte
  const paraAprobar = ordenesParaAprobar(ordenes);
  if (paraAprobar.length) {
    out.push({
      id: "op_aprobar", ir: "fin-pagos", cantidad: paraAprobar.length, importe: centavos(paraAprobar.reduce((s, o) => s + Number(o.total || 0), 0)), tono: "ambar",
      texto: textoParaAprobar(paraAprobar.length),
    });
  }
  // Órdenes de pago sin pagar: no esperan al CFO (13/11), se pagan cuando se quiere
  const sinPagar = ordenes.filter((o) => ["borrador", "para_aprobar", "aprobada", "rechazada"].includes(o.estado) && !esperaAlDueno(o));
  if (sinPagar.length) {
    out.push({
      id: "op_pagar", ir: "fin-pagos", cantidad: sinPagar.length, importe: centavos(sinPagar.reduce((s, o) => s + Number(o.total || 0), 0)), tono: "normal",
      texto: plural(sinPagar.length, "1 orden de pago sin pagar", "N órdenes de pago sin pagar"),
    });
  }
  if (plazosVencidos > 0) {
    out.push({ id: "plazos", ir: "fin-inversiones", filtro: "plazos:vencidos", cantidad: plazosVencidos, tono: "ambar", texto: plural(plazosVencidos, "1 plazo fijo venció: registrar que volvió al banco", "N plazos fijos vencieron: registrar que volvieron al banco") });
  }
  if (miCaja.length) {
    out.push({ id: "mi_caja", ir: "fin-tesoreria", filtro: "tesoreria:mi-caja", cantidad: miCaja.length, tono: "normal", texto: plural(miCaja.length, "1 movimiento de Mi caja para revisar", "N movimientos de Mi caja para revisar") });
  }
  if (estimadas.length) {
    out.push({
      id: "estimadas", ir: "fin-tesoreria", filtro: "tesoreria:revisar", cantidad: estimadas.length, importe: centavos(estimadas.reduce((s, o) => s + Number(o.total || 0), 0)), tono: "normal",
      texto: plural(estimadas.length, "1 OT entregada sin precio en el Plan: confirmá su entrega estimada en Movimientos (Solo para revisar)", "N OT entregadas sin precio en el Plan: confirmá sus entregas estimadas en Movimientos (Solo para revisar)"),
    });
  }
  // 14/11 (migración 193): cuentas usadas en operaciones que no están en el plan
  if (cuentasSinPlan.length) {
    const ops = cuentasSinPlan.reduce((t, c) => t + (Number(c.operaciones) || 0), 0);
    const lista = cuentasSinPlan.slice(0, 5).map((c) => c.cuenta).join(", ") + (cuentasSinPlan.length > 5 ? "…" : "");
    out.push({
      id: "cuentas_sin_plan", ir: "fin-config", cantidad: ops, tono: "rojo",
      texto: `${plural(cuentasSinPlan.length, "1 cuenta usada no está en el plan de cuentas", "N cuentas usadas no están en el plan de cuentas")} (${lista}): sumala al plan o corregí sus ${ops === 1 ? "operación" : `${ops} operaciones`} en el Mayor`,
    });
  }
  // Etapa 7 (14/11): lo cargado a mano en el libro de Google que Gypi no tiene
  if (libroManual > 0) {
    out.push({ id: "libro_manual", ir: "fin-libro", cantidad: libroManual, tono: "ambar", texto: plural(libroManual, "1 renglón cargado a mano en el libro de Google: incorporalo a Gypi o ignoralo", "N renglones cargados a mano en el libro de Google: incorporalos a Gypi o ignoralos") });
  }
  // A3 (17/12): pagos a proveedores sin factura devengada → 📆 Devengamiento (arriba)
  if (paraOrdenar > 0) {
    out.push({ id: "para_ordenar", ir: "fin-devengamiento", filtro: "deveng:para-ordenar", cantidad: paraOrdenar, tono: "ambar", texto: textoParaOrdenar(paraOrdenar) });
  }
  // A2 (17/12): luz, honorarios… pagados directo de la caja → la misma bandeja
  if (pagosDirectos > 0) {
    out.push({ id: "pagos_directos", ir: "fin-devengamiento", filtro: "deveng:para-ordenar", cantidad: pagosDirectos, tono: "ambar", texto: textoDirectos(pagosDirectos) });
  }
  // A6 (17/12): cargado en el libro y también en Gypi → la misma bandeja
  if (repetidosLibro > 0) {
    out.push({ id: "repetidos_libro", ir: "fin-devengamiento", filtro: "deveng:repetidos", cantidad: repetidosLibro, tono: "ambar", texto: textoRepetidosLibro(repetidosLibro) });
  }
  // I1 (25/12): facturas de materiales del S.O.S que no sumaron al stock → 📄 S.O.S
  if (facturasAlStock > 0) {
    out.push({ id: "facturas_stock", ir: "fin-sos", cantidad: facturasAlStock, tono: "normal", texto: textoFacturasAlStock(facturasAlStock) });
  }
  if (otras.length) {
    out.push({ id: "revisar", ir: "fin-tesoreria", filtro: "tesoreria:revisar", cantidad: otras.length, tono: "normal", texto: plural(otras.length, "1 operación para revisar", "N operaciones para revisar") });
  }
  if (sinFactura > 0) {
    out.push({ id: "sin_factura", ir: "inventario:compras", filtro: "compras:sin-factura", cantidad: sinFactura, tono: "ambar", texto: plural(sinFactura, "1 orden de compra recibida sin factura: cargala en Compras para que entre a Finanzas", "N órdenes de compra recibidas sin factura: cargalas en Compras para que entren a Finanzas") });
  }
  if (costos > 0) {
    out.push({ id: "costos", ir: "fin-tesoreria", filtro: "tesoreria:costos", cantidad: costos, importe: centavos(costosTotal), tono: "normal", texto: plural(costos, "1 costo de Flota o Maquinaria para pasar a Finanzas", "N costos de Flota y Maquinaria para pasar a Finanzas") });
  }
  return out;
}

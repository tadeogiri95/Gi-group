// app/lib/finanzasResultados.js — Finanzas, parte F6a (migración 179): el
// estado de resultados, como la hoja EERR del libro.
//
//   - Base devengada, por mes, 12 meses hasta el mes elegido o, desde el
//     26/11, el lapso Desde/Hasta que elija el Dueño (hasta MESES_MAX).
//   - Cada cuenta va al renglón que dice su "clasificacion_eerr" en el plan de
//     cuentas del libro (fin_cuentas.linea_eerr): ING_* ingresos, CMV_* costo
//     de ventas, GO_* gastos operativos, FIN_* resultado financiero, IMP_*
//     impuestos. La segunda parte del código agrupa (GO_ADM_* = Administración).
//   - El importe de cada operación es el neto (sin IVA ni otros impuestos),
//     en pesos. Ingresos = haber − debe; el resto = debe − haber.
//   - Las entregas y ventas se abren por división de la OT.
//   - Materiales: como el libro, se estima un % de las entregas (30 % por
//     defecto desde el 19/11, el mismo % que valoriza las OT sin precio; config_sistema "finanzas_resultados") en lugar de las cuentas
//     CMV_MAT (Materias Primas es stock: la compra no es el consumo). Con 0 %
//     se usan las cuentas.
//   - Desde el 12/11 (auditoría, parte 4) el Dueño puede elegir el costo real
//     de materiales de cada OT entregada (MRP + retirado de más + compras sin
//     stock; app/lib/costoReal.js) en lugar del %: a cada entrega le toca la
//     parte de los materiales de su OT. Las entregas de OT sin materiales
//     en Gypi siguen con el %.
//   - Entregas con valor estimado (13/11): las OT terminadas que no tienen
//     PRECIO en el Plan no tienen entrega anotada. Se suman en un renglón
//     aparte de Entregas (por división, marcado como estimado) con el mismo
//     valor que la cuenta corriente de clientes: materiales de sus
//     necesidades ÷ 0,3 (app/lib/finanzasOtClientes.js). El mes es el día en
//     que Gypi la vio terminada (como una entrega con precio). Cuentan como
//     entregas para el costo de materiales.
//   - Asiento de consumo (etapa 5, 14/11; finanzasConsumoOt.js): cuando la OT
//     se entrega, Gypi anota su costo real de materiales (Costo de Mercadería
//     Vendida contra Materias Primas). Ese asiento es el costo de materiales
//     de la OT: sus entregas ya no van al % ni al costo calculado aparte.
//   - IMP_IVA (IVA a pagar / a favor) no entra en el resultado (desde el
//     26/11 tampoco se muestra aparte).
//   - Ordenado según NIIF (NIC 1, gastos por función), 10/11: el ingreso son
//     SOLO las entregas (ING_ENT, menos descuentos y notas de crédito), para
//     comparar lo producido y entregado contra los costos. Las ventas (OT
//     cargadas en el Plan, todavía sin entregar) no entran (y desde el
//     26/11 ni se muestran). Después: costo de ventas → ganancia bruta → gastos de
//     comercialización (incluye logística, diseño, IIBB y comercio e
//     industria) → gastos de administración (incluye los demás impuestos y
//     tasas) → otros ingresos y gastos (alquileres, multas) → resultado
//     operativo → resultados financieros → resultado antes del impuesto a las
//     ganancias → impuesto a las ganancias → resultado del período.
//   - Intereses ganados (20/11): la cuenta Intereses Ganados (plazos fijos y
//     FCI) va siempre en Resultados financieros, en su propio grupo, aunque el
//     plan de cuentas la tenga en otro renglón o sin renglón.
//   - Promedio de compras (01/12, pedido de Tadeo): el Dueño puede elegir
//     (materiales_metodo "compras") que el costo de materiales sea lo
//     comprado en Materias Primas (y Varias) + Insumos en todo el lapso
//     Desde/Hasta ÷ la cantidad de meses: el mismo importe cada mes. En ese
//     caso no se usan el %, el costo real ni el asiento de consumo, y esas
//     cuentas no aparecen en otro renglón. No cuentan el saldo inicial del
//     libro ni los asientos de consumo (no son compras).
//   - Necesidades de las OT entregadas (04/12, pedido de Tadeo;
//     materiales_metodo "necesidades"): los materiales de cada mes son las
//     necesidades del MRP de las OT entregadas ese mes × el precio de cada
//     artículo sin IVA del mes más cercano (el más caro si hay varios en ese
//     mes; app/lib/finanzasMaterialesNecesidades.js). Las entregas de OT sin
//     necesidades van con el %, en otro renglón, y se listan; los artículos
//     sin precio se listan con sus OT. Sin %, costo real ni asiento de consumo.
//   - Mercaderías de reventa (01/12, pedido de Tadeo): la cuenta va siempre
//     en Costo de ventas, en su propio renglón (lo comprado, debe − haber),
//     aunque en el plan esté en Materiales (que el % reemplaza) o sea una
//     cuenta de stock sin renglón. El saldo inicial del libro no cuenta.
//   - Las operaciones anuladas no cuentan; las "para revisar" tampoco (se
//     avisa cuántas hay).
//   - Por división: cada operación es de la división de su OT o, si no tiene,
//     de la de su centro de costo (dim_cc). Lo que no es de ninguna de las
//     divisiones del ponderador es compartido y se reparte con el % que el
//     Dueño le pone a cada una (config_sistema "finanzas_resultados",
//     ponderador). Como el libro, los % deben sumar 100.
import { materialesOtEnMes, tieneNecesidades } from "./finanzasMaterialesNecesidades";
import { validarBonos } from "./finanzasBonos";
import { claveDeLinea, validarExcluidas } from "./finanzasExcluidas";
export const CLAVE_RESULTADOS = "finanzas_resultados";
/** finanzasConsumoOt.ORIGEN_CONSUMO (acá sin importar el lado del servidor). */
export const ORIGEN_CONSUMO_OT = "consumo_ot";
/** finanzasConsumoStock.ORIGEN_CONSUMO_STOCK: S3 (07/12), los retiros de cada día. */
export const ORIGEN_CONSUMO_STOCK = "consumo_stock";
/** Un solo % de materiales para toda Finanzas (19/11, punto 9): estado de
 * resultados, cuenta de clientes por OT, entregas estimadas y reporte. */
export const MATERIALES_PCT = 30;
/** Cómo se calcula el costo de materiales (01/12): % de las entregas o promedio de compras. */
export const METODO_PCT = "pct";
export const METODO_COMPRAS = "compras";
/** 04/12: necesidades del MRP de las OT entregadas en el mes × precio del mes. */
export const METODO_NECESIDADES = "necesidades";
export const METODOS_MATERIALES = [METODO_PCT, METODO_COMPRAS, METODO_NECESIDADES];
export const MESES_VENTANA = 12;
/** Lo más largo que se puede pedir con Desde/Hasta (26/11). */
export const MESES_MAX = 36;

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Las secciones del estado, en orden, con el nombre de cada grupo. */
export const SECCIONES = [
  { id: "ING", nombre: "Ingresos", ingreso: true, grupos: { VTA: "Ventas", ENT: "Entregas", ALQ: "Alquileres", NC: "Descuentos y notas de crédito" } },
  { id: "CMV", nombre: "Costo de ventas (CMV)", grupos: { MAT: "Materiales", REV: "Mercaderías de reventa", TER: "Trabajos de terceros", MOD: "Mano de obra directa", CIF: "Costos indirectos de fabricación" } },
  { id: "GO", nombre: "Gastos operativos", grupos: {
    ADM: "Administración", DIS: "Diseño y arquitectura", LOG: "Logística", REM: "Remuneraciones adicionales", SER: "Servicios", SEG: "Seguros",
    MAN: "Mantenimiento", LEA: "Leasing", HON: "Honorarios profesionales", COM: "Comercialización y representación", MUL: "Multas",
  } },
  { id: "FIN", nombre: "Resultado financiero", grupos: { RENTA: "Intereses ganados (plazos fijos y FCI)", COM: "Comisiones y gastos bancarios", INT: "Intereses y gastos financieros", DIF: "Diferencia de cambio" } },
  { id: "IMP", nombre: "Impuestos", grupos: {
    CI: "Comercio e industria", INM: "Inmobiliario", AUT: "Automotor", DEB: "Débitos y créditos", IIBB: "Ingresos brutos", GAN: "Ganancias", OTR: "Otros impuestos",
  } },
  // IMP_IVA: impuestos de traslado; se muestran aparte y no entran en el resultado (como el libro)
  { id: "IVA", nombre: "Impuestos de traslado (IVA, no entra en el resultado)", aparte: true, grupos: {} },
];

/**
 * Las secciones del estado según NIIF, en orden. Cada renglón del libro
 * (sección y grupo de su clasificacion_eerr) va a una de estas con niifDe.
 * "ingreso": se muestra haber − debe (positivo = gana).
 */
export const SECCIONES_NIIF = [
  { id: "ING", nombre: "Ingresos por entregas", ingreso: true },
  { id: "CMV", nombre: "Costo de ventas" },
  { id: "COM", nombre: "Gastos de comercialización" },
  { id: "ADM", nombre: "Gastos de administración" },
  { id: "OTR", nombre: "Otros ingresos y gastos", ingreso: true },
  { id: "FIN", nombre: "Resultados financieros (costo neto)" },
  { id: "GAN", nombre: "Impuesto a las ganancias" },
  // 26/11 (pedido de Tadeo): sin los cuadros de "Ventas del período" ni de
  // "Impuestos de traslado"; niifDe sigue devolviendo VTA e IVA y esas
  // cuentas no entran en ningún renglón
];

/** De la sección y el grupo del libro a la sección NIIF. */
export function niifDe(seccion, grupo) {
  const g = String(grupo || "").toUpperCase();
  if (seccion === "ING") return g === "VTA" ? "VTA" : g === "ENT" || g === "NC" ? "ING" : "OTR";
  if (seccion === "CMV") return "CMV";
  if (seccion === "GO") return ["COM", "LOG", "DIS"].includes(g) ? "COM" : g === "MUL" ? "OTR" : "ADM";
  if (seccion === "FIN") return "FIN";
  if (seccion === "IMP") return g === "GAN" ? "GAN" : ["IIBB", "CI"].includes(g) ? "COM" : "ADM";
  return seccion === "IVA" ? "IVA" : null;
}

/** El nombre del grupo (en Administración, "Impuestos: Débitos y créditos"…). */
function nombreGrupo(seccion, grupo) {
  const sec = SECCIONES.find((x) => x.id === seccion);
  const n = sec?.grupos?.[grupo];
  if (!n) return null;
  return seccion === "IMP" ? `Impuestos: ${n.charAt(0).toLowerCase()}${n.slice(1)}` : n;
}

/** El orden de los grupos dentro de cada sección NIIF. */
const ORDEN_GRUPOS = [
  "ING_ENT", "ING_NC", "CMV_MAT", "CMV_REV", "CMV_TER", "CMV_MOD", "CMV_CIF",
  "GO_COM", "GO_LOG", "GO_DIS", "IMP_IIBB", "IMP_CI",
  "GO_ADM", "GO_REM", "GO_HON", "GO_SER", "GO_SEG", "GO_MAN", "GO_LEA", "IMP_DEB", "IMP_INM", "IMP_AUT", "IMP_OTR",
  "ING_ALQ", "GO_MUL", "FIN_RENTA", "FIN_COM", "FIN_INT", "FIN_DIF", "IMP_GAN", "ING_VTA",
];

/** "2026-10" → los 12 meses que terminan ahí, del más viejo al más nuevo. */
export function mesesHasta(hasta, n = MESES_VENTANA) {
  if (!MES.test(String(hasta || ""))) return [];
  let [a, m] = hasta.split("-").map(Number);
  const meses = [];
  for (let i = 0; i < n; i++) {
    meses.unshift(`${a}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) { m = 12; a -= 1; }
  }
  return meses;
}

/**
 * Los meses de "desde" a "hasta" (26/11, pedido de Tadeo: elegir el lapso).
 * Sin "desde", o si viene al revés o pasa de MESES_MAX, los 12 que terminan
 * en "hasta".
 */
export function mesesEntre(desde, hasta) {
  if (!MES.test(String(hasta || ""))) return [];
  if (!MES.test(String(desde || "")) || desde > hasta) return mesesHasta(hasta);
  const [a1, m1] = desde.split("-").map(Number);
  const [a2, m2] = hasta.split("-").map(Number);
  const n = (a2 - a1) * 12 + (m2 - m1) + 1;
  return n > MESES_MAX ? mesesHasta(hasta) : mesesHasta(hasta, n);
}

/**
 * Para los colores (26/11, pedido de Tadeo): "suma" si el importe mejora el
 * resultado (ingresos, intereses ganados, un resultado positivo), "resta" si
 * lo empeora (costos, gastos, impuestos, pérdida), "" si es cero o un %.
 * @param {{ tipo: string, id?: string, seccion?: string }} f  una fila de estadoResultados
 */
export function efectoDe(f, v) {
  const n = Number(v) || 0;
  if (f.tipo === "pct" || Math.abs(n) < 0.5) return "";
  if (f.tipo === "resultado") return n > 0 ? "suma" : "resta";
  const sec = SECCIONES_NIIF.find((x) => x.id === (f.tipo === "seccion" ? f.id : f.seccion));
  return (sec?.ingreso ? n > 0 : n < 0) ? "suma" : "resta";
}

/**
 * Cómo se muestra el importe: sin signo (el color dice si suma o resta),
 * salvo los resultados, que van con su signo (pérdida en negativo).
 */
export const importeVisible = (f, v) => (v == null || f.tipo === "pct" || f.tipo === "resultado" ? v : Math.abs(Number(v) || 0));

/** "2026-10" → "Oct 26". */
export const nombreMes = (mes) => (MES.test(String(mes || "")) ? `${MESES[Number(mes.slice(5)) - 1]} ${mes.slice(2, 4)}` : String(mes || ""));

/** El último día del mes ("2026-02" → "2026-02-28"). */
export function finDeMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

/** 13/12: el % de un importe sobre las entregas (1 decimal); sin entregas, vacío. */
export const pctSobreEntregas = (v, base) => (v == null || Math.abs(Number(base) || 0) < 0.01 ? null : Math.round((Number(v) / base) * 1000) / 10);

/** El neto de la operación en pesos (sin IVA ni otros impuestos); si no tiene neto, el total. */
export function importeResultado(op) {
  const total = Number(op.total) || 0;
  const totalArs = Number(op.total_ars ?? op.total) || 0;
  const neto = Number(op.neto) || 0;
  if (neto > 0 && total > 0 && neto < total) return centavos(neto * (totalArs / total));
  return centavos(totalArs);
}

/** La sección y el grupo de un renglón del libro ("GO_ADM_SUE" → GO / ADM). */
export function seccionDe(linea) {
  const l = String(linea || "").toUpperCase();
  if (/^IMP_IVA/.test(l)) return { seccion: SECCIONES.find((x) => x.id === "IVA"), grupo: "" };
  const [s, g] = l.split("_");
  const sec = SECCIONES.find((x) => x.id === s);
  return sec ? { seccion: sec, grupo: g || "" } : null;
}

/** "Herrería " → "HERRERIA", para comparar divisiones escritas distinto. */
export const claveDivision = (d) => String(d || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * De qué división del ponderador es una operación: la de su OT, si no la de
 * su centro de costo; "" = compartida.
 * @param {Map<string,string>} divisiones clave → nombre, las del ponderador
 */
export function divisionDeOp(op, { divisionOt = new Map(), divisionCentro = new Map(), divisiones = new Map() }) {
  const deOt = op.proyecto_id ? divisiones.get(claveDivision(divisionOt.get(Number(op.proyecto_id)))) : null;
  if (deOt) return deOt;
  const deCc = op.centro_costo ? divisiones.get(claveDivision(divisionCentro.get(claveDivision(op.centro_costo)))) : null;
  return deCc || "";
}

/**
 * 20/11: los intereses ganados (plazos fijos, FCI) van siempre en Resultados
 * financieros, aunque en el plan de cuentas estén en otro renglón de ingresos
 * (como ING_RENTA_FIN, que caía en "Otros ingresos y gastos") o sin renglón.
 */
const INTERESES_GANADOS = /^intereses ganados$/i;
/** 01/12: la cuenta de mercaderías de reventa (va siempre en Costo de ventas). */
export const CUENTA_REVENTA = /^mercader[ií]as? (de |para )?reventa$/i;
/** 01/12: las cuentas cuyas compras promedian el costo de materiales. */
export const CUENTA_COMPRA_MATERIALES = /^(materias? primas?( varias)?|insumos)$/i;
const nombreLimpio = (c) => String(c?.nombre || "").normalize("NFC").replace(/\s+/g, " ").trim();
export const esCompraMateriales = (c) => CUENTA_COMPRA_MATERIALES.test(nombreLimpio(c));
export const esReventa = (c) => CUENTA_REVENTA.test(String(c?.nombre || "").normalize("NFC").replace(/\s+/g, " ").trim());
const LINEA_RENTA = /^ING_(RENTA|FIN|INT)/i;
export function ubicacionDeCuenta(c) {
  if (esReventa(c)) return { seccion: SECCIONES.find((x) => x.id === "CMV"), grupo: "REV" };
  const ganados = INTERESES_GANADOS.test(String(c?.nombre || "").replace(/\s+/g, " ").trim()) || LINEA_RENTA.test(String(c?.linea_eerr || ""));
  if (ganados) return { seccion: SECCIONES.find((x) => x.id === "FIN"), grupo: "RENTA" };
  return c?.linea_eerr ? seccionDe(c.linea_eerr) : null;
}

/** ¿Es una cuenta de resultado? (rubro RESULTADO o código 04/05). */
const esDeResultado = (c) => /resultado/i.test(String(c.rubro || "")) || /^0[45]\./.test(String(c.codigo || ""));

/**
 * El estado de resultados.
 * @param {{ ops: object[], cuentas: object[], proyectos?: object[], hasta: string, materialesPct?: number, entregasEstimadas?: { proyecto_id: number, fecha: string, valor: number }[], entregasPlan?: { proyecto_id: number, fecha: string, valor: number }[] }} d
 *   entregasPlan: OT terminadas CON precio que no tienen entrega anotada (24/11), en su mes de ENTREGA del Plan
 * @returns {{ meses: string[], filas: object[], sin_linea: object[], para_revisar: number, clasificado: boolean, materiales_estimados: boolean }}
 */
/** Los nombres de los renglones de entregas (24/11, pedido de Tadeo). */
export const ENTREGAS_PLAN = "Entregas a precio del Plan";
export const ENTREGAS_ESTIMADAS = "Entregas estimadas por materiales";

export function estadoResultados({ ops = [], cuentas = [], proyectos = [], centros = [], hasta, desde = "", materialesPct = MATERIALES_PCT, materialesMetodo = METODO_PCT, ponderador = {}, division = "", materialesOt = null, necesidadesOt = null, entregasEstimadas = [], entregasPlan = [], excluidas = [] }) {
  const meses = mesesEntre(desde, hasta);
  const idx = new Map(meses.map((m, i) => [m, i]));
  const porCodigo = new Map(cuentas.map((c) => [c.codigo, c]));
  const divisionOt = new Map(proyectos.map((p) => [Number(p.id), String(p.division || "").trim()]));
  // Vista de una división: lo suyo entero y su % de lo compartido
  const divisiones = new Map(Object.keys(ponderador || {}).map((d) => [claveDivision(d), d]));
  const divisionCentro = new Map(centros.map((c) => [claveDivision(c.codigo), String(c.division || "")]));
  const parte = division ? (Number(ponderador?.[division]) || 0) / 100 : 1;
  const factor = (op) => {
    if (!division) return 1;
    const d = divisionDeOp(op, { divisionOt, divisionCentro, divisiones });
    return d === division ? 1 : d ? 0 : parte;
  };
  const cero = () => meses.map(() => 0);
  // renglón (cuenta + división) → valores por mes
  const lineas = new Map();
  // El renglón de las entregas a PRECIO del Plan de una división
  const lineaPlan = (div) => {
    const l = { cuenta: null, linea: "ING_ENT_PLAN", division: div, nombre: div ? `${ENTREGAS_PLAN} · ${div}` : ENTREGAS_PLAN, seccion: "ING", origen: "ING", grupo: "ENT", entregaPlan: true, valores: cero() };
    lineas.set(`entregas|plan|${div}`, l);
    return l;
  };
  const sinLinea = new Map();
  // 01/12: promedio de compras de Materias Primas + Insumos
  const porCompras = materialesMetodo === METODO_COMPRAS;
  const porNecesidades = materialesMetodo === METODO_NECESIDADES;
  const otDe = new Map(proyectos.map((p) => [Number(p.id), String(p.ot || p.id)]));
  const clienteDe = new Map(proyectos.map((p) => [Number(p.id), String(p.cliente || "").trim()]));
  const sinPrecioArt = new Map();
  const sinNecesidadesOt = new Map();
  let comprasMat = 0;
  // Entregas de cada OT por mes (para el costo real de materiales)
  const entregaOt = new Map();
  // 31/12 (margen por OT coherente con el del mes): los materiales y los
  // costos cargados a cada OT, por mes, para abrir el resultado por OT
  const matOt = new Map();
  const sumarMat = (pid, i, v) => { if (!matOt.has(pid)) matOt.set(pid, cero()); matOt.get(pid)[i] += v; };
  const costoOt = new Map();
  const estimadaOt = new Set();
  let paraRevisar = 0;

  const sumar = (codigo, op, signo, f) => {
    const c = porCodigo.get(codigo);
    if (!c) return;
    // Reventa: lo comprado; el saldo con que arrancó el libro no es costo del período
    if (op.origen === "saldo_inicial" && esReventa(c)) return;
    // Con el promedio de compras, esas cuentas van solo a ese renglón
    if (porCompras && esCompraMateriales(c)) {
      if (op.origen !== "saldo_inicial" && idx.has(String(op.fecha).slice(0, 7))) comprasMat += importeResultado(op) * signo * f;
      return;
    }
    const i = idx.get(String(op.fecha).slice(0, 7));
    const v = importeResultado(op) * signo * f;
    const ubic = ubicacionDeCuenta(c);
    if (!ubic) {
      if (esDeResultado(c)) {
        const s = sinLinea.get(codigo) || { codigo, nombre: c.nombre, total: 0 };
        s.total = centavos(s.total + v);
        sinLinea.set(codigo, s);
      }
      return;
    }
    const niif = niifDe(ubic.seccion.id, ubic.grupo);
    const secNiif = SECCIONES_NIIF.find((x) => x.id === niif);
    // Ventas sin entregar e IVA: no tienen cuadro (26/11)
    if (!secNiif) return;
    const div = ubic.seccion.ingreso && op.proyecto_id ? divisionOt.get(Number(op.proyecto_id)) || "" : "";
    // Entregas (24/11, pedido de Tadeo: nombres claros): la entrega que Gypi
    // anota al terminar la OT va con las del PRECIO del Plan
    const esEntrega = ubic.seccion.id === "ING" && ubic.grupo === "ENT";
    // 25/11 (pedido de Tadeo): las entregas cargadas a mano en el libro no
    // cuentan, solo generaban duplicados; las entregas salen del Plan
    if (esEntrega && op.origen !== "entrega_ot") return;
    const dePlan = esEntrega;
    const k = dePlan ? `entregas|plan|${div}` : `${codigo}|${div}`;
    let l = lineas.get(k);
    if (!l && dePlan) l = lineaPlan(div);
    if (!l) {
      l = { cuenta: codigo, linea: ubic.grupo === "REV" ? "CMV_REV" : c.linea_eerr || `${ubic.seccion.id}_${ubic.grupo}`, division: div, nombre: div ? `${c.nombre} · ${div}` : c.nombre, seccion: niif, origen: ubic.seccion.id, grupo: ubic.grupo, valores: cero() };
      lineas.set(k, l);
    }
    // Ingresos: haber − debe; el resto: debe − haber
    l.valores[i] += secNiif.ingreso ? -v : v;
    // Un costo cargado a una OT (no los materiales: esos van por el método)
    if (op.proyecto_id && niif !== "ING" && !(ubic.seccion.id === "CMV" && ubic.grupo === "MAT")) {
      const pid = Number(op.proyecto_id);
      if (!costoOt.has(pid)) costoOt.set(pid, new Map());
      const m = costoOt.get(pid);
      if (!m.has(k)) m.set(k, cero());
      m.get(k)[i] += secNiif.ingreso ? -v : v;
    }
    if (ubic.seccion.id === "ING" && ubic.grupo === "ENT" && op.proyecto_id) {
      const pid = Number(op.proyecto_id);
      if (!entregaOt.has(pid)) entregaOt.set(pid, cero());
      entregaOt.get(pid)[i] += -v;
    }
  };

  // Consumo de materiales de cada OT entregada (etapa 5, 14/11): por OT y mes
  const consumoOt = new Map();
  for (const op of ops) {
    if (op.anulada_at) continue;
    if (!idx.has(String(op.fecha || "").slice(0, 7))) continue;
    if (op.estado === "para_revisar") { paraRevisar += 1; continue; }
    const f = factor(op);
    if (!f) continue;
    if (op.origen === ORIGEN_CONSUMO_OT || op.origen === ORIGEN_CONSUMO_STOCK) {
      // Con el promedio de compras, el consumo de cada OT no es compra ni costo aparte
      if (porCompras || porNecesidades) continue;
      const pid = Number(op.proyecto_id) || 0;
      if (!consumoOt.has(pid)) consumoOt.set(pid, cero());
      consumoOt.get(pid)[idx.get(String(op.fecha).slice(0, 7))] += importeResultado(op) * f;
      continue;
    }
    sumar(op.cuenta_debe, op, 1, f);
    sumar(op.cuenta_haber, op, -1, f);
  }

  // OT terminadas con PRECIO sin entrega anotada (24/11): por su PRECIO, en
  // el mes de su ENTREGA del Plan; renglón aparte por división
  let planOt = 0;
  for (const x of entregasPlan) {
    const i = idx.get(String(x.fecha || "").slice(0, 7));
    const valor = Number(x.valor) || 0;
    if (i === undefined || !(valor > 0) || !x.proyecto_id) continue;
    const pid = Number(x.proyecto_id);
    // Si ya tiene su entrega anotada, no se cuenta dos veces
    if (entregaOt.has(pid)) continue;
    const f = factor({ proyecto_id: pid });
    if (!f) continue;
    const div = divisionOt.get(pid) || "";
    const k = `entregas|plan|${div}`;
    const l = lineas.get(k) || lineaPlan(div);
    l.valores[i] += valor * f;
    entregaOt.set(pid, cero());
    entregaOt.get(pid)[i] += valor * f;
    planOt += 1;
  }

  // Entregas sin precio en el Plan, con su valor estimado: renglón aparte por división
  let estimadasOt = 0;
  for (const x of entregasEstimadas) {
    const i = idx.get(String(x.fecha || "").slice(0, 7));
    const valor = Number(x.valor) || 0;
    if (i === undefined || !(valor > 0) || !x.proyecto_id) continue;
    const pid = Number(x.proyecto_id);
    // Si ya tiene su entrega de verdad (le pusieron precio), no se cuenta dos veces
    if (entregaOt.has(pid)) continue;
    const f = factor({ proyecto_id: pid });
    if (!f) continue;
    const div = divisionOt.get(pid) || "";
    const k = `entregas|estimadas|${div}`;
    let l = lineas.get(k);
    if (!l) {
      const nombre = ENTREGAS_ESTIMADAS;
      l = { cuenta: null, linea: "ING_ENT_EST", division: div, nombre: div ? `${nombre} · ${div}` : nombre, seccion: "ING", origen: "ING", grupo: "ENT", estimado: true, entregaEstimada: true, valores: cero() };
      lineas.set(k, l);
    }
    l.valores[i] += valor * f;
    if (!entregaOt.has(pid)) entregaOt.set(pid, cero());
    entregaOt.get(pid)[i] += valor * f;
    estimadaOt.add(pid);
    estimadasOt += 1;
  }

  // Materiales estimados: un % de las entregas en lugar de las cuentas CMV_MAT
  const pct = Math.max(0, Math.min(100, Number(materialesPct) || 0));
  let estimados = false;
  const conConsumo = [...consumoOt.values()].some((vals) => vals.some((v) => Math.abs(v) >= 0.01));
  if (porCompras) {
    for (const [k, l] of lineas) if (l.origen === "CMV" && l.grupo === "MAT") lineas.delete(k);
    const porMes = meses.length ? comprasMat / meses.length : 0;
    if (Math.abs(comprasMat) >= 0.01) {
      lineas.set("materiales|compras", {
        cuenta: null, linea: "CMV_MAT", division: "", nombre: "Costo de materiales (promedio de compras de Materias Primas + Insumos del período)",
        seccion: "CMV", origen: "CMV", grupo: "MAT", estimado: true, valores: meses.map(() => porMes),
      });
    }
  } else if (porNecesidades) {
    for (const [k, l] of lineas) if (l.origen === "CMV" && l.grupo === "MAT") lineas.delete(k);
    const nec = cero();
    const porPct = cero();
    for (const [pid, vals] of entregaOt) {
      const tot = vals.reduce((a, b) => a + b, 0);
      const necesidades = necesidadesOt?.necesidades?.get(pid) || [];
      const ot = otDe.get(pid) || String(pid);
      if (!tieneNecesidades(necesidades) || tot <= 0.01) {
        vals.forEach((v, i) => { porPct[i] += v * pct / 100; sumarMat(pid, i, v * pct / 100); });
        if (Math.abs(tot) >= 0.01) {
          const x = sinNecesidadesOt.get(ot) || { ot, entregas: 0 };
          x.entregas += tot;
          sinNecesidadesOt.set(ot, x);
        }
        continue;
      }
      // La parte de la división (o 1) ya va en las entregas; la proporción no la cambia
      const f = factor({ proyecto_id: pid });
      vals.forEach((v, i) => {
        if (Math.abs(v) < 0.01) return;
        const r = materialesOtEnMes(necesidades, necesidadesOt?.precios || new Map(), meses[i]);
        nec[i] += r.total * (v / tot) * f;
        sumarMat(pid, i, r.total * (v / tot) * f);
        for (const a of r.sinPrecio) {
          const x = sinPrecioArt.get(a.sku) || { sku: a.sku, nombre: a.nombre || "", ots: new Set() };
          if (!x.nombre && a.nombre) x.nombre = a.nombre;
          x.ots.add(ot);
          sinPrecioArt.set(a.sku, x);
        }
      });
    }
    estimados = true;
    if (nec.some((v) => Math.abs(v) >= 0.01)) {
      lineas.set("materiales|necesidades", {
        cuenta: null, linea: "CMV_MAT", division: "", nombre: "Costo de materiales (necesidades de las OT entregadas, a precio del mes)",
        seccion: "CMV", origen: "CMV", grupo: "MAT", estimado: true, valores: nec,
      });
    }
    if (porPct.some((v) => Math.abs(v) >= 0.01)) {
      lineas.set("materiales|estimado", {
        cuenta: null, linea: "CMV_MAT", division: "", nombre: `Costo de materiales (estimado ${String(pct).replace(".", ",")} % de las entregas de OT sin necesidades)`,
        seccion: "CMV", origen: "CMV", grupo: "MAT", estimado: true, valores: porPct,
      });
    }
  } else if (pct > 0 || materialesOt || conConsumo) {
    for (const [k, l] of lineas) if (l.origen === "CMV" && l.grupo === "MAT") lineas.delete(k);
    // El asiento de consumo de cada OT es su costo de materiales: sus entregas no van al %
    const consumo = cero();
    const conAsiento = cero();
    for (const vals of consumoOt.values()) vals.forEach((v, i) => { consumo[i] += v; });
    for (const [pid, vals] of entregaOt) if (consumoOt.has(pid)) vals.forEach((v, i) => { conAsiento[i] += v; });
    if (conConsumo) {
      lineas.set("materiales|consumo", {
        cuenta: null, linea: "CMV_MAT", division: "", nombre: "Costo de materiales (asiento de consumo: retiros de stock de cada día y OT entregadas)",
        seccion: "CMV", origen: "CMV", grupo: "MAT", valores: consumo,
      });
    }
    const entregas = cero();
    for (const l of lineas.values()) if (l.origen === "ING" && l.grupo === "ENT") l.valores.forEach((v, i) => { entregas[i] += v; });
    entregas.forEach((v, i) => { entregas[i] = v - conAsiento[i]; });
    if (entregas.some((v) => Math.abs(v) >= 0.01)) {
      estimados = true;
      // Con el costo real: cada entrega de una OT con materiales lleva su parte; las demás, el %
      const real = cero();
      const conReal = cero();
      if (materialesOt) {
        for (const [pid, vals] of entregaOt) {
          if (consumoOt.has(pid)) continue;
          const mat = Number(materialesOt.get(pid)) || 0;
          const tot = vals.reduce((a, b) => a + b, 0);
          if (mat <= 0 || tot <= 0.01) continue;
          vals.forEach((v, i) => { real[i] += mat * (v / tot); conReal[i] += v; sumarMat(pid, i, mat * (v / tot)); });
        }
      }
      // Por OT: la del asiento de consumo, su consumo; la del costo real, el
      // suyo (arriba); las demás, el %
      for (const [pid, vals] of entregaOt) {
        if (consumoOt.has(pid)) { consumoOt.get(pid).forEach((v, i) => sumarMat(pid, i, v)); continue; }
        if (matOt.has(pid)) continue;
        vals.forEach((v, i) => sumarMat(pid, i, v * pct / 100));
      }
      const porPct = entregas.map((v, i) => (v - conReal[i]) * pct / 100);
      if (materialesOt && real.some((v) => Math.abs(v) >= 0.01)) {
        lineas.set("materiales|real", {
          cuenta: null, linea: "CMV_MAT", division: "", nombre: "Costo de materiales (real de cada OT entregada)",
          seccion: "CMV", origen: "CMV", grupo: "MAT", estimado: true, valores: real,
        });
      }
      if (porPct.some((v) => Math.abs(v) >= 0.01)) {
        lineas.set("materiales|estimado", {
          cuenta: null, linea: "CMV_MAT", division: "", nombre: materialesOt ? `Costo de materiales (estimado ${String(pct).replace(".", ",")} % de las entregas sin costo en Gypi)` : `Costo de materiales (estimado ${String(pct).replace(".", ",")} % de las entregas)`,
          seccion: "CMV", origen: "CMV", grupo: "MAT", estimado: true, valores: porPct,
        });
      }
    }
  }

  // 14/12 (pedido de Tadeo): las cuentas excluidas no entran en nada
  const fuera = new Set(excluidas || []);
  const excluidasInfo = new Map();
  for (const [k, l] of lineas) {
    l.clave = claveDeLinea(k, l);
    if (!fuera.has(l.clave)) continue;
    const x = excluidasInfo.get(l.clave) || { clave: l.clave, nombre: l.division && l.nombre.endsWith(` · ${l.division}`) ? l.nombre.slice(0, -(l.division.length + 3)) : l.nombre, linea: l.linea, seccion: l.seccion, total: 0 };
    x.total = centavos(x.total + l.valores.reduce((a, b) => a + b, 0));
    excluidasInfo.set(l.clave, x);
    lineas.delete(k);
  }
  // Entregas: primero a precio del Plan, después estimadas, después las del libro
  const rangoEntrega = (l) => (l.entregaPlan ? 0 : l.entregaEstimada ? 1 : 2);
  const redondear = (vals) => vals.map(centavos);
  const total = (vals) => centavos(vals.reduce((s, v) => s + v, 0));
  const sumaDe = (lista) => { const t = cero(); for (const l of lista) l.valores.forEach((v, i) => { t[i] += v; }); return t; };
  const filas = [];
  // 07/12: cada renglón con su propio id. Los de materiales estimados (real, %,
  // necesidades…) no tienen cuenta y repetían "CMV_MAT|": la pantalla los usa
  // como llave y, con llaves repetidas, al cerrar y abrir la sección se copiaban.
  const usados = new Map();
  const idUnico = (base) => { const n = (usados.get(base) || 0) + 1; usados.set(base, n); return n === 1 ? base : `${base}#${n}`; };
  const totales = {};
  const cero12 = cero();
  for (const sec of SECCIONES_NIIF) {
    const deSec = [...lineas.values()].filter((l) => l.seccion === sec.id);
    if (sec.aparte && !deSec.length) continue;
    const tSec = sumaDe(deSec);
    totales[sec.id] = tSec;
    filas.push({ tipo: "seccion", id: sec.id, nombre: sec.nombre, aparte: !!sec.aparte, valores: redondear(tSec), total: total(tSec) });
    const claveG = (l) => `${l.origen}_${l.grupo}`;
    const grupos = [...new Set(deSec.map(claveG))].sort((a, b) => {
      const ia = ORDEN_GRUPOS.indexOf(a); const ib = ORDEN_GRUPOS.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
    for (const g of grupos) {
      const deG = deSec.filter((l) => claveG(l) === g).sort((a, b) => rangoEntrega(a) - rangoEntrega(b) || a.linea.localeCompare(b.linea) || String(a.cuenta).localeCompare(String(b.cuenta)) || a.division.localeCompare(b.division));
      const conNombre = nombreGrupo(deG[0].origen, deG[0].grupo);
      if (conNombre || deG.length > 1) {
        const tG = sumaDe(deG);
        filas.push({ tipo: "grupo", id: `${sec.id}_${g}`, seccion: sec.id, rubro: g, nombre: conNombre || deG[0].grupo || "Otros", valores: redondear(tG), total: total(tG) });
      }
      for (const l of deG) {
        filas.push({ tipo: "linea", id: idUnico(`${l.cuenta || l.linea}|${l.division}`), seccion: sec.id, origen: l.origen, grupo: l.grupo, linea: l.linea, division: l.division || "", cuenta: l.cuenta, clave: l.clave, nombre: l.nombre, estimado: !!l.estimado, ...(l.entregaEstimada ? { entrega_estimada: true } : {}), ...(l.entregaPlan ? { entrega_plan: true } : {}), valores: redondear(l.valores), total: total(l.valores) });
      }
    }
    const resultado = (id, nombre, vals, base) => {
      filas.push({ tipo: "resultado", id, nombre, valores: redondear(vals), total: total(vals) });
      filas.push({ tipo: "pct", id: `${id}_PCT`, nombre: "% sobre ingresos", valores: vals.map((v, i) => (Math.abs(base[i]) >= 0.01 ? Math.round((v / base[i]) * 1000) / 10 : null)), total: Math.abs(total(base)) >= 0.01 ? Math.round((total(vals) / total(base)) * 1000) / 10 : null });
    };
    const t = (id) => totales[id] || cero12;
    const ing = t("ING");
    const bruta = () => ing.map((v, i) => v - t("CMV")[i]);
    const operativo = () => bruta().map((v, i) => v - t("COM")[i] - t("ADM")[i] + t("OTR")[i]);
    const antes = () => operativo().map((v, i) => v - t("FIN")[i]);
    if (sec.id === "CMV") resultado("UTIL_BRU", "Ganancia bruta", bruta(), ing);
    if (sec.id === "OTR") resultado("EBIT", "Resultado operativo", operativo(), ing);
    if (sec.id === "FIN") resultado("RAI", "Resultado antes del impuesto a las ganancias", antes(), ing);
    if (sec.id === "GAN") resultado("RDO_NETO", "Resultado del período", antes().map((v, i) => v - t("GAN")[i]), ing);
  }
  // 13/12 (pedido de Tadeo): cada fila también como % del total de entregas
  // de OT valorizadas (a precio del Plan + estimadas) de cada mes, y en el
  // total, sobre las entregas de todo el lapso. Sin signo como en la
  // pantalla, salvo los resultados (pérdida = % negativo).
  const entregasMes = cero();
  for (const l of lineas.values()) if (l.origen === "ING" && l.grupo === "ENT") l.valores.forEach((v, i) => { entregasMes[i] += v; });
  const entregasLapso = total(entregasMes);
  // Con el promedio de compras, cada OT lleva su parte según lo que entregó
  if (porCompras && meses.length) {
    const porMes = comprasMat / meses.length;
    for (const [pid, vals] of entregaOt) vals.forEach((v, i) => { if (Math.abs(entregasMes[i]) >= 0.01) sumarMat(pid, i, porMes * (v / entregasMes[i])); });
  }
  // 31/12: el resultado abierto por OT (las entregas de cada una, sus
  // materiales con el mismo método y lo cargado a ella; sin las excluidas)
  const porOt = [...entregaOt].filter(([, vals]) => vals.some((v) => Math.abs(v) >= 0.01)).map(([pid, vals]) => ({
    proyecto_id: pid,
    ot: otDe.get(pid) || String(pid),
    ...(clienteDe.get(pid) ? { cliente: clienteDe.get(pid) } : {}),
    ...(estimadaOt.has(pid) ? { estimada: true } : {}),
    entregas: redondear(vals),
    materiales: redondear(matOt.get(pid) || cero()),
    costos: [...(costoOt.get(pid) || new Map())].filter(([k]) => lineas.has(k)).map(([k, v]) => {
      const l = lineas.get(k);
      return { rubro: `${l.origen}_${l.grupo}`, niif: l.seccion, valores: redondear(v) };
    }),
  }));
  for (const f of filas) {
    if (f.tipo === "pct") continue;
    f.pct_entregas = f.valores.map((v, i) => pctSobreEntregas(importeVisible(f, v), entregasMes[i]));
    f.pct_entregas_total = pctSobreEntregas(importeVisible(f, f.total), entregasLapso);
  }
  return {
    meses, filas,
    entregas_mes: redondear(entregasMes),
    por_ot: porOt,
    excluidas: [...excluidasInfo.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)),
    sin_linea: [...sinLinea.values()].filter((s) => Math.abs(s.total) >= 0.01).sort((a, b) => a.codigo.localeCompare(b.codigo)),
    para_revisar: paraRevisar,
    clasificado: cuentas.some((c) => c.linea_eerr),
    materiales_estimados: estimados,
    materiales_metodo: porCompras ? METODO_COMPRAS : porNecesidades ? METODO_NECESIDADES : METODO_PCT,
    ...(porNecesidades ? {
      materiales_sin_precio: [...sinPrecioArt.values()].map((x) => ({ sku: x.sku, nombre: x.nombre, ots: [...x.ots].sort((a, b) => a.localeCompare(b, "es", { numeric: true })) })).sort((a, b) => a.sku.localeCompare(b.sku)),
      materiales_sin_necesidades: [...sinNecesidadesOt.values()].map((x) => ({ ot: x.ot, entregas: centavos(x.entregas) })).sort((a, b) => a.ot.localeCompare(b.ot, "es", { numeric: true })),
    } : {}),
    compras_materiales: centavos(comprasMat),
    entregas_estimadas: estimadasOt,
    entregas_plan: planOt,
    hay_entregas: [...lineas.values()].some((l) => l.origen === "ING" && l.grupo === "ENT" && l.valores.some((v) => Math.abs(v) >= 0.01)),
  };
}

/**
 * El ponderador como lo manda la pantalla: { "MUEBLES": "80", … } →
 * { ponderador } o { error }. Vacío = sin repartir (se borra).
 */
export function validarPonderador(p) {
  if (p == null) return { ponderador: {} };
  if (typeof p !== "object" || Array.isArray(p)) return { error: "El ponderador no vino bien" };
  const ponderador = {};
  for (const [d, v] of Object.entries(p)) {
    const nombre = String(d || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!nombre) continue;
    const n = Number(String(v ?? "").replace(",", ".").trim() || 0);
    if (!Number.isFinite(n) || n < 0 || n > 100) return { error: `El % de ${nombre} va de 0 a 100` };
    ponderador[nombre] = Math.round(n * 10) / 10;
  }
  if (Object.keys(ponderador).length > 20) return { error: "Son demasiadas divisiones" };
  const suma = Object.values(ponderador).reduce((s, n) => s + n, 0);
  if (Object.keys(ponderador).length && Math.abs(suma - 100) > 0.05) return { error: `Los % tienen que sumar 100 (ahora suman ${String(Math.round(suma * 10) / 10).replace(".", ",")})` };
  return { ponderador };
}

/** La configuración guardada, con el % de materiales por defecto. */
export function configResultados(valor) {
  const n = Number(valor?.materiales_pct);
  const p = validarPonderador(valor?.ponderador);
  // 13/12 (Budget, parte 3): la marca Variable/Fijo de cada rubro (finanzasComportamiento.js)
  const marcas = valor?.comportamiento && typeof valor.comportamiento === "object" && !Array.isArray(valor.comportamiento)
    ? Object.fromEntries(Object.entries(valor.comportamiento).filter(([, v]) => v === "V" || v === "F"))
    : {};
  return { materiales_pct: Number.isFinite(n) && n >= 0 && n <= 100 ? n : MATERIALES_PCT, ponderador: p.ponderador || {}, ...(valor?.materiales_real === true ? { materiales_real: true } : {}), ...([METODO_COMPRAS, METODO_NECESIDADES].includes(valor?.materiales_metodo) ? { materiales_metodo: valor.materiales_metodo } : {}), ...(Object.keys(marcas).length ? { comportamiento: marcas } : {}), ...(validarBonos(valor?.bonos).bonos?.length ? { bonos: validarBonos(valor.bonos).bonos } : {}), ...(validarExcluidas(valor?.excluidas).excluidas?.length ? { excluidas: validarExcluidas(valor.excluidas).excluidas } : {}) };
}

/**
 * El total de 12 meses de cada división (con su parte de lo compartido) y lo
 * de toda la empresa, para el resumen de arriba.
 */
export function resumenDivisiones(d) {
  const de = (r) => {
    const t = (id) => r.filas.find((f) => f.id === id)?.total || 0;
    return { ingresos: t("ING"), cmv: t("CMV"), gastos: centavos(t("COM") + t("ADM") - t("OTR")), financiero: t("FIN"), impuestos: t("GAN"), resultado: t("RDO_NETO") };
  };
  const divisiones = Object.keys(d.ponderador || {});
  return [
    ...divisiones.map((division) => ({ division, pct: d.ponderador[division], ...de(estadoResultados({ ...d, division })) })),
    { division: "", pct: 100, ...de(estadoResultados({ ...d, division: "" })) },
  ];
}

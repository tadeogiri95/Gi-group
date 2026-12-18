// app/lib/finanzasOtClientes.js — Finanzas, parte 6 del plan del 09/11:
// cuenta corriente de clientes por OT. Sin migración.
//
// Es una vista de gestión (no crea asientos): cada OT del cliente es un
// renglón con su valor, y se restan todos los cobros.
//   - Valor = el presupuesto (PRECIO del Plan, sin IVA). Si no tiene, costo de
//     materiales ÷ el % de materiales (30 % por defecto, Finanzas →
//     Configuración), marcado como estimado. El costo de materiales sale de
//     las necesidades de la OT con el precio de cada artículo, igual que el
//     Costo de la OT (precio fijo de la OT o el elegido por fecha).
//   - Cobros = todo lo que baja lo que nos debe (efectivo, transferencia,
//     cheques, dólares, compensaciones, anticipos). Los que tienen OT van a
//     esa OT; los demás quedan "sin OT" y restan del total del cliente.
//   - IVA por OT (201, 22/11): el PRECIO es sin IVA; la OT con la casilla
//     "Lleva IVA (21 %)" vale × 1,21 (los cobros ya son lo cobrado). Antes
//     era una casilla para todas las OT juntas.
//   - Todas las OT, con un "desde" opcional que también recorta los cobros.
//   - Entregada (22/11): la OT terminada en el Plan (TERMINADO = SI, estado
//     "cerrado"). Los cobros sin OT pagan primero las entregadas más viejas.
//   - Fecha (01/12): la entregada va con su ENTREGA del Plan (o el fin de su
//     SEMANA; si no tiene, el día que Gypi la anotó entregada); la pendiente,
//     con el día que entró a Gypi y su entrega prevista del Plan.
//   - Descuentos (10/12, finanzasDescuentos.js): bajan la cuenta como un
//     cobro (con OT, esa OT; sin OT, el total), pero van aparte: "descontado".
import { claveNombre } from "./finanzasProveedores";
import { claveCliente, clienteDeOt, efectoCliente, indiceClientes } from "./finanzasClientes";
import { ORIGEN_AJUSTE_SALDO, esAjusteSegunOt } from "./finanzasAjusteSaldo";
import { elegirPrecio, fechaCargaOt } from "./costoMateriales";
import { MODO_POR_DEFECTO, rangoSemana } from "./semanaObjetivo";

export const FACTOR_ESTIMADO = 0.3;
/** Origen de los descuentos a clientes (10/12; reglas en finanzasDescuentos.js). */
export const ORIGEN_DESCUENTO = "descuento_cliente";

/**
 * El factor de las OT sin precio a partir del % de materiales de Finanzas →
 * Configuración (19/11, punto 9: un solo %). Con 0 (el estado de resultados
 * usa las cuentas) o un valor raro, el 30 % de siempre.
 */
export function factorDePct(pct) {
  const n = Number(pct);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n / 100 : FACTOR_ESTIMADO;
}

/** "30 %" o "27,5 %": el % con que se valorizan las OT sin precio. */
export const textoPctEstimado = (pct) => `${String(Math.round(factorDePct(pct) * 1000) / 10).replace(".", ",")} %`;
export const IVA_OT = 0.21;
export const AVISO_MIGRACION_201 = "Falta correr la migración 201 (OT con IVA) en Supabase. Mientras tanto todas las OT van sin IVA.";

/** 1,21 si la OT lleva IVA (casilla de la 201), 1 si no. */
export const factorIva = (o) => (o?.lleva_iva ? 1 + IVA_OT : 1);

/** "Con IVA: $ 1.210.000 ($ 1.000.000 + IVA)" o "Sin IVA: $ 1.000.000". */
export function textoIvaOt(precio, lleva) {
  const $ = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
  return lleva ? `Con IVA: ${$(precio * (1 + IVA_OT))} (${$(precio)} + IVA)` : `Sin IVA: ${$(precio)}`;
}

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Costo de materiales de una OT sin guardar nada: precio fijo de la OT si lo
 * tiene, si no el elegido por fecha.
 * @param {{ necesidades: object[], fijos: Map<string, object>, precios: Map<string, object[]>, fechaOt: string|null }} d
 * @returns {{ total: number, sinPrecio: number, articulos: number }}
 */
export function materialesOt({ necesidades = [], fijos = new Map(), precios = new Map(), fechaOt = null }) {
  const cant = new Map();
  for (const n of necesidades) cant.set(n.sku, (cant.get(n.sku) || 0) + (Number(n.cantidad) || 0));
  let total = 0;
  let sinPrecio = 0;
  let articulos = 0;
  for (const [sku, c] of cant) {
    if (!(c > 0)) continue;
    articulos++;
    const p = fijos.get(sku) || elegirPrecio(precios.get(sku) || [], fechaOt);
    if (!p) { sinPrecio++; continue; }
    total += c * Number(p.precio_ars);
  }
  return { total: centavos(total), sinPrecio, articulos };
}

/** Valor de la OT: el presupuesto, o materiales ÷ factor (estimado), o nada. */
export function valorOt(precio, materiales, factor = FACTOR_ESTIMADO) {
  const p = Number(precio) || 0;
  if (p > 0) return { valor: centavos(p), estimado: false };
  const m = Number(materiales?.total) || 0;
  if (m > 0) return { valor: centavos(m / (factor > 0 ? factor : FACTOR_ESTIMADO)), estimado: true };
  return { valor: 0, estimado: false, sin_valor: true };
}

/**
 * El valor de cada OT (23/11, igual en toda la app): el PRECIO del Plan y, si
 * no tiene, materiales ÷ % de materiales (estimado), con valorOt.
 * @param {{ precios: Map<string, number>, materiales: Map<string, { total: number }>, factor?: number }} d
 * @returns {Map<string, { valor: number, estimado: boolean }>} solo las OT con valor
 */
export function combinarValores({ precios = new Map(), materiales = new Map(), factor }) {
  const out = new Map();
  for (const [ot, precio] of precios) {
    if (Number(precio) > 0) out.set(String(ot), { valor: Number(precio), estimado: false });
  }
  for (const [ot, m] of materiales) {
    if (out.has(String(ot))) continue;
    const v = valorOt(0, m, factor);
    if (v.valor > 0) out.set(String(ot), { valor: v.valor, estimado: true });
  }
  return out;
}

/**
 * Las OT y los cobros de cada cliente (sin recortar por fecha).
 * @returns {{ clave, cliente_id, nombre, ots: object[], cobros: object[] }[]}
 */
export function cuentasPorOt({ proyectos = [], precios = new Map(), materiales = new Map(), ops = [], cuentasDeu, clientes = [], factor = FACTOR_ESTIMADO, entregas = new Map(), medioDe = null, hoy = "", modo = MODO_POR_DEFECTO }) {
  const indice = indiceClientes(clientes);
  const nombreDe = new Map(clientes.map((c) => [Number(c.id), c.nombre]));
  const por = new Map();
  const de = (clave, nombre) => {
    if (!por.has(clave)) por.set(clave, { clave, cliente_id: clave.startsWith("c") ? Number(clave.slice(1)) : null, nombre, ots: [], cobros: [] });
    return por.get(clave);
  };
  const otDe = new Map();
  for (const p of proyectos) {
    const k = claveNombre(p.cliente);
    // Manda el cliente de la OT (parte 6): el que tiene unido, o el de su nombre
    const id = clienteDeOt(p, clientes, indice);
    if (!k && !id) continue;
    const clave = id ? `c${id}` : `e${k}`;
    const v = valorOt(precios.get(String(p.ot)), materiales.get(String(p.ot)), factor);
    const cerrada = p.estado === "cerrado";
    const carga = fechaCargaOt(p) || "";
    const plan = fechaPlanOt(p);
    const entrega = cerrada ? fechaEntregaOt(p, { gypi: entregas.get(`p${p.id}`), hoy, modo }) : "";
    const ot = {
      proyecto_id: Number(p.id), ot: String(p.ot), obra: p.obra || "", descripcion: p.descripcion || "", estado: p.estado || "",
      // 01/12: la entregada va con el día de su entrega (no el día en que entró a Gypi)
      fecha: entrega || carga, carga, prevista: cerrada ? "" : plan,
      ...v, lleva_iva: Boolean(p.lleva_iva), entregada: cerrada,
      entrega, materiales: centavos(materiales.get(String(p.ot))?.total),
      sin_precio_materiales: materiales.get(String(p.ot))?.sinPrecio || 0,
    };
    de(clave, id ? nombreDe.get(id) || p.cliente : String(p.cliente).trim()).ots.push(ot);
    otDe.set(Number(p.id), clave);
  }
  for (const op of ops) {
    const ef = efectoCliente(op, cuentasDeu);
    // 18/12: los ⚖ ajustes de saldo van aparte de lo cobrado (importe > 0
    // baja el saldo, < 0 lo sube). Los que suben solo cuentan si se hicieron
    // desde el saldo según OT (esAjusteSegunOt); los viejos ya están en el valor de las OT
    const ajuste = op.origen === ORIGEN_AJUSTE_SALDO;
    if (ef >= 0 && !(ef > 0 && esAjusteSegunOt(op))) continue;
    const pid = op.proyecto_id ? Number(op.proyecto_id) : null;
    const propia = claveCliente(op, indice);
    // El cobro de una OT va a la cuenta del cliente de la OT, aunque se haya cargado a otro nombre
    const clave = (pid && otDe.get(pid)) || propia;
    if (!clave) continue;
    const s = de(clave, clave.startsWith("c") ? nombreDe.get(Number(clave.slice(1))) || op.entidad || "" : String(op.entidad || "").trim());
    s.cobros.push({
      id: op.id, fecha: op.fecha, importe: centavos(-ef), proyecto_id: pid && otDe.get(pid) === clave ? pid : null, tipo: op.tipo || "", descripcion: op.descripcion || "",
      medio: medioDe && op.origen !== ORIGEN_DESCUENTO && !ajuste ? medioDe(op) : "",
      ...(op.origen === ORIGEN_DESCUENTO ? { descuento: true } : {}),
      ...(ajuste ? { ajuste: true } : {}),
      ...(propia && propia !== clave ? { a_nombre_de: String(op.entidad || "").trim() || null } : {}),
    });
  }
  return [...por.values()].filter((s) => s.ots.length);
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * La fecha de la OT en el Plan (01/12): la columna ENTREGA, o si no es una
 * fecha, el último día de su SEMANA (fecha_objetivo). "" si no tiene.
 */
export function fechaPlanOt(p) {
  for (const f of [p?.fecha_entrega, p?.fecha_objetivo]) {
    const d = String(f || "").slice(0, 10);
    if (ISO.test(d)) return d;
  }
  return "";
}

/**
 * El día de entrega de una OT terminada (01/12, pedidos de Tadeo: "todas las
 * OT figuran al 12/10/26" y "hay OT que toman como entrega el 20/12 de este
 * año y en realidad fue de 2025"). Manda la columna ENTREGA del Nuevo Plan
 * de Trabajo; si no tiene fecha, el último día de su SEMANA. Como la OT ya
 * está terminada, la fecha no puede ser posterior a hoy ni al día en que
 * Gypi la vio terminada: la SEMANA (que no dice el año) va al último año en
 * que esa semana ya pasó. Si no hay nada del Plan, el día que anotó Gypi.
 * (La fecha de carga en Gypi no sirve: casi todas entraron el día que se
 * conectó la planilla.)
 * @param {object} p la OT con fecha_entrega, semana_objetivo, fecha_objetivo
 * @param {{ gypi?: string, hoy?: string, modo?: string }} o
 */
export function fechaEntregaOt(p, { gypi = "", hoy = "", modo = MODO_POR_DEFECTO } = {}) {
  const g = ISO.test(String(gypi || "")) ? String(gypi) : "";
  const limite = [g, ISO.test(String(hoy || "")) ? String(hoy) : ""].filter(Boolean).sort()[0] || "";
  const antes = (f) => !limite || f <= limite;
  const entrega = String(p?.fecha_entrega || "").slice(0, 10);
  if (ISO.test(entrega) && antes(entrega)) return entrega;
  const semana = Number(p?.semana_objetivo);
  if (Number.isInteger(semana) && semana > 0) {
    const anio = Number((limite || String(p?.fecha_objetivo || "")).slice(0, 4));
    if (anio) {
      for (let a = anio; a >= anio - 3; a--) {
        const fin = rangoSemana(semana, a, modo).fin;
        if (antes(fin)) return fin;
      }
    }
  }
  const objetivo = String(p?.fecha_objetivo || "").slice(0, 10);
  if (ISO.test(objetivo) && antes(objetivo)) return objetivo;
  return g || (ISO.test(entrega) ? entrega : "") || (ISO.test(objetivo) ? objetivo : "");
}

export const SIN_OBRA = "Sin obra";

/**
 * Las OT agrupadas por obra, con el subtotal de cada una (01/12, pedido de
 * Tadeo: "para poder identificar bien el valor que suma toda la obra"). Pura.
 * Las obras van en el orden en que aparece su primera OT (la lista ya viene
 * ordenada); las OT sin obra, juntas al final.
 * @param {object[]} filas OT con obra y los importes a sumar
 * @param {string[]} campos los importes que se suman (ej. valor, cobrado, saldo)
 * @returns {{ obra: string, n: number, ots: object[], [campo: string]: any }[]}
 */
export function agruparPorObra(filas = [], campos = ["valor", "cobrado", "saldo"]) {
  const grupos = new Map();
  for (const o of filas) {
    const nombre = String(o?.obra ?? "").replace(/\s+/g, " ").trim();
    const k = claveNombre(nombre) || "";
    if (!grupos.has(k)) grupos.set(k, { obra: k ? nombre : SIN_OBRA, ots: [] });
    grupos.get(k).ots.push(o);
  }
  const lista = [...grupos.entries()].sort(([a], [b]) => (a === "") - (b === "")).map(([, g]) => g);
  return lista.map((g) => ({
    ...g, n: g.ots.length,
    ...Object.fromEntries(campos.map((c) => [c, centavos(g.ots.reduce((t, o) => t + (Number(o[c]) || 0), 0))])),
  }));
}

/**
 * El resumen de un cliente desde una fecha. Cada OT con su IVA (201): valor
 * = neto × 1,21 si lleva IVA; neto e iva quedan aparte para mostrarlos.
 * @returns {{ ots: object[], sin_ot: number, valor: number, cobrado: number, saldo: number, estimadas: number, con_iva: number }}
 */
export function resumirCliente(c, { desde = "" } = {}) {
  const ots = c.ots.filter((o) => !desde || !o.fecha || o.fecha >= desde);
  const ids = new Set(ots.map((o) => o.proyecto_id));
  const cobros = c.cobros.filter((x) => !desde || x.fecha >= desde);
  const cobradoOt = new Map();
  const descontadoOt = new Map();
  let sinOt = 0;
  let descuentoSinOt = 0;
  for (const x of cobros) {
    const m = x.descuento ? descontadoOt : cobradoOt;
    if (x.proyecto_id && ids.has(x.proyecto_id)) m.set(x.proyecto_id, (m.get(x.proyecto_id) || 0) + x.importe);
    else {
      sinOt += x.importe;
      if (x.descuento) descuentoSinOt += x.importe;
    }
  }
  const filas = ots.map((o) => {
    const neto = centavos(o.valor);
    const valor = centavos(neto * factorIva(o));
    const cobrado = centavos(cobradoOt.get(o.proyecto_id) || 0);
    const descontado = centavos(descontadoOt.get(o.proyecto_id) || 0);
    return { ...o, neto, iva: centavos(valor - neto), valor, cobrado, descontado, saldo: centavos(valor - cobrado - descontado) };
  }).sort((a, b) => (b.fecha || "").localeCompare(a.fecha || "") || b.ot.localeCompare(a.ot));
  const valor = centavos(filas.reduce((s, o) => s + o.valor, 0));
  const cobrado = centavos(cobros.filter((x) => !x.descuento && !x.ajuste).reduce((s, x) => s + x.importe, 0));
  const descontado = centavos(cobros.filter((x) => x.descuento).reduce((s, x) => s + x.importe, 0));
  // 18/12: lo ajustado (⚖) va aparte; > 0 bajó el saldo, < 0 lo subió
  const ajustado = centavos(cobros.filter((x) => x.ajuste).reduce((s, x) => s + x.importe, 0));
  return {
    ots: filas, sin_ot: centavos(sinOt), descuento_sin_ot: centavos(descuentoSinOt), valor, cobrado, descontado, ...(ajustado ? { ajustado } : {}), saldo: centavos(valor - cobrado - descontado - ajustado), estimadas: filas.filter((o) => o.estimado).length,
    con_iva: filas.filter((o) => o.lleva_iva).length,
    ...repartoEntrega(filas, sinOt),
  };
}

/**
 * Cuánto del saldo es de OT entregadas y cuánto de OT que todavía no se
 * entregaron (22/11). Los cobros sin OT pagan primero las entregadas más
 * viejas, después las pendientes; lo que sobra queda a favor del cliente.
 * @param {{ valor: number, cobrado: number, saldo: number, fecha: string, entregada?: boolean }[]} filas
 * @returns {{ entregadas: { n, valor, cobrado, saldo }, pendientes: { n, valor, cobrado, saldo }, a_favor: number }}
 */
export function repartoEntrega(filas = [], sinOt = 0) {
  const grupo = (lista) => {
    const descontado = centavos(lista.reduce((s, o) => s + (o.descontado || 0), 0));
    return {
      n: lista.length,
      valor: centavos(lista.reduce((s, o) => s + o.valor, 0)),
      cobrado: centavos(lista.reduce((s, o) => s + o.cobrado, 0)),
      saldo: centavos(lista.reduce((s, o) => s + Math.max(0, o.saldo), 0)),
      // Lo cobrado de más en una OT también sirve para las otras
      sobra: centavos(lista.reduce((s, o) => s + Math.max(0, -o.saldo), 0)),
      // 10/12: lo descontado, solo si hay
      ...(descontado ? { descontado } : {}),
    };
  };
  const ent = grupo(filas.filter((o) => o.entregada));
  const pen = grupo(filas.filter((o) => !o.entregada));
  let libre = centavos((Number(sinOt) || 0) + ent.sobra + pen.sobra);
  const usaEnt = Math.min(ent.saldo, libre);
  libre = centavos(libre - usaEnt);
  const usaPen = Math.min(pen.saldo, libre);
  libre = centavos(libre - usaPen);
  const sinSobra = ({ sobra, ...g }) => g;
  return {
    entregadas: { ...sinSobra(ent), saldo: centavos(ent.saldo - usaEnt) },
    pendientes: { ...sinSobra(pen), saldo: centavos(pen.saldo - usaPen) },
    a_favor: libre,
  };
}

/**
 * 05/12 (pedido de Tadeo): "lo que hace a la cuenta corriente del cliente es
 * lo que pidió menos lo que pagó". Lo pedido y lo pagado de un cliente al día
 * `hasta` (vacío = todo): cada OT con su IVA en su fecha (la de entrega o la
 * de carga; sin fecha cuenta siempre) y cada cobro en la suya. Sin `hasta` da
 * el mismo saldo que resumirCliente.
 * Los descuentos (10/12) restan aparte, en `descontado`.
 * @returns {{ movs: { fecha: string, efecto: number }[], vendido: number, cobrado: number, descontado: number, saldo: number, ultimo: string }}
 */
export function cuentaOtAl(c, hasta = "") {
  const movs = [];
  let vendido = 0;
  let cobrado = 0;
  let descontado = 0;
  for (const o of c?.ots || []) {
    const fecha = o.fecha || o.carga || "";
    if (hasta && fecha && fecha > hasta) continue;
    const v = centavos(centavos(o.valor) * factorIva(o));
    vendido += v;
    if (v) movs.push({ fecha, efecto: v });
  }
  let ajustado = 0;
  for (const x of c?.cobros || []) {
    if (hasta && x.fecha > hasta) continue;
    if (x.descuento) descontado += x.importe;
    else if (x.ajuste) ajustado += x.importe;
    else cobrado += x.importe;
    movs.push({ fecha: x.fecha, efecto: -x.importe });
  }
  const ultimo = movs.map((m) => m.fecha).filter(Boolean).sort().pop() || "";
  return { movs, vendido: centavos(vendido), cobrado: centavos(cobrado), descontado: centavos(descontado), ajustado: centavos(ajustado), saldo: centavos(vendido - cobrado - descontado - ajustado), ultimo };
}

/**
 * Los saldos de clientes de la contabilidad (saldosClientes) pasados a "según
 * sus OT" (05/12): el cliente con OT lleva lo pedido menos lo pagado; el que
 * no tiene OT, el saldo del libro. Los clientes que solo aparecen en las OT
 * (sin movimientos en el libro) se suman. Cada renglón guarda `libro` (el
 * saldo contable, para la ficha, el ajuste y la compensación), `porOt` y
 * `movs` (para la antigüedad). Sin otClientes (todavía no se leyeron) quedan
 * los del libro.
 * @param {object[]} libro saldosClientes(...)
 * @param {object[]|null} otClientes cuentasPorOt(...) (o /api/finanzas/ot-clientes → clientes)
 */
export function saldosClientesSegunOt(libro = [], otClientes = null, { hasta = "" } = {}) {
  if (!otClientes) return libro.map((s) => ({ ...s, libro: s, porOt: false }));
  const porClave = new Map(otClientes.map((c) => [c.clave, c]));
  const out = libro.map((s) => {
    const c = porClave.get(s.clave);
    if (!c) return { ...s, libro: s, porOt: false };
    const r = cuentaOtAl(c, hasta);
    return { ...s, libro: s, porOt: true, vendido: r.vendido, cobrado: r.cobrado, descontado: r.descontado, saldo: r.saldo, movs: r.movs, ultimo: [s.ultimo, r.ultimo].filter(Boolean).sort().pop() || "" };
  });
  const ya = new Set(libro.map((s) => s.clave));
  for (const c of otClientes) {
    if (ya.has(c.clave)) continue;
    const base = { clave: c.clave, cliente_id: c.cliente_id ?? null, nombre: c.nombre || "", vendido: 0, cobrado: 0, saldo: 0, ultimo: "" };
    const r = cuentaOtAl(c, hasta);
    if (!r.movs.length) continue;
    out.push({ ...base, libro: base, porOt: true, vendido: r.vendido, cobrado: r.cobrado, descontado: r.descontado, saldo: r.saldo, movs: r.movs, ultimo: r.ultimo });
  }
  return out.sort((a, b) => b.saldo - a.saldo || String(a.nombre).localeCompare(String(b.nombre)));
}

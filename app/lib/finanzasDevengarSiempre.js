// app/lib/finanzasDevengarSiempre.js — A2 de la auditoría del 17/12: los
// conceptos que se devengan siempre. Sin migración.
//
// Decisión de Tadeo (17/12): luz, gas, agua, internet, teléfono, alquiler,
// honorarios y seguros se devengan siempre (primero el gasto contra
// Proveedores y después el pago). Trabajos de terceros NO ("depende del mes").
//
// La lista son cuentas de gasto del plan de cuentas. Mientras nadie la cambie,
// Gypi la arma sola con las cuentas cuyo nombre dice esas palabras
// (Electricidad, Gas, Agua Potable, Internet, Telefonía Fija, Alquileres,
// Honorarios Profesionales, Seguros…). Se cambia en Finanzas → 📆
// Devengamiento → Asientos para ordenar → ⚙️ Conceptos que se devengan siempre.
// Se guarda en config_sistema "finanzas_devengar_siempre":
//   { cuentas?: ["04.02.01.001.011", …], revisadas?: [id de operación, …] }
// (sin "cuentas" = la lista armada sola; "revisadas" = los pagos directos que
// el dueño marcó "Dejar así").
//
// Un pago directo es una operación de uno de esos gastos contra una caja o un
// banco (Electricidad a Caja), sin pasar por el proveedor. Se muestran en la
// bandeja de A3 y se ordenan con "🔁 Pasar por el proveedor":
//   - la misma operación pasa a ser el pago: Proveedores a Caja, con el
//     proveedor (queda en su historial);
//   - y se graba el gasto devengado: Electricidad a Proveedores, misma fecha e
//     importe (con el IVA y el centro de costo que tenía).
// El gasto del mes y la caja quedan igual; lo que cambia es que el proveedor
// queda con su cuenta corriente al día.

export const CLAVE_DEVENGAR_SIEMPRE = "finanzas_devengar_siempre";
/** Lo que dijo Tadeo, para mostrar en pantalla. */
export const CONCEPTOS_SIEMPRE = ["luz", "gas", "agua", "internet", "teléfono", "alquiler", "honorarios", "seguros"];
/** Hasta cuántos meses atrás se buscan pagos directos. */
export const MESES_DIRECTOS = 6;
const MAX_REVISADAS = 3000;
const CUENTA_PROVEEDORES = /^proveedores$/i;
const PALABRAS = /\b(luz|electricidad|energia electrica|gas|agua|internet|telefon\w*|alquiler\w*|honorario\w*|seguros?)\b/;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const dma = (f) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : "");

/** ¿Es una cuenta de gasto (del Estado de Resultados)? */
export function esCuentaDeGasto(c, cajas = new Set()) {
  if (!c?.codigo || c.activa === false || cajas.has(c.codigo)) return false;
  if (String(c.naturaleza || "").toUpperCase() === "H") return false; // una venta o un ingreso
  if (c.rubro) return /resultado|gasto|egreso|perdida/i.test(sinTildes(c.rubro));
  return /^0[4-9]/.test(String(c.codigo));
}

/** Las cuentas de gasto para elegir en la lista, por nombre. */
export function cuentasDeGastoParaElegir(cuentas = [], cajas = new Set()) {
  return cuentas.filter((c) => esCuentaDeGasto(c, cajas))
    .map((c) => ({ codigo: c.codigo, nombre: c.nombre || c.codigo }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** La lista armada sola: las cuentas de gasto cuyo nombre dice luz, gas, agua… */
export function cuentasPorDefecto(cuentas = [], cajas = new Set()) {
  return cuentas.filter((c) => esCuentaDeGasto(c, cajas) && PALABRAS.test(sinTildes(c.nombre))).map((c) => c.codigo);
}

/**
 * Lo guardado, limpio.
 * @returns {{ cuentas: string[], guardada: boolean, revisadas: string[] }}
 */
export function leerDevengarSiempre(valor, cuentas = [], cajas = new Set()) {
  const v = valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {};
  const existen = new Set(cuentas.map((c) => c.codigo));
  const guardada = Array.isArray(v.cuentas);
  const lista = guardada
    ? [...new Set(v.cuentas.map((x) => String(x || "").slice(0, 40)).filter((x) => x && (!existen.size || existen.has(x))))]
    : cuentasPorDefecto(cuentas, cajas);
  const revisadas = Array.isArray(v.revisadas) ? [...new Set(v.revisadas.map(String).filter((x) => /^\d+$/.test(x)))] : [];
  return { cuentas: lista, guardada, revisadas };
}

/** Lo que se guarda al cambiar la lista: solo cuentas de gasto que existen. */
export function cuentasParaGuardar(pedidas, cuentas = [], cajas = new Set()) {
  if (!Array.isArray(pedidas)) return { error: "Falta la lista de conceptos" };
  const validas = new Set(cuentas.filter((c) => esCuentaDeGasto(c, cajas)).map((c) => c.codigo));
  const lista = [...new Set(pedidas.map((x) => String(x || "").slice(0, 40)).filter(Boolean))];
  const malas = lista.filter((x) => !validas.has(x));
  if (malas.length) return { error: `Estas cuentas no son de gasto: ${malas.join(", ")}` };
  return { cuentas: lista };
}

/** Suma un pago a "Dejar así" (los más viejos se olvidan si la lista se llena). */
export function conRevisada(revisadas = [], id) {
  const s = String(id);
  return [...revisadas.filter((x) => x !== s), s].slice(-MAX_REVISADAS);
}

/** La fecha desde la que se buscan pagos directos (6 meses atrás, día 1). */
export function desdeDirectos(hoy) {
  const [a, m] = String(hoy).slice(0, 7).split("-").map(Number);
  const t = a * 12 + (m - 1) - MESES_DIRECTOS;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
}

/**
 * Los pagos directos de conceptos que se devengan siempre, del más nuevo al
 * más viejo. Solo en pesos.
 * @param {{ ops: object[], siempre: Set<string>, cajas: Set<string>, revisadas?: Set<string>, seCorrige?: (op) => boolean, cuentas?: object[], tesoreria?: object[] }} p
 */
export function gastosDirectos({ ops = [], siempre, cajas, revisadas = new Set(), seCorrige = () => true, cuentas = [], tesoreria = [] } = {}) {
  const nombre = new Map(cuentas.map((c) => [c.codigo, c.nombre || c.codigo]));
  const caja = new Map(tesoreria.map((t) => [t.cuenta, t.nombre || t.cuenta]));
  return ops
    .filter((o) => !o.anulada_at && siempre.has(o.cuenta_debe) && cajas.has(o.cuenta_haber)
      && (!o.moneda || o.moneda === "ARS") && !revisadas.has(String(o.id)) && centavos(o.total_ars ?? o.total) > 0)
    .map((o) => ({
      id: Number(o.id), fecha: o.fecha, cuenta: o.cuenta_debe, cuenta_nombre: nombre.get(o.cuenta_debe) || o.cuenta_debe,
      caja: o.cuenta_haber, caja_nombre: caja.get(o.cuenta_haber) || nombre.get(o.cuenta_haber) || o.cuenta_haber,
      total: centavos(o.total_ars ?? o.total), entidad: o.entidad || "", proveedor_id: o.proveedor_id ? Number(o.proveedor_id) : null,
      descripcion: o.descripcion || "", origen: o.origen || "manual", se_corrige: Boolean(seCorrige(o)),
    }))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || b.id - a.id);
}

/** La cuenta Proveedores del plan de cuentas (la misma que usa 🧾 Factura o gasto). */
export function cuentaDeProveedores(cuentas = []) {
  return cuentas.find((c) => CUENTA_PROVEEDORES.test(String(c.nombre || "").trim()))?.codigo || null;
}

/**
 * 🔁 Pasar por el proveedor: cómo queda la operación (el pago) y el gasto
 * devengado que se suma.
 * @returns {{ errores: string[], campos?: object, detalle?: object[], nueva?: object }}
 */
export function pasoPorProveedor(op, { cuentaProv, proveedor, cajas = new Set(), cuentas = [] } = {}) {
  const errores = [];
  if (!op) return { errores: ["No encontré esa operación"] };
  if (!cuentaProv) errores.push("Falta la cuenta \"Proveedores\" en el plan de cuentas.");
  if (!proveedor) errores.push("Elegí el proveedor.");
  if (op.moneda && op.moneda !== "ARS") errores.push("Solo se pasan por el proveedor los pagos en pesos.");
  if (!cajas.has(op.cuenta_haber)) errores.push("No es un pago con caja o banco.");
  const gasto = cuentas.find((c) => c.codigo === op.cuenta_debe);
  if (op.cuenta_debe === cuentaProv) errores.push("Ya está pasado por el proveedor.");
  else if (cuentas.length && !esCuentaDeGasto(gasto || { codigo: op.cuenta_debe, activa: true }, cajas)) errores.push("No es un gasto.");
  if (errores.length) return { errores };

  const total = centavos(op.total);
  const totalArs = centavos(op.total_ars ?? op.total);
  const iva = centavos(op.iva);
  const otros = centavos(op.otros_impuestos);
  const neto = op.neto == null ? centavos(total - iva - otros) : centavos(op.neto);
  const provId = Number(proveedor.id);
  const campos = { cuenta_debe: cuentaProv, proveedor_id: provId, entidad: null, neto: total, iva: 0, otros_impuestos: 0 };
  const detalle = Object.keys(campos)
    .filter((c) => String(op[c] ?? "") !== String(campos[c] ?? ""))
    .map((c) => ({ campo: c, antes: op[c] ?? null, despues: campos[c] ?? null }));
  const nueva = {
    fecha: op.fecha, tipo: op.tipo || null, proveedor_id: provId, entidad: null,
    proyecto_id: op.proyecto_id ?? null, centro_costo: op.centro_costo ?? null,
    neto, iva, otros_impuestos: otros, total, total_ars: totalArs, moneda: "ARS", tipo_cambio: null,
    cuenta_debe: op.cuenta_debe, cuenta_haber: cuentaProv,
    descripcion: [`Gasto devengado al ordenar el pago directo del ${dma(op.fecha)}`, op.descripcion].filter(Boolean).join(" · ").slice(0, 500),
    referencia: op.referencia || null, origen: "manual", estado: "confirmada",
  };
  return { errores: [], campos, detalle, nueva };
}

/** El texto del pendiente en el Inicio y en Para decidir hoy. */
export function textoDirectos(n) {
  return n === 1
    ? "1 gasto que se devenga siempre (luz, honorarios…) se pagó directo de la caja: pasalo por el proveedor"
    : `${n} gastos que se devengan siempre (luz, honorarios…) se pagaron directo de la caja: pasalos por el proveedor`;
}

/** El aviso al cargar uno directo contra la caja (null = no avisar). */
export function avisoCargaDirecta({ cuenta_debe, cuenta_haber } = {}, { siempre = [], cajas = new Set(), cuentas = [] } = {}) {
  if (!cuenta_debe || !siempre.includes(cuenta_debe) || !cajas.has(cuenta_haber)) return null;
  const nombre = cuentas.find((c) => c.codigo === cuenta_debe)?.nombre || cuenta_debe;
  return `${nombre} se devenga siempre: cargalo con 🧾 Factura o gasto para que quede la deuda con el proveedor y su pago.`;
}

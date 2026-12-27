// app/lib/sueldosLigar.js — Pagos de sueldo sin ligar (27/12, cambio 3 del
// plan de integración; migración 264).
//
// Un sueldo pagado por fuera de Finanzas → Sueldos (Mi caja → "Pago de
// sueldos", una transferencia del extracto, un asiento) baja Sueldos A Pagar
// en el libro pero no dice de qué empleado es: la liquidación lo seguía
// mostrando "a pagar". Esta bandeja junta esos movimientos y propone a quién
// van; el Dueño confirma y queda ligado (fin_operaciones.sueldo_partes) sin
// cargar nada de nuevo ni tocar de dónde vino (el extracto lo sigue
// reconociendo como suyo). Un mismo movimiento se puede repartir entre varios
// empleados (una transferencia que pagó a 3).
import { ORIGEN_LIQUIDACION, ORIGEN_PAGO_SUELDO, numeroSueldo, pagadoPorEmpleado, partesSueldo, totalesLiquidacion } from "./finanzasSueldos";

export const MAX_PARTES = 40;
/** Los movimientos de hasta estos días antes de la primera liquidación confirmada no entran (son de antes de Gypi). */
export const DIAS_ANTES = 20;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pesos = (n) => `$ ${centavos(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const importeDe = (op) => centavos(op?.total_ars ?? op?.total);

/** Las palabras de un nombre o un texto, sin tildes ni signos, en mayúsculas. */
export function palabras(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9Ñ]+/).filter(Boolean);
}

/** ¿El texto nombra al empleado? Todas sus palabras de 3 letras o más aparecen (en cualquier orden). */
export function nombraA(texto, nombre) {
  const t = new Set(palabras(texto));
  const n = palabras(nombre).filter((w) => w.length >= 3);
  return n.length > 0 && n.every((w) => t.has(w));
}

const sumarDias = (fecha, dias) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/**
 * Los movimientos que bajan Sueldos A Pagar sin ser un pago de Sueldos ni
 * estar ligados, desde poco antes de la primera liquidación confirmada.
 */
export function movimientosSinLigar(ops = [], { cuentaAPagar, liquidaciones = [] } = {}) {
  if (!cuentaAPagar) return [];
  const confirmadas = liquidaciones.filter((l) => l.estado === "confirmada" && l.fecha);
  if (!confirmadas.length) return [];
  const desde = sumarDias(confirmadas.map((l) => l.fecha).sort()[0], -DIAS_ANTES);
  return ops
    .filter((o) => !o.anulada_at && o.cuenta_debe === cuentaAPagar && o.origen !== ORIGEN_PAGO_SUELDO && o.origen !== ORIGEN_LIQUIDACION
      && !partesSueldo(o).length && importeDe(o) > 0 && String(o.fecha || "") >= desde)
    .sort((a, b) => (a.fecha === b.fecha ? Number(a.id) - Number(b.id) : a.fecha < b.fecha ? -1 : 1));
}

/**
 * Lo que le falta cobrar a cada empleado en cada liquidación confirmada,
 * contando los pagos y lo ya ligado: [{ liq, periodo, fecha, emp, nombre, falta }].
 */
export function faltantes({ liquidaciones = [], conceptos = [], ops = [] }) {
  const out = [];
  for (const l of liquidaciones) {
    if (l.estado !== "confirmada") continue;
    const pagado = pagadoPorEmpleado(l.id, ops);
    for (const e of totalesLiquidacion(l, conceptos).porEmpleado) {
      const falta = centavos(e.total - (pagado[e.empleado_id] || 0));
      if (falta > 0.009) out.push({ liq: Number(l.id), periodo: l.periodo, fecha: l.fecha, emp: e.empleado_id, nombre: e.nombre, falta });
    }
  }
  return out;
}

/** De varias liquidaciones posibles, la más cercana antes del pago (o la primera después). */
function masCercana(lista, fecha) {
  const antes = lista.filter((x) => x.fecha <= fecha).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  return antes[0] || [...lista].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0] || null;
}

/**
 * A quién va un movimiento: primero por el nombre del empleado en el texto
 * (entidad o descripción), si no por el importe exacto de lo que le falta a
 * uno solo.
 * @returns {{ liq: number, emp: string, nombre: string, periodo: string, importe: number, por: "nombre"|"importe" } | null}
 */
export function sugerencia(op, falta = []) {
  const importe = importeDe(op);
  const texto = `${op.entidad || ""} ${op.descripcion || ""}`;
  const porNombre = falta.filter((f) => nombraA(texto, f.nombre));
  const alcanza = porNombre.filter((f) => f.falta + 0.01 >= importe);
  const elegido = masCercana(alcanza.length ? alcanza : porNombre, op.fecha);
  if (elegido) return { liq: elegido.liq, emp: elegido.emp, nombre: elegido.nombre, periodo: elegido.periodo, importe: Math.min(importe, elegido.falta), por: "nombre" };
  const justos = falta.filter((f) => Math.abs(f.falta - importe) < 0.01);
  if (justos.length === 1) return { liq: justos[0].liq, emp: justos[0].emp, nombre: justos[0].nombre, periodo: justos[0].periodo, importe, por: "importe" };
  return null;
}

/**
 * Revisa cómo se reparte un movimiento entre empleados de liquidaciones.
 * La suma tiene que ser el importe del movimiento y nadie puede quedar
 * cobrando más de lo que le falta.
 * @param {object} op el movimiento (con total_ars)
 * @param {{ liq, empleado_id, importe }[]} partes
 * @param {{ liquidaciones: object[], conceptos: object[], ops: object[] }} ctx ops = pagos y ligados (sin este movimiento)
 * @returns {{ partes: { liq: number, emp: string, importe: number }[], errores: string[] }}
 */
export function validarPartes(op, partes = [], { liquidaciones = [], conceptos = [], ops = [] } = {}) {
  const errores = [];
  const lista = (Array.isArray(partes) ? partes : []).slice(0, MAX_PARTES + 1);
  if (!lista.length) errores.push("Elegí a qué empleado va");
  if (lista.length > MAX_PARTES) errores.push(`Hasta ${MAX_PARTES} empleados por movimiento`);
  const limpias = [];
  const suma = {};
  for (const p of lista) {
    const l = liquidaciones.find((x) => Number(x.id) === Number(p?.liq) && x.estado === "confirmada");
    if (!l) { errores.push("Elegí una liquidación confirmada"); continue; }
    const emp = String(p?.empleado_id ?? p?.emp ?? "");
    const renglon = (l.renglones || []).find((r) => String(r.empleado_id) === emp);
    if (!renglon) { errores.push(`Ese empleado no está en la liquidación ${l.periodo}`); continue; }
    const importe = numeroSueldo(p?.importe);
    if (!(importe > 0)) { errores.push(`${renglon.nombre}: falta el importe`); continue; }
    const k = `${l.id}:${emp}`;
    suma[k] = centavos((suma[k] || 0) + importe);
    limpias.push({ liq: Number(l.id), emp, importe });
  }
  const total = importeDe(op);
  const repartido = centavos(limpias.reduce((s, p) => s + p.importe, 0));
  if (limpias.length && Math.abs(repartido - total) >= 0.01) errores.push(`Repartiste ${pesos(repartido)} y el movimiento es de ${pesos(total)}`);
  for (const [k, monto] of Object.entries(suma)) {
    const [liqId, emp] = k.split(":");
    const l = liquidaciones.find((x) => String(x.id) === liqId);
    const tot = totalesLiquidacion(l, conceptos).porEmpleado.find((x) => x.empleado_id === emp);
    const falta = centavos((tot?.total || 0) - (pagadoPorEmpleado(l.id, ops.filter((o) => o.id !== op.id))[emp] || 0));
    if (monto > falta + 0.01) errores.push(`${tot?.nombre || "Un empleado"}: le falta cobrar ${pesos(falta)} en ${l.periodo}`);
  }
  return errores.length ? { partes: [], errores: [...new Set(errores)] } : { partes: limpias, errores: [] };
}

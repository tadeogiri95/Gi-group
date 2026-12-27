// app/lib/tarjetaConFactura.js — Consumo de tarjeta con factura = pago de esa
// factura (27/12, cambio 6 del plan de integración). Sin migración.
//
// Una compra con la tarjeta de un proveedor que además manda factura (por el
// S.O.S, Compras o una compra a mano) entraba dos veces: la factura como gasto
// contra Proveedores y el consumo de la planilla como otro gasto contra la
// tarjeta. El proveedor quedaba con deuda que ya se pagó. Ahora el consumo que
// tiene su factura (mismo comercio, mismo importe o la cuota justa, fecha
// cerca) va como pago: Debe Proveedores (ese proveedor) / Haber la tarjeta. Y
// los que ya entraron dobles se corrigen desde una bandeja en Movimientos.
import { tallerDe } from "./arreglosConFactura";
import { ORIGEN_TARJETA, partesConsumo } from "./finanzasTarjeta";

/** De dónde puede venir la factura del proveedor (con deuda en Proveedores). */
export const ORIGENES_FACTURA_PROV = ["sos", "compra_manual", "factura_oc", "factura_oc_otra", "factura_suelta", "gasto", "manual"];
export const DIAS_ANTES = 5;
export const DIAS_DESPUES = 20;

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const importe = (o) => centavos(o?.total_ars ?? o?.total);
const dias = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const sinCeros = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();

/** Los cobradores que van delante del comercio en el resumen ("MERPAGO*YPF"). */
const COBRADORES = new Set(["MERPAGO", "MERCADOPAGO", "PAGOS360", "PAYU", "DLO", "DLOCAL"]);
const palabras = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/)
  .filter((w) => w.length >= 3 && !COBRADORES.has(w) && !/^(SRL|SAS|SACI|SAIC)$/.test(w));

/**
 * ¿El comercio del resumen es ese proveedor? Todas las palabras del más
 * corto están en el otro, enteras o cortadas (el resumen corta los nombres:
 * "DISTRIBUIDORA BAUDRACC" es "DISTRIBUIDORA BAUDRACCO SA").
 */
export function mismoComercio(comercio, nombre) {
  const a = palabras(comercio);
  const b = palabras(nombre);
  if (!a.length || !b.length) return false;
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  const igual = (x, y) => x === y || (x.length >= 5 && y.startsWith(x)) || (y.length >= 5 && x.startsWith(y));
  return corto.every((w) => largo.some((y) => igual(w, y)));
}

/** ¿Es una factura de proveedor que dejó deuda (Haber Proveedores)? */
export function esFacturaProveedor(op, cuentasProv = new Set()) {
  return Boolean(op) && !op.anulada_at && cuentasProv.has(op.cuenta_haber) && ORIGENES_FACTURA_PROV.includes(op.origen)
    && importe(op) > 0 && Boolean(op.proveedor_id || String(op.entidad || "").trim());
}

/** El comercio de un consumo ya cargado ("SAN URBANO S A - 529877 · Zacarias Giri" → "SAN URBANO S A"). */
export function comercioDeDescripcion(desc) {
  const s = String(desc || "").split(" · ")[0].replace(/\s-\s*\d+\s*$/, "");
  return partesConsumo(s).comercio;
}

/** La cuota "03/06" → 6 (o 1 si no es en cuotas). */
const cuotas = (cuota) => {
  const m = /^(\d{1,2})\/(\d{1,2})$/.exec(String(cuota || ""));
  return m && Number(m[2]) > 1 ? Number(m[2]) : 1;
};

/**
 * ¿Qué tan bien le queda la factura al consumo? (menor es mejor, null si no es).
 * @param {{ comercio, total, signo?, fecha_consumo?, fecha, cuota? }} consumo
 */
export function cercaniaFactura(consumo, factura, proveedores = []) {
  if ((consumo?.signo ?? 1) < 0) return null;
  const t = centavos(consumo.total);
  const f = importe(factura);
  if (!(t > 0) || !(f > 0)) return null;
  const n = cuotas(consumo.cuota);
  const diferencia = Math.abs(t * n - f);
  if (diferencia > Math.max(1, n > 1 ? f * 0.01 : 0)) return null;
  const d = dias(consumo.fecha_consumo || consumo.fecha, factura.fecha);
  if (d < -DIAS_ANTES || d > DIAS_DESPUES) return null;
  if (!mismoComercio(consumo.comercio, tallerDe(factura, proveedores))) return null;
  return Math.abs(d) + diferencia;
}

/**
 * Las facturas que ya tienen su pago con tarjeta (por número y proveedor),
 * para no ligar dos consumos a la misma. Las en cuotas, por cuota.
 */
export function facturasPagadas(ops = [], tarjetas = new Set()) {
  const out = new Set();
  for (const o of ops) {
    if (o.anulada_at || !tarjetas.has(o.cuenta_haber) || !o.referencia) continue;
    const cuota = partesConsumo(String(o.descripcion || "").split(" · ")[0]).cuota;
    out.add(`${o.proveedor_id || String(o.entidad || "").toUpperCase()}|${sinCeros(o.referencia)}|${cuota}`);
  }
  return out;
}
const claveFactura = (fac, cuota = "") => `${fac.proveedor_id || String(fac.entidad || "").toUpperCase()}|${sinCeros(fac.referencia)}|${cuota}`;

/**
 * Para cada consumo nuevo de la planilla, la factura que paga (o nada).
 * Cada factura una sola vez (o una vez por cuota).
 * @returns {object[]} las filas, con paga: { op_id, fecha, total, referencia, proveedor } en las que tienen factura
 */
export function facturasDeConsumos(filas = [], { facturas = [], proveedores = [], pagadas = new Set() } = {}) {
  const usadas = new Set(pagadas);
  const nombre = (fac) => (fac.proveedor_id ? proveedores.find((p) => Number(p.id) === Number(fac.proveedor_id))?.nombre : null) || fac.entidad || "";
  return filas.map((f) => {
    if (!["nueva", "dudosa"].includes(f.estado)) return f;
    let mejor = null;
    for (const fac of facturas) {
      const k = claveFactura(fac, f.cuota);
      if (fac.referencia && usadas.has(k)) continue;
      const c = cercaniaFactura(f, fac, proveedores);
      if (c != null && (!mejor || c < mejor.c)) mejor = { fac, c, k };
    }
    if (!mejor) return f;
    if (mejor.fac.referencia) usadas.add(mejor.k);
    const fac = mejor.fac;
    return { ...f, paga: { op_id: fac.id, fecha: fac.fecha, total: importe(fac), referencia: fac.referencia || null, proveedor: nombre(fac), proveedor_id: fac.proveedor_id || null, entidad: fac.proveedor_id ? null : fac.entidad || null, cuenta: fac.cuenta_haber } };
  });
}

/** La operación de un consumo que paga una factura: Debe Proveedores (ese proveedor) / Haber la tarjeta. */
export function pagoConTarjeta(op, paga) {
  return {
    ...op, cuenta_debe: paga.cuenta, proveedor_id: paga.proveedor_id || null, entidad: paga.proveedor_id ? null : paga.entidad || null,
    referencia: paga.referencia || null,
    descripcion: `${op.descripcion}${paga.referencia ? ` · paga ${paga.referencia}` : " · paga la factura"}`.slice(0, 500),
  };
}

/**
 * Los consumos de tarjeta ya cargados como gasto que tienen además su factura
 * (para la bandeja). Cada consumo y cada factura en una sola pareja.
 * @param {{ consumos: object[], facturas: object[], proveedores: object[], tarjetas: Set<string>, cuentasProv: Set<string>, pagadas?: Set<string> }} ctx
 */
export function consumosConFactura({ consumos = [], facturas = [], proveedores = [], tarjetas, cuentasProv, pagadas = new Set() }) {
  const candidatas = [];
  for (const c of consumos) {
    if (c.anulada_at || !tarjetas.has(c.cuenta_haber) || cuentasProv.has(c.cuenta_debe)) continue;
    const base = String(c.descripcion || "").split(" · ")[0];
    const x = { comercio: comercioDeDescripcion(c.descripcion), total: importe(c), fecha: c.fecha, cuota: partesConsumo(base).cuota };
    for (const f of facturas) {
      if (!esFacturaProveedor(f, cuentasProv) || (f.referencia && pagadas.has(claveFactura(f, x.cuota)))) continue;
      const cc = cercaniaFactura(x, f, proveedores);
      if (cc != null) candidatas.push({ consumo: c, factura: f, c: cc, cuota: x.cuota });
    }
  }
  candidatas.sort((a, b) => a.c - b.c || Number(a.consumo.id) - Number(b.consumo.id));
  const usadosC = new Set();
  const usadasF = new Set();
  const out = [];
  for (const x of candidatas) {
    const kf = `${x.factura.id}|${x.cuota}`;
    if (usadosC.has(x.consumo.id) || usadasF.has(kf)) continue;
    usadosC.add(x.consumo.id);
    usadasF.add(kf);
    out.push({ consumo: x.consumo, factura: x.factura });
  }
  return out.sort((a, b) => (a.consumo.fecha < b.consumo.fecha ? 1 : -1));
}

export { ORIGEN_TARJETA };

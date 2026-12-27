// app/lib/arreglosConFactura.js — La factura del taller reemplaza al costo
// previsto del service o arreglo (27/12, cambio 5 del plan de integración).
// Sin migración.
//
// Flota y Maquinaria crean solos un gasto "para revisar" por el costo del
// arreglo (finanzasMantenimiento.js), sin número de comprobante. Cuando
// después llega la factura del taller (S.O.S, Cargar gasto, Mi caja,
// Compras), el control de repetidas busca por número y no lo encuentra: el
// gasto y la deuda quedaban al doble. Acá se reconoce la pareja: mismo taller
// (o importe justo si el arreglo no dice taller), importe parecido y la
// factura de poco antes a un par de meses después. Al confirmar, el previsto
// se anula y queda anotado en la lista de quitados con la factura que lo
// reemplazó, así Flota no lo vuelve a crear.
import { CARGADA_POR, vinculoDeGrupo } from "./finanzasIntegracion";
import { claveNombre } from "./finanzasProveedores";

/** De dónde puede venir la factura del taller. */
export const ORIGENES_FACTURA = ["sos", "gasto", "mi_caja", "compra_manual", "factura_suelta", "factura_oc", "factura_oc_otra", "manual"];
export const DIAS_ANTES = 10;
export const DIAS_DESPUES = 60;
/** Con el mismo taller: la factura entre el 90 % y el 130 % del previsto (el previsto suele ir sin IVA o redondeado). */
export const RANGO_TALLER = [0.9, 1.3];
/** Sin taller en el arreglo: solo el importe justo (1 %). */
export const RANGO_SIN_TALLER = [0.99, 1.01];

const centavos = (n) => Math.round((Number(n) || 0) * 100) / 100;
const importe = (o) => centavos(o?.total_ars ?? o?.total);
const palabras = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 3);
const dias = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** ¿El gasto lo creó Gypi desde Flota o Maquinaria y todavía es el previsto (vivo, sin pagar)? */
export function esPrevisto(op, pagados = new Set()) {
  return Boolean(op) && !op.anulada_at && op.origen === "gasto" && op.cargada_por_nombre === CARGADA_POR
    && Boolean(vinculoDeGrupo(op.origen_id)) && !String(op.origen_id).endsWith("-p") && !pagados.has(String(op.origen_id));
}

/** Los grupos de los previstos que ya tienen su pago ("g…-p"): esos no se reemplazan solos. */
export const gruposPagados = (ops = []) => new Set(ops.filter((o) => !o.anulada_at && /^g[ab][0-9a-f]{11}-p$/.test(String(o.origen_id || ""))).map((o) => String(o.origen_id).slice(0, -2)));

/** El nombre del taller de un movimiento (proveedor de la lista o lo escrito). */
export function tallerDe(op, proveedores = []) {
  const p = op?.proveedor_id ? proveedores.find((x) => Number(x.id) === Number(op.proveedor_id)) : null;
  return String(p?.nombre || op?.proveedor_nombre || op?.entidad || op?.nombre || "").trim();
}

/** ¿Es el mismo taller? Por el proveedor de la lista o porque un nombre contiene todas las palabras del otro. */
export function mismoTaller(a, b, proveedores = []) {
  if (a?.proveedor_id && b?.proveedor_id) return Number(a.proveedor_id) === Number(b.proveedor_id);
  const x = tallerDe(a, proveedores);
  const y = tallerDe(b, proveedores);
  if (!x || !y) return false;
  if (claveNombre(x) === claveNombre(y)) return true;
  const px = palabras(x);
  const py = palabras(y);
  const [corto, largo] = px.length <= py.length ? [px, new Set(py)] : [py, new Set(px)];
  return corto.length > 0 && corto.every((w) => largo.has(w));
}

/**
 * ¿Esta factura es la del previsto? Devuelve qué tan cerca está (menor es mejor) o null.
 * @param {{ fecha, total_ars, proveedor_id?, entidad?, nombre? }} factura
 * @param {object} previsto
 */
export function cercania(factura, previsto, proveedores = []) {
  const f = importe(factura);
  const p = importe(previsto);
  if (!(f > 0) || !(p > 0) || !factura?.fecha || !previsto?.fecha) return null;
  const d = dias(previsto.fecha, factura.fecha);
  if (d < -DIAS_ANTES || d > DIAS_DESPUES) return null;
  const hayTaller = Boolean(tallerDe(previsto, proveedores));
  if (hayTaller && !mismoTaller(factura, previsto, proveedores)) return null;
  const [min, max] = hayTaller ? RANGO_TALLER : RANGO_SIN_TALLER;
  const r = f / p;
  if (r < min || r > max) return null;
  return Math.abs(r - 1) * 100 + Math.abs(d) / 10;
}

/** El previsto que mejor le queda a una factura (o null). */
export function previstoDeFactura(factura, previstos = [], proveedores = []) {
  let mejor = null;
  for (const p of previstos) {
    const c = cercania(factura, p, proveedores);
    if (c != null && (!mejor || c < mejor.c)) mejor = { p, c };
  }
  return mejor?.p || null;
}

/**
 * Las parejas previsto ↔ factura ya cargadas las dos (para la bandeja).
 * Cada previsto y cada factura van en una sola pareja, la más cercana.
 * @returns {{ previsto: object, factura: object }[]}
 */
export function parejasRepetidas({ previstos = [], facturas = [], proveedores = [] }) {
  const candidatas = [];
  for (const p of previstos) {
    for (const f of facturas) {
      if (f.id === p.id || f.anulada_at || !ORIGENES_FACTURA.includes(f.origen) || f.cargada_por_nombre === CARGADA_POR || vinculoDeGrupo(f.origen_id)) continue;
      const c = cercania(f, p, proveedores);
      if (c != null) candidatas.push({ previsto: p, factura: f, c });
    }
  }
  candidatas.sort((a, b) => a.c - b.c || Number(a.previsto.id) - Number(b.previsto.id));
  const usadosP = new Set();
  const usadasF = new Set();
  const out = [];
  for (const x of candidatas) {
    if (usadosP.has(x.previsto.id) || usadasF.has(x.factura.id)) continue;
    usadosP.add(x.previsto.id);
    usadasF.add(x.factura.id);
    out.push({ previsto: x.previsto, factura: x.factura });
  }
  return out.sort((a, b) => (a.previsto.fecha < b.previsto.fecha ? 1 : -1));
}

/** "v:12" / "m:7" de un previsto (la clave de la lista de quitados). */
export function vinculoDePrevisto(op) {
  const v = vinculoDeGrupo(op?.origen_id);
  return v ? `${v.modulo === "vehiculo" ? "v" : "m"}:${v.id}` : null;
}

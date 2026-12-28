// app/lib/clientesCuit.js — "El CUIT se completa solo" (28/12, cambio 8 del
// plan de integración). Sin migración.
//
// Al 25/12 casi ningún cliente tenía el CUIT cargado, y el CUIT es lo más
// seguro para reconocer a un cliente (las facturas del S.O.S y muchas
// transferencias lo traen). Gypi ya lo ve en dos lugares:
//   - las facturas de venta del S.O.S guardadas (CUIT + razón social),
//   - el texto del banco de los cobros ("30717953866-FAC-…") que ya están
//     ligados a un cliente.
// Si un cliente no tiene CUIT y en esos lugares aparece uno solo para él (y
// ese CUIT no es de otro cliente), se propone guardarlo con un toque.
// Un CUIT que aparece con varios clientes no se propone (puede ser de quien
// paga por otros, o el de la propia empresa).
import { cuitDe } from "./finanzasBanco";
import { emparejarCliente, indiceClientes } from "./finanzasClientes";
import { claveNoEs } from "./clientesNombres";
import { claveNombre } from "./finanzasProveedores";

const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const digitos = (v) => String(v || "").replace(/\D/g, "");

/** ¿Es un CUIT de verdad (11 números con el dígito verificador bien)? */
export function cuitValido(v) {
  const d = digitos(v);
  if (!/^(20|23|24|27|30|33|34)\d{9}$/.test(d)) return false;
  const suma = PESOS.reduce((s, p, i) => s + p * Number(d[i]), 0);
  const r = 11 - (suma % 11);
  const dv = r === 11 ? 0 : r;
  return dv !== 10 && dv === Number(d[10]);
}

/** "30717953866" → "30-71795386-6". */
export const conGuiones = (v) => {
  const d = digitos(v);
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : d;
};

/**
 * Los CUIT que faltan cargar.
 * @param {{ clientes: object[], operaciones?: object[], facturas?: { cuit, nombre }[], noEs?: Set<string>|string[] }} ctx
 *   operaciones: las de Deudores (el texto del banco va en descripcion);
 *   facturas: las de venta del S.O.S guardadas.
 * @returns {{ clave: string, tipo: "cuit", nombre: string, saldo: number, cliente: object, cuit: string, facturas: number, banco: number }[]}
 */
export function cuitsParaCompletar({ clientes = [], operaciones = [], facturas = [], noEs = new Set() }) {
  const no = noEs instanceof Set ? noEs : new Set(noEs);
  const indice = indiceClientes(clientes);
  const porId = new Map(clientes.map((c) => [Number(c.id), c]));
  const cargados = new Set(clientes.map((c) => digitos(c.cuit)).filter(Boolean));
  const vistos = new Map(); // cuit → Map(id → { facturas, banco })
  const sumar = (cuit, id, de) => {
    if (!id || !cuitValido(cuit) || cargados.has(cuit)) return;
    if (!vistos.has(cuit)) vistos.set(cuit, new Map());
    const m = vistos.get(cuit);
    const x = m.get(id) || { facturas: 0, banco: 0 };
    x[de] += 1;
    m.set(id, x);
  };
  for (const o of operaciones) {
    if (o.anulada_at) continue;
    const cuit = cuitDe(o.descripcion);
    if (!cuit) continue;
    const id = o.cliente_id ? indice.destino(o.cliente_id) : indice.porNombre.get(claveNombre(o.entidad));
    sumar(cuit, Number(id) || 0, "banco");
  }
  for (const f of facturas) {
    const c = emparejarCliente(f.nombre, clientes);
    if (c) sumar(digitos(f.cuit), indice.destino(c.id), "facturas");
  }
  const porCliente = new Map(); // id → [{ cuit, ... }]
  for (const [cuit, m] of vistos) {
    if (m.size !== 1) continue; // el mismo CUIT con varios clientes: no se sabe de quién es
    const [[id, veces]] = [...m];
    if (!porCliente.has(id)) porCliente.set(id, []);
    porCliente.get(id).push({ cuit, ...veces });
  }
  const out = [];
  for (const [id, lista] of porCliente) {
    const c = porId.get(id);
    if (!c || c.activo === false || c.unido_a || digitos(c.cuit)) continue;
    const vivos = lista.filter((x) => !no.has(claveNoEs(`c${id}`, `e${x.cuit}`)));
    if (vivos.length !== 1) continue; // dos CUIT distintos para el mismo cliente: que lo vea una persona
    out.push({ clave: `c${id}|cuit`, tipo: "cuit", nombre: c.nombre, saldo: 0, cliente: c, ...vivos[0] });
  }
  return out.sort((a, b) => (b.facturas + b.banco) - (a.facturas + a.banco) || String(a.nombre).localeCompare(String(b.nombre)));
}

/** Las facturas de venta del S.O.S guardadas, solo CUIT y nombre, sin repetir. */
export function facturasConCuit(valor, max = 3000) {
  const lista = Array.isArray(valor?.facturas) ? valor.facturas : [];
  const out = new Map();
  for (const f of lista) {
    const cuit = digitos(f?.cuit);
    if (cuit.length !== 11 || !f?.nombre) continue;
    const k = `${cuit}|${String(f.nombre).slice(0, 120)}`;
    if (!out.has(k)) out.set(k, { cuit, nombre: String(f.nombre).slice(0, 120) });
    if (out.size >= max) break;
  }
  return [...out.values()];
}

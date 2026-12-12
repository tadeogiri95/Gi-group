// app/lib/clientesComercial.js — 🤝 Comercial → Clientes (N2, auditoría 12/12).
//
// Junta la agenda de clientes con sus presupuestos: cuántos tiene, cuántos
// siguen abiertos (borrador o enviado), cuánto suman los aprobados y cuál fue
// el último. El presupuesto guarda el nombre del cliente, así que se unen por
// el nombre (sin tildes ni mayúsculas). Un cliente que solo figura en un
// presupuesto (cargado antes de la agenda) también aparece.

const clave = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
const ABIERTOS = new Set(["borrador", "enviado"]);

/**
 * clientes: los de /api/presupuestos?clientes=1 ({ clave, cliente_id, nombre, cuit, telefono, email, … }).
 * presupuestos: la lista de /api/presupuestos ({ codigo, cliente, fecha, estado, total }).
 * Devuelve un renglón por cliente, primero los que tienen el presupuesto más reciente.
 */
export function resumirClientes(clientes = [], presupuestos = []) {
  const porNombre = new Map();
  for (const c of clientes || []) {
    const k = clave(c?.nombre);
    if (!k || porNombre.has(k)) continue;
    porNombre.set(k, { ...c, cantidad: 0, abiertos: 0, aprobados: 0, totalAprobado: 0, ultimo: null });
  }
  for (const p of presupuestos || []) {
    const k = clave(p?.cliente);
    if (!k) continue;
    if (!porNombre.has(k)) porNombre.set(k, { clave: null, cliente_id: null, nombre: String(p.cliente).trim(), soloPresupuesto: true, cantidad: 0, abiertos: 0, aprobados: 0, totalAprobado: 0, ultimo: null });
    const r = porNombre.get(k);
    r.cantidad += 1;
    if (ABIERTOS.has(p.estado || "borrador")) r.abiertos += 1;
    if (p.estado === "aprobado") { r.aprobados += 1; r.totalAprobado += Number(p.total) || 0; }
    if (!r.ultimo || String(p.fecha || "") > String(r.ultimo.fecha || "")) r.ultimo = { codigo: p.codigo, fecha: p.fecha, estado: p.estado || "borrador" };
  }
  return [...porNombre.values()].sort((a, b) => {
    const fa = a.ultimo?.fecha || "", fb = b.ultimo?.fecha || "";
    if (fa !== fb) return fa < fb ? 1 : -1;
    return a.nombre.localeCompare(b.nombre, "es");
  });
}

/** Busca por nombre, CUIT, teléfono o mail. */
export function buscarClientes(lista = [], texto = "") {
  const t = clave(texto);
  if (!t) return lista;
  return lista.filter((c) => clave([c.nombre, c.cuit, c.telefono, c.email, c.contacto].filter(Boolean).join(" ")).includes(t));
}

/** Texto corto de cuántos presupuestos tiene. */
export function detallePresupuestos(c) {
  if (!c.cantidad) return "Sin presupuestos todavía";
  const partes = [`${c.cantidad} ${c.cantidad === 1 ? "presupuesto" : "presupuestos"}`];
  if (c.abiertos) partes.push(`${c.abiertos} ${c.abiertos === 1 ? "abierto" : "abiertos"}`);
  if (c.aprobados) partes.push(`${c.aprobados} ${c.aprobados === 1 ? "aprobado" : "aprobados"}`);
  return partes.join(" · ");
}

// app/lib/avisoLlegada.js — Aviso al que pidió cuando llega su material
// (auditoría 04/12, D3; menú C6 del 03/12). Cuando se recibe mercadería de
// una OC (Compras o el chofer en Logística), cada persona que había pedido
// algo de esos renglones recibe un aviso en su bandeja (notificaciones, a su
// legajo) y, si tiene la app instalada, en el celular. Quien recibe no se
// avisa a sí mismo. Si algo falla, la recepción sigue igual.
import { cantidadEnStock } from "./ordenesCompra";

const numTexto = (n) => String(Math.round(Number(n || 0) * 1000) / 1000).replace(".", ",");

/**
 * Arma los avisos (uno por persona) de lo que acaba de llegar.
 * @param {{ oc: object, lineas: {item_id, cantidad}[], items: object[], pedidos: object[], empleados: object[], recibe?: string|null }} d
 * @returns {{ legajo: number, empleado_id: string, asunto: string, detalle: string }[]}
 */
export function avisosDeLlegada({ oc = {}, lineas = [], items = [], pedidos = [], empleados = [], recibe = null } = {}) {
  const itemPorId = new Map((items || []).map((it) => [it.id, it]));
  const pedidoPorId = new Map((pedidos || []).map((p) => [p.id, p]));
  const empPorId = new Map((empleados || []).map((e) => [e.id, e]));
  const porPersona = new Map();
  for (const l of lineas || []) {
    const it = itemPorId.get(l.item_id);
    const p = it?.pedido_id ? pedidoPorId.get(it.pedido_id) : null;
    if (!p?.empleado_id || p.empleado_id === recibe) continue;
    const emp = empPorId.get(p.empleado_id);
    if (!emp || emp.legajo === null || emp.legajo === undefined) continue;
    const cant = cantidadEnStock(l.cantidad, it);
    if (!(cant > 0)) continue;
    const unidad = it.unidad_stock || p.unidad || it.unidad || "";
    const texto = `${p.descripcion || it.descripcion || p.sku}: ${numTexto(cant)}${unidad ? ` ${unidad}` : ""}${p.ot ? ` (OT ${p.ot})` : ""}`;
    if (!porPersona.has(p.empleado_id)) porPersona.set(p.empleado_id, { legajo: emp.legajo, empleado_id: p.empleado_id, renglones: [] });
    porPersona.get(p.empleado_id).renglones.push(texto);
  }
  const de = [oc.numero ? `OC N° ${oc.numero}` : null, oc.proveedor_nombre || null].filter(Boolean).join(", ");
  return [...porPersona.values()].map((x) => ({
    legajo: x.legajo,
    empleado_id: x.empleado_id,
    asunto: x.renglones.length === 1 ? "📦 Llegó lo que pediste" : `📦 Llegaron ${x.renglones.length} cosas que pediste`,
    detalle: `${x.renglones.join(" · ")}${de ? ` — ${de}` : ""}`.slice(0, 500),
  }));
}

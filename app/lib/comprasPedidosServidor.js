// app/lib/comprasPedidosServidor.js — /api/compras: pedidos de materiales (crear,
// anular, editar, liberar). Salió de app/api/compras/route.js en la auditoría 24/12, C1.
import { NextResponse } from "next/server";
import { sbGet, sbPost, sbPatch } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { puedePedir, puedeAnularPedido, puedeEditarPedido, cambiosPedido } from "./compras";
import { ORIGENES_PEDIDO } from "./pedidoProblema";
import { grabarUnaVez, opIdsTanda, yaGrabadas } from "./comprasSinRepetidos";
import { nombreEmpleado } from "./comprasRecepcion";

import { faltaMigracionLink, FALTA_224 } from "./comprasMigracionServidor";
import { esComprador } from "./comprasProveedoresServidor";

/** Artículo del catálogo y OT de un pedido nuevo o corregido: { articulo, datos } o { error }. */
export async function datosDelPedido(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  let articulo = null;
  if (d.sku) {
    [articulo] = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(d.sku)}&select=sku,nombre,unidad,division&limit=1`, opts)) || [];
    if (!articulo) return { error: NextResponse.json({ error: "Ese artículo no está en el stock. Puede que falte sincronizar la planilla." }, { status: 404 }) };
  }
  let ot = null;
  if (d.ot) {
    const [proyecto] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(d.ot)}&select=ot&limit=1`, opts)) || [];
    if (!proyecto) return { error: NextResponse.json({ error: `No encontré la OT ${d.ot}` }, { status: 404 }) };
    ot = proyecto.ot;
  }
  return {
    articulo,
    datos: {
      sku: articulo?.sku ?? null,
      descripcion: (d.descripcion || articulo?.nombre || articulo?.sku).slice(0, 200),
      unidad: d.unidad || articulo?.unidad || null,
      cantidad: d.cantidad,
      ot,
      para_fecha: d.para_fecha,
      notas: d.notas,
      // Link del producto (224): solo si hay, así sin la migración se sigue pidiendo igual
      ...(d.link ? { link: d.link } : {}),
    },
  };
}

export async function crearPedido(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  if (!puedePedir(sesion.rol)) {
    return NextResponse.json({ error: "Los pedidos de material los hacen los jefes de taller y la oficina" }, { status: 403 });
  }
  // D2 (auditoría 12/12, 238): el mismo pedido que llega dos veces no se graba de nuevo
  const opIds = opIdsTanda(d.op_id, 1);
  const [previo] = await yaGrabadas(sesion, "pedidos_compra", opIds);
  if (previo) return NextResponse.json({ ok: true, ya: true, pedido: previo });
  // Desde un problema (185): el problema tiene que ser de la empresa; el pendiente de obra trae su OT
  let origen = {};
  if (d.origen) {
    const { tabla } = ORIGENES_PEDIDO[d.origen];
    const [prob] = (await sbGet(`${tabla}?id=eq.${d.origen_id}&empresa_id=eq.${e}&select=*&limit=1`, opts)) || [];
    if (!prob) return NextResponse.json({ error: "No encontré ese problema" }, { status: 404 });
    origen = { origen: d.origen, origen_id: d.origen_id };
    if (d.origen === "pendiente_obra" && !d.ot && prob.ot) d = { ...d, ot: prob.ot };
  }
  const { articulo, datos, error } = await datosDelPedido(sesion, d);
  if (error) return error;
  const [empleado] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre,division&limit=1`, { ...opts, silent: true, fallback: [] })) || []
    : [];
  const fila = {
    empresa_id: e,
    ...datos,
    division: (articulo?.division || empleado?.division || null)?.slice?.(0, 60) ?? null,
    estado: "pendiente",
    empleado_id: sesion.empleado_id || null,
    empleado_nombre: empleado?.nombre ? String(empleado.nombre).slice(0, 120) : null,
    ...origen,
  };
  let creado;
  try {
    const r = await grabarUnaVez(sesion, "pedidos_compra", fila, opIds);
    [creado] = r.filas;
    if (r.ya) return NextResponse.json({ ok: true, ya: true, pedido: creado || fila });
  } catch (err) {
    if (origen.origen && /origen/.test(String(err?.message)) && /42703|PGRST204|schema cache/.test(String(err?.message))) {
      return NextResponse.json({ error: "Para pedir material desde un problema falta correr la migración 185 en Supabase." }, { status: 409 });
    }
    if (faltaMigracionLink(err)) return NextResponse.json({ error: FALTA_224 }, { status: 409 });
    throw err;
  }
  broadcastRefresh(e, "pedidos_compra");
  return NextResponse.json({ ok: true, pedido: creado || fila });
}

/** Varios pedidos de una vez (pegados de la planilla): todos del catálogo, mismos datos comunes. */
export async function crearPedidos(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  if (!puedePedir(sesion.rol)) {
    return NextResponse.json({ error: "Los pedidos de material los hacen los jefes de taller y la oficina" }, { status: 403 });
  }
  const cantidades = new Map();
  for (const it of d.items) cantidades.set(it.sku, Math.round(((cantidades.get(it.sku) || 0) + it.cantidad) * 1000) / 1000);
  const skus = [...cantidades.keys()];
  const lista = skus.map((s) => `"${s}"`).join(",");
  const articulos = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=in.(${encodeURIComponent(lista)})&select=sku,nombre,unidad,division`, opts)) || [];
  const porSku = new Map(articulos.map((a) => [a.sku, a]));
  const faltan = skus.filter((s) => !porSku.has(s));
  if (faltan.length) {
    return NextResponse.json({ error: `No están en el stock: ${faltan.slice(0, 5).join(", ")}${faltan.length > 5 ? "…" : ""}. Puede que falte sincronizar la planilla.` }, { status: 404 });
  }
  let ot = null;
  if (d.ot) {
    const [proyecto] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(d.ot)}&select=ot&limit=1`, opts)) || [];
    if (!proyecto) return NextResponse.json({ error: `No encontré la OT ${d.ot}` }, { status: 404 });
    ot = proyecto.ot;
  }
  const [empleado] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre,division&limit=1`, { ...opts, silent: true, fallback: [] })) || []
    : [];
  const filas = skus.map((sku) => {
    const a = porSku.get(sku);
    return {
      empresa_id: e,
      sku,
      descripcion: String(a.nombre || sku).slice(0, 200),
      unidad: a.unidad || null,
      cantidad: cantidades.get(sku),
      ot,
      para_fecha: d.para_fecha,
      notas: d.notas,
      division: (a.division || empleado?.division || null)?.slice?.(0, 60) ?? null,
      estado: "pendiente",
      empleado_id: sesion.empleado_id || null,
      empleado_nombre: empleado?.nombre ? String(empleado.nombre).slice(0, 120) : null,
    };
  });
  // D2 (auditoría 12/12, 238): la misma tanda que llega dos veces no se graba de nuevo
  const opIds = opIdsTanda(d.op_id, filas.length);
  const previos = await yaGrabadas(sesion, "pedidos_compra", opIds);
  if (previos.length) return NextResponse.json({ ok: true, ya: true, creados: previos.length });
  const { filas: creados, ya } = await grabarUnaVez(sesion, "pedidos_compra", filas, opIds);
  if (ya) return NextResponse.json({ ok: true, ya: true, creados: creados.length });
  broadcastRefresh(e, "pedidos_compra");
  return NextResponse.json({ ok: true, creados: creados.length || filas.length });
}

export async function anularPedido(sesion, id) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const filtro = `pedidos_compra?id=eq.${id}&empresa_id=eq.${e}`;
  const [pedido] = (await sbGet(`${filtro}&select=id,estado,empleado_id&limit=1`, opts)) || [];
  if (!pedido) return NextResponse.json({ error: "No encontré ese pedido" }, { status: 404 });
  if (pedido.estado === "anulado") return NextResponse.json({ ok: true, pedido });
  const comprador = await esComprador(sesion);
  if (!puedeAnularPedido(pedido, { comprador, empleadoId: sesion.empleado_id })) {
    const motivo = pedido.estado !== "pendiente"
      ? "Ese pedido ya está en una orden de compra. Pedile a Administración que lo saque."
      : "Solo podés anular tus pedidos. Pedíselo a Administración.";
    return NextResponse.json({ error: motivo }, { status: 403 });
  }
  const [fila] = (await sbPatch(`${filtro}&estado=eq.pendiente`, { estado: "anulado", anulado_por: sesion.empleado_id || null, anulado_at: new Date().toISOString() }, opts)) || [];
  broadcastRefresh(e, "pedidos_compra");
  return NextResponse.json({ ok: true, pedido: fila || null });
}

/** Corrige un pedido pendiente y deja registro de quién, cuándo y qué cambió (121). */
export async function editarPedido(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const filtro = `pedidos_compra?id=eq.${d.id}&empresa_id=eq.${e}`;
  const [pedido] = (await sbGet(`${filtro}&select=*&limit=1`, opts)) || [];
  if (!pedido) return NextResponse.json({ error: "No encontré ese pedido" }, { status: 404 });
  const comprador = await esComprador(sesion);
  if (!puedeEditarPedido(pedido, { comprador, empleadoId: sesion.empleado_id })) {
    const motivo = pedido.estado === "en_oc"
      ? "Ese pedido ya está en una orden de compra: corregilo desde la orden."
      : pedido.estado !== "pendiente"
        ? "Ese pedido ya no está pendiente: no se puede corregir."
        : "Solo podés corregir tus pedidos. Pedíselo a Administración.";
    return NextResponse.json({ error: motivo }, { status: 403 });
  }
  const { datos, error } = await datosDelPedido(sesion, d);
  if (error) return error;
  // Borrar el link (224) también es un cambio; sin la migración el pedido no tiene la columna
  if ("link" in pedido) datos.link = d.link || null;
  else if (d.link) return NextResponse.json({ error: FALTA_224 }, { status: 409 });
  const cambios = cambiosPedido(pedido, datos);
  if (!cambios.length) return NextResponse.json({ ok: true, pedido, cambios: [] });
  const quien = await nombreEmpleado(sesion);
  const ahora = new Date().toISOString();
  const [fila] = (await sbPatch(`${filtro}&estado=eq.pendiente`, {
    ...datos, editado_por: sesion.empleado_id || null, editado_por_nombre: quien, editado_at: ahora,
  }, opts)) || [];
  if (!fila) return NextResponse.json({ error: "Ese pedido ya no está pendiente (lo anularon o lo pasaron a una orden de compra). Actualizá la lista." }, { status: 409 });
  await sbPost("pedidos_compra_cambios", {
    empresa_id: e, pedido_id: pedido.id, cambios, empleado_id: sesion.empleado_id || null, empleado_nombre: quien, created_at: ahora,
  }, opts);
  broadcastRefresh(e, "pedidos_compra");
  return NextResponse.json({ ok: true, pedido: fila, cambios });
}

/* ─── Órdenes de compra (parte 21) ─────────────────────────────────────── */

export const ESTADOS_EDITABLES = ["borrador", "enviada", "recibida_parcial"];

/** Pedidos de la OC (o los indicados) que vuelven a pendiente. */
export async function liberarPedidos(sesion, filtro) {
  await sbPatch(`pedidos_compra?empresa_id=eq.${sesion.empresa_id}&${filtro}&estado=eq.en_oc`, { estado: "pendiente", orden_id: null }, { sesion });
}

// app/lib/comprasOrdenesServidor.js — /api/compras: órdenes de compra, recepciones
// y facturas. Salió de app/api/compras/route.js en la auditoría 24/12, C1.
import { NextResponse } from "next/server";
import { sbGet, sbPost, sbPatch, sbDelete, sbRpc } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { puedePedir } from "./compras";
import { ESTADOS_OC_CERRABLE, NOMBRE_A_COTIZAR, notaDiferencias, ocACotizar, pedidosAlCerrar } from "./ordenesCompra";
import { logger } from "./logger";
import { sincronizarCompra } from "./finanzasCompras";
import { buscarFacturaRepetida } from "./facturaUnicaServidor";
import { avisoFacturaRepetida } from "./facturaUnica";
import { grabarUnaVez, opIdsTanda, yaGrabadas } from "./comprasSinRepetidos";
import { leerOrden, noEncontreOc, nombreEmpleado, rechazoTransaccion, recibirOrdenCompra } from "./comprasRecepcion";

import { faltaMigracionObservacion, faltaMigracionLink, columnasUnidad } from "./comprasMigracionServidor";
import { ESTADOS_EDITABLES, liberarPedidos } from "./comprasPedidosServidor";

export async function crearOrdenes(sesion, { moneda, lineas, op_id: opId }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  // null = la orden "A cotizar" con los renglones sin proveedor (125); va última
  const idsConProv = [...new Set(lineas.map((l) => l.proveedor_id).filter(Boolean))];
  const idsProv = lineas.some((l) => !l.proveedor_id) ? [...idsConProv, null] : idsConProv;
  const proveedores = idsConProv.length
    ? (await sbGet(`proveedores?empresa_id=eq.${e}&id=in.(${idsConProv.join(",")})&select=id,nombre,activo`, opts)) || []
    : [];
  const porId = new Map(proveedores.map((p) => [p.id, p]));
  porId.set(null, { id: null, nombre: NOMBRE_A_COTIZAR, activo: true });
  const falta = idsProv.find((id) => !porId.get(id)?.activo);
  if (falta) return NextResponse.json({ error: "Uno de los proveedores no existe o está dado de baja. Actualizá la lista." }, { status: 409 });

  // D2 (auditoría 12/12, 238): las mismas OC que llegan dos veces no se arman de nuevo
  // (una por proveedor: "<op_id>-1", "<op_id>-2"…)
  const opIds = opIdsTanda(opId, idsProv.length);
  const yaEstaban = async () => {
    const previas = await yaGrabadas(sesion, "ordenes_compra", opIds);
    return previas.length ? NextResponse.json({ ok: true, ya: true, ordenes: previas.map((o) => ({ id: o.id, numero: o.numero, proveedor_nombre: o.proveedor_nombre })) }) : null;
  };
  const previas = await yaEstaban();
  if (previas) return previas;

  const idsPedidos = [...new Set(lineas.map((l) => l.pedido_id).filter(Boolean))];
  const notaPedido = new Map();
  const linkPedido = new Map();
  if (idsPedidos.length) {
    const base = `pedidos_compra?empresa_id=eq.${e}&id=in.(${idsPedidos.join(",")})&select=id,estado,notas`;
    // Con la 224 el pedido trae el link del producto; sin ella, se lee sin link
    const pedidos = (await sbGet(`${base},link`, { ...opts, silent: true, fallback: null })) || (await sbGet(base, opts)) || [];
    if (pedidos.length !== idsPedidos.length || pedidos.some((p) => p.estado !== "pendiente")) {
      return NextResponse.json({ error: "Algún pedido ya no está pendiente (lo anularon o ya está en otra OC). Actualizá la lista." }, { status: 409 });
    }
    for (const p of pedidos) if (p.notas) notaPedido.set(p.id, String(p.notas).slice(0, 300));
    for (const p of pedidos) if (p.link) linkPedido.set(p.id, p.link);
  }

  const [empleado] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { ...opts, silent: true, fallback: [] })) || []
    : [];
  const [ultima] = (await sbGet(`ordenes_compra?empresa_id=eq.${e}&select=numero&order=numero.desc&limit=1`, opts)) || [];
  let numero = Number(ultima?.numero || 0);

  const creadas = [];
  for (const [i, proveedorId] of idsProv.entries()) {
    const prov = porId.get(proveedorId);
    let oc = null;
    // Dos personas armando OC a la vez pueden chocar en el número: se reintenta con el siguiente
    for (let intento = 0; intento < 5 && !oc; intento++) {
      numero += 1;
      try {
        const r = await grabarUnaVez(sesion, "ordenes_compra", {
          empresa_id: e, numero, proveedor_id: prov.id, proveedor_nombre: String(prov.nombre).slice(0, 120), moneda, estado: "borrador",
          creada_por: sesion.empleado_id || null, creada_por_nombre: empleado?.nombre ? String(empleado.nombre).slice(0, 120) : null,
        }, opIds[i] ? [opIds[i]] : []);
        // Otro pedido igual la armó recién (llegó dos veces a la vez): no se arma otra
        if (r.ya) return (await yaEstaban()) || NextResponse.json({ ok: true, ya: true, ordenes: [] });
        [oc] = r.filas;
      } catch (err) {
        if (!String(err?.message).includes("23505")) throw err;
      }
    }
    if (!oc) throw new Error("No se pudo numerar la orden de compra");
    const mias = lineas.filter((l) => (l.proveedor_id ?? null) === proveedorId);
    // La nota del pedido sale en la OC como observación del renglón (120)
    const filas = mias.map((l) => ({
      empresa_id: e, orden_id: oc.id, sku: l.sku, descripcion: l.descripcion, unidad: l.unidad,
      cantidad: l.cantidad, precio_unitario: l.precio_unitario, ot: l.ot, pedido_id: l.pedido_id,
      ...columnasUnidad(l),
      ...(notaPedido.get(l.pedido_id) ? { observacion: notaPedido.get(l.pedido_id) } : {}),
      // El link del producto del pedido pasa al renglón (224)
      ...(linkPedido.get(l.pedido_id) ? { link: linkPedido.get(l.pedido_id) } : {}),
    }));
    try {
      // Sin la migración 120 (observación) o la 224 (link) la OC se arma igual, sin eso
      let aGuardar = filas;
      for (let intento = 0; ; intento++) {
        try {
          await sbPost("ordenes_compra_items", aGuardar, opts);
          break;
        } catch (err) {
          const sinObs = faltaMigracionObservacion(err);
          const sinLink = faltaMigracionLink(err);
          if (intento > 1 || (!sinObs && !sinLink)) throw err;
          aGuardar = aGuardar.map(({ observacion, link, ...f }) => ({
            ...f, ...(sinObs || observacion === undefined ? {} : { observacion }), ...(sinLink || link === undefined ? {} : { link }),
          }));
        }
      }
    } catch (err) {
      // Sin renglones la OC no sirve: queda anulada (las OC no se borran)
      await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}`, { estado: "anulada", anulada_at: new Date().toISOString() }, opts).catch(() => {});
      throw err;
    }
    const pedidos = mias.map((l) => l.pedido_id).filter(Boolean);
    if (pedidos.length) {
      await sbPatch(`pedidos_compra?empresa_id=eq.${e}&id=in.(${pedidos.join(",")})&estado=eq.pendiente`, { estado: "en_oc", orden_id: oc.id }, opts);
    }
    creadas.push({ id: oc.id, numero: oc.numero, proveedor_nombre: oc.proveedor_nombre });
  }
  broadcastRefresh(e, "ordenes_compra");
  broadcastRefresh(e, "pedidos_compra");
  return NextResponse.json({ ok: true, ordenes: creadas });
}

export async function guardarOrden(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const oc = await leerOrden(sesion, d.id);
  if (!oc) return noEncontreOc();
  if (!ESTADOS_EDITABLES.includes(oc.estado)) return NextResponse.json({ error: "Esa orden de compra ya está cerrada" }, { status: 409 });
  const cambiaRenglones = Boolean(d.items?.length || d.quitar?.length || (d.moneda !== undefined && d.moneda !== oc.moneda));
  if (cambiaRenglones && oc.estado !== "borrador") {
    return NextResponse.json({ error: "La OC ya se mandó: los renglones, precios y moneda no se cambian. Anulala y armá otra." }, { status: 409 });
  }
  if (d.quitar?.length) {
    const filtro = `ordenes_compra_items?orden_id=eq.${oc.id}&empresa_id=eq.${e}&id=in.(${d.quitar.join(",")})`;
    const quitados = (await sbGet(`${filtro}&select=pedido_id`, opts)) || [];
    await sbDelete(filtro, opts);
    const pedidos = quitados.map((it) => it.pedido_id).filter(Boolean);
    if (pedidos.length) await liberarPedidos(sesion, `orden_id=eq.${oc.id}&id=in.(${pedidos.join(",")})`);
  }
  for (const it of d.items || []) {
    const cambiosItem = { cantidad: it.cantidad, precio_unitario: it.precio_unitario };
    if (it.observacion !== undefined) cambiosItem.observacion = it.observacion;
    // Otra unidad de compra (152): la pantalla ya convirtió cantidad y precio
    if (it.factor !== undefined) Object.assign(cambiosItem, { unidad: it.unidad ?? null, factor: it.factor, unidad_stock: it.unidad_stock ?? null });
    await sbPatch(`ordenes_compra_items?id=eq.${it.id}&orden_id=eq.${oc.id}&empresa_id=eq.${e}`, cambiosItem, opts);
  }
  const cambios = { updated_at: new Date().toISOString() };
  if (d.moneda !== undefined) cambios.moneda = d.moneda;
  if (d.fecha_prometida !== undefined) cambios.fecha_prometida = d.fecha_prometida || null;
  if (d.notas !== undefined) cambios.notas = d.notas;
  const [fila] = (await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}`, cambios, opts)) || [];
  broadcastRefresh(e, "ordenes_compra");
  return NextResponse.json({ ok: true, orden: fila || { ...oc, ...cambios } });
}

export async function enviarOrden(sesion, id) {
  const e = sesion.empresa_id;
  const oc = await leerOrden(sesion, id);
  if (!oc) return noEncontreOc();
  if (oc.estado !== "borrador") return NextResponse.json({ ok: true, orden: oc });
  if (ocACotizar(oc)) return NextResponse.json({ error: "Elegí el proveedor antes de mandar la orden de compra" }, { status: 409 });
  const [hay] = (await sbGet(`ordenes_compra_items?orden_id=eq.${oc.id}&empresa_id=eq.${e}&select=id&limit=1`, { sesion })) || [];
  if (!hay) return NextResponse.json({ error: "La orden de compra no tiene renglones" }, { status: 409 });
  const ahora = new Date().toISOString();
  const [fila] = (await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}&estado=eq.borrador`, { estado: "enviada", enviada_at: ahora, updated_at: ahora }, { sesion })) || [];
  broadcastRefresh(e, "ordenes_compra");
  return NextResponse.json({ ok: true, orden: fila || { ...oc, estado: "enviada", enviada_at: ahora } });
}

export async function anularOrden(sesion, id) {
  const e = sesion.empresa_id;
  const oc = await leerOrden(sesion, id);
  if (!oc) return noEncontreOc();
  if (oc.estado === "anulada") return NextResponse.json({ ok: true, orden: oc });
  if (!["borrador", "enviada"].includes(oc.estado)) {
    return NextResponse.json({ error: "Esa orden de compra ya tiene material recibido: no se puede anular" }, { status: 409 });
  }
  const ahora = new Date().toISOString();
  const [fila] = (await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}&estado=in.(borrador,enviada)`, { estado: "anulada", anulada_at: ahora, updated_at: ahora }, { sesion })) || [];
  await liberarPedidos(sesion, `orden_id=eq.${oc.id}`);
  broadcastRefresh(e, "ordenes_compra");
  broadcastRefresh(e, "pedidos_compra");
  // Si tenía factura, la compra en Finanzas se anula (172)
  let anuladas = (await sincronizarCompra(e, { origen: "factura_oc", id: oc.id })).accion === "anulada";
  // Y las otras facturas de la orden (173), si las había
  const otras = (await sbGet(`ordenes_compra_facturas?orden_id=eq.${oc.id}&empresa_id=eq.${e}&anulada_at=is.null&select=id`, { sesion, silent: true, fallback: [] })) || [];
  for (const f of otras) if ((await sincronizarCompra(e, { origen: "factura_oc_otra", id: f.id })).accion === "anulada") anuladas = true;
  if (anuladas) broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, orden: fila || { ...oc, estado: "anulada" } });
}

/**
 * Cierra una OC recibida en parte: lo que falta no se compró y no va a
 * llegar (123). Lo que faltó de cada pedido de un jefe vuelve a "A comprar".
 */
export async function cerrarOrdenConFaltantes(sesion, { id, motivo }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const oc = await leerOrden(sesion, id);
  if (!oc) return noEncontreOc();
  if (oc.estado === "cerrada_faltantes") return NextResponse.json({ ok: true, orden: oc });
  if (!ESTADOS_OC_CERRABLE.includes(oc.estado)) {
    const error = ["borrador", "enviada"].includes(oc.estado)
      ? "Todavía no llegó nada de esa orden: si no se va a comprar, anulala."
      : oc.estado === "recibida" ? "Esa orden de compra ya se recibió completa" : "Esa orden de compra está anulada";
    return NextResponse.json({ error }, { status: 409 });
  }
  const items = (await sbGet(`ordenes_compra_items?orden_id=eq.${oc.id}&empresa_id=eq.${e}&select=*`, opts)) || [];
  const quien = await nombreEmpleado(sesion);
  const ahora = new Date().toISOString();
  const [fila] = (await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}&estado=in.(${ESTADOS_OC_CERRABLE.join(",")})`, {
    estado: "cerrada_faltantes", cerrada_motivo: motivo, cerrada_por: sesion.empleado_id || null, cerrada_por_nombre: quien, cerrada_at: ahora, updated_at: ahora,
  }, opts)) || [];
  if (!fila) return NextResponse.json({ error: "Esa orden de compra cambió mientras la cerrabas. Actualizá la pantalla." }, { status: 409 });

  const { completos, volver, nuevos } = pedidosAlCerrar(items);
  const faltanteDe = `OC N° ${oc.numero} · ${oc.proveedor_nombre}`.slice(0, 160);
  if (volver.length) {
    await sbPatch(`pedidos_compra?empresa_id=eq.${e}&id=in.(${volver.join(",")})&estado=eq.en_oc`, { estado: "pendiente", orden_id: null, faltante_de: faltanteDe }, opts);
  }
  const recibidos = [...completos, ...nuevos.map((n) => n.pedido_id)];
  if (recibidos.length) await sbPatch(`pedidos_compra?empresa_id=eq.${e}&id=in.(${recibidos.join(",")})&estado=eq.en_oc`, { estado: "recibido" }, opts);
  if (nuevos.length) {
    const originales = (await sbGet(`pedidos_compra?empresa_id=eq.${e}&id=in.(${nuevos.map((n) => n.pedido_id).join(",")})&select=*`, opts)) || [];
    const porId = new Map(originales.map((p) => [p.id, p]));
    const filas = nuevos.filter((n) => porId.has(n.pedido_id)).map((n) => {
      const p = porId.get(n.pedido_id);
      return {
        empresa_id: e, sku: p.sku, descripcion: p.descripcion, unidad: p.unidad, cantidad: n.cantidad, ot: p.ot, para_fecha: p.para_fecha,
        notas: p.notas, division: p.division, estado: "pendiente", empleado_id: p.empleado_id, empleado_nombre: p.empleado_nombre, faltante_de: faltanteDe,
      };
    });
    if (filas.length) await sbPost("pedidos_compra", filas, opts);
  }
  broadcastRefresh(e, "ordenes_compra");
  broadcastRefresh(e, "pedidos_compra");
  return NextResponse.json({ ok: true, orden: fila, vuelven: volver.length + nuevos.length });
}

/* ─── Recepción con remito y factura (parte 22) ────────────────────────── */

export async function crearRecepcion(sesion, d) {
  if (!puedePedir(sesion.rol)) {
    return NextResponse.json({ error: "La mercadería la reciben los jefes de taller y la oficina" }, { status: 403 });
  }
  return recibirOrdenCompra(sesion, d);
}

export async function anularRecepcion(sesion, id) {
  const e = sesion.empresa_id;
  // Ingresos anulados, cantidades y estado de la OC: todo junto (130)
  const r = await sbRpc("compras_anular_recepcion", { p_empresa: e, p_recepcion: id, p_empleado: sesion.empleado_id || null });
  if (!r?.ok) return rechazoTransaccion(r);
  broadcastRefresh(e, "ordenes_compra");
  broadcastRefresh(e, "pedidos_compra");
  if (r.movimientos) broadcastRefresh(e, "movimientos_stock");
  return NextResponse.json({ ok: true, recepcion: r.recepcion, estado: r.estado });
}

// Corregir una recepción (Tadeo, 06/12: "editar cualquier registro", E6): la
// vieja se anula con sus ingresos de stock y se carga de nuevo con lo que
// llegó de verdad, con el mismo remito y la misma foto. Si la nueva no se
// puede cargar, la vieja queda anulada y se avisa para cargarla a mano.
export async function corregirRecepcion(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const [rec] = (await sbGet(`recepciones_compra?id=eq.${d.id}&empresa_id=eq.${e}&select=id,orden_id,anulada,remito,foto_url,notas&limit=1`, opts)) || [];
  if (!rec) return NextResponse.json({ error: "No encontré esa recepción" }, { status: 404 });
  if (rec.anulada) return NextResponse.json({ error: "Esa recepción ya está anulada: cargá lo que llegó con Registrar" }, { status: 409 });
  const items = (await sbGet(`ordenes_compra_items?orden_id=eq.${rec.orden_id}&empresa_id=eq.${e}&select=id`, opts)) || [];
  const ids = new Set(items.map((it) => it.id));
  if (!d.items.every((l) => ids.has(l.item_id))) return NextResponse.json({ error: "Un renglón no es de esta orden de compra. Actualizá la pantalla." }, { status: 409 });

  const anulada = await anularRecepcion(sesion, rec.id);
  if (anulada.status !== 200) return anulada;
  const nueva = await recibirOrdenCompra(sesion, {
    orden_id: rec.orden_id, remito: d.remito, foto_url: d.foto_url ?? rec.foto_url ?? null, notas: d.notas ?? null,
    items: d.items, forzar: true, sinAviso: true,
  });
  const datos = await nueva.json().catch(() => ({}));
  if (nueva.status !== 200) {
    return NextResponse.json({ error: `Se anuló la recepción del remito ${rec.remito}, pero no se pudo cargar la corregida (${datos.error || "error"}). Cargá lo que llegó con "Registrar lo que llegó".` }, { status: 409 });
  }
  return NextResponse.json({ ...datos, corregida: true, anulada: rec.id });
}

export async function facturaOrden(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const oc = await leerOrden(sesion, d.id);
  if (!oc) return noEncontreOc();
  if (oc.estado === "anulada") return NextResponse.json({ error: "Esa orden de compra está anulada" }, { status: 409 });
  const items = (await sbGet(`ordenes_compra_items?orden_id=eq.${oc.id}&empresa_id=eq.${e}&select=*`, opts)) || [];
  const porId = new Map(items.map((it) => [it.id, it]));
  const numeroO = (v) => (v === null || v === undefined ? null : Number(v));
  // Solo lo que cambió: sin la migración 122 esas columnas no existen
  const renglones = [];
  for (const r of d.renglones || []) {
    const it = porId.get(r.item_id);
    if (!it) return NextResponse.json({ error: "Un renglón no es de esta orden de compra. Actualizá la pantalla." }, { status: 409 });
    const patch = {};
    for (const campo of ["precio_unitario", "cantidad_facturada", "iva_alicuota"]) {
      if (r[campo] === undefined || numeroO(it[campo]) === r[campo]) continue;
      patch[campo] = r[campo];
    }
    if (Object.keys(patch).length) renglones.push({ item_id: it.id, ...patch });
  }
  // Una factura, una sola vez (auditoría 12/11, parte 1): si el número cambió
  // y ya está cargado en otro lado, avisa; con forzar se guarda igual
  if (d.factura_numero && !d.forzar && String(d.factura_numero).trim() !== String(oc.factura_numero || "").trim()) {
    const repetida = await buscarFacturaRepetida(e, { numero: d.factura_numero, proveedor_id: oc.proveedor_id, proveedor_nombre: oc.proveedor_nombre }, { oc: oc.id });
    if (repetida) return NextResponse.json({ error: avisoFacturaRepetida(repetida), repetida: true }, { status: 409 });
  }
  const cabecera = { factura_numero: d.factura_numero, factura_fecha: d.factura_fecha, tipo_cambio: oc.moneda === "USD" ? d.tipo_cambio : null };
  if (d.otros_impuestos !== undefined && numeroO(oc.factura_otros_impuestos) !== d.otros_impuestos) cabecera.factura_otros_impuestos = d.otros_impuestos;

  // Renglones, cabecera y reemplazo de los ingresos con otro precio o
  // comprobante (la planilla trae los nuevos y borra los anulados): todo junto (130)
  const r = await sbRpc("compras_factura", {
    p_empresa: e,
    p_orden: oc.id,
    p_renglones: renglones,
    p_cabecera: cabecera,
    p_quien: { empleado_id: sesion.empleado_id || null, legajo: Number.isInteger(sesion.legajo) ? sesion.legajo : null, empleado_nombre: await nombreEmpleado(sesion) },
  });
  if (!r?.ok) return rechazoTransaccion(r);
  // P5 (20/12): la diferencia aceptada y su motivo quedan en las notas de la orden
  if (d.motivo_diferencia && d.diferencias?.length) {
    const notas = notaDiferencias(oc.notas, { numero: d.factura_numero, fecha: d.factura_fecha, diferencias: d.diferencias.map((texto) => ({ texto })), motivo: d.motivo_diferencia });
    await sbPatch(`ordenes_compra?id=eq.${oc.id}&empresa_id=eq.${e}`, { notas }, opts).catch((err) => logger.error("[compras] notas de la diferencia", err));
  }
  broadcastRefresh(e, "ordenes_compra");
  if (r.reemplazados) broadcastRefresh(e, "movimientos_stock");
  // La compra en Finanzas (172): se crea o se corrige sola
  if ((await sincronizarCompra(e, { origen: "factura_oc", id: oc.id })).accion !== "omitida") broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, orden: r.orden, reemplazados: r.reemplazados });
}

/* ─── Otras facturas de una OC, de otro proveedor (173) ─────────────────── */

export function faltaMigracionOtrasFacturas(err) {
  const m = String(err?.message);
  return /ordenes_compra_facturas/.test(m) && /does not exist|42P01|42703|PGRST20[05]|schema cache/.test(m);
}

/**
 * Guarda (nueva o corregida) otra factura de la OC: la de un proveedor que
 * facturó parte de la orden, o una segunda factura. Cada una es su propia
 * compra en Finanzas. No toca el stock: el costo sigue saliendo de la OC.
 */
export async function guardarOtraFactura(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const oc = await leerOrden(sesion, d.id);
  if (!oc) return noEncontreOc();
  if (oc.estado === "anulada") return NextResponse.json({ error: "Esa orden de compra está anulada" }, { status: 409 });
  if (oc.estado === "borrador") return NextResponse.json({ error: "Primero mandá la orden de compra" }, { status: 409 });
  const [items, provs] = await Promise.all([
    sbGet(`ordenes_compra_items?orden_id=eq.${oc.id}&empresa_id=eq.${e}&select=id,descripcion`, opts),
    sbGet(`proveedores?id=eq.${d.proveedor_id}&empresa_id=eq.${e}&select=id,nombre&limit=1`, opts),
  ]);
  const proveedor = (provs || [])[0];
  if (!proveedor) return NextResponse.json({ error: "Ese proveedor no está en la lista" }, { status: 400 });
  // Una factura, una sola vez (auditoría 12/11, parte 1)
  if (d.numero && !d.forzar) {
    const [antes] = d.factura_id ? (await sbGet(`ordenes_compra_facturas?id=eq.${d.factura_id}&empresa_id=eq.${e}&select=numero,proveedor_id&limit=1`, opts)) || [] : [];
    const cambio = !antes || String(antes.numero || "").trim() !== String(d.numero).trim() || Number(antes.proveedor_id) !== Number(proveedor.id);
    const repetida = cambio ? await buscarFacturaRepetida(e, { numero: d.numero, proveedor_id: proveedor.id, proveedor_nombre: proveedor.nombre }, { oc_otra: d.factura_id || undefined }) : null;
    if (repetida) return NextResponse.json({ error: avisoFacturaRepetida(repetida), repetida: true }, { status: 409 });
  }
  const porId = new Map((items || []).map((it) => [it.id, it]));
  const renglones = [];
  for (const r of d.renglones) {
    const it = porId.get(r.item_id);
    if (!it) return NextResponse.json({ error: "Un renglón no es de esta orden de compra. Actualizá la pantalla." }, { status: 409 });
    renglones.push({ item_id: it.id, descripcion: String(it.descripcion || "").slice(0, 200), cantidad: r.cantidad, precio: r.precio, iva: r.iva });
  }
  const ahora = new Date().toISOString();
  const fila = {
    proveedor_id: proveedor.id, proveedor_nombre: String(proveedor.nombre || "").slice(0, 120) || "Proveedor",
    numero: d.numero, fecha: d.fecha, tipo_cambio: oc.moneda === "USD" ? d.tipo_cambio : null,
    otros_impuestos: d.otros_impuestos || 0, renglones, updated_at: ahora,
  };
  let guardada;
  if (d.factura_id) {
    [guardada] = (await sbPatch(`ordenes_compra_facturas?id=eq.${d.factura_id}&orden_id=eq.${oc.id}&empresa_id=eq.${e}&anulada_at=is.null`, fila, opts)) || [];
    if (!guardada) return NextResponse.json({ error: "No encontré esa factura (¿la anularon?). Actualizá la pantalla." }, { status: 404 });
  } else {
    [guardada] = (await sbPost("ordenes_compra_facturas", {
      ...fila, empresa_id: e, orden_id: oc.id, cargada_por: sesion.empleado_id || null, cargada_por_nombre: await nombreEmpleado(sesion), created_at: ahora,
    }, opts)) || [];
  }
  broadcastRefresh(e, "ordenes_compra");
  if (guardada?.id && (await sincronizarCompra(e, { origen: "factura_oc_otra", id: guardada.id })).accion !== "omitida") broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, factura: guardada || null });
}

/** Anula otra factura de la OC (no se borra); su compra en Finanzas se anula. */
export async function anularOtraFactura(sesion, facturaId) {
  const e = sesion.empresa_id;
  const ahora = new Date().toISOString();
  const [f] = (await sbPatch(`ordenes_compra_facturas?id=eq.${facturaId}&empresa_id=eq.${e}&anulada_at=is.null`, {
    anulada_at: ahora, anulada_por_nombre: (await nombreEmpleado(sesion)) || "Compras", updated_at: ahora,
  }, { sesion })) || [];
  if (!f) return NextResponse.json({ error: "No encontré esa factura (¿ya estaba anulada?)" }, { status: 404 });
  broadcastRefresh(e, "ordenes_compra");
  if ((await sincronizarCompra(e, { origen: "factura_oc_otra", id: f.id })).accion === "anulada") broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, factura: f });
}

/* ─── Orden "A cotizar" y pedidos de cotización (125) ──────────────────── */

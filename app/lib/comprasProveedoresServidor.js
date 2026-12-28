// app/lib/comprasProveedoresServidor.js — /api/compras: proveedores (alta, unir,
// repetidos, baja, importar). Salió de app/api/compras/route.js en la auditoría 24/12, C1.
import { NextResponse } from "next/server";
import { sbGet, sbPost, sbPatch } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { puedeComprar, formatoCuit } from "./compras";
import { datosAgendaDeProveedor, proveedorCorto, proveedorRepetido, sugerirUniones } from "./proveedoresUnicos";
import { clavePersona, cuitLimpio } from "./finanzasPersonas";
import { comoDueno } from "./alcance";
import { unirProveedoresEnBase } from "./unirServidor";

import { FALTA_183 } from "./comprasMigracionServidor";
import { anotarProveedorNuevo } from "./perfilServidor";

export async function esComprador(sesion) {
  return puedeComprar(sesion.rol);
}

/** Los proveedores de la empresa para buscar repetidos (con unido_a si ya corrió la 183). */
export async function proveedoresDe(sesion) {
  const e = sesion.empresa_id;
  const base = `proveedores?empresa_id=eq.${e}&order=id.asc&limit=10000&select=id,nombre,cuit,contacto,whatsapp,email,plazo_dias,condicion_pago,activo`;
  const conUnido = await sbGet(`${base},unido_a`, { sesion, silent: true, fallback: null });
  return conUnido || (await sbGet(base, { sesion })) || [];
}

/** La agenda (fin_personas) sigue al proveedor corregido en Compras; sin la 180 no hace nada. */
export async function agendaSigueAlProveedor(sesion, p) {
  const datos = datosAgendaDeProveedor(p);
  if (!p?.id || !Object.keys(datos).length) return;
  await sbPatch(`fin_personas?empresa_id=eq.${sesion.empresa_id}&proveedor_id=eq.${p.id}`, { ...datos, updated_at: new Date().toISOString() }, { sesion, silent: true });
}

export async function guardarProveedor(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const fila = {
    nombre: d.nombre.replace(/\s+/g, " "),
    cuit: d.cuit ? formatoCuit(d.cuit) : null,
    contacto: d.contacto,
    whatsapp: d.whatsapp,
    email: d.email,
    plazo_dias: d.plazo_dias,
    condicion_pago: d.condicion_pago,
    notas: d.notas,
    updated_at: new Date().toISOString(),
  };
  // ¿Ya está? Mismo CUIT o el mismo nombre escrito distinto: no se crea otro (183)
  const { igual, parecidos } = proveedorRepetido(fila, await proveedoresDe(sesion), d.id);
  if (igual) {
    const como = cuitLimpio(fila.cuit) && cuitLimpio(fila.cuit) === cuitLimpio(igual.cuit) ? `con el CUIT ${igual.cuit}` : "con ese nombre";
    return NextResponse.json({
      error: `Ya está ${igual.nombre} ${como}${igual.activo === false ? " (dado de baja: reactivalo)" : ""}. Si son el mismo, unilos.`,
      tipo: "repetido", igual: proveedorCorto(igual),
    }, { status: 409 });
  }
  if (parecidos.length && !d.es_otro) {
    return NextResponse.json({ error: "Hay proveedores con un nombre parecido", tipo: "parecidos", parecidos: parecidos.map(proveedorCorto) }, { status: 409 });
  }
  try {
    if (d.id) {
      const [p] = (await sbPatch(`proveedores?id=eq.${d.id}&empresa_id=eq.${e}`, fila, opts)) || [];
      if (!p) return NextResponse.json({ error: "No encontré ese proveedor" }, { status: 404 });
      await agendaSigueAlProveedor(sesion, p);
      broadcastRefresh(e, "proveedores");
      return NextResponse.json({ ok: true, proveedor: p });
    }
    const [p] = (await sbPost("proveedores", { ...fila, empresa_id: e }, opts)) || [];
    anotarProveedorNuevo(sesion, p);
    broadcastRefresh(e, "proveedores");
    return NextResponse.json({ ok: true, proveedor: p || fila });
  } catch (err) {
    if (String(err?.message).includes("23505")) {
      return NextResponse.json({ error: `Ya hay un proveedor que se llama ${fila.nombre}` }, { status: 409 });
    }
    throw err;
  }
}

/**
 * Une un proveedor repetido al que queda (183): todo lo del repetido pasa al
 * que queda en una transacción de la base; después, la cuenta del proveedor y
 * el par cliente-proveedor de config_sistema. Solo Dueño o Supervisor.
 */
export async function unirProveedores(sesion, d) {
  if (!(await comoDueno(sesion))) return NextResponse.json({ error: "Unir proveedores lo hacen el Dueño o el Supervisor" }, { status: 403 });
  const e = sesion.empresa_id;
  const r = await unirProveedoresEnBase(e, d.queda, d.sale);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  broadcastRefresh(e, "proveedores");
  broadcastRefresh(e, "ordenes_compra");
  broadcastRefresh(e, "finanzas");
  return NextResponse.json({ ok: true, movidos: r.movidos });
}

/** Proveedores que parecen el mismo (mismo CUIT o nombre), para unirlos. */
export async function repetidos(sesion) {
  const lista = await proveedoresDe(sesion);
  const migracion = lista.length === 0 || "unido_a" in lista[0];
  return { ok: true, repetidos: sugerirUniones(lista), ...(migracion ? {} : { falta_migracion: FALTA_183 }) };
}

export async function bajaProveedor(sesion, { id, activo }) {
  const e = sesion.empresa_id;
  const [p] = (await sbPatch(`proveedores?id=eq.${id}&empresa_id=eq.${e}`, { activo, updated_at: new Date().toISOString() }, { sesion })) || [];
  if (!p) return NextResponse.json({ error: "No encontré ese proveedor" }, { status: 404 });
  broadcastRefresh(e, "proveedores");
  return NextResponse.json({ ok: true, proveedor: p });
}

export async function importarProveedores(sesion, nombres) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const existentes = (await sbGet(`proveedores?empresa_id=eq.${e}&select=nombre&limit=5000`, opts)) || [];
  // "MADERAS CORDOBA SA" y "Maderas Córdoba S.A." son el mismo (183)
  const clave = (n) => clavePersona(n) || String(n).toLowerCase();
  const ya = new Set(existentes.map((p) => clave(p.nombre)));
  const nuevos = [];
  for (const n of nombres) {
    const nombre = n.replace(/\s+/g, " ").trim();
    const k = clave(nombre);
    if (!nombre || ya.has(k)) continue;
    ya.add(k);
    nuevos.push({ empresa_id: e, nombre });
  }
  if (nuevos.length) await sbPost("proveedores", nuevos, opts);
  broadcastRefresh(e, "proveedores");
  return NextResponse.json({ ok: true, agregados: nuevos.length, ya_estaban: nombres.length - nuevos.length });
}

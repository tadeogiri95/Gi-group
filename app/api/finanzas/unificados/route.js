// /api/finanzas/unificados — Finanzas, parte 5: cliente que también es
// proveedor (reglas en app/lib/finanzasUnificados.js). Sin migración.
//
//   GET → los clientes unidos con un proveedor, con lo que nos debe, lo que le
//       debemos y el neto; las uniones que sugiere Gypi (mismo CUIT o nombre);
//       y las listas de clientes y proveedores para unir a mano.
//   POST { accion: "unir", cliente_id, proveedor_id }
//   POST { accion: "separar", cliente_id }
//   POST { accion: "compensar", cliente_id, fecha, importe, descripcion? }
//       → una operación Proveedores al debe / Deudores por Ventas al haber.
//
// Desde la Agenda única (14/11, migración 191) una persona de la agenda que es
// cliente y proveedor también cuenta como unida: unir y separar acá cambian
// también su renglón de la agenda, así las dos pantallas dicen lo mismo.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionFinanzas, soloElDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { accionContable } from "../../../lib/finanzasContable";
import { cuentasDeudores } from "../../../lib/finanzasClientes";
import { cuentasProveedores } from "../../../lib/finanzasProveedores";
import { CLAVE_UNIFICADOS, cuentasUnificadas, leerPares, operacionCompensacion, sugerirPares, juntarPares } from "../../../lib/finanzasUnificados";
import { paresDeAgenda } from "../../../lib/finanzasPersonas";
import { registrarOperaciones } from "../../../lib/finanzasMotor";

const COLUMNAS = "id,fecha,proveedor_id,cliente_id,entidad,total_ars,cuenta_debe,cuenta_haber,anulada_at";
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const filtroConfig = (e) => `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_UNIFICADOS}`;

async function leerTodo(sesion) {
  const e = sesion.empresa_id;
  const [cuentas, clientes, proveedores, cfg, personas] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre`),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,cuit,alias,activo,unido_a&order=nombre.asc,id.asc`, 10000),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,cuit,activo&order=nombre.asc,id.asc`, 10000),
    sbGet(`${filtroConfig(e)}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
    leer(sesion, `fin_personas?empresa_id=eq.${e}&select=id,nombre,alias,cliente_id,proveedor_id,activo,unido_a`, 20000).catch(() => []),
  ]);
  const cuentasDeu = cuentasDeudores(cuentas);
  const cuentasProv = cuentasProveedores(cuentas);
  const guardados = leerPares(cfg?.[0]?.valor);
  const pares = juntarPares(guardados, paresDeAgenda(personas)).filter((p) => clientes.some((c) => Number(c.id) === p.cliente_id) && proveedores.some((x) => Number(x.id) === p.proveedor_id));
  const lado = [...cuentasDeu, ...cuentasProv];
  // Lo que toca Deudores por Ventas o Proveedores (los nombres escritos sin id también cuentan)
  const ops = pares.length && lado.length
    ? await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lado.join(",")}),cuenta_haber.in.(${lado.join(",")}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000)
    : [];
  const unificadas = cuentasUnificadas(pares, { ops, clientes, proveedores, cuentasDeu, cuentasProv });
  return { clientes, proveedores, personas, guardados, pares, unificadas, cuentaDeudores: [...cuentasDeu][0] || null, cuentaProveedores: [...cuentasProv][0] || null, existe: Boolean(cfg?.[0]) };
}

async function guardarPares(sesion, pares, existe) {
  const valor = { pares, actualizado_at: new Date().toISOString() };
  if (existe) await sbPatch(filtroConfig(sesion.empresa_id), { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: sesion.empresa_id, clave: CLAVE_UNIFICADOS, valor }, { sesion });
}

const vivas = (personas) => personas.filter((p) => p.activo !== false && !p.unido_a);

/** El cliente pasa al renglón del proveedor en la agenda (si el suyo no tenía otro rol, queda como otro nombre). */
async function unirEnAgenda(sesion, personas, clienteId, proveedorId, nombreCliente) {
  const e = sesion.empresa_id;
  const ahora = new Date().toISOString();
  const lista = vivas(personas);
  const deP = lista.find((p) => Number(p.proveedor_id) === proveedorId);
  const deC = lista.find((p) => Number(p.cliente_id) === clienteId);
  if (!deP || deP === deC || (deP.cliente_id && Number(deP.cliente_id) !== clienteId)) return;
  if (deC) {
    const soloCliente = !deC.proveedor_id;
    await sbPatch(`fin_personas?id=eq.${deC.id}&empresa_id=eq.${e}`, soloCliente ? { cliente_id: null, activo: false, unido_a: deP.id, updated_at: ahora } : { cliente_id: null, updated_at: ahora }, { sesion });
  }
  const alias = [...new Set([...(deP.alias || []), nombreCliente, ...(deC?.alias || [])])].filter((n) => n && n !== deP.nombre).slice(0, 30);
  await sbPatch(`fin_personas?id=eq.${deP.id}&empresa_id=eq.${e}`, { cliente_id: clienteId, alias, updated_at: ahora }, { sesion });
}

/** El cliente sale del renglón del proveedor y vuelve a tener su propio renglón en la agenda. */
async function separarEnAgenda(sesion, personas, clientes, clienteId) {
  const e = sesion.empresa_id;
  const ahora = new Date().toISOString();
  const deC = vivas(personas).find((p) => Number(p.cliente_id) === clienteId && p.proveedor_id);
  if (!deC) return;
  await sbPatch(`fin_personas?id=eq.${deC.id}&empresa_id=eq.${e}`, { cliente_id: null, updated_at: ahora }, { sesion });
  const c = clientes.find((x) => Number(x.id) === clienteId);
  await sbPost("fin_personas", { empresa_id: e, nombre: String(c?.nombre || deC.nombre).slice(0, 120), alias: c?.alias || [], cuit: c?.cuit || null, cliente_id: clienteId, created_at: ahora, updated_at: ahora }, { sesion });
}

export async function GET(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  try {
    const d = await leerTodo(sesion);
    return NextResponse.json({
      unificadas: d.unificadas,
      sugeridas: sugerirPares(d.clientes, d.proveedores, d.pares),
      clientes: d.clientes.filter((c) => !c.unido_a && c.activo !== false).map((c) => ({ id: c.id, nombre: c.nombre })),
      proveedores: d.proveedores.filter((p) => p.activo !== false).map((p) => ({ id: p.id, nombre: p.nombre })),
    });
  } catch (err) {
    return errorFinanzas(err, "unificados GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  // P1 (20/12): Administración contable carga; lo demás lo hace el Dueño
  if (!accionContable("unificados", d?.accion, sesion)) return soloElDueno(sesion);
  if (!["unir", "separar", "compensar"].includes(d?.accion)) return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const e = sesion.empresa_id;
  const clienteId = Number(d.cliente_id);
  try {
    const datos = await leerTodo(sesion);
    if (d.accion === "unir") {
      const proveedorId = Number(d.proveedor_id);
      const c = datos.clientes.find((x) => Number(x.id) === clienteId && !x.unido_a);
      const p = datos.proveedores.find((x) => Number(x.id) === proveedorId);
      if (!c || !p) return NextResponse.json({ error: "Elegí un cliente y un proveedor de la lista" }, { status: 400 });
      const otro = datos.pares.find((x) => x.proveedor_id === proveedorId && x.cliente_id !== clienteId);
      if (otro) return NextResponse.json({ error: `${p.nombre} ya está unido con otro cliente` }, { status: 409 });
      const pares = [...datos.guardados.filter((x) => x.cliente_id !== clienteId), { cliente_id: clienteId, proveedor_id: proveedorId }];
      await guardarPares(sesion, pares, datos.existe);
      await unirEnAgenda(sesion, datos.personas, clienteId, proveedorId, c.nombre);
      broadcastRefresh(e, "finanzas");
      return NextResponse.json({ ok: true });
    }
    if (d.accion === "separar") {
      if (!datos.pares.some((x) => x.cliente_id === clienteId)) return NextResponse.json({ error: "Ese cliente no está unido" }, { status: 400 });
      await guardarPares(sesion, datos.guardados.filter((x) => x.cliente_id !== clienteId), datos.existe);
      await separarEnAgenda(sesion, datos.personas, datos.clientes, clienteId);
      broadcastRefresh(e, "finanzas");
      return NextResponse.json({ ok: true });
    }
    const cuenta = datos.unificadas.find((x) => x.cliente_id === clienteId);
    const r = operacionCompensacion(d, { cuenta, cuentaDeudores: datos.cuentaDeudores, cuentaProveedores: datos.cuentaProveedores });
    if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
    // 07/12 (H2f): por el motor único
    const g = await registrarOperaciones(sesion, { ...r.op, origen_id: `cp${randomUUID().replace(/-/g, "").slice(0, 12)}` }, {
      quien: "Gypi (compensación)", opId: d.op_id, suelta: true,
    });
    if (g.respuesta) return g.respuesta;
    return NextResponse.json({ ok: true, importe: r.op.total });
  } catch (err) {
    return errorFinanzas(err, `unificados ${d.accion}`);
  }
}

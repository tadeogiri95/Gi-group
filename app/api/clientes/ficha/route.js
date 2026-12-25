// /api/clientes/ficha — 📇 La ficha única del cliente (N13, auditoría 25/12;
// reglas en app/lib/clienteFicha.js). Sin migración.
//
//   GET ?id=N → { cliente, ots, presupuestos }: los datos de contacto de la
//       agenda, sus OT (sin precios) y sus presupuestos. Si N se unió a otro
//       cliente, vuelve el que quedó.
//
// La plata (saldo, ventas y cobros) no sale de acá: la ficha la pide a
// /api/finanzas/clientes, que ve solo quien entra a Finanzas.
//
// Entran quienes presupuestan (oficina y área Diseño) y quienes entran a
// Finanzas; estos, sin el Presupuestero, con presupuestos: null. Como en
// /api/presupuestos, va con la clave del servidor después de controlar quién
// pregunta y filtrando siempre por su empresa (la tabla de presupuestos no se
// lee con el pase del usuario).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { safeErrorMessage } from "../../../lib/validate";
import { sbGet, sbGetAll } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { sesionFinanzas } from "../../../lib/finanzasApi";
import { puedePresupuestar } from "../../../lib/presupuestos";
import { agendaEmpresa, clienteVisible } from "../../../lib/presupuestoClientesServidor";
import { filasDelCliente, idsDelCliente, otsParaMostrar } from "../../../lib/clienteFicha";
import { logger } from "../../../lib/logger";

const json = (body, status = 200) => NextResponse.json(body, { status });
const leer = (path) => sbGetAll(path, { maxFilas: 20000 }).then((r) => r.data || []);

/** ¿Puede ver presupuestos? (el mismo permiso que el Presupuestero) */
async function vePresupuestos(sesion) {
  if (await requireModuloSesion(sesion, "presupuestos")) return false;
  const [yo] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=area&limit=1`, { silent: true, fallback: [] })) || []
    : [];
  return puedePresupuestar({ rol: sesion.rol, area: yo?.area });
}

export async function GET(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    const conPresupuestos = await vePresupuestos(sesion);
    if (!conPresupuestos) {
      const { response } = await sesionFinanzas(request);
      if (response) return response;
    }
    const pedido = new URL(request.url).searchParams.get("id") || "";
    if (!/^\d{1,15}$/.test(pedido)) return json({ error: "Falta el cliente" }, 400);
    const e = sesion.empresa_id;
    const clientes = await leer(`fin_clientes?empresa_id=eq.${e}&select=id,nombre,cuit,telefono,email,notas,alias,activo,unido_a&order=id.asc`);
    const { id, ids } = idsDelCliente(Number(pedido), clientes);
    const base = clientes.find((c) => Number(c.id) === id);
    if (!base) return json({ error: "No encontré ese cliente" }, 404);

    // Los que no tienen el cliente unido se buscan por el nombre
    const suyos = `or=(cliente_id.in.(${ids.join(",")}),cliente_id.is.null)`;
    const [agenda, proyectos, presupuestos] = await Promise.all([
      agendaEmpresa(e),
      leer(`proyectos?empresa_id=eq.${e}&${suyos}&select=id,ot,cliente,cliente_id,obra,descripcion,estado,terminado_planilla,fecha_objetivo&order=id.desc`),
      conPresupuestos ? leer(`presupuestos?empresa_id=eq.${e}&${suyos}&select=id,codigo,cliente,cliente_id,fecha,estado,total&order=fecha.desc,id.desc`) : null,
    ]);
    const enAgenda = agenda.find((x) => Number(x.cliente_id) === id);
    return json({
      ok: true,
      cliente: clienteVisible(enAgenda || { ...base, clave: null, cliente_id: id }),
      ots: otsParaMostrar(filasDelCliente(proyectos, id, clientes)),
      presupuestos: presupuestos && filasDelCliente(presupuestos, id, clientes).map(({ id: n, codigo, fecha, estado, total }) => ({ id: n, codigo, fecha, estado, total })),
    });
  } catch (err) {
    logger.error("[clientes/ficha] GET", err);
    return json({ error: safeErrorMessage(err) }, 500);
  }
}

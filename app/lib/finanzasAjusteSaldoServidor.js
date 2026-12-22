// app/lib/finanzasAjusteSaldoServidor.js — El ajuste de saldo de un cliente
// o un proveedor del lado del servidor (punto 15; reglas en
// finanzasAjusteSaldo.js). El saldo de hoy lo calcula el servidor (no se usa
// el que manda la pantalla) y, si falta la cuenta del ajuste, la crea.
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPost } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { cuentasDeudores, saldosClientes } from "./finanzasClientes";
import { conProveedoresSinMovimientos, cuentasProveedores, saldosProveedores } from "./finanzasProveedores";
import { cuentaAjusteAnteriores, cuentaAjusteNueva, operacionAjusteSaldo, operacionesAjusteVarios } from "./finanzasAjusteSaldo";
import { registrarOperaciones } from "./finanzasMotor";
import { saldosClientesSegunOt } from "./finanzasOtClientes";
import { leerCuentasOtClientes } from "./finanzasOtClientesServidor";

const COLS = "id,fecha,proveedor_id,cliente_id,entidad,total,total_ars,cuenta_debe,cuenta_haber,anulada_at";
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const lista = (codigos) => encodeURIComponent(codigos.map((c) => `"${String(c).replace(/"/g, "")}"`).join(","));

/** La cuenta del ajuste: la del plan o, si no está, una nueva en 03.03.01. */
export async function cuentaDelAjuste(sesion, cuentas) {
  const ya = cuentaAjusteAnteriores(cuentas);
  if (ya) return { codigo: ya, creada: false };
  const nueva = cuentaAjusteNueva(cuentas);
  const ahora = new Date().toISOString();
  await sbPost("fin_cuentas", { ...nueva, empresa_id: sesion.empresa_id, created_at: ahora, updated_at: ahora }, { sesion });
  broadcastRefresh(sesion.empresa_id, "fin_cuentas");
  return { codigo: nueva.codigo, creada: true };
}

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

const faltaCc = (cliente) => NextResponse.json({ error: cliente ? "Falta la cuenta \"Deudores por Ventas\" en el plan de cuentas" : "Falta la cuenta \"Proveedores\" en el plan de cuentas" }, { status: 400 });

/** El plan de cuentas, las cuentas de la CC y el saldo de hoy de cada uno (lo calcula el servidor). */
async function saldosDeHoy(sesion, cliente, { segunOt = false } = {}) {
  const e = sesion.empresa_id;
  const cuentas = await leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa&order=codigo.asc`);
  const cc = [...(cliente ? cuentasDeudores(cuentas) : cuentasProveedores(cuentas))];
  if (!cc.length) return { cuentas, cc, saldos: [] };
  const [ops, personas] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista(cc)}),cuenta_haber.in.(${lista(cc)}))&select=${COLS}`, 60000),
    cliente
      ? leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,alias,activo,unido_a`)
      : leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo`),
  ]);
  const ccSet = new Set(cc);
  // 18/12: los proveedores sin movimientos también se pueden ajustar (saldo $0)
  const saldos = cliente ? saldosClientes(ops, ccSet, personas) : conProveedoresSinMovimientos(saldosProveedores(ops, ccSet, personas), personas);
  if (cliente && segunOt) {
    // 18/12 (pedido de Tadeo): el cliente con OT se ajusta desde el saldo que
    // se ve en la lista (lo pedido en sus OT menos lo pagado), no desde el libro
    const ot = await leerCuentasOtClientes(sesion).catch(() => null);
    const segun = new Map(saldosClientesSegunOt(saldos, ot?.clientes || null).map((x) => [x.clave, x]));
    return { cuentas, cc, saldos: saldos.map((s) => { const o = segun.get(s.clave); return { ...s, saldoHoy: o ? o.saldo : s.saldo, porOt: Boolean(o?.porOt) }; }) };
  }
  return { cuentas, cc, saldos: saldos.map((s) => ({ ...s, saldoHoy: cliente ? s.saldo : s.deuda })) };
}

/**
 * POST { accion: "ajuste_saldo", clave, saldo_nuevo, fecha, motivo }.
 * @param {"cliente"|"proveedor"} lado
 */
export async function ajustarSaldo(sesion, d, lado) {
  const cliente = lado === "cliente";
  const { cuentas, cc, saldos } = await saldosDeHoy(sesion, cliente);
  if (!cc.length) return faltaCc(cliente);
  const clave = String(d.clave || "");
  const fila = saldos.find((s) => s.clave === clave);
  if (!fila) return NextResponse.json({ error: cliente ? "No encontré ese cliente" : "No encontré ese proveedor" }, { status: 404 });
  const saldoActual = fila.saldoHoy;
  // Primero se valida todo; la cuenta se crea solo si el ajuste va
  const previa = operacionAjusteSaldo({ lado, clave, nombre: fila.nombre, saldoActual, saldoNuevo: d.saldo_nuevo, fecha: d.fecha, motivo: d.motivo }, { cuentaCc: cc[0], cuentaAjuste: "x" });
  if (previa.error) return NextResponse.json({ error: previa.error }, { status: 400 });
  const cuenta = await cuentaDelAjuste(sesion, cuentas);
  const { op, diferencia } = operacionAjusteSaldo({ lado, clave, nombre: fila.nombre, saldoActual, saldoNuevo: d.saldo_nuevo, fecha: d.fecha, motivo: d.motivo }, { cuentaCc: cc[0], cuentaAjuste: cuenta.codigo });
  // 07/12 (H2f): por el motor único
  const g = await registrarOperaciones(sesion, op, { quien: await nombreEmpleado(sesion), opId: d.op_id, suelta: true });
  if (g.respuesta) return g.respuesta;
  const [guardada] = g.filas;
  return NextResponse.json({ ok: true, operacion: guardada || null, diferencia, saldo_antes: saldoActual, cuenta_creada: cuenta.creada ? cuenta.codigo : null });
}

/**
 * 18/12: POST { accion: "ajuste_saldo_varios", items: [{ clave, saldo_nuevo }], fecha, motivo }.
 * Un ajuste por cuenta; si alguna tiene un problema no se anota ninguna.
 * @param {"cliente"|"proveedor"} lado
 */
export async function ajustarSaldosVarios(sesion, d, lado) {
  const cliente = lado === "cliente";
  const { cuentas, cc, saldos } = await saldosDeHoy(sesion, cliente, { segunOt: true });
  if (!cc.length) return faltaCc(cliente);
  const porClave = new Map(saldos.map((s) => [s.clave, { nombre: s.nombre, saldo: s.saldoHoy, porOt: Boolean(s.porOt) }]));
  const items = (Array.isArray(d.items) ? d.items : []).map((it) => ({ clave: it?.clave, saldoNuevo: it?.saldo_nuevo }));
  const base = { lado, items, saldos: porClave, fecha: d.fecha, motivo: d.motivo };
  const previa = operacionesAjusteVarios(base, { cuentaCc: cc[0], cuentaAjuste: "x" });
  if (previa.errores.length) return NextResponse.json({ error: previa.errores[0], errores: previa.errores }, { status: 400 });
  const cuenta = await cuentaDelAjuste(sesion, cuentas);
  const { ops, diferencias, sinCambio } = operacionesAjusteVarios(base, { cuentaCc: cc[0], cuentaAjuste: cuenta.codigo });
  const g = await registrarOperaciones(sesion, ops, { quien: await nombreEmpleado(sesion), opId: d.op_id, suelta: true });
  if (g.respuesta) return g.respuesta;
  return NextResponse.json({
    ok: true, ajustados: g.filas.length, sin_cambio: sinCambio,
    neto: Math.round(diferencias.reduce((s, x) => s + x, 0) * 100) / 100,
    cuenta_creada: cuenta.creada ? cuenta.codigo : null,
  });
}

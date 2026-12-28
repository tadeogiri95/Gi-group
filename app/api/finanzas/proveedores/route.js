// /api/finanzas/proveedores — Finanzas, parte F2a (2): cuenta corriente de
// proveedores (reglas en app/lib/finanzasProveedores.js). Sin migración.
//
//   GET → las operaciones que tocan la cuenta Proveedores (todas las fechas),
//       la lista de proveedores y el plan de cuentas. El saldo, los
//       movimientos y lo pendiente los arma la pantalla.
//   POST { accion: "saldos_iniciales", fecha, filas: [{ proveedor_id?, nombre, deuda }] }
//       → carga el saldo de cada proveedor a la fecha de corte, contra Ajuste
//       De Capital. Si ya tenía un saldo inicial, se reemplaza (el viejo queda anulado).
//   POST { accion: "cuentas", cuentas: { "p12": "04.02…" } } → la cuenta de
//       cada proveedor (parte 3), en config_sistema. Las compras "para
//       revisar" que ya están en esa cuenta se confirman solas (14/12).
//   POST { accion: "compra", clase: "sin_factura"|"nota_credito", fecha,
//       proveedor_id, importe, iva?, numero?, cuenta, descripcion? } → una
//       compra sin factura o una nota de crédito del proveedor.
//   POST { accion: "ajuste_saldo", clave, saldo_nuevo, fecha, motivo } → deja la
//       deuda con el proveedor en ese importe contra "Ajuste de resultados de
//       ejercicios anteriores" (punto 15 del 19/11; finanzasAjusteSaldo.js).
//   POST { accion: "ajuste_saldo_varios", items: [{ clave, saldo_nuevo }], fecha, motivo }
//       → lo mismo para varias cuentas de una vez (18/12).
//   POST { accion: "juntar_nombre", clave: "e…", proveedor_id? } → 05/12: las
//       operaciones del libro escritas solo con ese nombre pasan al proveedor
//       de la lista (si no viene proveedor_id, se da de alta uno con ese nombre).
//       Así no queda la misma cuenta repetida (pedido de Tadeo, Nestor Jara).
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { detallesPorOperacion, leerContextoDetalle } from "../../../lib/finanzasDetallePagoServidor";
import { randomUUID } from "node:crypto";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionFinanzas, soloElDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { accionContable } from "../../../lib/finanzasContable";
import { ajustarSaldo, ajustarSaldosVarios } from "../../../lib/finanzasAjusteSaldoServidor";
import { confirmarComprasConCuenta } from "../../../lib/finanzasConfirmarCompras";
import { FECHA, IVA_CREDITO } from "../../../lib/finanzasOperaciones";
import { problemaDeForma, registrarOperaciones } from "../../../lib/finanzasMotor";
import { anotarProveedorNuevo } from "../../../lib/perfilServidor";
import {
  CLAVE_CUENTAS_PROV, CUENTA_AJUSTE_CAPITAL, ORIGEN_SALDO_INICIAL, cuentasProveedores, emparejarProveedor, leerCuentasProveedores, operacionCompraManual, operacionSaldoInicial, opsDeNombre,
} from "../../../lib/finanzasProveedores";

const MAX_SALDOS = 2000;
const COLUMNAS = "id,fecha,tipo,proveedor_id,entidad,proyecto_id,neto,iva,otros_impuestos,total,moneda,tipo_cambio,total_ars,cuenta_debe,cuenta_haber,descripcion,referencia,origen,origen_id,estado,anulada_at";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);
const filtroConfig = (e) => `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_CUENTAS_PROV}`;
const leerGuardadas = async (sesion) => leerCuentasProveedores((await sbGet(`${filtroConfig(sesion.empresa_id)}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }))?.[0]?.valor);

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

/** La cuenta de cada proveedor: solo códigos del plan, de proveedores que existen. */
async function guardarCuentas(sesion, d) {
  const e = sesion.empresa_id;
  const pedido = d?.cuentas && typeof d.cuentas === "object" ? d.cuentas : {};
  const [cuentas, proveedores, antes] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre`),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id`, 10000),
    leerGuardadas(sesion),
  ]);
  const codigos = new Set(cuentas.map((c) => c.codigo));
  const prov = cuentasProveedores(cuentas);
  const ids = new Set(proveedores.map((p) => `p${p.id}`));
  const nuevas = { ...antes };
  for (const [k, v] of Object.entries(pedido).slice(0, 5000)) {
    if (!ids.has(k)) continue;
    if (v === null || v === "") { delete nuevas[k]; continue; }
    if (!codigos.has(String(v)) || prov.has(String(v))) return NextResponse.json({ error: `La cuenta ${v} no sirve: elegí una del plan de cuentas que no sea Proveedores` }, { status: 400 });
    nuevas[k] = String(v);
  }
  const valor = { cuentas: nuevas, actualizado_at: new Date().toISOString() };
  const [ya] = (await sbGet(`${filtroConfig(e)}&select=clave&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  if (ya) await sbPatch(filtroConfig(e), { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_CUENTAS_PROV, valor }, { sesion });
  // 14/12: las compras que estaban para revisar y ya están en esa cuenta se confirman solas
  const confirmadas = await confirmarComprasConCuenta(sesion, { cuentas: nuevas });
  if (confirmadas) broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, cuentas: Object.keys(nuevas).length, ...(confirmadas ? { confirmadas } : {}) });
}

/** Compra sin factura o nota de crédito del proveedor. */
async function cargarCompra(sesion, d) {
  const e = sesion.empresa_id;
  const [cuentas, proveedores] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa`),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id`, 10000),
  ]);
  const cuentaProveedores = [...cuentasProveedores(cuentas)][0];
  if (!cuentaProveedores) return NextResponse.json({ error: "Falta la cuenta \"Proveedores\" en el plan de cuentas" }, { status: 400 });
  const ivaCredito = cuentas.find((c) => IVA_CREDITO.test(String(c.nombre || "").trim()))?.codigo || null;
  const r = operacionCompraManual(d, {
    cuentaProveedores, ivaCredito,
    codigos: new Set(cuentas.filter((c) => c.activa !== false).map((c) => c.codigo)),
    proveedores: new Set(proveedores.map((p) => Number(p.id))),
  });
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 });
  // H2d (07/12): por el motor único (forma, guardado y aviso a las pantallas)
  const g = await registrarOperaciones(sesion, [{ ...r.op, origen_id: `cm${randomUUID().replace(/-/g, "").slice(0, 12)}` }], {
    quien: await nombreEmpleado(sesion), suelta: true,
  });
  if (g.respuesta) return g.respuesta;
  return NextResponse.json({ ok: true, id: g.filas[0]?.id || null });
}

export async function GET(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const e = sesion.empresa_id;
  try {
    const [cuentas, proveedores, tesoreria] = await Promise.all([
      leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa&order=codigo.asc`),
      leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo,fin_tipo&order=nombre.asc,id.asc`),
      // Para el medio de pago de cada pago en la ficha (22/11)
      leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta,nombre,tipo,moneda`).catch(() => []),
    ]);
    const prov = [...cuentasProveedores(cuentas)];
    const operaciones = prov.length
      ? await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${prov.join(",")}),cuenta_haber.in.(${prov.join(",")}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 50000)
      : [];
    // La forma de pago con detalle de cada pago (10/12): cheques, dólares
    const [guardadas, ctx] = await Promise.all([leerGuardadas(sesion), leerContextoDetalle(sesion, { tesoreria, cuentas })]);
    const detalles_pago = detallesPorOperacion(operaciones, ctx);
    return NextResponse.json({ cuentas, proveedores, tesoreria, operaciones, detalles_pago, cuentas_proveedores: prov, cuentas_guardadas: guardadas });
  } catch (err) {
    return errorFinanzas(err, "proveedores GET");
  }
}

/** 05/12: la cuenta escrita a nombre (del libro) pasa a un proveedor de la lista. */
async function juntarNombre(sesion, d) {
  const e = sesion.empresa_id;
  const clave = String(d.clave || "");
  if (!/^e[A-Z0-9]+$/.test(clave)) return NextResponse.json({ error: "Elegí la cuenta que viene del libro" }, { status: 400 });
  const [cuentas = [], proveedores = []] = (await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa`),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo&order=nombre.asc,id.asc`),
  ])).map((x) => x || []);
  const prov = [...cuentasProveedores(cuentas)];
  if (!prov.length) return NextResponse.json({ error: "Falta la cuenta \"Proveedores\" en el plan de cuentas" }, { status: 400 });
  const ops = (await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&proveedor_id=is.null&or=(cuenta_debe.in.(${prov.join(",")}),cuenta_haber.in.(${prov.join(",")}))&select=id,entidad,proveedor_id,cuenta_debe,cuenta_haber,total_ars,anulada_at`, 50000)) || [];
  const ids = opsDeNombre(ops, clave, new Set(prov));
  if (!ids.length) return NextResponse.json({ error: "Esa cuenta ya no tiene movimientos para juntar. Actualizá la pantalla." }, { status: 404 });
  const ahora = new Date().toISOString();
  let proveedorId = Number(d.proveedor_id) || null;
  if (proveedorId && !proveedores.some((p) => Number(p.id) === proveedorId && p.activo !== false)) return NextResponse.json({ error: "No encontré ese proveedor" }, { status: 404 });
  if (!proveedorId) {
    // Proveedor nuevo con el nombre del libro (si ya hay uno con ese nombre, ese)
    const nombre = String(ops.find((o) => Number(o.id) === ids[0])?.entidad || "").replace(/\s+/g, " ").trim().slice(0, 120);
    const igual = emparejarProveedor(nombre, proveedores.filter((p) => p.activo !== false));
    proveedorId = igual ? Number(igual.id) : Number(((await sbPost("proveedores", { empresa_id: e, nombre, activo: true, created_at: ahora, updated_at: ahora }, { sesion })) || [])[0]?.id) || null;
    if (!proveedorId) return NextResponse.json({ error: "No se pudo dar de alta el proveedor" }, { status: 500 });
    if (!igual) anotarProveedorNuevo(sesion, { id: proveedorId, nombre });
    broadcastRefresh(e, "proveedores");
  }
  for (let i = 0; i < ids.length; i += 200) {
    await sbPatch(`fin_operaciones?empresa_id=eq.${e}&proveedor_id=is.null&id=in.(${ids.slice(i, i + 200).join(",")})`, { proveedor_id: proveedorId, updated_at: ahora }, { sesion });
  }
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, proveedor_id: proveedorId, movidos: ids.length });
}

export async function POST(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  // P1 (20/12): Administración contable carga; lo demás lo hace el Dueño
  if (!accionContable("proveedores", d?.accion, sesion)) return soloElDueno(sesion);
  try {
    if (d?.accion === "cuentas") return await guardarCuentas(sesion, d);
    if (d?.accion === "compra") return await cargarCompra(sesion, d);
    if (d?.accion === "ajuste_saldo") return await ajustarSaldo(sesion, d, "proveedor");
    if (d?.accion === "ajuste_saldo_varios") return await ajustarSaldosVarios(sesion, d, "proveedor");
    if (d?.accion === "juntar_nombre") return await juntarNombre(sesion, d);
  } catch (err) {
    return errorFinanzas(err, `proveedores ${d.accion}`);
  }
  if (!d || d.accion !== "saldos_iniciales") return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const e = sesion.empresa_id;
  if (!FECHA.test(String(d.fecha || ""))) return NextResponse.json({ error: "Falta la fecha de corte" }, { status: 400 });
  const lista = Array.isArray(d.filas) ? d.filas : [];
  if (!lista.length) return NextResponse.json({ error: "No hay saldos para cargar" }, { status: 400 });
  if (lista.length > MAX_SALDOS) return NextResponse.json({ error: `Hasta ${MAX_SALDOS} proveedores por vez` }, { status: 400 });
  try {
    const [cuentas, proveedores] = await Promise.all([
      leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre`),
      leer(sesion, `proveedores?empresa_id=eq.${e}&select=id`),
    ]);
    const cuentaProveedores = [...cuentasProveedores(cuentas)][0];
    const cuentaAjuste = cuentas.find((c) => CUENTA_AJUSTE_CAPITAL.test(String(c.nombre || "").trim()))?.codigo;
    if (!cuentaProveedores || !cuentaAjuste) {
      return NextResponse.json({ error: "Faltan las cuentas \"Proveedores\" o \"Ajuste De Capital\" en el plan de cuentas: copiá el libro en Configuración." }, { status: 400 });
    }
    const ids = new Set(proveedores.map((p) => Number(p.id)));
    const filas = [];
    for (const [i, f] of lista.entries()) {
      const deuda = Number(f?.deuda);
      const proveedorId = f?.proveedor_id ? Number(f.proveedor_id) : null;
      const nombre = String(f?.nombre || "").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!Number.isFinite(deuda) || Math.abs(deuda) < 0.01) continue;
      if (Math.abs(deuda) >= 1e13) return NextResponse.json({ error: `Fila ${i + 1}: el saldo es demasiado grande` }, { status: 400 });
      if (proveedorId && !ids.has(proveedorId)) return NextResponse.json({ error: `Fila ${i + 1}: ese proveedor no está en la lista` }, { status: 400 });
      if (!proveedorId && !nombre) return NextResponse.json({ error: `Fila ${i + 1}: falta el proveedor` }, { status: 400 });
      filas.push(operacionSaldoInicial({ fecha: d.fecha, proveedor_id: proveedorId, nombre, deuda }, { cuentaProveedores, cuentaAjuste }));
    }
    // Dos nombres del libro que van al mismo proveedor de Gypi: un solo saldo
    const unidos = new Map();
    for (const f of filas) {
      const ya = unidos.get(f.origen_id);
      if (!ya) { unidos.set(f.origen_id, f); continue; }
      const deuda = (ya.cuenta_haber === cuentaProveedores ? ya.total : -ya.total) + (f.cuenta_haber === cuentaProveedores ? f.total : -f.total);
      unidos.set(f.origen_id, operacionSaldoInicial({ fecha: d.fecha, proveedor_id: f.proveedor_id, nombre: f.entidad, deuda }, { cuentaProveedores, cuentaAjuste }));
    }
    const finales = [...unidos.values()].filter((f) => f.total >= 0.01);
    const ahora = new Date().toISOString();
    // 07/12 (H2f): se revisa la forma antes de anular los saldos anteriores
    const mal = finales.map(problemaDeForma).find(Boolean);
    if (mal) return NextResponse.json({ error: mal }, { status: 400 });
    // El saldo inicial anterior de cada uno queda anulado (no se borra)
    const claves = finales.map((f) => `"${f.origen_id.replace(/"/g, "")}"`);
    for (let i = 0; i < claves.length; i += 100) {
      await sbPatch(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_SALDO_INICIAL}&anulada_at=is.null&origen_id=in.(${encodeURIComponent(claves.slice(i, i + 100).join(","))})`, {
        anulada_at: ahora, anulada_por_nombre: "Gypi (saldo inicial reemplazado)", updated_at: ahora,
      }, { sesion });
    }
    await registrarOperaciones(sesion, finales.map((f) => ({ ...f, created_at: ahora })), { quien: "Gypi (copiado del libro)", avisar: false });
    broadcastRefresh(e, "fin_operaciones");
    return NextResponse.json({ ok: true, cargados: finales.length });
  } catch (err) {
    return errorFinanzas(err, "proveedores saldos_iniciales");
  }
}

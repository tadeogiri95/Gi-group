// app/lib/finanzasDescuentosServidor.js — Descuentos a clientes del lado del
// servidor (10/12; reglas en finanzasDescuentos.js). Sale de
// /api/finanzas/clientes con { accion: "descuento" }. Si falta la cuenta
// "Descuentos otorgados", la crea. Con `corrige` (el id del descuento de
// antes), lo anula y carga el nuevo en un paso: si el nuevo no se pudo
// guardar, el de antes vuelve a quedar como estaba.
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "./sbHelpers";
import { broadcastRefresh } from "./broadcast";
import { ORIGEN_DESCUENTO, armarDescuento, cuentaDescuentos, cuentaDescuentosNueva } from "./finanzasDescuentos";
import { registrarOperaciones } from "./finanzasMotor";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

/** El plan de cuentas con el renglón del estado de resultados (179); sin la 179, sin él. */
const leerCuentas = (sesion, e) => {
  const base = `fin_cuentas?empresa_id=eq.${e}&order=codigo.asc&select=codigo,nombre,activa,rubro`;
  return leer(sesion, `${base},linea_eerr`).catch(() => leer(sesion, base));
};

/** La OT con su IVA (201) y su cliente (184); sin esas migraciones, sin ellos. */
const leerProyecto = async (sesion, e, id) => {
  if (!id) return [];
  const base = `proyectos?empresa_id=eq.${e}&id=eq.${Number(id)}&select=id,ot,cliente,obra,estado`;
  return leer(sesion, `${base},cliente_id,lleva_iva`).catch(() => leer(sesion, `${base},cliente_id`)).catch(() => leer(sesion, base));
};

/** La cuenta de descuentos: la del plan o, si no está, una nueva al lado de Entregas Generales. */
async function cuentaDelDescuento(sesion, cuentas) {
  const ya = cuentaDescuentos(cuentas);
  if (ya) return { codigo: ya, creada: false };
  const nueva = cuentaDescuentosNueva(cuentas);
  const ahora = new Date().toISOString();
  const fila = { ...nueva, empresa_id: sesion.empresa_id, created_at: ahora, updated_at: ahora };
  try {
    await sbPost("fin_cuentas", fila, { sesion });
  } catch (err) {
    // Sin la 179 no está la columna del renglón: se crea igual
    if (!/linea_eerr/.test(String(err?.message))) throw err;
    const { linea_eerr: _, ...sinLinea } = fila;
    await sbPost("fin_cuentas", sinLinea, { sesion });
  }
  broadcastRefresh(sesion.empresa_id, "fin_cuentas");
  return { codigo: nueva.codigo, creada: true };
}

/**
 * POST { accion: "descuento", cliente_id, fecha, importe, proyecto_id?, motivo?, corrige?, op_id? }
 */
export async function cargarDescuento(sesion, d) {
  const e = sesion.empresa_id;
  const [cuentas, clientes, proyectos] = await Promise.all([
    leerCuentas(sesion, e),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,alias,activo,unido_a`, 10000),
    leerProyecto(sesion, e, d.proyecto_id),
  ]);
  const cliente = clientes.find((c) => Number(c.id) === Number(d.cliente_id));
  // Primero se valida todo; la cuenta se crea solo si el descuento va
  const ctx = { cliente, cuentas, proyectos, clientes };
  const prueba = armarDescuento(d, { ...ctx, cuentaDesc: cuentaDescuentos(cuentas) || "x", grupo: "dc" });
  if (prueba.errores.length) return NextResponse.json({ error: prueba.errores[0], errores: prueba.errores }, { status: 400 });

  // ✏ Corregir: el de antes tiene que ser un descuento vivo de esta empresa
  const corrige = d.corrige ? Number(d.corrige) : null;
  let previo = null;
  if (corrige) {
    [previo] = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&id=eq.${corrige}&origen=eq.${ORIGEN_DESCUENTO}&anulada_at=is.null&select=id`);
    if (!previo) return NextResponse.json({ error: "No encontré ese descuento o ya estaba anulado" }, { status: 404 });
  }

  const cuenta = await cuentaDelDescuento(sesion, cuentas);
  const grupo = `dc${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const { op } = armarDescuento(d, { ...ctx, cuentaDesc: cuenta.codigo, grupo });
  const quien = await nombreEmpleado(sesion);
  const ahora = new Date().toISOString();
  if (previo) await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=eq.${previo.id}&anulada_at=is.null`, { anulada_at: ahora, anulada_por_nombre: quien, updated_at: ahora }, { sesion });
  let g;
  try {
    g = await registrarOperaciones(sesion, op, { quien, opId: previo ? null : d.op_id, suelta: true, avisar: false });
  } catch (err) {
    g = { respuesta: null, error: err };
  }
  if (g.respuesta || g.error) {
    // El de antes vuelve a quedar vivo
    if (previo) await sbPatch(`fin_operaciones?empresa_id=eq.${e}&id=eq.${previo.id}`, { anulada_at: null, anulada_por_nombre: null, updated_at: ahora }, { sesion, silent: true }).catch(() => null);
    if (g.respuesta) return g.respuesta;
    throw g.error;
  }
  broadcastRefresh(e, "fin_operaciones");
  const [guardada] = g.filas || [];
  return NextResponse.json({ ok: true, operacion: guardada || null, total: op.total, cuenta_creada: cuenta.creada ? cuenta.codigo : null, corregido: previo ? previo.id : null });
}

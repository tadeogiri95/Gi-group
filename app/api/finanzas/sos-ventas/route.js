// /api/finanzas/sos-ventas — A2 del manual de gerencia (20/12): las facturas
// de venta del S.O.S ligadas a su OT (reglas en app/lib/finanzasSosVentas.js).
// Sin migración: se guardan en config_sistema "finanzas_sos_ventas".
//
//   GET ?mes=YYYY-MM → { meses, mes, facturas (con su OT), resumen, ventas }:
//       sin mes, el último mes que tenga facturas guardadas.
//   POST { accion: "ver", texto } → las facturas del CSV con la OT sugerida
//       (las ya guardadas traen la que se eligió) y las ventas para elegir.
//   POST { accion: "guardar", texto, ligas: { clave: proyecto_id|null } } →
//       guarda las facturas del CSV y la OT de cada una.
//   POST { accion: "ligar", clave, proyecto_id } → cambia la OT de una guardada.
//
// No crea asientos: la venta de cada OT ya la anota Gypi desde el Plan.
// 21/12: se puede ligar cualquier OT del Plan (ots), aunque no tenga la venta.
// Solo el rol Dueño, con el pase del usuario.
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import {
  CLAVE_SOS_VENTAS, clientesAprendidos, juntarGuardadas, leerCsvVentas, otsDelPlan, resumenFacturacion, sugerirOts, ventasDeOts,
} from "../../../lib/finanzasSosVentas";

const MAX_TEXTO = 3_000_000;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const leer = (sesion, path, maxFilas = 20000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

async function leerTodo(sesion) {
  const e = sesion.empresa_id;
  const [ops, proyectos, clientes, cfg] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=in.(venta_ot,entrega_ot)&select=id,origen,origen_id,proyecto_id,fecha,neto,total,cliente_id,entidad,referencia,anulada_at&order=id.asc`, 100000),
    leer(sesion, `proyectos?empresa_id=eq.${e}&select=id,ot,cliente,obra&order=id.asc`),
    leer(sesion, `fin_clientes?empresa_id=eq.${e}&select=id,nombre,cuit,alias,activo,unido_a&order=id.asc`, 10000),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_SOS_VENTAS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
  ]);
  const fila = Array.isArray(cfg) ? cfg[0] : null;
  const valor = fila?.valor && typeof fila.valor === "object" && !Array.isArray(fila.valor) ? fila.valor : {};
  const ventas = ventasDeOts(ops, proyectos);
  const ots = otsDelPlan(proyectos, ventas);
  const guardadas = Array.isArray(valor.facturas) ? valor.facturas : [];
  const ligas = valor.ligas && typeof valor.ligas === "object" ? valor.ligas : {};
  return {
    ventas, ots, clientes, existe: Boolean(fila), guardadas, ligas, valor,
    // Para sugerir: todas las OT, y el cliente del Plan elegido antes para el mismo CUIT
    ctx: { ventas, ots, clientes, ligas, aprendidos: clientesAprendidos(guardadas, ligas, ots) },
  };
}

async function guardar(sesion, existe, valor) {
  const e = sesion.empresa_id;
  if (existe) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_SOS_VENTAS}`, { valor }, { sesion });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_SOS_VENTAS, valor }, { sesion });
}

const finDeMes = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  try {
    const pedido = new URL(request.url).searchParams.get("mes");
    if (pedido && !MES.test(pedido)) return NextResponse.json({ error: "El mes va como 2026-11" }, { status: 400 });
    const d = await leerTodo(sesion);
    const meses = [...new Set(d.guardadas.map((f) => String(f.fecha).slice(0, 7)))].sort().reverse();
    const mes = pedido || meses[0] || null;
    const delMes = mes ? d.guardadas.filter((f) => String(f.fecha).startsWith(mes)) : [];
    const facturas = sugerirOts(delMes, d.ctx);
    // Lo facturado de cada OT cuenta todas las facturas guardadas (un anticipo de otro mes también)
    const todas = sugerirOts(d.guardadas, d.ctx);
    const resumen = resumenFacturacion(facturas, d.ventas, mes ? { desde: `${mes}-01`, hasta: finDeMes(mes) } : {}, d.ots);
    const total = resumenFacturacion(todas, d.ventas, {}, d.ots);
    const conFactura = new Set(todas.filter((f) => f.proyecto_id).map((f) => f.proyecto_id));
    resumen.entregadas_sin_factura = resumen.entregadas_sin_factura.filter((v) => !conFactura.has(v.proyecto_id));
    resumen.ots = total.ots.filter((o) => facturas.some((f) => f.proyecto_id === o.proyecto_id));
    return NextResponse.json({ ok: true, meses, mes, facturas, resumen, ventas: d.ots });
  } catch (err) {
    return errorFinanzas(err, "sos-ventas GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const body = await request.json().catch(() => null);
  const accion = body?.accion;
  if (!["ver", "guardar", "ligar"].includes(accion)) return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  try {
    const d = await leerTodo(sesion);
    if (accion === "ligar") {
      const clave = String(body.clave || "");
      const id = body.proyecto_id == null || body.proyecto_id === "" ? null : Number(body.proyecto_id);
      if (!d.guardadas.some((f) => f.clave === clave)) return NextResponse.json({ error: "No encontré esa factura" }, { status: 404 });
      if (id !== null && !d.ots.some((v) => v.proyecto_id === id)) return NextResponse.json({ error: "No encontré esa OT en el Plan" }, { status: 400 });
      await guardar(sesion, d.existe, { ...d.valor, ...juntarGuardadas(d.valor, [], { [clave]: id }) });
      return NextResponse.json({ ok: true });
    }
    const texto = typeof body.texto === "string" ? body.texto : "";
    if (!texto.trim() || texto.length > MAX_TEXTO) return NextResponse.json({ error: "Falta el archivo (o es muy grande)" }, { status: 400 });
    const { facturas, errores } = leerCsvVentas(texto);
    if (!facturas.length) return NextResponse.json({ error: errores[0] || "El archivo no trae facturas" }, { status: 400 });
    if (accion === "ver") {
      const guardadas = new Set(d.guardadas.map((f) => f.clave));
      const filas = sugerirOts(facturas, d.ctx).map((f) => ({ ...f, guardada: guardadas.has(f.clave) }));
      return NextResponse.json({ ok: true, filas, errores, ventas: d.ots });
    }
    // guardar: la OT elegida de cada factura del CSV (las que no vienen, la sugerida)
    const elegidas = body.ligas && typeof body.ligas === "object" ? body.ligas : {};
    const sugeridas = sugerirOts(facturas, d.ctx);
    const validas = new Set(d.ots.map((v) => v.proyecto_id));
    const ligas = {};
    for (const f of sugeridas) {
      const v = Object.prototype.hasOwnProperty.call(elegidas, f.clave) ? elegidas[f.clave] : f.proyecto_id;
      const id = v == null || v === "" ? null : Number(v);
      ligas[f.clave] = id !== null && validas.has(id) ? id : null;
    }
    await guardar(sesion, d.existe, { ...d.valor, ...juntarGuardadas(d.valor, facturas, ligas) });
    return NextResponse.json({ ok: true, guardadas: facturas.length, ligadas: Object.values(ligas).filter(Boolean).length });
  } catch (err) {
    return errorFinanzas(err, "sos-ventas POST");
  }
}

// /api/finanzas/tarjeta — Finanzas: cargar los consumos de una tarjeta de
// crédito desde la planilla (una hoja por titular). Reglas en
// app/lib/finanzasTarjeta.js. Sin migración (pedido de Tadeo del 16/12).
//
//   POST { accion: "tarjetas" } → las cuentas "Tarjeta … a pagar" del plan.
//   POST { accion: "ver", cuenta, hojas: [{ nombre, filas }] } → cada consumo
//       con lo que pasa (nuevo, ya está, ¿ya está?, ya importado) y la cuenta
//       sugerida; y las cuentas que se pueden elegir.
//   POST { accion: "importar", cuenta, hojas, claves, cuentas: { clave: código },
//       recordar: [claves] } → carga los elegidos: Debe la cuenta, Haber la
//       tarjeta. "recordar" guarda la cuenta de ese comercio para la próxima.
//
//   27/12 (cambio 6): "ver" marca con paga los consumos que ya tienen su
//       factura de proveedor; al importar, los de pagar [claves] van como pago
//       de esa factura (Debe Proveedores / Haber la tarjeta), no como gasto.
//   GET ?con_factura=1 → los consumos ya cargados como gasto que
//       además tienen su factura (la bandeja de Movimientos).
//   POST { accion: "ligar_factura", op_id, factura_id } → ese consumo pasa a
//       ser el pago de la factura (cambia la cuenta del Debe a Proveedores).
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { cuentasProveedores } from "../../../lib/finanzasProveedores";
import {
  CLAVE_REGLAS_TARJETA, ORIGEN_TARJETA, compararTarjeta, cuentasTarjeta, leerPlanillaTarjeta, operacionTarjeta, sugerirCuentas,
} from "../../../lib/finanzasTarjeta";
import { registrarOperaciones } from "../../../lib/finanzasMotor";
import { broadcastRefresh } from "../../../lib/broadcast";
import { ORIGENES_FACTURA_PROV, consumosConFactura, esFacturaProveedor, facturasDeConsumos, facturasPagadas, pagoConTarjeta } from "../../../lib/tarjetaConFactura";

const MAX_CELDAS = 400_000;
const COLUMNAS = "id,fecha,tipo,total,total_ars,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at,proveedor_id,entidad,referencia";
const COLUMNAS_FACTURA = "id,fecha,total,total_ars,cuenta_debe,cuenta_haber,descripcion,origen,origen_id,anulada_at,proveedor_id,entidad,referencia";

/** 27/12 (cambio 6): las facturas de proveedor con deuda desde una fecha, y los proveedores. */
async function leerFacturas(sesion, cuentas, desde) {
  const e = sesion.empresa_id;
  const prov = [...cuentasProveedores(cuentas)];
  if (!prov.length || !desde) return { facturas: [], proveedores: [], cuentasProv: new Set(prov) };
  const [facturas, proveedores] = await Promise.all([
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${desde}&cuenta_haber=in.(${prov.map(encodeURIComponent).join(",")})&origen=in.(${ORIGENES_FACTURA_PROV.join(",")})&select=${COLUMNAS_FACTURA}&order=fecha.asc,id.asc`, 20000),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,activo`, 10000),
  ]);
  const cuentasProv = new Set(prov);
  return { facturas: facturas.filter((f) => esFacturaProveedor(f, cuentasProv)), proveedores, cuentasProv };
}

const restarDias = (fecha, n) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);

/** Las hojas que manda la pantalla, con un tope (son textos de la planilla). */
function hojasDe(d) {
  if (!Array.isArray(d?.hojas)) return null;
  let celdas = 0;
  const out = [];
  for (const h of d.hojas.slice(0, 50)) {
    const filas = Array.isArray(h?.filas) ? h.filas.slice(0, 5000).map((f) => (Array.isArray(f) ? f.slice(0, 30).map((c) => String(c ?? "").slice(0, 300)) : [])) : [];
    celdas += filas.reduce((s, f) => s + f.length, 0);
    if (celdas > MAX_CELDAS) return null;
    out.push({ nombre: String(h?.nombre ?? "").slice(0, 100), filas });
  }
  return out;
}

const leerReglas = (valor) => (valor && typeof valor === "object" && valor.reglas && typeof valor.reglas === "object" ? valor.reglas : {});

async function leerTodo(sesion, cuenta) {
  const e = sesion.empresa_id;
  const [cuentas, tesoreria, cfg] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,activa&order=codigo.asc`),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta`),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_REGLAS_TARJETA}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
  ]);
  const tarjetas = cuentasTarjeta(cuentas);
  const codigos = tarjetas.map((t) => t.codigo);
  let operaciones = [];
  if (cuenta && codigos.includes(cuenta)) {
    const lista = codigos.map(encodeURIComponent).join(",");
    const [deTarjetas, importadas] = await Promise.all([
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${lista}),cuenta_haber.in.(${lista}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000),
      // Lo importado de una planilla, también lo anulado o corregido: no vuelve a entrar
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_TARJETA}&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000),
    ]);
    const ya = new Set(deTarjetas.map((o) => o.id));
    operaciones = [...deTarjetas, ...importadas.filter((o) => !ya.has(o.id))];
  }
  return { cuentas, tesoreria, tarjetas, operaciones, reglas: leerReglas(cfg?.[0]?.valor) };
}

/** Los consumos con su estado y la cuenta sugerida; y las cuentas que se pueden elegir. */
function plan(hojas, cuenta, datos) {
  const { filas, errores } = leerPlanillaTarjeta(hojas);
  const tarjetas = new Set(datos.tarjetas.map((t) => t.codigo));
  const cajas = new Set(datos.tesoreria.map((t) => t.cuenta));
  // Lo sugerido no es "Proveedores" (en el libro se usó como genérica), ni una caja o un banco
  const excluir = new Set([...cuentasProveedores(datos.cuentas), ...cajas]);
  const deEsta = datos.operaciones.filter((o) => o.origen === ORIGEN_TARJETA || o.cuenta_haber === cuenta || o.cuenta_debe === cuenta);
  const comparadas = compararTarjeta(filas, { operaciones: deEsta, cuenta });
  const conCuenta = sugerirCuentas(comparadas, { cuentas: datos.cuentas, operaciones: datos.operaciones, tarjetas, reglas: datos.reglas, excluir });
  // Las que se pueden elegir a mano: activas, sin tarjetas, cajas ni bancos (Proveedores sí, por si hace falta)
  const opciones = datos.cuentas
    .filter((c) => c.activa !== false && !tarjetas.has(c.codigo) && !cajas.has(c.codigo) && !String(c.codigo).startsWith("01.01.01."))
    .map((c) => ({ codigo: c.codigo, nombre: c.nombre }));
  return { filas: conCuenta, errores, opciones };
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  if (new URL(request.url).searchParams.get("con_factura") !== "1") return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  try {
    return await conFactura(sesion);
  } catch (err) {
    return errorFinanzas(err, "tarjeta con_factura");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (!["tarjetas", "ver", "importar", "ligar_factura"].includes(d?.accion)) return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const e = sesion.empresa_id;
  try {
    if (d.accion === "ligar_factura") return await ligarFactura(sesion, d);
    const cuenta = typeof d.cuenta === "string" ? d.cuenta.slice(0, 40) : "";
    const datos = await leerTodo(sesion, d.accion === "tarjetas" ? "" : cuenta);
    if (d.accion === "tarjetas") return NextResponse.json({ tarjetas: datos.tarjetas.map((t) => ({ codigo: t.codigo, nombre: t.nombre })) });
    const tarjeta = datos.tarjetas.find((t) => t.codigo === cuenta);
    if (!tarjeta) return NextResponse.json({ error: "Elegí la tarjeta (una cuenta «Tarjeta … a pagar» del plan de cuentas)" }, { status: 400 });
    const hojas = hojasDe(d);
    if (!hojas) return NextResponse.json({ error: "Falta la planilla o es demasiado grande" }, { status: 400 });
    const p = plan(hojas, cuenta, datos);
    if (!p.filas.length) return NextResponse.json({ error: p.errores[0] || "La planilla no tiene consumos" }, { status: 400 });
    // 27/12 (cambio 6): el consumo que ya tiene su factura de proveedor
    const desde = p.filas.map((f) => f.fecha_consumo).filter(Boolean).sort()[0];
    const fac = await leerFacturas(sesion, datos.cuentas, desde ? restarDias(desde, 10) : null).catch(() => ({ facturas: [], proveedores: [] }));
    const tarjetasSet = new Set(datos.tarjetas.map((t) => t.codigo));
    p.filas = facturasDeConsumos(p.filas, { facturas: fac.facturas, proveedores: fac.proveedores, pagadas: facturasPagadas(datos.operaciones, tarjetasSet) });
    if (d.accion === "ver") return NextResponse.json({ ...p, tarjeta });

    // ─── Importar los elegidos ───
    const claves = new Set(Array.isArray(d.claves) ? d.claves.map(String).slice(0, 5000) : []);
    const elegidas = p.filas.filter((f) => claves.has(f.clave) && (f.estado === "nueva" || f.estado === "dudosa"));
    if (!elegidas.length) return NextResponse.json({ error: "No elegiste consumos nuevos" }, { status: 400 });
    const validas = new Set(p.opciones.map((c) => c.codigo));
    const pedidas = d.cuentas && typeof d.cuentas === "object" ? d.cuentas : {};
    for (const f of elegidas) {
      const c = pedidas[f.clave];
      if (c === undefined || c === null || c === "" || c === f.cuenta) continue;
      if (!validas.has(String(c))) return NextResponse.json({ error: `La cuenta ${String(c).slice(0, 40)} no sirve: elegí una del plan de cuentas que no sea una tarjeta, una caja o un banco` }, { status: 400 });
      f.cuenta = String(c);
    }
    const pagar = new Set(Array.isArray(d.pagar) ? d.pagar.map(String).slice(0, 5000) : []);
    const esPago = (f) => Boolean(f.paga && pagar.has(f.clave));
    const sinCuenta = elegidas.filter((f) => !esPago(f) && (!f.cuenta || !validas.has(f.cuenta)));
    if (sinCuenta.length) return NextResponse.json({ error: `Hay ${sinCuenta.length} consumos sin cuenta: elegí la cuenta de cada uno` }, { status: 400 });

    // Recordar la cuenta elegida para ese comercio
    const recordar = new Set(Array.isArray(d.recordar) ? d.recordar.map(String).slice(0, 5000) : []);
    const nuevas = {};
    for (const f of elegidas) if (recordar.has(f.clave) && f.clave_comercio) nuevas[f.clave_comercio] = f.cuenta;
    const recordadas = Object.keys(nuevas).length;
    if (recordadas) {
      const filtro = `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_REGLAS_TARJETA}`;
      const valor = { reglas: { ...datos.reglas, ...nuevas }, actualizado_at: new Date().toISOString() };
      const [ya] = (await sbGet(`${filtro}&select=clave&limit=1`, { sesion, silent: true, fallback: [] })) || [];
      if (ya) await sbPatch(filtro, { valor }, { sesion });
      else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_REGLAS_TARJETA, valor }, { sesion });
    }

    const filas = elegidas.map((f) => {
      const op = operacionTarjeta(f, { cuentaTarjeta: cuenta, cuenta: f.cuenta || f.paga?.cuenta });
      return esPago(f) ? pagoConTarjeta(op, f.paga) : op;
    });
    const pagos = elegidas.filter(esPago).length;
    const g = await registrarOperaciones(sesion, filas, { quien: `Gypi (planilla de ${tarjeta.nombre})`.slice(0, 120) });
    if (g.respuesta) return g.respuesta;
    const total = Math.round(filas.reduce((s, op) => s + (op.cuenta_haber === cuenta ? op.total : -op.total), 0) * 100) / 100;
    return NextResponse.json({ ok: true, cargadas: filas.length, total, ...(recordadas ? { cuentas_recordadas: recordadas } : {}), ...(pagos ? { pagos_de_factura: pagos } : {}) });
  } catch (err) {
    return errorFinanzas(err, `tarjeta ${d.accion}`);
  }
}

/** 27/12 (cambio 6): consumos ya cargados como gasto que además tienen su factura. */
async function conFactura(sesion) {
  const e = sesion.empresa_id;
  const cuentas = await leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,activa&order=codigo.asc`);
  const tarjetas = new Set(cuentasTarjeta(cuentas).map((t) => t.codigo));
  if (!tarjetas.size) return NextResponse.json({ parejas: [] });
  // Los últimos 12 meses (lo de antes ya está revisado o cerrado)
  const haceUnAnio = restarDias(new Date().toISOString().slice(0, 10), 365);
  const consumos = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${haceUnAnio}&cuenta_haber=in.(${[...tarjetas].map(encodeURIComponent).join(",")})&select=${COLUMNAS}&order=fecha.desc,id.desc`, 20000);
  if (!consumos.length) return NextResponse.json({ parejas: [] });
  const desde = consumos.map((c) => c.fecha).sort()[0];
  const { facturas, proveedores, cuentasProv } = await leerFacturas(sesion, cuentas, restarDias(desde, 10));
  const nombreCuenta = new Map(cuentas.map((c) => [c.codigo, c.nombre]));
  const nombreProv = (f) => (f.proveedor_id ? proveedores.find((p) => Number(p.id) === Number(f.proveedor_id))?.nombre : null) || f.entidad || "";
  const parejas = consumosConFactura({ consumos, facturas, proveedores, tarjetas, cuentasProv, pagadas: facturasPagadas(consumos, tarjetas) }).map(({ consumo, factura }) => ({
    consumo: { id: consumo.id, fecha: consumo.fecha, total: Number(consumo.total_ars ?? consumo.total) || 0, descripcion: consumo.descripcion || "", tarjeta: nombreCuenta.get(consumo.cuenta_haber) || consumo.cuenta_haber, cuenta: nombreCuenta.get(consumo.cuenta_debe) || consumo.cuenta_debe },
    factura: { id: factura.id, fecha: factura.fecha, total: Number(factura.total_ars ?? factura.total) || 0, referencia: factura.referencia || null, proveedor: nombreProv(factura), origen: factura.origen },
  }));
  return NextResponse.json({ parejas });
}

/** 27/12 (cambio 6): el consumo pasa a ser el pago de la factura. */
async function ligarFactura(sesion, d) {
  const e = sesion.empresa_id;
  const opId = Number(d.op_id);
  const facId = Number(d.factura_id);
  if (!Number.isInteger(opId) || opId <= 0 || !Number.isInteger(facId) || facId <= 0 || opId === facId) return NextResponse.json({ error: "Faltan el consumo y la factura" }, { status: 400 });
  const [cuentas, ops] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,activa&order=codigo.asc`),
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&id=in.(${opId},${facId})&select=${COLUMNAS}`),
  ]);
  const tarjetas = new Set(cuentasTarjeta(cuentas).map((t) => t.codigo));
  const cuentasProv = cuentasProveedores(cuentas);
  const consumo = ops.find((o) => Number(o.id) === opId);
  const factura = ops.find((o) => Number(o.id) === facId);
  if (!consumo || consumo.anulada_at || !tarjetas.has(consumo.cuenta_haber)) return NextResponse.json({ error: "Ese consumo de tarjeta ya no está" }, { status: 404 });
  if (cuentasProv.has(consumo.cuenta_debe)) return NextResponse.json({ error: "Ese consumo ya es un pago a un proveedor" }, { status: 409 });
  if (!esFacturaProveedor(factura, cuentasProv)) return NextResponse.json({ error: "Esa factura ya no está o no dejó deuda con el proveedor" }, { status: 404 });
  const cambio = pagoConTarjeta(consumo, { cuenta: factura.cuenta_haber, proveedor_id: factura.proveedor_id, entidad: factura.entidad, referencia: factura.referencia });
  const [hecha] = (await sbPatch(`fin_operaciones?id=eq.${opId}&empresa_id=eq.${e}&anulada_at=is.null&cuenta_debe=eq.${encodeURIComponent(consumo.cuenta_debe)}`, {
    cuenta_debe: cambio.cuenta_debe, proveedor_id: cambio.proveedor_id, entidad: cambio.entidad, referencia: cambio.referencia, descripcion: cambio.descripcion,
    updated_at: new Date().toISOString(),
  }, { sesion })) || [];
  if (!hecha) return NextResponse.json({ error: "Ese consumo cambió mientras tanto. Actualizá la pantalla." }, { status: 409 });
  broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true });
}

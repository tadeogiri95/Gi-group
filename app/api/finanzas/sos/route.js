// /api/finanzas/sos — Finanzas, parte 4: importar el CSV de compras del S.O.S
// Contador sin duplicar (reglas en app/lib/finanzasSos.js). Sin migración.
//
//   POST { accion: "ver", texto } → cada comprobante con lo que pasa: ya
//       importado, ya está (el libro, una factura de OC o una compra a mano),
//       ¿ya está? (mismo importe y fecha, otro nombre) o nuevo; con la cuenta
//       que va a llevar y el proveedor de la lista.
//   POST { accion: "importar", texto, claves: [...] } → carga los elegidos
//       (solo nuevos o "¿ya está?"); los proveedores que no están en la lista
//       se suman con su CUIT.
//       01/12: cuentas { clave: código } corrige la cuenta de cada renglón
//       antes de cargar (entra confirmada); recordar [claves] además la
//       guarda como la cuenta de ese proveedor para la próxima.
//       27/12 (cambio 5): la factura de un taller que ya tiene su costo
//       previsto de Flota o Maquinaria viene con reemplaza; con reemplazar
//       [claves] el previsto se anula al cargarla (un solo gasto).
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import {
  CLAVE_CUENTAS_PROV, CUENTA_AJUSTE_CAPITAL, ORIGEN_SALDO_INICIAL, claveNombre, cuentaDeProveedor, cuentasAprendidas, cuentasProveedores, leerCuentasProveedores,
} from "../../../lib/finanzasProveedores";
import { ORIGEN_SOS, TIPO_COMPRA_SOS, compararSos, leerCsvSos, operacionSos } from "../../../lib/finanzasSos";
import { registrarOperaciones } from "../../../lib/finanzasMotor";
import { confirmarComprasConCuenta } from "../../../lib/finanzasConfirmarCompras";
import { previstoDeFactura } from "../../../lib/arreglosConFactura";
import { leerPrevistos, reemplazarPrevisto } from "../../../lib/arreglosConFacturaServidor";

const MAX_TEXTO = 3_000_000;
const COLUMNAS = "id,fecha,tipo,proveedor_id,entidad,total_ars,cuenta_debe,cuenta_haber,referencia,origen,origen_id,anulada_at";
// Las que tienen número de comprobante aunque no toquen Proveedores (un ticket de Mi caja, un gasto pagado)
const CON_NUMERO = "mi_caja,gasto,compra_manual,factura_oc,factura_oc_otra,factura_suelta";
const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data || []);
const sinAcentos = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

async function leerTodo(sesion) {
  const e = sesion.empresa_id;
  const [cuentas, proveedores, tesoreria, tipos, cfg] = await Promise.all([
    leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,activa&order=codigo.asc`),
    leer(sesion, `proveedores?empresa_id=eq.${e}&select=id,nombre,cuit,activo&order=id.asc`, 10000),
    leer(sesion, `fin_tesoreria?empresa_id=eq.${e}&select=cuenta`),
    leer(sesion, `fin_tipos_operacion?empresa_id=eq.${e}&codigo=eq.${encodeURIComponent(TIPO_COMPRA_SOS)}&select=codigo,cuenta_debe`),
    sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_CUENTAS_PROV}&select=valor&limit=1`, { sesion, silent: true, fallback: [] }),
  ]);
  const prov = [...cuentasProveedores(cuentas)];
  const [operaciones, conComprobante, delSos, previstos] = await Promise.all([
    prov.length
      ? leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&or=(cuenta_debe.in.(${prov.join(",")}),cuenta_haber.in.(${prov.join(",")}))&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000)
      : [],
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&referencia=not.is.null&origen=in.(${CON_NUMERO})&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000),
    // 06/12: todo lo importado del S.O.S, también lo anulado o corregido en
    // Gypi (puede no tocar más Proveedores): el mismo CSV no lo repite
    leer(sesion, `fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_SOS}&select=${COLUMNAS}&order=fecha.asc,id.asc`, 100000),
    leerPrevistos(sesion).catch(() => []),
  ]);
  const yaLeidas = new Set(operaciones.map((o) => o.id));
  for (const op of delSos) if (!yaLeidas.has(op.id)) operaciones.push(op);
  return { cuentas, proveedores, tesoreria, tipos, guardadas: leerCuentasProveedores(cfg?.[0]?.valor), prov, operaciones, conComprobante, previstos };
}

/** Los renglones del CSV con su estado y la cuenta que van a llevar. */
function plan(texto, datos) {
  const { filas, errores } = leerCsvSos(texto);
  const cuentasProv = new Set(datos.prov);
  const comparadas = compararSos(filas, {
    operaciones: datos.operaciones, proveedores: datos.proveedores, cuentasProv, conComprobante: datos.conComprobante,
    cajas: new Set(datos.tesoreria.map((t) => t.cuenta)),
  });
  const ajuste = new Set(datos.cuentas.filter((c) => CUENTA_AJUSTE_CAPITAL.test(String(c.nombre || "").trim())).map((c) => c.codigo));
  const aprendidas = cuentasAprendidas(datos.operaciones.filter((o) => o.origen !== ORIGEN_SALDO_INICIAL && !o.anulada_at), cuentasProv, { excluir: new Set([...ajuste, ...datos.tesoreria.map((t) => t.cuenta)]) });
  const activas = datos.cuentas.filter((c) => c.activa !== false && !cuentasProv.has(c.codigo));
  const porNombre = new Map(activas.map((c) => [sinAcentos(c.nombre), c.codigo]));
  const nombreDe = new Map(datos.cuentas.map((c) => [c.codigo, c.nombre]));
  const defecto = datos.tipos[0]?.cuenta_debe || null;
  const conCuenta = comparadas.map((f) => {
    const clave = f.proveedor_id ? `p${f.proveedor_id}` : `e${claveNombre(f.nombre)}`;
    const delProveedor = cuentaDeProveedor(clave, datos.guardadas, aprendidas);
    const cuenta = delProveedor || porNombre.get(sinAcentos(f.cuenta_sos)) || defecto;
    return { ...f, cuenta, cuenta_nombre: cuenta ? nombreDe.get(cuenta) || cuenta : null, de_proveedor: Boolean(delProveedor) };
  });
  // 27/12 (cambio 5): la factura del taller de un service o arreglo que ya está como costo previsto
  const libresPrev = [...(datos.previstos || [])];
  for (const f of conCuenta) {
    if (!["nueva", "dudosa"].includes(f.estado) || f.signo < 0) continue;
    const factura = { fecha: f.fecha, total_ars: f.moneda === "USD" ? f.total * (f.tipo_cambio || 0) : f.total, proveedor_id: f.proveedor_id, nombre: f.nombre };
    const prev = libresPrev.find((x) => f.estado === "dudosa" && Number(x.id) === Number(f.op_id)) || previstoDeFactura(factura, libresPrev, datos.proveedores);
    if (!prev) continue;
    libresPrev.splice(libresPrev.indexOf(prev), 1);
    f.reemplaza = { op_id: prev.id, fecha: prev.fecha, total: Number(prev.total_ars ?? prev.total) || 0, descripcion: prev.descripcion || "" };
  }
  // Las que se pueden elegir a mano: activas, sin Proveedores ni cajas o bancos
  const cajas = new Set(datos.tesoreria.map((t) => t.cuenta));
  const opciones = activas.filter((c) => !cajas.has(c.codigo) && !String(c.codigo).startsWith("01.01.01.")).map((c) => ({ codigo: c.codigo, nombre: c.nombre }));
  return { filas: conCuenta, errores, cuentaProveedores: datos.prov[0] || null, opciones };
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (!["ver", "importar"].includes(d?.accion)) return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const texto = typeof d.texto === "string" ? d.texto : "";
  if (!texto.trim()) return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });
  if (texto.length > MAX_TEXTO) return NextResponse.json({ error: "El archivo es demasiado grande" }, { status: 400 });
  const e = sesion.empresa_id;
  try {
    const datos = await leerTodo(sesion);
    if (!datos.prov.length) return NextResponse.json({ error: "Falta la cuenta \"Proveedores\" en el plan de cuentas" }, { status: 400 });
    const p = plan(texto, datos);
    if (!p.filas.length) return NextResponse.json({ error: p.errores[0] || "El archivo no tiene comprobantes" }, { status: 400 });
    if (d.accion === "ver") return NextResponse.json(p);

    // ─── Importar los elegidos ───
    const claves = new Set(Array.isArray(d.claves) ? d.claves.map(String).slice(0, 5000) : []);
    const elegidas = p.filas.filter((f) => claves.has(f.clave) && (f.estado === "nueva" || f.estado === "dudosa"));
    // La cuenta corregida a mano en la pantalla: solo una del plan que se pueda elegir
    const validas = new Set(p.opciones.map((c) => c.codigo));
    const pedidas = d.cuentas && typeof d.cuentas === "object" ? d.cuentas : {};
    for (const f of elegidas) {
      const c = pedidas[f.clave];
      if (c === undefined || c === null || c === "" || c === f.cuenta) continue;
      if (!validas.has(String(c))) return NextResponse.json({ error: `La cuenta ${String(c).slice(0, 40)} no sirve: elegí una del plan de cuentas que no sea Proveedores ni una caja o banco` }, { status: 400 });
      Object.assign(f, { cuenta: String(c), de_proveedor: true });
    }
    const recordar = new Set(Array.isArray(d.recordar) ? d.recordar.map(String).slice(0, 5000) : []);
    if (!elegidas.length) return NextResponse.json({ error: "No elegiste comprobantes nuevos" }, { status: 400 });
    if (elegidas.some((f) => !f.cuenta)) return NextResponse.json({ error: "Hay comprobantes sin cuenta: elegí la cuenta de esos proveedores en 📚 Cuenta de cada proveedor" }, { status: 400 });

    // Los proveedores que faltan, una vez cada uno
    const faltan = new Map();
    for (const f of elegidas) if (!f.proveedor_id && f.nombre && !faltan.has(claveNombre(f.nombre))) faltan.set(claveNombre(f.nombre), f);
    let creados = 0;
    if (faltan.size) {
      const nuevos = (await sbPost("proveedores", [...faltan.values()].map((f) => ({
        empresa_id: e, nombre: f.nombre, cuit: f.cuit || null, activo: true,
      })), { sesion })) || [];
      creados = nuevos.length;
      const idDe = new Map(nuevos.map((x) => [claveNombre(x.nombre), Number(x.id)]));
      for (const f of elegidas) if (!f.proveedor_id) f.proveedor_id = idDe.get(claveNombre(f.nombre)) || null;
    }

    // Recordar la cuenta elegida como la de ese proveedor
    const nuevasCuentas = {};
    for (const f of elegidas) if (recordar.has(f.clave) && f.proveedor_id && validas.has(f.cuenta)) nuevasCuentas[`p${f.proveedor_id}`] = f.cuenta;
    let recordadas = 0;
    if (Object.keys(nuevasCuentas).length) {
      const filtro = `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_CUENTAS_PROV}`;
      const valor = { cuentas: { ...datos.guardadas, ...nuevasCuentas }, actualizado_at: new Date().toISOString() };
      const [ya] = (await sbGet(`${filtro}&select=clave&limit=1`, { sesion, silent: true, fallback: [] })) || [];
      if (ya) await sbPatch(filtro, { valor }, { sesion });
      else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_CUENTAS_PROV, valor }, { sesion });
      recordadas = Object.keys(nuevasCuentas).length;
    }

    const filas = elegidas.map((f) => operacionSos(f, { cuentaProveedores: p.cuentaProveedores, cuenta: f.cuenta, deProveedor: f.de_proveedor }));
    // H2d (07/12): por el motor único (forma, guardado y aviso a las pantallas)
    const g = await registrarOperaciones(sesion, filas, { quien: "Gypi (CSV del S.O.S)" });
    if (g.respuesta) return g.respuesta;
    // 27/12 (cambio 5): la factura reemplaza al costo previsto del service o arreglo
    const reemplazar = new Set(Array.isArray(d.reemplazar) ? d.reemplazar.map(String).slice(0, 5000) : []);
    let reemplazados = 0;
    for (const f of elegidas) {
      if (!f.reemplaza || !reemplazar.has(f.clave)) continue;
      const nueva = (g.filas || []).find((o) => o.origen_id === f.clave);
      const previsto = datos.previstos.find((x) => Number(x.id) === Number(f.reemplaza.op_id));
      if (!nueva || !previsto) continue;
      const r = await reemplazarPrevisto(sesion, { previsto, facturaOpId: nueva.id, quien: "Gypi (CSV del S.O.S)" }).catch(() => ({ error: "no" }));
      if (r.ok) reemplazados += 1;
    }
    // 14/12: con "Recordar", la cuenta ya es la del proveedor: esas compras no quedan para revisar
    const confirmadas = recordadas
      ? await confirmarComprasConCuenta(sesion, { cuentas: { ...datos.guardadas, ...nuevasCuentas }, proveedorIds: Object.keys(nuevasCuentas).map((k) => Number(k.slice(1))) })
      : 0;
    return NextResponse.json({
      ok: true, cargadas: filas.length, proveedores_nuevos: creados, ...(recordadas ? { cuentas_recordadas: recordadas } : {}), ...(reemplazados ? { previstos_reemplazados: reemplazados } : {}),
      para_revisar: Math.max(0, filas.filter((f) => f.estado === "para_revisar").length - confirmadas),
    });
  } catch (err) {
    return errorFinanzas(err, `sos ${d.accion}`);
  }
}

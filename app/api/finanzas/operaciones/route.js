// /api/finanzas/operaciones — Finanzas, parte F1b: Movimientos
// (fin_operaciones, migración 171; reglas en app/lib/finanzasOperaciones.js).
//
//   GET ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD → operaciones del período (por
//       defecto el mes en curso) y las listas para cargar una nueva: tipos,
//       cuentas, cajas y bancos, centros de costo, proveedores y OT.
//   POST { accion: "crear", operacion, confirmar_repetido? } → valida (cuentas,
//       caja, dólares, lo que pide el tipo) y la guarda. Si en la misma caja ya
//       hay otra por el mismo importe con hasta 3 días (13/11), responde 409
//       con los repetidos hasta que venga confirmar_repetido (lo mismo en
//       gasto y corregir).
//       Con pago: { cuenta_caja, fecha } (19/11, punto 14; finanzasPagoJunto.js)
//       y una operación que no toca caja y deja una deuda o un crédito, se
//       carga también el pago o el cobro desde esa caja, las dos juntas.
//   POST { accion: "gasto", gasto } → un gasto devengado con o sin factura (y
//       su pago, si ya se pagó): reglas en app/lib/finanzasGastos.js.
//       Con proveedor sin tipo guardado, el tipo queda guardado para la próxima.
//       Una factura con el mismo número y proveedor no se carga dos veces.
//       Con gasto.vinculo ("v:<id>" mantenimiento de un vehículo, "m:<id>" falla
//       de una máquina; parte 9) el gasto queda unido a ese arreglo y no se
//       puede cargar dos veces.
//   POST { accion: "leer_gasto", archivo, tipo } → la IA lee la factura (PDF o
//       foto) y devuelve el formulario del gasto ya lleno para revisar (parte 6).
//       Con vinculo en vez de archivo, lee la factura que se subió al arreglo.
//   POST { accion: "proveedor_nuevo", nombre, cuit } → da de alta el proveedor
//       que trajo la factura (o usa el que ya tiene ese nombre).
//   POST { accion: "anular", id } → la marca anulada con quién y cuándo. No se borra.
//       Las cargadas a mano, copiadas del libro, de plazos fijos, del extracto,
//       saldos iniciales, Mi caja, FCI y títulos (12/11; finanzasCorregir.js):
//       las de una factura, un cheque o una orden se anulan desde donde salieron.
//       Un gasto se anula junto con su pago.
//   POST { accion: "anular_varias", ids } → lo mismo, varias juntas (los plazos
//       fijos repetidos, 12/11).
//   POST { accion: "corregir", id, cambios } → corrige en su lugar la fecha, el
//       importe, las cuentas, la descripción o la referencia, y anota en el
//       historial qué cambió, quién y cuándo (19/11, migración 199). Sin la
//       199, como antes (12/11): la anula ("corregida") y carga una nueva.
//       Con el libro como copia completa de Gypi, también lo que vino del
//       libro y los saldos iniciales.
//       07/12: cambios.quien = { cliente_id } | { proveedor_id } | {} cambia
//       también de quién es (el nombre sale de la lista).
//   POST { accion: "repartir", id, partes: [{ cliente_id, pct }] } → (07/12)
//       un ingreso ya cargado se reparte entre varios clientes: la misma
//       operación queda con la parte del primero (historial) y las demás
//       son operaciones nuevas (finanzasReparto.js). Solo ingresos sin IVA
//       que se corrigen acá.
//   GET ?quienes=1 → (07/12) clientes, proveedores y cajas, para elegir de
//       quién es un movimiento desde cualquier pantalla.
//   POST { accion: "imputar", ids, campo, valor } → (19/11, punto 13) a una o
//       varias juntas les pone el cliente, el proveedor, la OT, el centro de
//       costo, la cuenta, la caja, el vehículo o la máquina (vehículo y
//       máquina con la migración 200; reglas en app/lib/finanzasImputar.js).
//       Cada una anota el cambio en su historial (199). Las que no se pueden
//       vuelven en saltadas, con el motivo.
//       03/12: también la cuenta del gasto de las compras (factura, S.O.S,
//       compra sin factura, gasto). nota opcional para el historial; las de
//       un mes cerrado vuelven en saltadas.
//   POST { accion: "reimputar_ver", proveedor_id, cuenta } → (03/12) las
//       compras ya cargadas de ese proveedor, con su cuenta de hoy y si se
//       les puede poner la cuenta nueva (o por qué no). Se cambian con
//       "imputar" (campo cuenta).
//   GET ?vehiculo=<id> o ?maquina=<id> → lo imputado a ese vehículo o esa
//       máquina, para su ficha de Flota o Maquinaria (punto 13).
//   POST { accion: "comprobantes", id, comprobantes } → cambia la lista de
//       comprobantes (PDF o fotos) de un movimiento (13/11, parte 4; migración
//       187). "crear" y "gasto" también aceptan comprobantes al cargar.
//   POST { accion: "confirmar", id } → confirma una entrega estimada de una OT
//       sin precio que Gypi dejó para revisar (etapa 5, 14/11).
//   POST { accion: "cambiar_tipo", id, tipo, recordar } → cambia el tipo (y las
//       cuentas) de una compra que salió de una factura; con recordar, queda
//       como tipo del proveedor para las próximas (F2a, migración 172).
//   POST { accion: "pasar_por_proveedor", id, proveedor_id, op_id } → A2
//       (17/12): un pago directo de un gasto contra la caja (Electricidad a
//       Caja) pasa a ser el pago al proveedor (Proveedores a Caja, en su
//       historial) y se graba el gasto devengado (Electricidad a Proveedores),
//       misma fecha e importe. Reglas en app/lib/finanzasDevengarSiempre.js.
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige).
import { NextResponse } from "next/server";
import { sbGet, sbGetAll, sbPost, sbPatch } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { broadcastRefresh } from "../../../lib/broadcast";
import { sesionFinanzas, soloElDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { MENSAJE_SACA_PLATA, accionContable, sacaPlata } from "../../../lib/finanzasContable";
import { FECHA, MAX_OPERACIONES, hoyAr, inicioMes, validarOperacion } from "../../../lib/finanzasOperaciones";
import { ORIGEN_GASTO, PROMPT_GASTO, esquemaGasto, operacionesGasto, propuestaDeLectura, textoComprobante, tiposDeGasto, tiposParaIa } from "../../../lib/finanzasGastos";
import { leyendaTipo } from "../../../lib/finanzasTipos";
import { ErrorIa, leerDocumentoIa } from "../../../lib/facturaIa";
import { checkRateLimit } from "../../../lib/rateLimitMemory";
import { limiteExcedido } from "../../../lib/rateLimit";
import { MAX_ARCHIVO_B64, TIPOS_ARCHIVO } from "../../../lib/facturasSueltas";
import { logAudit } from "../../../lib/audit";
import { ipCliente } from "../../../lib/ip";
import { esDeMantenimiento, grupoDeVinculo, vinculoValido } from "../../../lib/finanzasIntegracion";
import { avisoRepetido } from "../../../lib/finanzasComprobantes";
import { buscarComprobanteRepetido } from "../../../lib/finanzasComprobantesServidor";
import { randomUUID } from "node:crypto";
import { frenoRepetidos, repetidosEnBase } from "../../../lib/finanzasRepetidosServidor";
import { registrarOperaciones } from "../../../lib/finanzasMotor";
import { clienteDeOperacion, indiceClientes } from "../../../lib/finanzasClientes";
import { listasFinanzas } from "../../../lib/finanzasListas";
import { GRUPO_DOLARES, ORIGEN_DOLARES } from "../../../lib/finanzasDolares";
import { columnasComprobantes, falta187, validarComprobantes } from "../../../lib/finanzasAdjuntos";
import { seConfirmaAlImputarCuenta } from "../../../lib/finanzasConfirmarCompras";
import { MARCA_CORREGIDA, MAX_ANULAR_JUNTAS, SE_ANULAN, SE_CONFIRMAN, operacionCorregida, puedeCorregir } from "../../../lib/finanzasCorregir";
import { AVISO_FALTA_199, conEntrada, entradaCorreccion, falta199 } from "../../../lib/historialCambios";
import { CLAVE_LIBRO_FIN } from "../../../lib/finanzasLibro";
import { CAMPOS_200, CAMPOS_IMPUTAR, MAX_IMPUTAR, imputacion, ladoDeGasto } from "../../../lib/finanzasImputar";
import { cuentasProveedores } from "../../../lib/finanzasProveedores";
import { mesCerradoDeError, nombreMes } from "../../../lib/finanzasMeses";
import { operacionDelPago } from "../../../lib/finanzasPagoJunto";
import { partesDeLista, porQueNoRepartir, repartoDeOperacion } from "../../../lib/finanzasReparto";
import { cuentaDeProveedores, pasoPorProveedor } from "../../../lib/finanzasDevengarSiempre";
import { leerConfigDevengarSiempre } from "../../../lib/finanzasParaOrdenarServidor";

/** ¿Faltan vehiculo_id o maquina_id (migración 200)? */
const falta200 = (err) => /vehiculo_id|maquina_id/.test(String(err?.message)) && /42703|does not exist|PGRST204|schema cache/.test(String(err?.message));
const AVISO_FALTA_200 = "Para imputar a un vehículo o una máquina falta correr la migración 200 en Supabase.";

// El gasto y la compra o venta de dólares se anulan con su grupo (abajo), nunca sueltos
const ANULABLES = `origen=in.(${[...SE_ANULAN].filter((o) => o !== ORIGEN_GASTO && o !== ORIGEN_DOLARES).join(",")})`;

const ORIGENES_COMPRA = ["factura_oc", "factura_oc_otra", "factura_suelta"];
const COLUMNAS = "id,fecha,tipo,proveedor_id,cliente_id,entidad,proyecto_id,centro_costo,neto,iva,otros_impuestos,total,moneda,tipo_cambio,total_ars,cuenta_debe,cuenta_haber,descripcion,referencia,origen,origen_id,estado,cargada_por_nombre,anulada_at,anulada_por_nombre,created_at,updated_at";

/** ¿El libro ya es copia completa de Gypi (PR 11)? Entonces lo del libro también se corrige acá. */
async function espejoCompleto(sesion) {
  const [cfg] = (await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_LIBRO_FIN}&select=valor&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return !!cfg?.valor?.espejo_completo_at;
}

const listas = listasFinanzas;

/** Los clientes de la lista (sin la 177, ninguno): para dejar el cobro a mano en su cuenta (13/11). */
/** El cliente que mandó la pantalla (o el que quedó si se unió a otro), o null. */
function clienteElegido(id, clientes) {
  if (!id || !Number.isInteger(Number(id))) return null;
  const destino = indiceClientes(clientes).destino(Number(id));
  const c = clientes.find((x) => Number(x.id) === destino);
  return c ? { cliente_id: Number(c.id), entidad: String(c.nombre || "").slice(0, 120) } : null;
}

async function clientesDe(sesion) {
  return sbGetAll(`fin_clientes?empresa_id=eq.${sesion.empresa_id}&select=id,nombre,alias,activo,unido_a&order=id.asc`, { sesion, maxFilas: 5000 })
    .then((r) => r.data || []).catch(() => []);
}

async function nombreEmpleado(sesion) {
  if (!sesion.empleado_id) return null;
  const [emp] = (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${sesion.empresa_id}&select=nombre&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  return emp?.nombre ? String(emp.nombre).slice(0, 120) : null;
}

/** El arreglo de Flota o Maquinaria al que se une un gasto (parte 9), o null. */
async function costoVinculado(sesion, v) {
  const e = sesion.empresa_id;
  const path = v.modulo === "vehiculo"
    ? `vehiculo_mantenimientos?id=eq.${v.id}&empresa_id=eq.${e}&select=id,costo,factura_url&limit=1`
    : `maquina_fallas?id=eq.${v.id}&empresa_id=eq.${e}&estado=eq.resuelta&select=id,costo,factura_url&limit=1`;
  const [fila] = (await sbGet(path, { sesion, silent: true, fallback: [] })) || [];
  return fila || null;
}

/** La factura que se subió al arreglo, en base64 (solo del almacenamiento público de Gypi). */
async function facturaDelArreglo(url) {
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`;
  if (!url || !String(url).startsWith(base) || /\.\.|[?#]/.test(String(url).slice(base.length))) return { error: "Ese arreglo no tiene una factura que Gypi pueda leer" };
  const res = await fetch(url).catch(() => null);
  if (!res?.ok) return { error: "No se pudo bajar la factura del arreglo" };
  const tipoHeader = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const porNombre = /\.pdf$/i.test(url) ? "application/pdf" : /\.png$/i.test(url) ? "image/png" : /\.webp$/i.test(url) ? "image/webp" : /\.jpe?g$/i.test(url) ? "image/jpeg" : "";
  const tipo = TIPOS_ARCHIVO.includes(tipoHeader) ? tipoHeader : porNombre;
  if (!TIPOS_ARCHIVO.includes(tipo)) return { error: "La factura del arreglo no es un PDF ni una foto" };
  const archivo = Buffer.from(await res.arrayBuffer()).toString("base64");
  if (archivo.length > MAX_ARCHIVO_B64) return { error: "La factura del arreglo es muy grande (hasta 3 MB)" };
  return { archivo, tipo };
}

/**
 * La misma factura (número y proveedor, o número y nombre) ya cargada y sin
 * anular: como gasto, en Mi caja, desde el S.O.S o como factura de una OC.
 */
async function facturaRepetida(sesion, gasto) {
  if (!String(gasto?.numero || "").replace(/\D/g, "")) return null;
  const proveedorId = Number(gasto.proveedor_id) || null;
  const referencia = gasto.con_factura ? textoComprobante(gasto).replace(/^Factura /, "") : String(gasto.numero);
  return buscarComprobanteRepetido(sesion.empresa_id, { referencia, proveedor_id: proveedorId, entidad: proveedorId ? null : String(gasto.entidad || "").trim() || null }, { sesion });
}

/** Parte 6: la IA lee la factura y vuelve el formulario lleno. Nada se guarda hasta que el dueño lo aprueba. */
async function leerGasto(request, sesion, d) {
  let tipo = String(d?.tipo ?? "");
  let archivo = typeof d?.archivo === "string" ? d.archivo : "";
  if (d?.vinculo) {
    const v = vinculoValido(d.vinculo);
    const item = v ? await costoVinculado(sesion, v) : null;
    if (!item) return NextResponse.json({ error: "No encontré ese arreglo" }, { status: 404 });
    const f = await facturaDelArreglo(item.factura_url);
    if (f.error) return NextResponse.json({ error: f.error }, { status: 400 });
    ({ tipo, archivo } = f);
  }
  if (!TIPOS_ARCHIVO.includes(tipo)) return NextResponse.json({ error: "Subí la factura en PDF o una foto (JPG, PNG o WEBP)" }, { status: 400 });
  if (!archivo || archivo.length > MAX_ARCHIVO_B64 || !/^[A-Za-z0-9+/=]+$/.test(archivo.slice(0, 2000))) {
    return NextResponse.json({ error: "El archivo es muy grande (hasta 3 MB) o no se pudo leer" }, { status: 400 });
  }
  // S5 (auditoría 24/12): cada lectura cuesta IA. Límite por servidor y otro en la base (todos los servidores)
  const quien = sesion.empleado_id || sesion.legajo;
  if (checkRateLimit(`factura-ia:${quien}`, 40, 60 * 60 * 1000).limited
    || await limiteExcedido(`factura-ia:${quien}`, 40, { failOpen: true })) {
    return NextResponse.json({ error: "Leíste muchas facturas seguidas: cargá esta a mano o probá en un rato." }, { status: 429 });
  }
  const ctx = await listas(sesion);
  const deGasto = tiposDeGasto(ctx.tipos, ctx.tesoreria);
  let r;
  try {
    r = await leerDocumentoIa({
      base64: archivo, tipo, maxTokens: 2000, esquema: esquemaGasto(deGasto),
      sistema: `${PROMPT_GASTO}\n\nTipos de gasto de la empresa:\n${tiposParaIa(deGasto, leyendaTipo)}`,
    });
  } catch (err) {
    if (err instanceof ErrorIa) return NextResponse.json({ error: `${err.message} Podés cargar el gasto a mano.` }, { status: 502 });
    throw err;
  }
  logAudit({
    empresa_id: sesion.empresa_id, actor_id: sesion.empleado_id, actor_legajo: sesion.legajo, actor_rol: sesion.rol,
    accion: "chat_ia", entidad: "fin_gasto",
    datos_despues: { tipo: "factura_gasto", tokens_input: r.uso.input_tokens, tokens_output: r.uso.output_tokens, model: r.modelo },
    ip: ipCliente(request),
  });
  const propuesta = propuestaDeLectura(r.lectura, ctx);
  const repetida = await facturaRepetida(sesion, propuesta.inicial);
  if (repetida) propuesta.avisos.unshift(`⚠ ${avisoRepetido(repetida, "Esta factura")}`);
  return NextResponse.json({ ok: true, ...propuesta });
}

/** El proveedor que trajo la factura: se da de alta (o se usa el que ya tiene ese nombre). */
async function proveedorNuevo(sesion, d) {
  const nombre = String(d?.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!nombre) return NextResponse.json({ error: "Falta el nombre del proveedor" }, { status: 400 });
  const cuitDig = String(d?.cuit ?? "").replace(/\D/g, "");
  const cuit = cuitDig.length === 11 ? `${cuitDig.slice(0, 2)}-${cuitDig.slice(2, 10)}-${cuitDig.slice(10)}` : null;
  const e = sesion.empresa_id;
  const [igual] = (await sbGet(`proveedores?empresa_id=eq.${e}&nombre=ilike.${encodeURIComponent(nombre.replace(/[%_*,()]/g, ""))}&select=id,nombre&limit=1`, { sesion, silent: true, fallback: [] })) || [];
  if (igual) return NextResponse.json({ ok: true, proveedor: igual });
  const ahora = new Date().toISOString();
  const [fila] = (await sbPost("proveedores", { empresa_id: e, nombre, cuit, activo: true, created_at: ahora, updated_at: ahora }, { sesion })) || [];
  if (!fila?.id) return NextResponse.json({ error: "No se pudo dar de alta el proveedor" }, { status: 500 });
  broadcastRefresh(e, "proveedores");
  return NextResponse.json({ ok: true, proveedor: { id: fila.id, nombre: fila.nombre || nombre } });
}

/** Los comprobantes que manda la pantalla, revisados (finanzasAdjuntos.js). */
const adjuntos = (sesion, lista) => validarComprobantes(lista, { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, empresaId: sesion.empresa_id });
/** Cambiar la lista de comprobantes de un movimiento (agregar o quitar). */
async function cambiarComprobantes(sesion, d) {
  const id = Number(d.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
  const { lista, error } = adjuntos(sesion, d.comprobantes);
  if (error) return NextResponse.json({ error }, { status: 400 });
  const e = sesion.empresa_id;
  try {
    const [fila] = (await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}`, { ...columnasComprobantes(lista), updated_at: new Date().toISOString() }, { sesion })) || [];
    if (!fila) return NextResponse.json({ error: "No encontré esa operación" }, { status: 404 });
    broadcastRefresh(e, "fin_operaciones");
    return NextResponse.json({ ok: true, comprobantes: lista });
  } catch (err) {
    if (falta187(err)) return NextResponse.json({ error: "Para adjuntar comprobantes falta correr la migración 187 en Supabase." }, { status: 400 });
    throw err;
  }
}

/** Punto 13 (19/11): imputar después, una o varias juntas. */
async function imputar(sesion, d) {
  const e = sesion.empresa_id;
  const ids = [...new Set((Array.isArray(d.ids) ? d.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return NextResponse.json({ error: "Tildá al menos una operación" }, { status: 400 });
  if (ids.length > MAX_IMPUTAR) return NextResponse.json({ error: `Hasta ${MAX_IMPUTAR} por vez` }, { status: 400 });
  const campo = String(d.campo || "");
  if (!CAMPOS_IMPUTAR[campo]) return NextResponse.json({ error: "No sé imputar eso" }, { status: 400 });
  const valor = d.valor === null || d.valor === undefined ? null : String(d.valor).slice(0, 60);
  const nota = String(d.nota || "").replace(/\s+/g, " ").trim().slice(0, 120) || `Imputada: ${CAMPOS_IMPUTAR[campo].toLowerCase()}`;
  const [ctxBase, espejo, ops] = await Promise.all([
    listas(sesion, { paraImputar: true }),
    espejoCompleto(sesion),
    sbGetAll(`fin_operaciones?empresa_id=eq.${e}&id=in.(${ids.join(",")})&select=*`, { sesion, maxFilas: MAX_IMPUTAR }).then((r) => r.data || []),
  ]);
  const ctx = { ...ctxBase, cuentasProv: cuentasProveedores(ctxBase.cuentas || []) };
  const quien = (await nombreEmpleado(sesion)) || "Dueño";
  const porId = new Map(ops.map((o) => [Number(o.id), o]));
  const saltadas = [];
  const cambios = [];
  for (const id of ids) {
    const op = porId.get(id);
    if (CAMPOS_200.has(campo) && op && !(campo === "vehiculo" ? "vehiculo_id" in op : "maquina_id" in op)) {
      return NextResponse.json({ error: AVISO_FALTA_200 }, { status: 409 });
    }
    const r = imputacion(op, campo, valor, ctx, { espejo });
    if (r.error) saltadas.push({ id, motivo: r.error });
    else cambios.push({ op, ...r });
  }
  const ahora = new Date().toISOString();
  let imputadas = 0;
  // De a 10 por vez: cada una lleva su propio historial
  for (let i = 0; i < cambios.length; i += 10) {
    const tanda = await Promise.all(cambios.slice(i, i + 10).map(async ({ op, campos, detalle }) => {
      const fila = { ...campos, updated_at: ahora };
      // 14/12: elegirle la cuenta a una compra para revisar es revisarla
      if (campo === "cuenta" && seConfirmaAlImputarCuenta(op)) fila.estado = "confirmada";
      if ("historial" in op) fila.historial = conEntrada(op.historial, entradaCorreccion({ por: quien, at: ahora, cambios: detalle, nota }));
      const mismaVersion = op.updated_at ? `&updated_at=eq.${encodeURIComponent(op.updated_at)}` : "";
      let filas;
      try {
        filas = await sbPatch(`fin_operaciones?id=eq.${op.id}&empresa_id=eq.${e}&anulada_at=is.null${mismaVersion}`, fila, { sesion });
      } catch (err) {
        // 03/12: un mes cerrado no frena a las demás
        const mes = mesCerradoDeError(err);
        if (!mes) throw err;
        saltadas.push({ id: Number(op.id), motivo: `${nombreMes(mes).replace(/^./, (c) => c.toUpperCase())} está cerrado` });
        return 0;
      }
      if (!filas?.length) saltadas.push({ id: Number(op.id), motivo: "Alguien la cambió recién" });
      return filas?.length ? 1 : 0;
    }));
    imputadas += tanda.reduce((a, b) => a + b, 0);
  }
  if (imputadas) broadcastRefresh(e, "fin_operaciones");
  return NextResponse.json({ ok: true, imputadas, saltadas });
}

/**
 * 03/12: las compras ya cargadas de un proveedor y si se les puede poner la
 * cuenta nueva. Para "Aplicar a las compras ya cargadas" (regla hacia atrás)
 * y para cambiar la cuenta de una sola desde la ficha.
 */
async function reimputarVer(sesion, d) {
  const e = sesion.empresa_id;
  const proveedorId = Number(d.proveedor_id);
  if (!Number.isInteger(proveedorId) || proveedorId <= 0) return NextResponse.json({ error: "Falta el proveedor" }, { status: 400 });
  const cuenta = d.cuenta ? String(d.cuenta).slice(0, 60) : null;
  const [ctxBase, espejo, r, cerrados] = await Promise.all([
    listas(sesion, { paraImputar: true }),
    espejoCompleto(sesion),
    sbGetAll(`fin_operaciones?empresa_id=eq.${e}&proveedor_id=eq.${proveedorId}&anulada_at=is.null&select=*&order=fecha.desc,id.desc`, { sesion, maxFilas: 5000 }),
    sbGet(`fin_meses_cerrados?empresa_id=eq.${e}&cerrado=eq.true&select=mes`, { sesion, silent: true, fallback: [] }),
  ]);
  const ctx = { ...ctxBase, cuentasProv: cuentasProveedores(ctxBase.cuentas || []) };
  const cajas = new Set((ctx.tesoreria || []).map((t) => t.cuenta));
  const mesesCerrados = new Set((cerrados || []).map((m) => m.mes));
  const compras = [];
  for (const op of r.data || []) {
    const lado = ladoDeGasto(op, ctx.cuentasProv, cajas);
    if (!lado) continue;
    const actual = lado === "debe" ? op.cuenta_debe : op.cuenta_haber;
    const mes = String(op.fecha || "").slice(0, 7);
    let motivo = null;
    if (mesesCerrados.has(mes)) motivo = `${nombreMes(mes).replace(/^./, (c) => c.toUpperCase())} está cerrado`;
    else if (cuenta) {
      const x = imputacion(op, "cuenta", cuenta, ctx, { espejo });
      if (x.error) motivo = x.error;
    }
    compras.push({
      id: Number(op.id), fecha: op.fecha, tipo: op.tipo, descripcion: op.descripcion, referencia: op.referencia,
      origen: op.origen, total_ars: op.total_ars, neto: op.neto, nota_credito: lado === "haber",
      cuenta_actual: actual, ya_esta: !!cuenta && actual === cuenta, motivo: cuenta && actual === cuenta ? null : motivo,
    });
  }
  return NextResponse.json({ compras, truncado: !!r.truncado, max: MAX_IMPUTAR });
}

export async function GET(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const url = new URL(request.url);
  const hoy = hoyAr();
  const desde = FECHA.test(url.searchParams.get("desde") || "") ? url.searchParams.get("desde") : inicioMes(hoy);
  const hasta = FECHA.test(url.searchParams.get("hasta") || "") ? url.searchParams.get("hasta") : hoy;
  if (desde > hasta) return NextResponse.json({ error: "La fecha desde es posterior a la fecha hasta" }, { status: 400 });
  // 07/12: las listas para corregir de quién es un movimiento
  if (url.searchParams.get("quienes") === "1") {
    try {
      const l = await listas(sesion, { paraImputar: true });
      return NextResponse.json({
        clientes: (l.clientes || []).filter((c) => !c.unido_a),
        proveedores: (l.proveedores || []).map((p) => ({ id: p.id, nombre: p.nombre, activo: p.activo })),
        tesoreria: (l.tesoreria || []).map((t) => ({ cuenta: t.cuenta, nombre: t.nombre })),
      });
    } catch (err) {
      return errorFinanzas(err, "operaciones GET quienes");
    }
  }
  // Punto 13: lo imputado a un vehículo o una máquina, para su ficha
  for (const [param, col] of [["vehiculo", "vehiculo_id"], ["maquina", "maquina_id"]]) {
    if (!url.searchParams.has(param)) continue;
    const id = Number(url.searchParams.get(param));
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta el vehículo o la máquina" }, { status: 400 });
    try {
      const r = await sbGetAll(`fin_operaciones?empresa_id=eq.${sesion.empresa_id}&${col}=eq.${id}&anulada_at=is.null&select=id,fecha,tipo,total,total_ars,moneda,descripcion,referencia,entidad,proveedor_id&order=fecha.desc,id.desc`, { sesion, maxFilas: 2000 });
      return NextResponse.json({ operaciones: r.data || [], truncado: !!r.truncado });
    } catch (err) {
      if (falta200(err)) return NextResponse.json({ operaciones: [], aviso: AVISO_FALTA_200 });
      return errorFinanzas(err, "operaciones GET imputadas");
    }
  }
  try {
    const e = sesion.empresa_id;
    // Con los comprobantes (176 y 187) y el historial (199); sin las migraciones, sin ellos
    const leerOps = async () => {
      let extra = ["comprobante_url", "comprobantes", "historial", "vehiculo_id", "maquina_id"];
      for (;;) {
        try {
          return await sbGetAll(`fin_operaciones?empresa_id=eq.${e}&fecha=gte.${desde}&fecha=lte.${hasta}&select=${[COLUMNAS, ...extra].join(",")}&order=fecha.desc,id.desc`, { sesion, maxFilas: MAX_OPERACIONES });
        } catch (err) {
          const sin = falta200(err) && extra.includes("vehiculo_id") ? ["vehiculo_id", "maquina_id"]
            : falta199(err) && extra.includes("historial") ? ["historial"]
            : /comprobante/.test(String(err?.message)) && extra.some((x) => x.startsWith("comprobante")) ? ["comprobante_url", "comprobantes"] : null;
          if (!sin) throw err;
          extra = extra.filter((x) => !sin.includes(x));
        }
      }
    };
    // A2 (17/12): los conceptos que se devengan siempre, para avisar al cargar uno directo contra la caja
    const siempre = leerConfigDevengarSiempre(sesion).then((c) => c.siempre).catch(() => []);
    const [ops, datos, espejo, devengarSiempre] = await Promise.all([leerOps(), listas(sesion, { paraImputar: true }), espejoCompleto(sesion), siempre]);
    return NextResponse.json({ desde, hasta, operaciones: ops.data, truncado: ops.truncado, espejo_completo: espejo, ...datos, devengar_siempre: devengarSiempre });
  } catch (err) {
    return errorFinanzas(err, "operaciones GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionFinanzas(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (!d || typeof d !== "object") return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  // P1 (20/12): Administración contable carga, no paga ni corrige lo de otros
  if (!accionContable("operaciones", d.accion, sesion)) return soloElDueno(sesion);
  const e = sesion.empresa_id;
  try {
    if (d.accion === "crear") {
      const ctx = await listas(sesion);
      const { op, errores } = validarOperacion(d.operacion, ctx);
      if (errores.length) return NextResponse.json({ error: errores.join(" "), errores }, { status: 400 });
      const adj = adjuntos(sesion, d.operacion?.comprobantes);
      if (adj.error) return NextResponse.json({ error: adj.error }, { status: 400 });
      // 19/11 (punto 14): "Lo pagué ahora" / "Lo cobré ahora" — el pago o el cobro va junto
      let pago = null;
      if (d.pago) {
        const r = operacionDelPago(op, d.pago, ctx);
        if (r.error) return NextResponse.json({ error: r.error, errores: [r.error] }, { status: 400 });
        pago = r.op;
      }
      if (sesion.fin_carga) {
        const cajas = new Set(ctx.tesoreria.map((t) => t.cuenta));
        if (sacaPlata(op, cajas) || (pago && sacaPlata(pago, cajas))) return NextResponse.json({ error: MENSAJE_SACA_PLATA, solo_dueno: true }, { status: 403 });
      }
      const quien = await nombreEmpleado(sesion);
      const nueva = { ...op, cargada_por_nombre: quien };
      // 13/11: el cobro (o la venta) de un cliente queda en su cuenta corriente con su id
      const clientes = await clientesDe(sesion);
      // 19/11: el cliente que se eligió (o se dio de alta recién) en la pantalla
      const elegido = !op.proveedor_id ? clienteElegido(d.operacion?.cliente_id, clientes) : null;
      const delCliente = elegido || clienteDeOperacion(op, { cuentas: ctx.cuentas, proveedores: ctx.proveedores, clientes });
      if (delCliente) Object.assign(nueva, delCliente, { proveedor_id: null });
      if (adj.lista.length) Object.assign(nueva, columnasComprobantes(adj.lista));
      // El pago o cobro, con la misma persona (y los mismos comprobantes)
      const segunda = pago ? {
        ...pago, cargada_por_nombre: quien,
        proveedor_id: nueva.proveedor_id ?? null, entidad: nueva.entidad ?? null, ...(nueva.cliente_id ? { cliente_id: nueva.cliente_id } : {}),
        ...(adj.lista.length ? columnasComprobantes(adj.lista) : {}),
      } : null;
      // H1 (07/12): todo pasa por el motor único: forma, doble envío, repetidos
      // (13/11: mismo importe en la misma caja y fecha cerca) y guardado
      const r = await registrarOperaciones(sesion, segunda ? [nueva, segunda] : [nueva], {
        opId: d.op_id, repetidos: true, confirmarRepetido: d.confirmar_repetido === true, tesoreria: ctx.tesoreria, suelta: true,
      });
      if (r.respuesta) return r.respuesta;
      const extra = { ...(r.aviso ? { aviso: r.aviso } : {}), ...(r.ya ? { ya: true } : {}) };
      if (segunda) return NextResponse.json({ ok: true, operacion: r.filas[0], pago: r.filas[1] || null, ...extra });
      return NextResponse.json({ ok: true, operacion: r.filas[0], ...extra });
    }
    if (d.accion === "gasto") {
      const ctx = await listas(sesion);
      const { ops, errores } = operacionesGasto(d.gasto || {}, ctx);
      if (errores.length) return NextResponse.json({ error: errores.join(" "), errores }, { status: 400 });
      if (sesion.fin_carga) {
        const cajas = new Set(ctx.tesoreria.map((t) => t.cuenta));
        if (ops.some((op) => sacaPlata(op, cajas))) return NextResponse.json({ error: MENSAJE_SACA_PLATA, solo_dueno: true }, { status: 403 });
      }
      const adjGasto = adjuntos(sesion, d.gasto?.comprobantes);
      if (adjGasto.error) return NextResponse.json({ error: adjGasto.error }, { status: 400 });
      const repetida = await facturaRepetida(sesion, d.gasto);
      if (repetida) return NextResponse.json({ error: `${avisoRepetido(repetida, "Esa factura")} Si estaba mal, anulala y cargala de nuevo.` }, { status: 409 });
      let grupo = `g${randomUUID().replace(/-/g, "").slice(0, 12)}`;
      // Parte 9: unido a un arreglo de Flota o Maquinaria, con una clave fija
      if (d.gasto?.vinculo) {
        const v = vinculoValido(d.gasto.vinculo);
        if (!v || !(await costoVinculado(sesion, v))) return NextResponse.json({ error: "No encontré ese arreglo de Flota o Maquinaria" }, { status: 404 });
        grupo = grupoDeVinculo(v);
        const [ya] = (await sbGet(`fin_operaciones?empresa_id=eq.${e}&origen=eq.${ORIGEN_GASTO}&origen_id=eq.${grupo}&anulada_at=is.null&select=fecha&limit=1`, { sesion, silent: true, fallback: [] })) || [];
        if (ya) return NextResponse.json({ error: `Ese arreglo ya está cargado en Finanzas (operación del ${ya.fecha.slice(8, 10)}/${ya.fecha.slice(5, 7)}/${ya.fecha.slice(0, 4)}).` }, { status: 409 });
      }
      const quien = await nombreEmpleado(sesion);
      // La factura y su pago llevan los mismos comprobantes. H1 (07/12): por el motor único
      const r = await registrarOperaciones(sesion, ops.map((op, i) => ({
        ...op, origen_id: i ? `${grupo}-p` : grupo,
        ...(adjGasto.lista.length ? columnasComprobantes(adjGasto.lista) : {}),
      })), { quien, opId: d.op_id, repetidos: true, confirmarRepetido: d.confirmar_repetido === true, tesoreria: ctx.tesoreria, avisar: false });
      if (r.respuesta) return r.respuesta;
      const { filas, aviso } = r;
      // El proveedor sin tipo guardado se queda con este para la próxima factura
      const prov = ops[0].proveedor_id ? ctx.proveedores.find((p) => Number(p.id) === ops[0].proveedor_id) : null;
      if (prov && !prov.fin_tipo) await sbPatch(`proveedores?id=eq.${prov.id}&empresa_id=eq.${e}`, { fin_tipo: ops[0].tipo }, { sesion, silent: true }).catch(() => null);
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true, operaciones: filas, ...(aviso ? { aviso } : {}) });
    }
    if (d.accion === "comprobantes") return await cambiarComprobantes(sesion, d);
    if (d.accion === "imputar") return await imputar(sesion, d);
    if (d.accion === "reimputar_ver") return await reimputarVer(sesion, d);
    if (d.accion === "leer_gasto") return await leerGasto(request, sesion, d);
    if (d.accion === "proveedor_nuevo") return await proveedorNuevo(sesion, d);
    if (d.accion === "anular") {
      const id = Number(d.id);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      const ahora = new Date().toISOString();
      const marca = { anulada_at: ahora, anulada_por_nombre: await nombreEmpleado(sesion), updated_at: ahora };
      // Un gasto (parte 5) se anula junto con su pago
      const [suya] = (await sbGet(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&select=origen,origen_id&limit=1`, { sesion, silent: true, fallback: [] })) || [];
      if (suya?.origen === ORIGEN_GASTO && /^g[0-9a-f]{12}/.test(String(suya.origen_id || ""))) {
        const grupo = String(suya.origen_id).slice(0, 13);
        const filas = await sbPatch(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&origen=eq.${ORIGEN_GASTO}&origen_id=in.(${grupo},${grupo}-p)`, marca, { sesion });
        if (!filas?.length) return NextResponse.json({ error: "No encontré esa operación o ya estaba anulada" }, { status: 404 });
        broadcastRefresh(e, "fin_operaciones");
        return NextResponse.json({ ok: true, operacion: filas.find((f) => f.id === id) || filas[0], anuladas: filas.length });
      }
      // 💱 Una venta de dólares se anula junto con su diferencia de cotización
      if (suya?.origen === ORIGEN_DOLARES && GRUPO_DOLARES.test(String(suya.origen_id || "").slice(0, 13))) {
        const grupo = String(suya.origen_id).slice(0, 13);
        const filas = await sbPatch(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&origen=eq.${ORIGEN_DOLARES}&origen_id=in.(${grupo},${grupo}-dif)`, marca, { sesion });
        if (!filas?.length) return NextResponse.json({ error: "No encontré esa operación o ya estaba anulada" }, { status: 404 });
        broadcastRefresh(e, "fin_operaciones");
        return NextResponse.json({ ok: true, operacion: filas.find((f) => f.id === id) || filas[0], anuladas: filas.length });
      }
      // 19/11 (punto 14): el gasto de un proveedor en Mi caja y su pago se anulan juntos
      if (suya?.origen === "mi_caja" && /^mc[0-9a-f]{12}(-p)?$/.test(String(suya.origen_id || ""))) {
        const grupo = String(suya.origen_id).slice(0, 14);
        const filas = await sbPatch(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&origen=eq.mi_caja&origen_id=in.(${grupo},${grupo}-p)`, marca, { sesion });
        if (!filas?.length) return NextResponse.json({ error: "No encontré esa operación o ya estaba anulada" }, { status: 404 });
        broadcastRefresh(e, "fin_operaciones");
        return NextResponse.json({ ok: true, operacion: filas.find((f) => f.id === id) || filas[0], anuladas: filas.length });
      }
      // Las que salieron de una factura, un cheque o una orden se anulan desde ahí
      const filas = await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&${ANULABLES}`, marca, { sesion });
      if (!filas?.length) return NextResponse.json({ error: "No encontré esa operación, ya estaba anulada o salió de otra pantalla (se anula desde ahí)" }, { status: 404 });
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true, operacion: filas[0] });
    }
    if (d.accion === "confirmar") {
      // Etapa 5 (14/11): la entrega estimada de una OT sin precio, tal como la anotó Gypi
      const id = Number(d.id);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      const filas = await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&estado=eq.para_revisar&origen=in.(${[...SE_CONFIRMAN].join(",")})`, {
        estado: "confirmada", updated_at: new Date().toISOString(),
      }, { sesion });
      if (!filas?.length) return NextResponse.json({ error: "No encontré esa operación, ya estaba confirmada o anulada" }, { status: 404 });
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true, operacion: filas[0] });
    }
    if (d.accion === "anular_varias") {
      const ids = [...new Set((Array.isArray(d.ids) ? d.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      if (!ids.length) return NextResponse.json({ error: "Faltan las operaciones" }, { status: 400 });
      if (ids.length > MAX_ANULAR_JUNTAS) return NextResponse.json({ error: `Hasta ${MAX_ANULAR_JUNTAS} por vez` }, { status: 400 });
      const ahora = new Date().toISOString();
      const filas = await sbPatch(`fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&${ANULABLES}&id=in.(${ids.join(",")})`, {
        anulada_at: ahora, anulada_por_nombre: await nombreEmpleado(sesion), updated_at: ahora,
      }, { sesion });
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true, anuladas: filas?.length || 0 });
    }
    if (d.accion === "corregir") {
      const id = Number(d.id);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      const [op] = (await sbGet(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&select=*&limit=1`, { sesion })) || [];
      if (!op) return NextResponse.json({ error: "No encontré esa operación o ya está anulada" }, { status: 404 });
      const espejo = await espejoCompleto(sesion);
      if (!puedeCorregir(op, { espejo })) return NextResponse.json({ error: "Esta operación sale de otra pantalla: se corrige desde ahí" }, { status: 400 });
      const cuentas = (await sbGetAll(`fin_cuentas?empresa_id=eq.${e}&select=codigo`, { sesion, maxFilas: 5000 })).data || [];
      // 07/12: si cambia de quién es, el nombre sale de la lista
      const quienes = d.cambios?.quien !== undefined ? await listas(sesion, { paraImputar: true }) : {};
      const { campos, detalle, nueva, errores } = operacionCorregida(op, d.cambios || {}, { cuentas, espejo, clientes: (quienes.clientes || []).filter((c) => !c.unido_a), proveedores: quienes.proveedores || [] });
      if (errores.length) return NextResponse.json({ error: errores.join(" "), errores }, { status: 400 });
      // Si cambia la fecha o el importe, que no quede igual a otra (la que se corrige no cuenta)
      if (d.confirmar_repetido !== true) {
        const freno = frenoRepetidos(await repetidosEnBase(sesion, [nueva], { excluir: [id] }));
        if (freno) return freno;
      }
      const ahora = new Date().toISOString();
      const quien = await nombreEmpleado(sesion);
      // 19/11 (199): en su lugar, con lo que cambió en el historial. Solo si nadie
      // la tocó desde que se leyó (si no, el historial perdería un cambio)
      if ("historial" in op) {
        const historial = conEntrada(op.historial, entradaCorreccion({ por: quien || "Dueño", at: ahora, cambios: detalle }));
        const mismaVersion = op.updated_at ? `&updated_at=eq.${encodeURIComponent(op.updated_at)}` : "";
        const filas = await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null${mismaVersion}`, { ...campos, historial, updated_at: ahora }, { sesion });
        if (!filas?.length) return NextResponse.json({ error: "Alguien la cambió o la anuló recién: cerrala y volvé a abrirla." }, { status: 409 });
        broadcastRefresh(e, "fin_operaciones");
        return NextResponse.json({ ok: true, operacion: filas[0], en_su_lugar: true });
      }
      // Sin la 199: como antes, primero se anula la vieja (si otro la anuló recién, no se carga la nueva)
      const anulada = await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null`, {
        anulada_at: ahora, anulada_por_nombre: `${quien || "Dueño"} ${MARCA_CORREGIDA}`.slice(0, 120), updated_at: ahora,
      }, { sesion });
      if (!anulada?.length) return NextResponse.json({ error: "Esa operación ya estaba anulada" }, { status: 409 });
      try {
        // 07/12 (H2f): por el motor único (los repetidos ya se miraron arriba)
        const g = await registrarOperaciones(sesion, { ...nueva, created_at: ahora }, { quien, suelta: true });
        if (g.respuesta) {
          await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}`, { anulada_at: null, anulada_por_nombre: null, updated_at: new Date().toISOString() }, { sesion, silent: true }).catch(() => null);
          return g.respuesta;
        }
        return NextResponse.json({ ok: true, operacion: g.filas[0], anulada: id, aviso: AVISO_FALTA_199 });
      } catch (err) {
        // Si la nueva no se pudo guardar, la vieja vuelve a estar viva
        await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}`, { anulada_at: null, anulada_por_nombre: null, updated_at: new Date().toISOString() }, { sesion, silent: true }).catch(() => null);
        throw err;
      }
    }
    if (d.accion === "repartir") {
      const id = Number(d.id);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      const [op] = (await sbGet(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&select=*&limit=1`, { sesion })) || [];
      if (!op) return NextResponse.json({ error: "No encontré esa operación o ya está anulada" }, { status: 404 });
      if (!puedeCorregir(op, { espejo: await espejoCompleto(sesion) })) return NextResponse.json({ error: "Esta operación sale de otra pantalla: se corrige desde ahí" }, { status: 400 });
      const l = await listas(sesion, { paraImputar: true });
      const no = porQueNoRepartir(op, (l.tesoreria || []).map((t) => t.cuenta));
      if (no) return NextResponse.json({ error: no }, { status: 400 });
      const { partes, error } = partesDeLista(d.partes, (l.clientes || []).filter((c) => !c.unido_a));
      if (error || !partes) return NextResponse.json({ error: error || "Elegí al menos dos clientes" }, { status: 400 });
      const { campos, detalle, nuevas } = repartoDeOperacion(op, partes);
      const ahora = new Date().toISOString();
      const quien = await nombreEmpleado(sesion);
      // Primero la misma operación pasa a ser la parte del primer cliente (si nadie la tocó recién)
      const mismaVersion = op.updated_at ? `&updated_at=eq.${encodeURIComponent(op.updated_at)}` : "";
      const historial = "historial" in op ? { historial: conEntrada(op.historial, entradaCorreccion({ por: quien || "Dueño", at: ahora, cambios: detalle })) } : {};
      const filas = await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null${mismaVersion}`, { ...campos, ...historial, updated_at: ahora }, { sesion });
      if (!filas?.length) return NextResponse.json({ error: "Alguien la cambió o la anuló recién: cerrala y volvé a abrirla." }, { status: 409 });
      // Si las otras partes no se pueden guardar, la operación vuelve a como estaba
      const volver = () => sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}`, {
        cliente_id: op.cliente_id ?? null, proveedor_id: op.proveedor_id ?? null, entidad: op.entidad ?? null,
        neto: op.neto, total: op.total, total_ars: op.total_ars, descripcion: op.descripcion ?? null,
        ...("historial" in op ? { historial: op.historial ?? null } : {}), updated_at: new Date().toISOString(),
      }, { sesion, silent: true }).catch(() => null);
      try {
        const g = await registrarOperaciones(sesion, nuevas.map((o) => ({ ...o, created_at: ahora })), { quien });
        if (g.respuesta) { await volver(); return g.respuesta; }
        broadcastRefresh(e, "fin_operaciones");
        return NextResponse.json({ ok: true, operacion: filas[0], nuevas: g.filas, partes: partes.length });
      } catch (err) {
        await volver();
        throw err;
      }
    }
    if (d.accion === "pasar_por_proveedor") {
      // A2 (17/12): un pago directo (Electricidad a Caja) pasa a ser el pago al
      // proveedor y se suma el gasto devengado (finanzasDevengarSiempre.js)
      const id = Number(d.id);
      const provId = Number(d.proveedor_id);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      if (!Number.isInteger(provId) || provId <= 0) return NextResponse.json({ error: "Elegí el proveedor" }, { status: 400 });
      const [op] = (await sbGet(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&select=*&limit=1`, { sesion })) || [];
      if (!op) return NextResponse.json({ error: "No encontré esa operación o ya está anulada" }, { status: 404 });
      if (!puedeCorregir(op, { espejo: await espejoCompleto(sesion) })) {
        return NextResponse.json({ error: "Esta operación sale de otra pantalla: se corrige desde ahí" }, { status: 400 });
      }
      const l = await listas(sesion, { paraImputar: true });
      const proveedor = (l.proveedores || []).find((p) => Number(p.id) === provId);
      if (!proveedor) return NextResponse.json({ error: "Ese proveedor no está en la lista" }, { status: 404 });
      const cajas = new Set((l.tesoreria || []).map((t) => t.cuenta));
      const { errores, campos, detalle, nueva } = pasoPorProveedor(op, { cuentaProv: cuentaDeProveedores(l.cuentas || []), proveedor, cajas, cuentas: l.cuentas || [] });
      if (errores.length) return NextResponse.json({ error: errores.join(" "), errores }, { status: 400 });
      const ahora = new Date().toISOString();
      const quien = await nombreEmpleado(sesion);
      const mismaVersion = op.updated_at ? `&updated_at=eq.${encodeURIComponent(op.updated_at)}` : "";
      const historial = "historial" in op ? { historial: conEntrada(op.historial, entradaCorreccion({ por: quien || "Dueño", at: ahora, cambios: detalle, nota: "Pasado por el proveedor (Asientos para ordenar)" })) } : {};
      const filas = await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null${mismaVersion}`, { ...campos, ...historial, updated_at: ahora }, { sesion });
      if (!filas?.length) return NextResponse.json({ error: "Alguien la cambió o la anuló recién: volvé a abrir la bandeja." }, { status: 409 });
      // Si el gasto no se puede guardar, el pago vuelve a como estaba
      const volver = () => sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}`, {
        cuenta_debe: op.cuenta_debe, proveedor_id: op.proveedor_id ?? null, entidad: op.entidad ?? null,
        neto: op.neto, iva: op.iva, otros_impuestos: op.otros_impuestos,
        ...("historial" in op ? { historial: op.historial ?? null } : {}), updated_at: new Date().toISOString(),
      }, { sesion, silent: true }).catch(() => null);
      try {
        const g = await registrarOperaciones(sesion, { ...nueva, created_at: ahora }, { quien, opId: d.op_id || null, suelta: true });
        if (g.respuesta) { await volver(); return g.respuesta; }
        broadcastRefresh(e, "fin_operaciones");
        return NextResponse.json({ ok: true, pago: filas[0], gasto: g.filas?.[0] || null });
      } catch (err) {
        await volver();
        throw err;
      }
    }
    if (d.accion === "cambiar_tipo") {
      // Compra que salió sola de una factura (F2a): el dueño elige el tipo y Gypi lo recuerda para el proveedor
      const id = Number(d.id);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Falta la operación" }, { status: 400 });
      const [op] = (await sbGet(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}&anulada_at=is.null&select=id,origen,origen_id,proveedor_id,cargada_por_nombre&limit=1`, { sesion })) || [];
      if (!op) return NextResponse.json({ error: "No encontré esa operación o está anulada" }, { status: 404 });
      // Solo las compras que salieron de una factura: las de cheques o saldos iniciales tienen sus cuentas fijas
      // y los gastos que Gypi pasó solos desde Mantenimiento (parte 9 de la auditoría del 12/11)
      const deMantenimiento = esDeMantenimiento(op);
      if (!ORIGENES_COMPRA.includes(op.origen) && !deMantenimiento) return NextResponse.json({ error: "El tipo de esta operación no se cambia: sale de otra pantalla" }, { status: 400 });
      const [tipo] = (await sbGet(`fin_tipos_operacion?empresa_id=eq.${e}&codigo=eq.${encodeURIComponent(String(d.tipo || ""))}&select=codigo,cuenta_debe,cuenta_haber,activo&limit=1`, { sesion })) || [];
      if (!tipo || tipo.activo === false) return NextResponse.json({ error: "Ese tipo de operación no existe o está desactivado" }, { status: 400 });
      if (!tipo.cuenta_debe || !tipo.cuenta_haber) return NextResponse.json({ error: `${tipo.codigo} no tiene cuentas por defecto: completalas en Configuración` }, { status: 400 });
      // Un gasto de Mantenimiento cambia solo la cuenta del gasto: la deuda (proveedor o acreedor) queda
      const [fila] = (await sbPatch(`fin_operaciones?id=eq.${id}&empresa_id=eq.${e}`, {
        tipo: tipo.codigo, cuenta_debe: tipo.cuenta_debe, ...(deMantenimiento ? {} : { cuenta_haber: tipo.cuenta_haber }), estado: "confirmada", updated_at: new Date().toISOString(),
      }, { sesion })) || [];
      if (d.recordar && op.proveedor_id) {
        await sbPatch(`proveedores?id=eq.${op.proveedor_id}&empresa_id=eq.${e}`, { fin_tipo: tipo.codigo }, { sesion });
      }
      broadcastRefresh(e, "fin_operaciones");
      return NextResponse.json({ ok: true, operacion: fila });
    }
    return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (err) {
    return errorFinanzas(err, `operaciones ${d.accion}`);
  }
}

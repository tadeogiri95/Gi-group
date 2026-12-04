// POST /api/stock/movimientos — Movimientos de stock desde la app (Stock,
// parte 14; ítem 40; migración 107).
//
// Body: { accion, ... }
//   registrar → consumo o devolución: cualquiera de la empresa (el operario
//               escanea el QR del artículo); ingreso o ajuste: solo gestión.
//               Un ingreso cuyo comprobante de ese proveedor ya entró (una
//               recepción de OC, una factura sin OC u otro ingreso) avisa con
//               409 repetido y solo se carga con forzar (11/11, parte 6).
//               El artículo tiene que estar en el stock copiado de la planilla
//               y la OT, si viene, entre las OT de la empresa.
//               30/11 (A2): un retiro (consumo) va con OT; sin OT solo con
//               motivo_sin_ot (MOTIVOS_SIN_OT), que queda en las notas.
//   registrar_varios → (11/11, parte 5) varios retiros o devoluciones juntos:
//               { tipo, renglones: [{ sku, cantidad, ot? }], notas?, fecha?,
//               motivo_sin_ot? } (los retiros sin OT necesitan el motivo).
//               22/11 (carga por tanda): también ingresos, con proveedor,
//               comprobante y precio por renglón (409 repetido si un
//               comprobante ya entró, salvo forzar); hasta 200 renglones. Se
//               revisa todo antes y se guardan todos o ninguno. Con OT, cada
//               uno suma al costo de esa OT (costoMaterialesServidor).
//   consumir_ot → (27/11, 213) { ot, renglones: [{ sku, cantidad }],
//               necesidades: [{ sku, cantidad }], motivo?, fecha? }: los
//               herrajes y accesorios de una OT en tanda; si cambió la
//               necesidad, queda en necesidades_cambios con quién y cuándo.
//   anular    → gestión, cualquiera; el resto, solo los suyos recién cargados.
//   corregir  → (19/11, punto 12; migración 199) { id, cambios: { fecha,
//               cantidad, ot, notas, precio_unitario } }, los mismos que anular.
//               El movimiento queda anulado y se carga uno nuevo con lo
//               corregido (así la planilla MRP borra el renglón viejo y escribe
//               el nuevo); los dos guardan en su historial qué cambió y quién.
// B3 (auditoría 04/12, migración 227): registrar y registrar_varios aceptan
// op_id, el número de operación que arma el celular y repite en los
// reintentos. Si ya hay movimientos con ese número, no se graba otra vez y
// se responde lo mismo con ya: true (señal cortada, doble toque).
// Con RLS_RUTAS=on todo va con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../../lib/auth";
import { validateBody, safeErrorMessage } from "../../../lib/validate";
import { movimientoStockBody } from "../../../lib/schemas";
import { sbGet, sbPost, sbPatch } from "../../../lib/sbHelpers";
import { broadcastRefresh } from "../../../lib/broadcast";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { requireModuloSesion } from "../../../lib/accesosServidor";
import { puedeCargar, puedeAnular, fechaDelMovimiento, movimientoCorregido, faltaOtRetiro, notasSinOt, AVISO_FALTA_OT } from "../../../lib/movimientosStock";
import { entradaCorreccion, conEntrada, falta199 } from "../../../lib/historialCambios";
import { logger } from "../../../lib/logger";
import { avisoIngresoRepetido, buscarIngresoRepetido } from "../../../lib/stockIngresos";
import { avisoFaltaProveedor, faltaColumna192, proveedorDeLista } from "../../../lib/elegirDeLista";

function faltaMigracion(err) {
  return String(err?.message).includes("movimientos_stock");
}

/** Sin la migración 197 no está la columna fecha: se carga como antes (con la de hoy). */
const faltaColumnaFecha = (err) => /fecha/.test(String(err?.message)) && /42703|does not exist|PGRST204|schema cache/.test(String(err?.message));

const enLista = (vals) => `in.(${[...new Set(vals)].map((v) => `"${String(v).replace(/["\\]/g, "")}"`).join(",")})`;

/** Sin la migración 227 no está la columna op_id: se graba como antes. */
const faltaColumnaOpId = (err) => /op_id/.test(String(err?.message)) && /42703|does not exist|PGRST204|schema cache/.test(String(err?.message));

/** Otro pedido con el mismo número de operación ganó la carrera (índice único de la 227). */
const esOpRepetida = (err) => /23505|duplicate key/.test(String(err?.message)) && /op_id/.test(String(err?.message));

/**
 * Los movimientos ya grabados con esos números de operación (B3, 227). Sin la
 * columna todavía, ninguno.
 */
async function yaGrabados(e, opIds, opts) {
  if (!opIds.length) return [];
  return (await sbGet(`movimientos_stock?empresa_id=eq.${e}&op_id=${encodeURIComponent(enLista(opIds))}&select=*&order=id.asc`, { ...opts, silent: true, fallback: [] })) || [];
}

/** El número de operación de cada renglón de una tanda: "<op_id>-1", "<op_id>-2"… */
const opIdsTanda = (opId, n) => (opId ? Array.from({ length: n }, (_, i) => `${opId}-${i + 1}`) : []);

/**
 * Guarda los movimientos. Si falta la columna proveedor_id (192) o fecha
 * (197), los guarda sin ella, como antes.
 */
async function insertarMovimientos(filas, opts) {
  let lista = Array.isArray(filas) ? filas : [filas];
  for (let intento = 0; ; intento++) {
    try {
      return await sbPost("movimientos_stock", Array.isArray(filas) ? lista : lista[0], opts);
    } catch (err) {
      if (intento >= 3) throw err;
      const campo = faltaColumna192(err) && lista.some((f) => "proveedor_id" in f) ? "proveedor_id"
        : faltaColumnaOpId(err) && lista.some((f) => "op_id" in f) ? "op_id"
        : faltaColumnaFecha(err) && lista.some((f) => "fecha" in f) ? "fecha"
          : falta199(err) && lista.some((f) => "historial" in f) ? "historial" : null;
      if (!campo) throw err;
      lista = lista.map(({ [campo]: _sin, ...f }) => f);
    }
  }
}

async function registrar(sesion, datos) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  if (!puedeCargar(datos.tipo, sesion.rol)) {
    return NextResponse.json({ error: "Los ingresos y ajustes los carga la oficina" }, { status: 403 });
  }
  const [articulo] = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=eq.${encodeURIComponent(datos.sku)}&select=sku,nombre,unidad,division,activo&limit=1`, opts)) || [];
  if (!articulo) return NextResponse.json({ error: "Ese artículo no está en el stock. Puede que falte sincronizar la planilla." }, { status: 404 });
  if (articulo.activo === false) return NextResponse.json({ error: "Ese artículo ya no está en la planilla MRP" }, { status: 409 });

  let ot = null;
  if (datos.ot) {
    const [proyecto] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(datos.ot)}&select=ot&limit=1`, opts)) || [];
    if (!proyecto) return NextResponse.json({ error: `No encontré la OT ${datos.ot}` }, { status: 404 });
    ot = proyecto.ot;
  }

  // 30/11 (A2): el retiro va con su OT, o con el motivo de por qué no
  if (faltaOtRetiro(datos.tipo, ot, datos.motivo_sin_ot)) {
    return NextResponse.json({ error: AVISO_FALTA_OT, falta_ot: true }, { status: 400 });
  }

  const dia = fechaDelMovimiento(datos.fecha);
  if (dia.error) return NextResponse.json({ error: dia.error }, { status: 400 });

  // B3: el mismo pedido que llega otra vez (reintento, doble toque) no se graba dos veces
  if (datos.op_id) {
    const [ya] = await yaGrabados(e, [datos.op_id], opts);
    if (ya) return NextResponse.json({ ok: true, ya: true, movimiento: ya });
  }

  const esIngreso = datos.tipo === "ingreso";
  // Etapa 2 (14/11, migración 192): el proveedor del ingreso es uno de la lista
  let prov = null;
  if (esIngreso && (datos.proveedor || datos.proveedor_id)) {
    const proveedores = (await sbGet(`proveedores?empresa_id=eq.${e}&select=id,nombre,activo,unido_a`, { ...opts, silent: true, fallback: [] })) || [];
    prov = proveedorDeLista({ id: datos.proveedor_id, nombre: datos.proveedor }, proveedores);
    if (!prov) return NextResponse.json({ error: avisoFaltaProveedor(datos.proveedor || ""), falta_proveedor: true }, { status: 400 });
    datos = { ...datos, proveedor: String(prov.nombre).slice(0, 120) };
  }
  if (esIngreso && !datos.forzar) {
    const repetido = await buscarIngresoRepetido(sbGet, e, { proveedor: datos.proveedor, comprobante: datos.comprobante }, opts);
    if (repetido) return NextResponse.json({ error: avisoIngresoRepetido(repetido), repetido: true }, { status: 409 });
  }
  const [empleado] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { ...opts, silent: true, fallback: [] })) || []
    : [];
  const fila = {
    empresa_id: e,
    tipo: datos.tipo,
    sku: articulo.sku,
    nombre: articulo.nombre ?? null,
    unidad: articulo.unidad ?? null,
    division: articulo.division ?? null,
    cantidad: datos.cantidad,
    ot,
    proveedor: esIngreso ? datos.proveedor : null,
    comprobante: esIngreso ? datos.comprobante : null,
    precio_unitario: esIngreso ? datos.precio_unitario : null,
    notas: datos.tipo === "consumo" && !ot ? notasSinOt(datos.notas, datos.motivo_sin_ot) : datos.notas,
    empleado_id: sesion.empleado_id || null,
    legajo: Number.isInteger(sesion.legajo) ? sesion.legajo : null,
    empleado_nombre: empleado?.nombre ? String(empleado.nombre).slice(0, 120) : null,
    fecha: dia.fecha,
  };
  if (prov) fila.proveedor_id = Number(prov.id);
  if (datos.op_id) fila.op_id = datos.op_id;
  let creado;
  try {
    [creado] = (await insertarMovimientos(fila, opts)) || [];
  } catch (err) {
    if (!datos.op_id || !esOpRepetida(err)) throw err;
    const [ya] = await yaGrabados(e, [datos.op_id], opts);
    return NextResponse.json({ ok: true, ya: true, movimiento: ya || fila });
  }
  broadcastRefresh(e, "movimientos_stock");
  return NextResponse.json({ ok: true, movimiento: creado || fila });
}


async function registrarVarios(sesion, datos) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  if (!puedeCargar(datos.tipo, sesion.rol)) return NextResponse.json({ error: "Ese movimiento lo carga la oficina" }, { status: 403 });
  const dia = fechaDelMovimiento(datos.fecha);
  if (dia.error) return NextResponse.json({ error: dia.error }, { status: 400 });
  // B3: la misma tanda que llega otra vez no se graba dos veces
  const opIds = opIdsTanda(datos.op_id, datos.renglones.length);
  if (opIds.length && (await yaGrabados(e, opIds, opts)).length) {
    return NextResponse.json({ ok: true, ya: true, cargados: datos.renglones.length });
  }
  const skus = datos.renglones.map((r) => r.sku);
  // El ingreso no lleva OT (22/11: los ingresos también van por tanda)
  const ots = datos.tipo === "ingreso" ? [] : datos.renglones.map((r) => r.ot).filter(Boolean);
  const [articulos, proyectos, empleados] = await Promise.all([
    sbGet(`articulos_stock?empresa_id=eq.${e}&sku=${encodeURIComponent(enLista(skus))}&select=sku,nombre,unidad,division,activo`, opts),
    ots.length ? sbGet(`proyectos?empresa_id=eq.${e}&ot=${encodeURIComponent(enLista(ots))}&select=ot`, opts) : Promise.resolve([]),
    sesion.empleado_id ? sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { ...opts, silent: true, fallback: [] }) : Promise.resolve([]),
  ]);
  const porSku = new Map((articulos || []).map((a) => [a.sku, a]));
  const otsOk = new Set((proyectos || []).map((p) => String(p.ot)));
  const errores = [];
  datos.renglones.forEach((r, i) => {
    const a = porSku.get(r.sku);
    if (!a) errores.push(`Renglón ${i + 1}: el artículo ${r.sku} no está en el stock`);
    else if (a.activo === false) errores.push(`Renglón ${i + 1}: ${a.nombre || r.sku} ya no está en la planilla MRP`);
    if (r.ot && datos.tipo !== "ingreso" && !otsOk.has(String(r.ot))) errores.push(`Renglón ${i + 1}: no encontré la OT ${r.ot}`);
  });
  // 30/11 (A2): los retiros sin OT necesitan el motivo
  const sinOt = datos.renglones.map((r, i) => (faltaOtRetiro(datos.tipo, r.ot, datos.motivo_sin_ot) ? i + 1 : null)).filter(Boolean);
  if (sinOt.length) {
    errores.unshift(`${sinOt.length === 1 ? `El renglón ${sinOt[0]} no tiene` : `Los renglones ${sinOt.slice(0, 8).join(", ")}${sinOt.length > 8 ? "…" : ""} no tienen`} OT. ${AVISO_FALTA_OT}`);
  }
  // 22/11 (carga por tanda): el proveedor de cada ingreso es uno de la lista
  const esIngreso = datos.tipo === "ingreso";
  const provDe = new Map();
  if (esIngreso && datos.renglones.some((r) => r.proveedor)) {
    const proveedores = (await sbGet(`proveedores?empresa_id=eq.${e}&select=id,nombre,activo,unido_a`, { ...opts, silent: true, fallback: [] })) || [];
    datos.renglones.forEach((r, i) => {
      if (!r.proveedor || provDe.has(r.proveedor)) return;
      const p = proveedorDeLista({ nombre: r.proveedor }, proveedores);
      if (p) provDe.set(r.proveedor, p);
      else errores.push(`Renglón ${i + 1}: ${avisoFaltaProveedor(r.proveedor)}`);
    });
  }
  if (errores.length) return NextResponse.json({ error: errores[0], errores, ...(sinOt.length ? { falta_ot: true } : {}) }, { status: 400 });
  // El comprobante que ya entró (una recepción de OC, una factura u otro ingreso) se confirma antes
  if (esIngreso && !datos.forzar) {
    const pares = new Map();
    for (const r of datos.renglones) {
      const p = provDe.get(r.proveedor);
      if (p && r.comprobante) pares.set(`${p.id}|${r.comprobante.toUpperCase()}`, { proveedor: p.nombre, comprobante: r.comprobante });
    }
    const repetidos = (await Promise.all([...pares.values()].map((x) => buscarIngresoRepetido(sbGet, e, x, opts)))).filter(Boolean);
    if (repetidos.length) {
      return NextResponse.json({ error: repetidos.map(avisoIngresoRepetido).join(" "), repetido: true, repetidos: repetidos.length }, { status: 409 });
    }
  }
  const quien = {
    empleado_id: sesion.empleado_id || null,
    legajo: Number.isInteger(sesion.legajo) ? sesion.legajo : null,
    empleado_nombre: empleados?.[0]?.nombre ? String(empleados[0].nombre).slice(0, 120) : null,
  };
  const filas = datos.renglones.map((r, i) => {
    const a = porSku.get(r.sku);
    const p = esIngreso ? provDe.get(r.proveedor) : null;
    const fila = {
      empresa_id: e, tipo: datos.tipo, sku: a.sku, nombre: a.nombre ?? null, unidad: a.unidad ?? null, division: a.division ?? null,
      cantidad: r.cantidad, ot: r.ot && !esIngreso ? String(r.ot) : null,
      proveedor: p ? String(p.nombre).slice(0, 120) : null,
      comprobante: esIngreso ? r.comprobante || null : null,
      precio_unitario: esIngreso ? r.precio_unitario ?? null : null,
      notas: datos.tipo === "consumo" && !r.ot ? notasSinOt(datos.notas, datos.motivo_sin_ot) : datos.notas, ...quien,
      fecha: dia.fecha,
    };
    // Todas las filas con las mismas columnas (la base las guarda juntas)
    if (esIngreso) fila.proveedor_id = p ? Number(p.id) : null;
    if (opIds.length) fila.op_id = opIds[i];
    return fila;
  });
  try {
    await insertarMovimientos(filas, opts);
  } catch (err) {
    // Otro pedido con la misma tanda llegó primero: la base guardó todo o nada
    if (!opIds.length || !esOpRepetida(err)) throw err;
    return NextResponse.json({ ok: true, ya: true, cargados: filas.length });
  }
  broadcastRefresh(e, "movimientos_stock");
  return NextResponse.json({ ok: true, cargados: filas.length });
}

/** Sin la migración 213 no está la tabla de cambios de necesidad. */
const falta213 = (err) => String(err?.message).includes("necesidades_cambios");

/**
 * 27/11 (213): consumir en tanda los herrajes y accesorios de una OT. Primero
 * se revisa todo; después se guardan los cambios de necesidad (con quién y
 * cuándo) y al final los consumos, todos con la OT y la misma fecha.
 */
async function consumirOt(sesion, datos) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  if (!puedeCargar("consumo", sesion.rol)) return NextResponse.json({ error: "Ese movimiento lo carga la oficina" }, { status: 403 });
  const dia = fechaDelMovimiento(datos.fecha);
  if (dia.error) return NextResponse.json({ error: dia.error }, { status: 400 });
  const [proyecto] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(datos.ot)}&select=ot&limit=1`, opts)) || [];
  if (!proyecto) return NextResponse.json({ error: `No encontré la OT ${datos.ot}` }, { status: 404 });
  const ot = String(proyecto.ot);
  const skus = [...datos.renglones, ...datos.necesidades].map((r) => r.sku);
  const articulos = (await sbGet(`articulos_stock?empresa_id=eq.${e}&sku=${encodeURIComponent(enLista(skus))}&select=sku,nombre,activo`, opts)) || [];
  const porSku = new Map(articulos.map((a) => [a.sku, a]));
  const errores = [];
  for (const r of [...datos.renglones, ...datos.necesidades]) {
    const a = porSku.get(r.sku);
    if (!a) errores.push(`El artículo ${r.sku} no está en el stock`);
    else if (a.activo === false && datos.renglones.includes(r)) errores.push(`${a.nombre || r.sku} ya no está en la planilla MRP`);
  }
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });

  let cambiadas = 0;
  if (datos.necesidades.length) {
    const lista = encodeURIComponent(enLista(datos.necesidades.map((n) => n.sku)));
    const o = encodeURIComponent(ot);
    let previos;
    try {
      previos = await Promise.all([
        sbGet(`necesidades_stock?empresa_id=eq.${e}&ot=eq.${o}&sku=${lista}&select=sku,cantidad`, opts),
        sbGet(`necesidades_cambios?empresa_id=eq.${e}&ot=eq.${o}&sku=${lista}&select=id,sku,cantidad,created_at&order=created_at.asc,id.asc`, opts),
      ]);
    } catch (err) {
      if (falta213(err)) return NextResponse.json({ error: "Para cambiar la necesidad falta correr la migración 213 en Supabase. Podés consumir sin cambiarla.", falta_migracion: 213 }, { status: 409 });
      throw err;
    }
    const antes = new Map();
    for (const n of previos[0] || []) antes.set(n.sku, (antes.get(n.sku) || 0) + (Number(n.cantidad) || 0));
    for (const c of previos[1] || []) antes.set(c.sku, Number(c.cantidad));
    const [empleado] = sesion.empleado_id
      ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { ...opts, silent: true, fallback: [] })) || []
      : [];
    const filas = datos.necesidades
      .filter((n) => (antes.has(n.sku) ? Math.round(antes.get(n.sku) * 1000) / 1000 : null) !== n.cantidad)
      .map((n) => ({
        empresa_id: e, ot, sku: n.sku, nombre: porSku.get(n.sku)?.nombre ?? null,
        cantidad_antes: antes.has(n.sku) ? Math.round(antes.get(n.sku) * 1000) / 1000 : null,
        cantidad: n.cantidad,
        motivo: datos.motivo,
        empleado_id: sesion.empleado_id || null,
        empleado_nombre: empleado?.nombre ? String(empleado.nombre).slice(0, 120) : null,
      }));
    if (filas.length) {
      try {
        await sbPost("necesidades_cambios", filas, opts);
      } catch (err) {
        if (falta213(err)) return NextResponse.json({ error: "Para cambiar la necesidad falta correr la migración 213 en Supabase. Podés consumir sin cambiarla.", falta_migracion: 213 }, { status: 409 });
        throw err;
      }
      cambiadas = filas.length;
      broadcastRefresh(e, "necesidades_cambios");
    }
  }

  if (!datos.renglones.length) return NextResponse.json({ ok: true, cargados: 0, necesidades: cambiadas });
  const res = await registrarVarios(sesion, {
    tipo: "consumo", fecha: dia.fecha, notas: datos.notas,
    renglones: datos.renglones.map((r) => ({ sku: r.sku, cantidad: r.cantidad, ot })),
  });
  if (!res.ok) return res;
  const data = await res.json();
  return NextResponse.json({ ...data, necesidades: cambiadas });
}

async function anular(sesion, id) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const filtro = `movimientos_stock?id=eq.${id}&empresa_id=eq.${e}`;
  const [mov] = (await sbGet(`${filtro}&select=id,empleado_id,created_at,anulado&limit=1`, opts)) || [];
  if (!mov) return NextResponse.json({ error: "No encontré ese movimiento" }, { status: 404 });
  if (mov.anulado) return NextResponse.json({ ok: true, movimiento: mov });
  if (!puedeAnular(mov, { rol: sesion.rol, empleadoId: sesion.empleado_id })) {
    return NextResponse.json({ error: "Solo podés anular lo que cargaste vos hoy. Pedíselo a la oficina." }, { status: 403 });
  }
  const [fila] = (await sbPatch(filtro, { anulado: true, anulado_por: sesion.empleado_id || null, anulado_at: new Date().toISOString() }, opts)) || [];
  broadcastRefresh(e, "movimientos_stock");
  return NextResponse.json({ ok: true, movimiento: fila || null });
}

/** Columnas que pasan del movimiento viejo al corregido. */
const COPIA = ["tipo", "sku", "nombre", "unidad", "division", "cantidad", "ot", "proveedor", "proveedor_id", "comprobante", "precio_unitario", "notas", "empleado_id", "legajo", "empleado_nombre", "fecha", "created_at", "canto"];

async function corregir(sesion, id, cambios) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const filtro = `movimientos_stock?id=eq.${id}&empresa_id=eq.${e}`;
  const [mov] = (await sbGet(`${filtro}&select=*&limit=1`, opts)) || [];
  if (!mov) return NextResponse.json({ error: "No encontré ese movimiento" }, { status: 404 });
  if (mov.anulado) return NextResponse.json({ error: "Ese movimiento ya está anulado" }, { status: 409 });
  if (!puedeAnular(mov, { rol: sesion.rol, empleadoId: sesion.empleado_id })) {
    return NextResponse.json({ error: "Solo podés corregir lo que cargaste vos hoy. Pedíselo a la oficina." }, { status: 403 });
  }
  const { campos, detalle, errores } = movimientoCorregido(mov, cambios);
  if (errores.length) return NextResponse.json({ error: errores[0], errores }, { status: 400 });
  if (campos.ot) {
    const [proyecto] = (await sbGet(`proyectos?empresa_id=eq.${e}&ot=eq.${encodeURIComponent(campos.ot)}&select=ot&limit=1`, opts)) || [];
    if (!proyecto) return NextResponse.json({ error: `No encontré la OT ${campos.ot}` }, { status: 404 });
    campos.ot = proyecto.ot;
  }
  const [empleado] = sesion.empleado_id
    ? (await sbGet(`empleados?id=eq.${sesion.empleado_id}&empresa_id=eq.${e}&select=nombre&limit=1`, { ...opts, silent: true, fallback: [] })) || []
    : [];
  const quien = empleado?.nombre ? String(empleado.nombre).slice(0, 120) : "Oficina";
  const ahora = new Date().toISOString();
  const con199 = "historial" in mov;

  // Primero se anula el viejo (si otro lo anuló recién, no se carga el nuevo)
  const marca = { anulado: true, anulado_por: sesion.empleado_id || null, anulado_at: ahora };
  const [viejo] = (await sbPatch(`${filtro}&anulado=eq.false`, marca, opts)) || [];
  if (!viejo) return NextResponse.json({ error: "Ese movimiento ya está anulado" }, { status: 409 });
  const fila = { empresa_id: e };
  for (const c of COPIA) if (c in mov) fila[c] = mov[c];
  Object.assign(fila, campos);
  if (con199) fila.historial = conEntrada(mov.historial, entradaCorreccion({ por: quien, at: ahora, cambios: detalle, nota: `Corrige el movimiento GY-${mov.id}` }));
  let nuevo;
  try {
    [nuevo] = (await insertarMovimientos(fila, opts)) || [];
  } catch (err) {
    // Si el nuevo no se pudo guardar, el viejo vuelve a estar vivo
    await sbPatch(filtro, { anulado: false, anulado_por: null, anulado_at: null }, { ...opts, silent: true }).catch(() => null);
    throw err;
  }
  if (con199 && nuevo?.id) {
    await sbPatch(filtro, {
      historial: conEntrada(mov.historial, entradaCorreccion({ por: quien, at: ahora, cambios: detalle, nota: `Corregido: lo reemplaza el movimiento GY-${nuevo.id}` })),
    }, { ...opts, silent: true }).catch(() => null);
  }
  broadcastRefresh(e, "movimientos_stock");
  return NextResponse.json({ ok: true, movimiento: nuevo || fila, anulado: id, ...(con199 ? {} : { aviso: "Quedó corregido, pero sin historial: falta correr la migración 199 en Supabase." }) });
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(movimientoStockBody, raw);
    if (parsed.response) return parsed.response;
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    // Stock es un módulo propio (viene con las OT y se puede apagar aparte, 131)
    const sinModulo = await requireModuloSesion(sesion, "stock");
    if (sinModulo) return sinModulo;
    try {
      if (parsed.data.accion === "anular") return await anular(sesion, parsed.data.id);
      if (parsed.data.accion === "corregir") return await corregir(sesion, parsed.data.id, parsed.data.cambios);
      if (parsed.data.accion === "registrar_varios") return await registrarVarios(sesion, parsed.data);
      if (parsed.data.accion === "consumir_ot") return await consumirOt(sesion, parsed.data);
      return await registrar(sesion, parsed.data);
    } catch (err) {
      if (faltaMigracion(err)) {
        return NextResponse.json({ error: "Para cargar movimientos falta correr la migración 107 en Supabase." }, { status: 409 });
      }
      throw err;
    }
  } catch (err) {
    logger.error("[stock/movimientos] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

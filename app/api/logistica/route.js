// /api/logistica — Módulo de Logística (pedido de Tadeo, 23/11).
//
// Parte 1 (203). POST { accion, ... } (Dueño, supervisores y Administración):
//   lugar_guardar  → alta o edición de un lugar (planta, depósito, proveedor,
//                    cliente u otro) con su dirección y su pin
//   lugar_baja     → dar de baja o reactivar (no se borra: los viajes lo nombran)
//   obra_direccion → dirección y pin de la obra en las OT elegidas (una sola o
//                    todas las de la misma obra)
// Parte 2 (204):
//   viaje_guardar  → alta o edición de un viaje con sus paradas en orden. El
//                    número es correlativo por empresa. Cada parada es un lugar
//                    o las OT de una obra: se copian nombre, dirección y pin
//                    (si después cambian, el viaje armado no se mueve). Solo
//                    se edita mientras está planificado.
//   viaje_cancelar → con el motivo (no se borra)
// Parte 3 (205). Lo usa el chofer del viaje (o quien gestiona Logística):
//   viaje_salir    → el viaje pasa a "en camino" con la hora de salida
//   parada_cumplir → cómo terminó la parada (entregado, parcial, rechazado o
//                    no visitado), lo que se entregó, fotos, firma y motivo.
//                    Se puede corregir mientras el viaje no terminó. Si el
//                    viaje no había salido, sale en ese momento.
//   viaje_terminar → con todas las paradas cumplidas
// Parte 4 (206). También el chofer del viaje (o quien gestiona Logística):
//   remito_preparar → número correlativo y link del remito de una parada
//                     cumplida (si ya los tenía, los mismos)
//   remito_datos    → número del remito oficial (ARCA) y COT
// Parte 5 (207). Abastecimiento con Compras:
//   viaje_guardar  → una parada de retiro en un lugar puede llevar la orden
//                    de compra (OC) que se retira
//   parada_oc      → (chofer) lo que falta llegar de la OC de la parada; el
//                    chofer no lee Compras por /api/data
//   parada_cumplir → con OC, lo retirado y el N° de remito del proveedor: la
//                    OC queda recibida (o recibida en parte) en Compras, con
//                    su ingreso de stock, una sola vez por parada
// Parte 6 (208). El chofer del viaje (o quien gestiona Logística):
//   viaje_salir / viaje_terminar → también guardan dónde estaba el celular
//   viaje_ubicacion → la última ubicación del viaje en camino (la manda el
//                     celular del chofer cada 2 minutos con Gypi abierto)
// Viajes del chofer (03/12, pedido de Tadeo). Lo usan los que manejan: quien
// tiene un vehículo a su cargo en Flota o ya tuvo algún viaje:
//   viaje_propio         → el chofer carga su viaje de hoy (tipo, vehículo,
//                          paradas sin OC) y, si quiere, sale en ese momento.
//                          Queda con él de chofer y creado_por = él.
//   viaje_parada_agregar → suma una parada al final de un viaje suyo que no
//                          terminó (planificado o en camino)
// La lectura va por /api/data (logistica_lugares, logistica_viajes y
// logistica_paradas, solo lectura; proyectos).
// Con RLS_RUTAS=on todo va con el pase del usuario ({ sesion }).
import { NextResponse } from "next/server";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { validateBody, safeErrorMessage } from "../../lib/validate";
import { logisticaBody } from "../../lib/schemas";
import { sbGet, sbPost, sbPatch, sbDelete } from "../../lib/sbHelpers";
import { broadcastRefresh } from "../../lib/broadcast";
import { rechazarSiSinPlan } from "../../lib/planEnforcement";
import { requireModuloSesion } from "../../lib/accesosServidor";
import {
  puedeGestionarLogistica, puedeHacerViaje, puedeCargarViajes, ordenSiguiente, horaArg, MAX_PARADAS, viajeEnCurso, faltaParaCumplir, avanceViaje, viajeEditable, obrasDeOts,
  AVISO_MIGRACION_LOGISTICA, AVISO_MIGRACION_VIAJES, AVISO_MIGRACION_MIS_VIAJES, AVISO_MIGRACION_REMITO, tieneRemito,
  AVISO_MIGRACION_COMPRAS, ESTADOS_OC_RETIRABLE, itemsRecibidos, AVISO_MIGRACION_UBICACION,
} from "../../lib/logistica";
import { recibirOrdenCompra } from "../../lib/comprasRecepcion";
import { tokenRemito } from "../../lib/logisticaRemitoServidor";
import { logger } from "../../lib/logger";
import { cambiosPorParada } from "../../lib/lustradoOt";
import { hoyArg } from "../../lib/dates";
import { grabarUnaVez, yaGrabadas } from "../../lib/comprasSinRepetidos";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ACCIONES_CHOFER = new Set(["viaje_propio", "viaje_parada_agregar", "viaje_salir", "parada_cumplir", "viaje_terminar", "remito_preparar", "remito_datos", "parada_oc", "viaje_ubicacion"]);

function faltaMigracionUbicacion(err) {
  const m = String(err?.message);
  return /salida_l(at|ng)|llegada_l(at|ng)|ubic_(lat|lng|at)/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

/** Dónde estaba el celular, solo si lo dio. */
const conUbicacion = (prefijo, { lat, lng } = {}) => (lat != null && lng != null ? { [`${prefijo}_lat`]: lat, [`${prefijo}_lng`]: lng } : {});

/** Cambia el viaje con la ubicación; sin la 208, igual sale o termina (sin ubicación). */
async function patchConUbicacion(ruta, fila, ubicacion, opts) {
  if (!Object.keys(ubicacion).length) return sbPatch(ruta, fila, opts);
  try {
    return await sbPatch(ruta, { ...fila, ...ubicacion }, opts);
  } catch (err) {
    if (!faltaMigracionUbicacion(err)) throw err;
    return sbPatch(ruta, fila, opts);
  }
}

function faltaMigracionCompras(err) {
  const m = String(err?.message);
  return /orden_compra_id|recepcion_id|remito_proveedor/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

function faltaMigracionRemito(err) {
  const m = String(err?.message);
  return /remito_numero|remito_oficial|\bcot\b|\btoken\b|firmada_link_at/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

function faltaMigracionMisViajes(err) {
  const m = String(err?.message);
  return /salida_at|llegada_at|renglones|fotos|firma_url|firma_nombre|firma_dni|sin_firma|motivo|hecha_(por|at|lat|lng)/.test(m) && /does not exist|42703|PGRST204|schema cache/.test(m);
}

function faltaMigracionViajes(err) {
  const m = String(err?.message);
  return /logistica_viajes|logistica_paradas/.test(m) && /does not exist|42P01|42703|PGRST20[045]|schema cache/.test(m);
}

function faltaMigracion(err) {
  const m = String(err?.message);
  return /logistica_lugares|direccion|\blat\b|\blng\b/.test(m) && /does not exist|42P01|42703|PGRST20[045]|schema cache/.test(m);
}

async function guardarLugar(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const fila = {
    nombre: d.nombre, tipo: d.tipo, direccion: d.direccion, lat: d.lat, lng: d.lng,
    proveedor_id: d.tipo === "proveedor" ? d.proveedor_id : null,
    contacto: d.contacto, telefono: d.telefono, horario: d.horario, notas: d.notas,
    updated_at: new Date().toISOString(),
  };
  if (fila.proveedor_id) {
    const [prov] = (await sbGet(`proveedores?id=eq.${fila.proveedor_id}&empresa_id=eq.${e}&select=id`, opts)) || [];
    if (!prov) return NextResponse.json({ error: "No encontré ese proveedor" }, { status: 404 });
  }
  if (d.id) {
    const [l] = (await sbPatch(`logistica_lugares?id=eq.${d.id}&empresa_id=eq.${e}`, fila, opts)) || [];
    if (!l) return NextResponse.json({ error: "No encontré ese lugar" }, { status: 404 });
    broadcastRefresh(e, "logistica_lugares");
    return NextResponse.json({ ok: true, lugar: l });
  }
  const [l] = (await sbPost("logistica_lugares", { ...fila, empresa_id: e }, opts)) || [];
  broadcastRefresh(e, "logistica_lugares");
  return NextResponse.json({ ok: true, lugar: l || fila });
}

async function bajaLugar(sesion, { id, activo }) {
  const e = sesion.empresa_id;
  const [l] = (await sbPatch(`logistica_lugares?id=eq.${id}&empresa_id=eq.${e}`, { activo, updated_at: new Date().toISOString() }, { sesion })) || [];
  if (!l) return NextResponse.json({ error: "No encontré ese lugar" }, { status: 404 });
  broadcastRefresh(e, "logistica_lugares");
  return NextResponse.json({ ok: true, lugar: l });
}

async function direccionObra(sesion, d) {
  const e = sesion.empresa_id;
  const ids = [...new Set(d.ot_ids)];
  const filas = (await sbPatch(`proyectos?id=in.(${ids.join(",")})&empresa_id=eq.${e}`, { direccion: d.direccion, lat: d.lat, lng: d.lng }, { sesion })) || [];
  if (!filas.length) return NextResponse.json({ error: "No encontré esas OT" }, { status: 404 });
  broadcastRefresh(e, "proyectos");
  return NextResponse.json({ ok: true, ots: filas.length });
}

const noEncontrado = (que) => NextResponse.json({ error: `No encontré ${que}` }, { status: 404 });
const lista = (ids) => [...new Set(ids)].join(",");

/** Las paradas como van a la base: con nombre, dirección y pin copiados. */
async function armarParadas(sesion, paradas) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const idsLugar = paradas.map((p) => p.lugar_id).filter(Boolean);
  const idsOt = paradas.flatMap((p) => p.ot_ids);
  const lugares = idsLugar.length ? (await sbGet(`logistica_lugares?id=in.(${lista(idsLugar)})&empresa_id=eq.${e}&select=id,nombre,tipo,direccion,lat,lng,contacto`, opts)) || [] : [];
  // Las OC que se retiran (207): de la empresa y todavía por recibir
  const idsOc = paradas.map((p) => p.orden_compra_id).filter(Boolean);
  const ocs = idsOc.length ? (await sbGet(`ordenes_compra?id=in.(${lista(idsOc)})&empresa_id=eq.${e}&select=id,numero,estado`, opts)) || [] : [];
  const ots = idsOt.length ? (await sbGet(`proyectos?id=in.(${lista(idsOt)})&empresa_id=eq.${e}&select=id,ot,obra,cliente,estado,direccion,lat,lng`, opts)) || [] : [];
  const filas = [];
  for (const [i, p] of paradas.entries()) {
    const base = { empresa_id: e, orden: i + 1, accion: p.accion, notas: p.notas, estado: "pendiente" };
    if (p.lugar_id) {
      const l = lugares.find((x) => x.id === p.lugar_id);
      if (!l) return { error: noEncontrado(`el lugar de la parada ${i + 1}`) };
      // Lustrador (222): la parada lleva las OT que se llevan o se traen
      let otsLugar = [];
      if (p.ot_ids.length) {
        if (l.tipo !== "lustrador") return { error: NextResponse.json({ error: `La parada ${i + 1} es un lugar: las OT van en la parada de su obra (solo el lustrador lleva OT)` }, { status: 400 }) };
        const delaParada = ots.filter((x) => p.ot_ids.includes(x.id));
        if (delaParada.length !== new Set(p.ot_ids).size) return { error: noEncontrado(`las OT de la parada ${i + 1}`) };
        otsLugar = delaParada.map((x) => String(x.ot));
      }
      const fila = { ...base, lugar_id: l.id, ots: otsLugar, nombre: l.nombre, cliente: null, direccion: l.direccion ?? null, lat: l.lat ?? null, lng: l.lng ?? null };
      if (p.orden_compra_id) {
        const oc = ocs.find((x) => x.id === p.orden_compra_id);
        if (!oc) return { error: noEncontrado(`la orden de compra de la parada ${i + 1}`) };
        if (!ESTADOS_OC_RETIRABLE.includes(oc.estado)) return { error: NextResponse.json({ error: `La OC N° ${oc.numero} de la parada ${i + 1} ya se recibió completa o está anulada` }, { status: 409 }) };
        // Solo si hay OC: sin la 207, los viajes sin OC se siguen guardando
        fila.orden_compra_id = oc.id;
      }
      filas.push(fila);
      continue;
    }
    const delaParada = ots.filter((x) => p.ot_ids.includes(x.id));
    if (delaParada.length !== new Set(p.ot_ids).size) return { error: noEncontrado(`las OT de la parada ${i + 1}`) };
    // Las OT juntas como una obra (aunque estén cerradas: puede ser una devolución)
    const [obra] = obrasDeOts(delaParada.map((x) => ({ ...x, estado: "activo" })));
    filas.push({
      ...base, lugar_id: null, ots: obra.ots, nombre: obra.nombre.slice(0, 200), cliente: obra.cliente || delaParada[0].cliente || null,
      direccion: obra.direccion, lat: obra.lat, lng: obra.lng,
    });
  }
  return { filas };
}

/** Que el viaje, el vehículo, el chofer y la salida sean de la empresa (y el viaje se pueda cambiar). */
async function chequearViaje(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  if (d.id) {
    const [antes] = (await sbGet(`logistica_viajes?id=eq.${d.id}&empresa_id=eq.${e}&select=id,estado`, opts)) || [];
    if (!antes) return noEncontrado("ese viaje");
    if (!viajeEditable(antes)) return NextResponse.json({ error: "El viaje ya salió o está cancelado: no se puede cambiar" }, { status: 409 });
  }
  if (d.vehiculo_id) {
    const [v] = (await sbGet(`vehiculos?id=eq.${d.vehiculo_id}&empresa_id=eq.${e}&select=id`, opts)) || [];
    if (!v) return noEncontrado("ese vehículo");
  }
  if (d.chofer_id) {
    const [c] = (await sbGet(`empleados?id=eq.${d.chofer_id}&empresa_id=eq.${e}&select=id`, opts)) || [];
    if (!c) return noEncontrado("esa persona");
  }
  if (d.origen_id) {
    const [o] = (await sbGet(`logistica_lugares?id=eq.${d.origen_id}&empresa_id=eq.${e}&select=id`, opts)) || [];
    if (!o) return noEncontrado("el lugar de salida");
  }
  return null;
}

/** Las paradas del viaje, en orden. */
const paradasDe = async (sesion, viajeId) => (await sbGet(`logistica_paradas?viaje_id=eq.${viajeId}&empresa_id=eq.${sesion.empresa_id}&select=*&order=orden.asc`, { sesion })) || [];

/**
 * Alta de un viaje con el número correlativo por empresa y sus paradas.
 * D4 (auditoría 12/12, migración 239): con opId, el mismo viaje que llega dos
 * veces no se crea de nuevo; devuelve el que estaba (ya: true) con sus paradas.
 */
async function crearViaje(sesion, fila, filasParadas, opId = null) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const opIds = opId ? [opId] : [];
  const yaEstaba = async () => {
    const [previo] = await yaGrabadas(sesion, "logistica_viajes", opIds);
    if (!previo) return null;
    // Si se cortó entre el viaje y sus paradas, se terminan de cargar ahora
    let paradas = await paradasDe(sesion, previo.id);
    if (!paradas.length && filasParadas.length) paradas = (await sbPost("logistica_paradas", filasParadas.map((p) => ({ ...p, viaje_id: previo.id })), opts)) || [];
    return { viaje: previo, paradas, ya: true };
  };
  const previo = await yaEstaba();
  if (previo) return previo;
  let viaje;
  // Si dos se guardan a la vez, el segundo toma el siguiente número
  for (let intento = 0; intento < 3 && !viaje; intento++) {
    const [ultimo] = (await sbGet(`logistica_viajes?empresa_id=eq.${e}&select=numero&order=numero.desc&limit=1`, opts)) || [];
    try {
      const r = await grabarUnaVez(sesion, "logistica_viajes", { ...fila, empresa_id: e, numero: (ultimo?.numero || 0) + 1, estado: "planificado", creado_por: sesion.empleado_id || null }, opIds);
      if (r.ya) return (await yaEstaba()) || { viaje: r.filas[0], paradas: [], ya: true };
      [viaje] = r.filas;
    } catch (err) {
      if (!String(err?.message).includes("23505") || intento === 2) throw err;
    }
  }
  const paradas = (await sbPost("logistica_paradas", filasParadas.map((p) => ({ ...p, viaje_id: viaje.id })), opts)) || [];
  return { viaje, paradas, ya: false };
}

async function guardarViaje(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const mal = await chequearViaje(sesion, d);
  if (mal) return mal;
  const armado = await armarParadas(sesion, d.paradas);
  if (armado.error) return armado.error;

  const fila = {
    tipo: d.tipo, fecha: d.fecha, hora: d.hora, vehiculo_id: d.vehiculo_id, chofer_id: d.chofer_id,
    origen_id: d.origen_id, vuelve: d.vuelve, notas: d.notas, updated_at: new Date().toISOString(),
  };
  if (!d.id) {
    const { viaje, paradas, ya } = await crearViaje(sesion, fila, armado.filas, d.op_id);
    if (ya) return NextResponse.json({ ok: true, ya: true, viaje, paradas });
    broadcastRefresh(e, "logistica_viajes");
    return NextResponse.json({ ok: true, viaje, paradas });
  }
  const [viaje] = (await sbPatch(`logistica_viajes?id=eq.${d.id}&empresa_id=eq.${e}&estado=eq.planificado`, fila, opts)) || [];
  if (!viaje) return NextResponse.json({ error: "El viaje ya salió o está cancelado: no se puede cambiar" }, { status: 409 });
  await sbDelete(`logistica_paradas?viaje_id=eq.${viaje.id}&empresa_id=eq.${e}`, opts);
  const paradas = (await sbPost("logistica_paradas", armado.filas.map((p) => ({ ...p, viaje_id: viaje.id })), opts)) || [];
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, viaje, paradas });
}

async function cancelarViaje(sesion, { id, motivo }) {
  const e = sesion.empresa_id;
  const [v] = (await sbPatch(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&estado=in.(planificado,en_camino)`, { estado: "cancelado", motivo_cancelado: motivo, updated_at: new Date().toISOString() }, { sesion })) || [];
  if (!v) return NextResponse.json({ error: "No encontré ese viaje, o ya estaba terminado o cancelado" }, { status: 404 });
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, viaje: v });
}

/** El viaje, si existe y esta persona lo puede cumplir. */
async function viajeDelChofer(sesion, id) {
  const [v] = (await sbGet(`logistica_viajes?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=id,numero,estado,chofer_id`, { sesion })) || [];
  if (!v) return { error: noEncontrado("ese viaje") };
  if (!puedeHacerViaje(sesion.rol, v, sesion.empleado_id)) return { error: NextResponse.json({ error: "Este viaje lo hace otra persona" }, { status: 403 }) };
  return { viaje: v };
}

/** ¿Esta persona maneja? Tiene un vehículo a su cargo o ya tuvo un viaje. */
async function manejaEsta(sesion) {
  const e = sesion.empresa_id;
  const yo = sesion.empleado_id;
  if (!yo) return false;
  if (puedeGestionarLogistica(sesion.rol)) return true;
  const opts = { sesion };
  const [vehiculos, viajes] = await Promise.all([
    sbGet(`vehiculos?empresa_id=eq.${e}&responsable_id=eq.${yo}&activo=eq.true&select=id&limit=1`, opts).catch(() => []),
    sbGet(`logistica_viajes?empresa_id=eq.${e}&chofer_id=eq.${yo}&select=id&limit=1`, opts),
  ]);
  return puedeCargarViajes({ rol: sesion.rol, empleadoId: yo, tieneVehiculo: (vehiculos || []).length > 0, tuvoViajes: (viajes || []).length > 0 });
}

const NO_MANEJA = "Cargan sus viajes los que manejan: pedí que te asignen un vehículo en Flota";

async function viajePropio(sesion, d) {
  const e = sesion.empresa_id;
  if (!(await manejaEsta(sesion))) return NextResponse.json({ error: NO_MANEJA }, { status: 403 });
  const mal = await chequearViaje(sesion, { vehiculo_id: d.vehiculo_id });
  if (mal) return mal;
  const armado = await armarParadas(sesion, d.paradas);
  if (armado.error) return armado.error;
  // De hoy, a esta hora, con él de chofer; sale y vuelve a la planta
  const fila = {
    tipo: d.tipo, fecha: hoyArg(), hora: horaArg(), vehiculo_id: d.vehiculo_id, chofer_id: sesion.empleado_id,
    origen_id: null, vuelve: true, notas: d.notas, updated_at: new Date().toISOString(),
  };
  const { viaje, paradas, ya } = await crearViaje(sesion, fila, armado.filas, d.op_id);
  if (!ya) broadcastRefresh(e, "logistica_viajes");
  // Ya estaba (llegó dos veces): sale solo si todavía no salió
  if (!d.salir || (ya && viaje.estado !== "planificado")) return NextResponse.json({ ok: true, ...(ya ? { ya: true } : {}), viaje, paradas });
  const salida = await salirViaje(sesion, { id: viaje.id, lat: d.lat, lng: d.lng });
  if (salida.status !== 200) return NextResponse.json({ ok: true, viaje, paradas });
  const { viaje: enCamino } = await salida.json();
  return NextResponse.json({ ok: true, viaje: enCamino || viaje, paradas });
}

async function agregarParada(sesion, { id, parada, op_id: opId }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const [v] = (await sbGet(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&select=id,numero,estado,chofer_id`, opts)) || [];
  if (!v) return noEncontrado("ese viaje");
  if (!puedeHacerViaje(sesion.rol, v, sesion.empleado_id)) return NextResponse.json({ error: "Este viaje lo hace otra persona" }, { status: 403 });
  if (!viajeEnCurso(v)) return NextResponse.json({ error: "El viaje ya terminó o está cancelado" }, { status: 409 });
  // D4 (auditoría 12/12, 239): la misma parada que llega dos veces no se suma de nuevo
  const opIds = opId ? [opId] : [];
  const [previa] = await yaGrabadas(sesion, "logistica_paradas", opIds);
  if (previa) return NextResponse.json({ ok: true, ya: true, parada: previa });
  const actuales = (await sbGet(`logistica_paradas?viaje_id=eq.${v.id}&empresa_id=eq.${e}&select=id,orden`, opts)) || [];
  if (actuales.length >= MAX_PARADAS) return NextResponse.json({ error: `Hasta ${MAX_PARADAS} paradas por viaje` }, { status: 400 });
  const armado = await armarParadas(sesion, [parada]);
  if (armado.error) return armado.error;
  const fila = { ...armado.filas[0], orden: ordenSiguiente(actuales), viaje_id: v.id };
  const r = await grabarUnaVez(sesion, "logistica_paradas", fila, opIds);
  const [nueva] = r.filas;
  if (r.ya) return NextResponse.json({ ok: true, ya: true, parada: nueva || fila });
  await sbPatch(`logistica_viajes?id=eq.${v.id}&empresa_id=eq.${e}`, { updated_at: new Date().toISOString() }, opts);
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, parada: nueva || fila });
}

async function salirViaje(sesion, { id, lat, lng }) {
  const e = sesion.empresa_id;
  const { viaje, error } = await viajeDelChofer(sesion, id);
  if (error) return error;
  if (viaje.estado === "en_camino") return NextResponse.json({ ok: true, viaje });
  if (viaje.estado !== "planificado") return NextResponse.json({ error: "El viaje ya terminó o está cancelado" }, { status: 409 });
  const [v] = (await patchConUbicacion(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&estado=eq.planificado`, { estado: "en_camino", salida_at: new Date().toISOString(), updated_at: new Date().toISOString() }, conUbicacion("salida", { lat, lng }), { sesion })) || [];
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, viaje: v || viaje });
}

async function cumplirParada(sesion, d) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  // select=* para que sin la 207 siga andando (sin OC)
  const [p] = (await sbGet(`logistica_paradas?id=eq.${d.id}&empresa_id=eq.${e}&select=*`, opts)) || [];
  if (!p) return noEncontrado("esa parada");
  const { viaje, error } = await viajeDelChofer(sesion, p.viaje_id);
  if (error) return error;
  if (viaje.estado !== "planificado" && viaje.estado !== "en_camino") return NextResponse.json({ error: "El viaje ya terminó o está cancelado: no se puede cambiar" }, { status: 409 });
  // Fotos y firma: solo imágenes subidas por /api/upload para esta empresa
  const deLaApp = (url) => !url || url.startsWith(`${SB_URL}/storage/v1/object/public/reportes-obra/${e}/`);
  if (!d.fotos.every(deLaApp) || !deLaApp(d.firma_url)) return NextResponse.json({ error: "Las fotos y la firma tienen que hacerse desde la app" }, { status: 400 });
  // Con OC ya recibida, no se vuelve a recibir (lo que se cambie queda solo en el viaje)
  const conOc = !!p.orden_compra_id;
  const recibir = conOc && !p.recepcion_id && (d.estado === "entregado" || d.estado === "parcial");
  const falta = faltaParaCumplir({ ...d, accion: p.accion, conOc: recibir });
  if (falta) return NextResponse.json({ error: falta }, { status: 400 });

  // Primero Compras: si la OC no se puede recibir, la parada no se guarda
  let recepcionId = p.recepcion_id ?? null;
  if (recibir) {
    const res = await recibirOrdenCompra(sesion, {
      orden_id: p.orden_compra_id,
      remito: d.remito_proveedor,
      foto_url: d.fotos[0] || null,
      notas: `Retirada en el viaje N° ${viaje.numero} (Logística)`,
      items: itemsRecibidos(d.renglones),
      forzar: false,
    });
    const r = await res.json().catch(() => ({}));
    if (!res.ok) return NextResponse.json({ error: `Compras: ${r.error || "no se pudo recibir la orden de compra"}` }, { status: res.status });
    recepcionId = r.recepcion?.id ?? null;
  }

  const ahora = new Date().toISOString();
  if (viaje.estado === "planificado") {
    await patchConUbicacion(`logistica_viajes?id=eq.${viaje.id}&empresa_id=eq.${e}&estado=eq.planificado`, { estado: "en_camino", salida_at: ahora, updated_at: ahora }, conUbicacion("salida", d), opts);
  }
  const noFue = d.estado === "no_visitado";
  const fila = {
    estado: d.estado,
    renglones: noFue ? [] : d.renglones,
    fotos: noFue ? [] : d.fotos,
    firma_url: noFue || d.sin_firma ? null : d.firma_url,
    firma_nombre: noFue || d.sin_firma ? null : d.firma_nombre,
    firma_dni: noFue || d.sin_firma ? null : d.firma_dni,
    sin_firma: !noFue && d.sin_firma,
    motivo: d.estado === "entregado" ? null : d.motivo,
    hecha_por: sesion.empleado_id || null,
    hecha_at: ahora,
    hecha_lat: d.lat,
    hecha_lng: d.lng,
  };
  if (conOc) {
    fila.recepcion_id = recepcionId;
    // El remito del proveedor queda el de la recepción, aunque después se corrija la parada
    fila.remito_proveedor = p.recepcion_id ? p.remito_proveedor : recibir ? d.remito_proveedor : null;
  }
  const [parada] = (await sbPatch(`logistica_paradas?id=eq.${p.id}&empresa_id=eq.${e}`, fila, opts)) || [];
  const lustrado = await marcarLustrado(sesion, p, d.estado, viaje, ahora);
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, parada: parada || { ...p, ...fila }, lustrado });
}

/**
 * Lustrado tercerizado (221/222): una parada cumplida en el lustrador deja
 * las OT llevadas como "Salió al lustrador" y las traídas como "Volvió".
 * Si algo falla, la parada igual queda guardada.
 */
async function marcarLustrado(sesion, p, estado, viaje, ahora) {
  if (!p.lugar_id || !p.ots?.length || (estado !== "entregado" && estado !== "parcial")) return [];
  const e = sesion.empresa_id;
  const opts = { sesion };
  try {
    const [l] = (await sbGet(`logistica_lugares?id=eq.${p.lugar_id}&empresa_id=eq.${e}&select=tipo`, opts)) || [];
    if (l?.tipo !== "lustrador") return [];
    const lista = p.ots.map((ot) => `"${String(ot).replace(/"/g, "")}"`).join(",");
    const abiertas = (await sbGet(`lustrados_ot?empresa_id=eq.${e}&ot=in.(${encodeURIComponent(lista)})&vuelto_at=is.null&anulado_at=is.null&select=id,ot,enviado_at,vuelto_at,anulado_at`, opts)) || [];
    const cambios = cambiosPorParada(p.accion, abiertas, p.ots, `Viaje N° ${viaje.numero} (Logística)`, ahora);
    for (const c of cambios) await sbPatch(`lustrados_ot?id=eq.${c.id}&empresa_id=eq.${e}&vuelto_at=is.null`, c.cambio, opts);
    if (cambios.length) broadcastRefresh(e, "lustrados_ot");
    return cambios.map((c) => ({ ot: c.ot, ...(c.cambio.vuelto_at ? { volvio: true } : { salio: true }) }));
  } catch (err) {
    logger.warn("logistica: no se pudo marcar el lustrado", { error: String(err?.message || err) });
    return [];
  }
}

async function terminarViaje(sesion, { id, lat, lng }) {
  const e = sesion.empresa_id;
  const { viaje, error } = await viajeDelChofer(sesion, id);
  if (error) return error;
  if (viaje.estado !== "en_camino") return NextResponse.json({ error: viaje.estado === "planificado" ? "El viaje todavía no salió" : "El viaje ya terminó o está cancelado" }, { status: 409 });
  const paradas = (await sbGet(`logistica_paradas?viaje_id=eq.${id}&empresa_id=eq.${e}&select=id,estado`, { sesion })) || [];
  const { faltan } = avanceViaje(paradas);
  if (faltan) return NextResponse.json({ error: `${faltan === 1 ? "Falta 1 parada" : `Faltan ${faltan} paradas`}: marcá cómo terminó cada una (si no se fue, "No se fue")` }, { status: 409 });
  const ahora = new Date().toISOString();
  const [v] = (await patchConUbicacion(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&estado=eq.en_camino`, { estado: "terminado", llegada_at: ahora, updated_at: ahora }, conUbicacion("llegada", { lat, lng }), { sesion })) || [];
  if (!v) return NextResponse.json({ error: "El viaje ya terminó o está cancelado" }, { status: 409 });
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, viaje: v });
}

/** La parada con su viaje, si esta persona la puede ver y tiene remito. */
async function paradaConRemito(sesion, id) {
  const [p] = (await sbGet(`logistica_paradas?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}&select=id,viaje_id,estado,remito_numero,token,remito_oficial,cot`, { sesion })) || [];
  if (!p) return { error: noEncontrado("esa parada") };
  const { error } = await viajeDelChofer(sesion, p.viaje_id);
  if (error) return { error };
  if (!tieneRemito(p)) return { error: NextResponse.json({ error: "El remito sale cuando la parada se entregó, se entregó una parte o se rechazó" }, { status: 409 }) };
  return { parada: p };
}

async function prepararRemito(sesion, { id }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const { parada, error } = await paradaConRemito(sesion, id);
  if (error) return error;
  if (parada.remito_numero && parada.token) return NextResponse.json({ ok: true, parada });
  // Número correlativo por empresa; si dos se piden a la vez, el segundo toma el siguiente
  for (let intento = 0; intento < 3; intento++) {
    const [ultimo] = parada.remito_numero ? [] : (await sbGet(`logistica_paradas?empresa_id=eq.${e}&remito_numero=not.is.null&select=remito_numero&order=remito_numero.desc&limit=1`, opts)) || [];
    const fila = { remito_numero: parada.remito_numero || (ultimo?.remito_numero || 0) + 1, token: parada.token || tokenRemito() };
    try {
      const [p] = (await sbPatch(`logistica_paradas?id=eq.${parada.id}&empresa_id=eq.${e}`, fila, opts)) || [];
      broadcastRefresh(e, "logistica_viajes");
      return NextResponse.json({ ok: true, parada: p || { ...parada, ...fila } });
    } catch (err) {
      if (!String(err?.message).includes("23505") || intento === 2) throw err;
    }
  }
  return NextResponse.json({ error: "No se pudo numerar el remito. Probá de nuevo." }, { status: 409 });
}

async function datosRemitoOficial(sesion, d) {
  const e = sesion.empresa_id;
  const { parada, error } = await paradaConRemito(sesion, d.id);
  if (error) return error;
  const [p] = (await sbPatch(`logistica_paradas?id=eq.${parada.id}&empresa_id=eq.${e}`, { remito_oficial: d.remito_oficial, cot: d.cot }, { sesion })) || [];
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, parada: p || { ...parada, remito_oficial: d.remito_oficial, cot: d.cot } });
}

/** La última ubicación del viaje en camino (el celular del chofer con Gypi abierto). */
async function ubicacionViaje(sesion, { id, lat, lng }) {
  const e = sesion.empresa_id;
  const { viaje, error } = await viajeDelChofer(sesion, id);
  if (error) return error;
  // Solo el celular del chofer (si el Dueño lo carga por él, su ubicación no es la del viaje)
  if (viaje.chofer_id !== sesion.empleado_id) return NextResponse.json({ ok: true, guardada: false });
  if (viaje.estado !== "en_camino") return NextResponse.json({ ok: true, guardada: false });
  await sbPatch(`logistica_viajes?id=eq.${id}&empresa_id=eq.${e}&estado=eq.en_camino`, { ubic_lat: lat, ubic_lng: lng, ubic_at: new Date().toISOString() }, { sesion });
  broadcastRefresh(e, "logistica_viajes");
  return NextResponse.json({ ok: true, guardada: true });
}

/** Lo que falta llegar de la OC de la parada (el chofer no lee Compras por /api/data). */
async function ocDeParada(sesion, { id }) {
  const e = sesion.empresa_id;
  const opts = { sesion };
  const [p] = (await sbGet(`logistica_paradas?id=eq.${id}&empresa_id=eq.${e}&select=id,viaje_id,orden_compra_id,recepcion_id`, opts)) || [];
  if (!p) return noEncontrado("esa parada");
  const { error } = await viajeDelChofer(sesion, p.viaje_id);
  if (error) return error;
  if (!p.orden_compra_id) return NextResponse.json({ ok: true, oc: null, items: [] });
  const [oc] = (await sbGet(`ordenes_compra?id=eq.${p.orden_compra_id}&empresa_id=eq.${e}&select=id,numero,proveedor_nombre,estado&limit=1`, opts)) || [];
  if (!oc) return NextResponse.json({ ok: true, oc: null, items: [] });
  const items = (await sbGet(`ordenes_compra_items?orden_id=eq.${oc.id}&empresa_id=eq.${e}&select=id,sku,descripcion,unidad,cantidad,cantidad_recibida&order=id.asc`, opts)) || [];
  return NextResponse.json({ ok: true, oc, items, recibida: !!p.recepcion_id });
}

export async function POST(request) {
  try {
    const sesion = await validarToken(request);
    if (!sesion?.empresa_id) return respuestaNoAutorizado();
    const raw = await request.json().catch(() => null);
    const parsed = validateBody(logisticaBody, raw);
    if (parsed.response) return parsed.response;
    // El chofer cumple su viaje; lo demás es de quien gestiona Logística
    const deChofer = ACCIONES_CHOFER.has(parsed.data.accion);
    if (!deChofer && !puedeGestionarLogistica(sesion.rol)) {
      return NextResponse.json({ error: "Los lugares y las direcciones los cargan el Dueño, los supervisores y Administración" }, { status: 403 });
    }
    const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
    if (sinPlan) return sinPlan;
    // Logística es un módulo propio (viene con las OT y se puede apagar aparte, 203)
    const sinModulo = await requireModuloSesion(sesion, "logistica");
    if (sinModulo) return sinModulo;
    const d = parsed.data;
    try {
      if (d.accion === "lugar_guardar") return await guardarLugar(sesion, d);
      if (d.accion === "lugar_baja") return await bajaLugar(sesion, d);
      if (d.accion === "viaje_guardar") return await guardarViaje(sesion, d);
      if (d.accion === "viaje_cancelar") return await cancelarViaje(sesion, d);
      if (d.accion === "viaje_propio") return await viajePropio(sesion, d);
      if (d.accion === "viaje_parada_agregar") return await agregarParada(sesion, d);
      if (d.accion === "viaje_salir") return await salirViaje(sesion, d);
      if (d.accion === "parada_cumplir") return await cumplirParada(sesion, d);
      if (d.accion === "viaje_terminar") return await terminarViaje(sesion, d);
      if (d.accion === "remito_preparar") return await prepararRemito(sesion, d);
      if (d.accion === "remito_datos") return await datosRemitoOficial(sesion, d);
      if (d.accion === "parada_oc") return await ocDeParada(sesion, d);
      if (d.accion === "viaje_ubicacion") return await ubicacionViaje(sesion, d);
      return await direccionObra(sesion, d);
    } catch (err) {
      if (faltaMigracionUbicacion(err)) return NextResponse.json({ error: AVISO_MIGRACION_UBICACION }, { status: 409 });
      if (faltaMigracionCompras(err)) return NextResponse.json({ error: AVISO_MIGRACION_COMPRAS }, { status: 409 });
      if (faltaMigracionRemito(err)) return NextResponse.json({ error: AVISO_MIGRACION_REMITO }, { status: 409 });
      if (faltaMigracionMisViajes(err)) return NextResponse.json({ error: AVISO_MIGRACION_MIS_VIAJES }, { status: 409 });
      if (faltaMigracionViajes(err)) return NextResponse.json({ error: AVISO_MIGRACION_VIAJES }, { status: 409 });
      if (faltaMigracion(err)) return NextResponse.json({ error: AVISO_MIGRACION_LOGISTICA }, { status: 409 });
      throw err;
    }
  } catch (err) {
    logger.error("[logistica] error", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

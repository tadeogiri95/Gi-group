// app/lib/repartoDia.js — Reparto del día (pedido de Tadeo, 27/12; migración
// 263): en la reunión de Buenos Días se decide quién va a cada obra y en qué
// vehículo. Cada vehículo activo de la Flota es una cuadrilla del día; hay una
// más, "Sin vehículo", para los que van por su cuenta o ya están en la obra.
// A cada cuadrilla se le pasan personas y obras (las OT de la obra van
// juntas). Lo de acá no toca la base: arma, mueve y revisa el tablero.
import { claveObra, nombreInstalador } from "./planInstalacion";

export const AVISO_MIGRACION_REPARTO = "Para guardar el reparto del día falta correr la migración 263 en Supabase.";
export const SIN_VEHICULO = "sin";
export const MAX_PERSONAS = 30;
export const MAX_OTS = 50;

/** Clave de la tarjeta de un vehículo (o la de "Sin vehículo"). */
export const claveCuadrilla = (vehiculoId) => (vehiculoId == null ? SIN_VEHICULO : `v${vehiculoId}`);

/** "Kangoo · AB123CD" (o la patente sola). */
export function nombreVehiculo(v) {
  if (!v) return "Sin vehículo";
  const modelo = [v.marca, v.modelo].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
  const patente = String(v.patente || "").trim().toUpperCase();
  return modelo ? `${modelo} · ${patente}` : patente || "Vehículo";
}

const sinRepetir = (lista) => [...new Set(lista.filter((x) => x != null && x !== ""))];
const porNumeroOt = (a, b) => String(a).localeCompare(String(b), "es", { numeric: true });

/**
 * El tablero vacío o con lo guardado: una cuadrilla por vehículo activo
 * (también uno dado de baja si ya estaba guardado ese día) y "Sin vehículo".
 * @param {{ vehiculos?: object[], guardadas?: object[] }} a
 */
export function armarTablero({ vehiculos = [], guardadas = [] } = {}) {
  const porClave = new Map((guardadas || []).map((g) => [claveCuadrilla(g.vehiculo_id), g]));
  const activos = (vehiculos || []).filter((v) => v.activo !== false || porClave.has(claveCuadrilla(v.id)));
  const lista = activos
    .slice()
    .sort((a, b) => String(a.patente || "").localeCompare(String(b.patente || ""), "es"))
    .map((v) => ({ vehiculo_id: v.id }));
  lista.push({ vehiculo_id: null });
  return lista.map(({ vehiculo_id }) => {
    const g = porClave.get(claveCuadrilla(vehiculo_id));
    return {
      clave: claveCuadrilla(vehiculo_id),
      vehiculo_id,
      chofer_id: vehiculo_id == null ? null : g?.chofer_id || null,
      personas: sinRepetir(g?.personas || []),
      ots: sinRepetir((g?.ots || []).map(String)).sort(porNumeroOt),
      notas: g?.notas || "",
    };
  });
}

/** Saca a la persona (o las OT) de todas las cuadrillas. */
function sacar(cuadrillas, { persona = null, ots = null }) {
  const fuera = new Set((ots || []).map(String));
  return cuadrillas.map((c) => {
    const personas = persona ? c.personas.filter((p) => p !== persona) : c.personas;
    return {
      ...c,
      personas,
      chofer_id: c.chofer_id && personas.includes(c.chofer_id) ? c.chofer_id : null,
      ots: fuera.size ? c.ots.filter((o) => !fuera.has(String(o))) : c.ots,
    };
  });
}

/**
 * Pasa una persona a otra cuadrilla (a = null: queda sin asignar). Si
 * manejaba el vehículo de donde sale, ese vehículo queda sin chofer. Un
 * vehículo sin chofer toma de chofer a su responsable de Flota, si va.
 */
export function moverPersona(cuadrillas, persona, a, vehiculos = []) {
  if (!persona) return cuadrillas;
  const sin = sacar(cuadrillas, { persona });
  if (a == null) return sin;
  const responsable = new Map((vehiculos || []).map((v) => [claveCuadrilla(v.id), v.responsable_id || null]));
  return sin.map((c) => {
    if (c.clave !== a || c.personas.length >= MAX_PERSONAS) return c;
    const personas = [...c.personas, persona];
    const chofer = c.vehiculo_id == null ? null : c.chofer_id || (responsable.get(c.clave) === persona ? persona : null);
    return { ...c, personas, chofer_id: chofer };
  });
}

/** Pasa las OT de una obra a otra cuadrilla (a = null: quedan sin cuadrilla). */
export function moverOts(cuadrillas, ots, a) {
  const lista = sinRepetir((ots || []).map(String));
  if (!lista.length) return cuadrillas;
  const sin = sacar(cuadrillas, { ots: lista });
  if (a == null) return sin;
  return sin.map((c) => (c.clave === a ? { ...c, ots: sinRepetir([...c.ots, ...lista]).slice(0, MAX_OTS).sort(porNumeroOt) } : c));
}

/** Quién maneja (tiene que ir en la cuadrilla; null = nadie elegido). */
export function elegirChofer(cuadrillas, clave, persona) {
  return cuadrillas.map((c) => (c.clave === clave && c.vehiculo_id != null ? { ...c, chofer_id: persona && c.personas.includes(persona) ? persona : null } : c));
}

/**
 * Las OT agrupadas por obra (como el plan de instalación), con su nombre.
 * @param {string[]} ots
 * @param {Map<string, object>} proyectos proyecto por OT
 * @returns {{ clave, nombre, cliente, ots: string[] }[]}
 */
export function obrasDe(ots = [], proyectos = new Map()) {
  const grupos = new Map();
  for (const ot of ots) {
    const p = proyectos.get(String(ot)) || { ot };
    const k = claveObra(p);
    if (!grupos.has(k)) {
      const obra = String(p.obra || "").trim();
      grupos.set(k, { clave: k, nombre: obra || `OT ${ot}`, cliente: String(p.cliente || "").trim(), ots: [] });
    }
    grupos.get(k).ots.push(String(ot));
  }
  return [...grupos.values()].map((g) => ({ ...g, ots: g.ots.sort(porNumeroOt) }));
}

/**
 * El tablero desde el plan de instalación confirmado de ese día: cada obra
 * del plan con su gente. La obra va en el vehículo del que es responsable
 * alguien de su gente (en Flota); si no, en el primer vehículo libre; si no
 * queda ninguno, en "Sin vehículo".
 * @param {{ items: object[], fecha: string, vehiculos: object[] }} a
 */
export function desdePlan({ items = [], fecha, vehiculos = [] }) {
  let cuadrillas = armarTablero({ vehiculos });
  const obras = new Map();
  for (const it of items || []) {
    if (it.fecha !== fecha) continue;
    if (!obras.has(it.obra)) obras.set(it.obra, { ots: [], personas: [] });
    const o = obras.get(it.obra);
    o.ots.push(...(it.ots || []).map(String));
    if (it.empleado_id) o.personas.push(it.empleado_id);
  }
  const activos = cuadrillas.filter((c) => c.vehiculo_id != null).map((c) => c.clave);
  const responsable = new Map((vehiculos || []).map((v) => [claveCuadrilla(v.id), v.responsable_id || null]));
  const usados = new Set();
  const yaVan = new Set();
  for (const o of obras.values()) {
    const todos = sinRepetir(o.personas);
    const personas = todos.filter((p) => !yaVan.has(p));
    // La misma gente hace dos obras cortas el mismo día: van en el mismo vehículo
    const conLaMisma = !personas.length && todos.length ? cuadrillas.find((c) => c.personas.includes(todos[0]))?.clave : null;
    const propio = activos.find((k) => !usados.has(k) && personas.includes(responsable.get(k)));
    const destino = conLaMisma || propio || activos.find((k) => !usados.has(k)) || SIN_VEHICULO;
    if (destino !== SIN_VEHICULO) usados.add(destino);
    cuadrillas = moverOts(cuadrillas, o.ots, destino);
    for (const p of personas) {
      cuadrillas = moverPersona(cuadrillas, p, destino, vehiculos);
      yaVan.add(p);
    }
  }
  return cuadrillas;
}

/**
 * Lo de otro día (ayer) para hoy: sin las OT que ya no están abiertas, sin
 * la gente que ya no está activa y sin vehículos dados de baja.
 * @param {object[]} guardadas cuadrillas guardadas de ese día
 * @param {{ vehiculos: object[], abiertas: Set<string>, activos: Set<string> }} a
 */
export function copiarDia(guardadas = [], { vehiculos = [], abiertas = new Set(), activos = new Set() } = {}) {
  const vigentes = new Set((vehiculos || []).filter((v) => v.activo !== false).map((v) => v.id));
  const limpias = (guardadas || []).map((g) => {
    const vehiculo_id = g.vehiculo_id != null && vigentes.has(g.vehiculo_id) ? g.vehiculo_id : null;
    const personas = (g.personas || []).filter((p) => activos.has(p));
    return { ...g, vehiculo_id, personas, chofer_id: personas.includes(g.chofer_id) ? g.chofer_id : null, ots: (g.ots || []).map(String).filter((o) => abiertas.has(o)) };
  });
  // Dos cuadrillas que quedaron "sin vehículo" se juntan en una
  const juntas = new Map();
  for (const g of limpias) {
    const k = claveCuadrilla(g.vehiculo_id);
    const prev = juntas.get(k);
    juntas.set(k, prev ? { ...prev, personas: [...prev.personas, ...g.personas], ots: [...prev.ots, ...g.ots] } : g);
  }
  return armarTablero({ vehiculos: (vehiculos || []).filter((v) => v.activo !== false), guardadas: [...juntas.values()] });
}

/** Las cuadrillas que se guardan: las que llevan gente u obras, en orden. */
export function paraGuardar(cuadrillas = []) {
  return cuadrillas
    .filter((c) => c.personas.length || c.ots.length)
    .map((c, orden) => ({
      vehiculo_id: c.vehiculo_id,
      chofer_id: c.vehiculo_id != null && c.chofer_id && c.personas.includes(c.chofer_id) ? c.chofer_id : null,
      personas: c.personas,
      ots: c.ots,
      notas: String(c.notas || "").trim() || null,
      orden,
    }));
}

/** ¿Cambió algo contra lo guardado? */
export function mismoReparto(a = [], b = []) {
  const firma = (l) => JSON.stringify(paraGuardar(l).map(({ orden: _o, ...c }) => ({ ...c, personas: [...c.personas].sort(), ots: [...c.ots].sort() })).sort((x, y) => String(x.vehiculo_id).localeCompare(String(y.vehiculo_id))));
  return firma(a) === firma(b);
}

/**
 * Lo que se mira de un vistazo y lo que quedó suelto.
 * @param {object[]} cuadrillas
 * @param {{ instaladores?: object[], obrasDelDia?: {clave, ots: string[]}[] }} a
 */
export function resumenReparto(cuadrillas = [], { instaladores = [], obrasDelDia = [] } = {}) {
  const asignadas = new Set(cuadrillas.flatMap((c) => c.personas));
  const conOts = new Set(cuadrillas.flatMap((c) => c.ots.map(String)));
  const sinAsignar = (instaladores || []).filter((g) => !asignadas.has(g.id));
  const obrasSueltas = (obrasDelDia || []).filter((o) => o.ots.some((ot) => !conOts.has(String(ot))));
  const sinGente = cuadrillas.filter((c) => c.ots.length && !c.personas.length);
  const sinObra = cuadrillas.filter((c) => c.personas.length && !c.ots.length && c.vehiculo_id != null);
  const sinChofer = cuadrillas.filter((c) => c.vehiculo_id != null && c.personas.length && !c.chofer_id);
  return {
    personas: asignadas.size,
    vehiculos: cuadrillas.filter((c) => c.vehiculo_id != null && (c.personas.length || c.ots.length)).length,
    ots: conOts.size,
    sinAsignar,
    obrasSueltas,
    sinGente,
    sinObra,
    sinChofer,
  };
}

/** Texto del reparto para leer o mandar: "🚐 Kangoo · AB123CD (maneja Juan): Juan, Pedro → Obra Maipú (OT 7801)". */
export function textoReparto(cuadrillas = [], { vehiculos = [], gente = new Map(), proyectos = new Map() } = {}) {
  const porId = new Map((vehiculos || []).map((v) => [v.id, v]));
  const nombre = (id) => (gente.get(id) ? nombreInstalador(gente.get(id)) : "Persona");
  return paraGuardar(cuadrillas).map((c) => {
    const v = c.vehiculo_id != null ? porId.get(c.vehiculo_id) : null;
    const cab = c.vehiculo_id != null ? `🚐 ${nombreVehiculo(v)}${c.chofer_id ? ` (maneja ${nombre(c.chofer_id)})` : ""}` : "🚶 Sin vehículo";
    const quienes = c.personas.length ? c.personas.map(nombre).join(", ") : "sin gente";
    const obras = c.ots.length ? obrasDe(c.ots, proyectos).map((o) => `${o.nombre} (OT ${o.ots.join(", ")})`).join("; ") : "sin obra";
    return `${cab}: ${quienes} → ${obras}`;
  }).join("\n");
}

/** Qué está mal en el reparto (null si está bien). */
export function problemaReparto(cuadrillas = []) {
  const personas = new Set();
  const vehiculos = new Set();
  const ots = new Set();
  let sinVehiculo = 0;
  for (const c of cuadrillas) {
    if (c.vehiculo_id == null) sinVehiculo += 1;
    else if (vehiculos.has(c.vehiculo_id)) return "Un vehículo está dos veces en el reparto";
    else vehiculos.add(c.vehiculo_id);
    for (const p of c.personas) {
      if (personas.has(p)) return "Una persona está en dos cuadrillas";
      personas.add(p);
    }
    for (const o of c.ots) {
      if (ots.has(o)) return `La OT ${o} está en dos cuadrillas`;
      ots.add(o);
    }
    if (c.chofer_id && (c.vehiculo_id == null || !c.personas.includes(c.chofer_id))) return "El que maneja tiene que ir en ese vehículo";
  }
  if (sinVehiculo > 1) return "Hay más de una cuadrilla sin vehículo";
  return null;
}

/**
 * Por OT, quiénes van y en qué vehículo (para la Minuta: "En curso" llega
 * con los instaladores del reparto del día).
 * @param {object[]} cuadrillas guardadas del día
 * @param {{ gente?: Map<string, object>, vehiculos?: object[] }} a
 * @returns {Map<string, { instaladores: string[], vehiculo: string|null }>}
 */
export function repartoPorOt(cuadrillas = [], { gente = new Map(), vehiculos = [] } = {}) {
  const porId = new Map((vehiculos || []).map((v) => [v.id, v]));
  const m = new Map();
  for (const c of cuadrillas || []) {
    const nombres = (c.personas || []).map((p) => gente.get(p)).filter(Boolean).map(nombreInstalador);
    const vehiculo = c.vehiculo_id != null && porId.get(c.vehiculo_id) ? nombreVehiculo(porId.get(c.vehiculo_id)) : null;
    for (const ot of c.ots || []) m.set(String(ot), { instaladores: nombres, vehiculo });
  }
  return m;
}

/**
 * Lo que le toca a una persona ese día: su cuadrilla, con quién va, quién
 * maneja y a qué obras (Inicio del instalador).
 * @returns {null | { vehiculo: string|null, maneja: string|null, yoManejo: boolean, con: string[], obras: object[], notas: string|null }}
 */
export function miReparto(cuadrillas = [], yo, { gente = new Map(), vehiculos = [], proyectos = new Map() } = {}) {
  const c = (cuadrillas || []).find((x) => (x.personas || []).includes(yo));
  if (!c) return null;
  const v = c.vehiculo_id != null ? (vehiculos || []).find((x) => x.id === c.vehiculo_id) : null;
  const nombre = (id) => (gente.get(id) ? nombreInstalador(gente.get(id)) : null);
  return {
    vehiculo: c.vehiculo_id != null ? nombreVehiculo(v) : null,
    maneja: c.chofer_id && c.chofer_id !== yo ? nombre(c.chofer_id) : null,
    yoManejo: c.chofer_id === yo,
    con: (c.personas || []).filter((p) => p !== yo).map(nombre).filter(Boolean),
    obras: obrasDe((c.ots || []).map(String), proyectos),
    notas: c.notas || null,
  };
}

/**
 * Quién usó el vehículo cada día (ficha del vehículo en Flota): para saber
 * quién manejaba ante una multa o un golpe.
 * @returns {{ fecha, maneja: string|null, personas: string[], obras: string[] }[]} el más nuevo primero
 */
export function usosDelVehiculo(cuadrillas = [], vehiculoId, { gente = new Map(), proyectos = new Map() } = {}) {
  const nombre = (id) => (gente.get(id) ? nombreInstalador(gente.get(id)) : "Persona");
  return (cuadrillas || [])
    .filter((c) => c.vehiculo_id === vehiculoId && ((c.personas || []).length || (c.ots || []).length))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
    .map((c) => ({
      fecha: c.fecha,
      maneja: c.chofer_id ? nombre(c.chofer_id) : null,
      personas: (c.personas || []).map(nombre),
      obras: obrasDe((c.ots || []).map(String), proyectos).map((o) => o.nombre),
    }));
}

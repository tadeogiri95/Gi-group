// app/api/puestos — 🪪 Puestos de trabajo por área y nivel (pedido de Tadeo,
// 21/12; migración 249; reglas en app/lib/puestosTrabajo.js).
//   GET  → { areas, niveles, puestos } de la empresa.
//   POST { accion: "plantilla" }            → carga la plantilla sugerida (solo con el catálogo vacío)
//        { accion: "desde_etapas" }         → crea un puesto por cada etapa de la planta que no tenga
//        { accion: "guardar", tipo, fila }  → crea (sin id) o cambia (con id) un área, nivel o puesto
//        { accion: "borrar", tipo, id }     → borra; un área o nivel con puestos no se borra (se desactiva)
//        { accion: "ordenar", ids }         → orden 10, 20… de unos puestos hermanos del organigrama
//        { accion: "completar_fichas", ids? } → completa con la ficha base del rubro solo lo vacío
//        { accion: "pasar_areas" }          → pasa el área vieja de cada persona (produccion, diseño…) a la nueva
//        { accion: "pasar_planta", aplicar } → puesto 1°/2°/3° de la planta ↔ puestos del catálogo (migración 252):
//            completa los puestos del catálogo con lo que ya tenía en la planta y recalcula la etapa de cada
//            uno desde sus puestos. Sin aplicar, solo muestra los cambios.
//        { accion: "perfil", id, perfil } → 28/12 (cambio 12, migración 265): el perfil del nivel
//            (qué puede hacer en Gypi: si / area / permiso / no por cosa; reglas en perfilNivel.js).
// Lo ve la oficina (Dueño y Administración); cambiarlo, quien puede configurar.
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { validarToken, respuestaNoAutorizado } from "../../lib/auth";
import { isUUID, safeErrorMessage } from "../../lib/validate";
import { sbGet, sbPost, sbPatch, sbDelete } from "../../lib/sbHelpers";
import { logger } from "../../lib/logger";
import { rechazarSiNoConfigura } from "../../lib/accesosServidor";
import { PUESTOS_PERSONA, armaCiclo, armarPlantilla, areaNuevaDe, destinoEtapas, limpiar, pasarPlantaACatalogo, puestosDesdeEtapas } from "../../lib/puestosTrabajo";
import { fichasParaCompletar } from "../../lib/fichasGenericas";
import { contextoPlanta, plantaPara } from "../../lib/plantaServidor";
import { limpiarPerfil } from "../../lib/perfilNivel";

const ROLES_OK = new Set(["gerencial", "administrativo"]);
const TABLA = { area: "areas_trabajo", nivel: "niveles_puesto", puesto: "puestos_trabajo" };
const FALTA_249 = "Para usar los puestos de trabajo falta correr la migración 249 en Supabase.";
const falta249 = (err) => /areas_trabajo|niveles_puesto|puestos_trabajo/.test(String(err?.message)) && /does not exist|42P01|PGRST20[05]|schema cache/.test(String(err?.message));
const faltaMigracion = () => NextResponse.json({ error: FALTA_249, falta_migracion: 249 }, { status: 409 });
const error = (msg, status = 400) => NextResponse.json({ error: msg }, { status });

async function sesionOficina(req) {
  const sesion = await validarToken(req);
  if (!sesion?.empresa_id) return { response: respuestaNoAutorizado() };
  if (!ROLES_OK.has(sesion.rol)) return { response: error("Los puestos los arma la oficina", 403) };
  return { sesion };
}

async function catalogo(sesion) {
  const e = sesion.empresa_id;
  const [areas, niveles, puestos] = await Promise.all([
    sbGet(`areas_trabajo?empresa_id=eq.${e}&select=*&order=orden.asc,nombre.asc`, { sesion }),
    sbGet(`niveles_puesto?empresa_id=eq.${e}&select=*&order=orden.asc`, { sesion }),
    sbGet(`puestos_trabajo?empresa_id=eq.${e}&select=*&order=orden.asc,nombre.asc`, { sesion }),
  ]);
  return { areas: areas || [], niveles: niveles || [], puestos: puestos || [] };
}

export async function GET(req) {
  try {
    const { sesion, response } = await sesionOficina(req);
    if (response) return response;
    try {
      return NextResponse.json({ ok: true, ...(await catalogo(sesion)) });
    } catch (err) {
      if (falta249(err)) return NextResponse.json({ ok: false, error: FALTA_249, falta_migracion: 249 });
      throw err;
    }
  } catch (err) {
    logger.error("[puestos] GET", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

// Con la columna plan (migración 231) la dotación sale de la etapa; sin ella, igual se leen
const etapasDe = async (sesion) => {
  const base = `etapas?empresa_id=eq.${sesion.empresa_id}&activa=eq.true&order=orden.asc&select=id,codigo,nombre,orden`;
  const conPlan = await sbGet(`${base},plan`, { sesion, silent: true });
  return conPlan || (await sbGet(base, { sesion })) || [];
};
const conEmpresa = (sesion, filas) => filas.map((f) => ({ ...f, empresa_id: sesion.empresa_id }));

async function cargarPlantilla(sesion, cat) {
  if (cat.areas.length || cat.niveles.length || cat.puestos.length) return error("Ya hay puestos cargados: la plantilla se usa solo para empezar", 409);
  const p = armarPlantilla(await etapasDe(sesion), randomUUID);
  await sbPost("areas_trabajo", conEmpresa(sesion, p.areas), { sesion });
  await sbPost("niveles_puesto", conEmpresa(sesion, p.niveles), { sesion });
  // Los jefes van primero: así cada "reporta a" ya existe cuando entra el suyo
  const porNivel = new Map(p.niveles.map((n) => [n.id, n.orden]));
  const puestos = [...p.puestos].sort((a, b) => (porNivel.get(b.nivel_id) ?? 0) - (porNivel.get(a.nivel_id) ?? 0));
  await sbPost("puestos_trabajo", conEmpresa(sesion, puestos), { sesion });
  const nuevo = await catalogo(sesion);
  const pasadas = await pasarAreasViejas(sesion, nuevo.areas);
  return NextResponse.json({ ok: true, pasadas, ...nuevo });
}

// Las 4 áreas fijas de antes (y como las escribe el alta de empresa)
const VIEJAS = ["produccion", "administracion", "administración", "logistica", "diseño", "diseno"];

/** Parte 2: el área vieja de cada persona pasa a la del catálogo ("diseño" → "Diseño y Técnica"). */
async function pasarAreasViejas(sesion, areas) {
  let pasadas = 0;
  for (const vieja of VIEJAS) {
    const nueva = areaNuevaDe(vieja, areas);
    if (!nueva || nueva.nombre === vieja) continue;
    const filas = await sbPatch(`empleados?empresa_id=eq.${sesion.empresa_id}&area=eq.${encodeURIComponent(vieja)}`, { area: nueva.nombre }, { sesion });
    pasadas += (filas || []).length;
  }
  return pasadas;
}

const FALTA_265 = "Para guardar el perfil de cada nivel falta correr la migración 265 en Supabase.";

/** Cambio 12: el perfil del nivel (solo permisos conocidos y valores válidos). */
async function guardarPerfil(sesion, cat, d) {
  if (!isUUID(d.id) || !cat.niveles.some((n) => n.id === d.id)) return error("No encontré ese nivel en la empresa", 404);
  const perfil = limpiarPerfil(d.perfil);
  try {
    await sbPatch(`niveles_puesto?id=eq.${d.id}&empresa_id=eq.${sesion.empresa_id}`, { perfil }, { sesion });
    return NextResponse.json({ ok: true, ...(await catalogo(sesion)) });
  } catch (err) {
    if (/perfil/.test(String(err?.message)) && /column|42703|PGRST204|schema cache/.test(String(err?.message))) {
      return NextResponse.json({ error: FALTA_265, falta_migracion: 265 }, { status: 409 });
    }
    throw err;
  }
}

async function traerDeEtapas(sesion, cat) {
  const nuevos = puestosDesdeEtapas(await etapasDe(sesion), cat.puestos, destinoEtapas(cat));
  if (nuevos.length) await sbPost("puestos_trabajo", conEmpresa(sesion, nuevos), { sesion });
  return NextResponse.json({ ok: true, creados: nuevos.length, ...(await catalogo(sesion)) });
}

async function guardar(sesion, cat, tipo, d) {
  const { fila, error: msg } = limpiar(tipo, d || {});
  if (msg) return error(msg);
  const id = d?.id ?? null;
  if (id !== null && !isUUID(id)) return error("id inválido");
  const lista = tipo === "area" ? cat.areas : tipo === "nivel" ? cat.niveles : cat.puestos;
  if (id && !lista.some((x) => x.id === id)) return error("No encontré eso en la empresa", 404);
  if (tipo === "area" && fila.responsable_id) {
    if (!isUUID(fila.responsable_id)) return error("Responsable inválido");
    const [emp] = (await sbGet(`empleados?id=eq.${fila.responsable_id}&empresa_id=eq.${sesion.empresa_id}&select=id&limit=1`, { sesion })) || [];
    if (!emp) return error("Ese responsable no es de la empresa");
  }
  if (tipo === "puesto") {
    if (fila.area_id && !cat.areas.some((a) => a.id === fila.area_id)) return error("Esa área no es de la empresa");
    if (fila.nivel_id && !cat.niveles.some((n) => n.id === fila.nivel_id)) return error("Ese nivel no es de la empresa");
    if (fila.reporta_a) {
      if (!cat.puestos.some((p) => p.id === fila.reporta_a)) return error("Ese jefe no es un puesto de la empresa");
      if (fila.reporta_a === id || armaCiclo(cat.puestos, id, fila.reporta_a)) return error("Así quedaría una vuelta: el jefe terminaría reportando a este puesto");
    }
    if (fila.maquina_id) {
      const [maq] = (await sbGet(`maquinas?id=eq.${fila.maquina_id}&empresa_id=eq.${sesion.empresa_id}&select=id&limit=1`, { sesion, silent: true })) || [];
      if (!maq) return error("Esa máquina no es de la empresa");
    }
    fila.updated_at = new Date().toISOString();
  }
  const tabla = TABLA[tipo];
  const antes = tipo === "puesto" && id ? cat.puestos.find((p) => p.id === id) : null;
  const [guardada] = id
    ? (await sbPatch(`${tabla}?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`, fila, { sesion })) || []
    : (await sbPost(tabla, { ...fila, empresa_id: sesion.empresa_id }, { sesion })) || [];
  // Cambió la etapa del puesto: la etapa de la planta de su gente se recalcula
  let recalculadas = 0;
  if (antes && guardada && String(antes.etapa_codigo ?? "") !== String(guardada.etapa_codigo ?? "")) {
    const puestos = cat.puestos.map((p) => (p.id === id ? guardada : p));
    recalculadas = (await revisarPlanta(sesion, puestos, { aplicar: true, soloPuesto: id })).cambios.length;
  }
  return NextResponse.json({ ok: true, fila: guardada || null, recalculadas });
}

/**
 * El orden de unos hermanos del organigrama (Tadeo, 21/12: reordenarlo para
 * que quede coherente): orden 10, 20, 30… en el orden recibido.
 */
async function ordenar(sesion, cat, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 200) return error("Faltan los puestos a ordenar");
  if (ids.some((id) => !isUUID(id) || !cat.puestos.some((p) => p.id === id))) return error("Hay un puesto que no es de la empresa");
  if (new Set(ids).size !== ids.length) return error("Hay un puesto repetido");
  const cambios = ids.map((id, i) => ({ id, orden: (i + 1) * 10 })).filter(({ id, orden }) => cat.puestos.find((p) => p.id === id)?.orden !== orden);
  for (const { id, orden } of cambios) {
    await sbPatch(`puestos_trabajo?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`, { orden, updated_at: new Date().toISOString() }, { sesion });
  }
  return NextResponse.json({ ok: true, ordenados: cambios.length, ...(await catalogo(sesion)) });
}

/**
 * Completa las fichas con la base del rubro (Tadeo, 21/12): SOLO los campos
 * vacíos de los puestos elegidos (o de todos los activos). Lo ya escrito no se toca.
 */
async function completarFichas(sesion, cat, ids) {
  if (ids != null && (!Array.isArray(ids) || ids.some((id) => !isUUID(id)))) return error("Puestos inválidos");
  const elegir = ids ? new Set(ids) : null;
  const lista = fichasParaCompletar(cat).filter((x) => !elegir || elegir.has(x.puesto.id));
  for (const { puesto, campos } of lista) {
    await sbPatch(`puestos_trabajo?id=eq.${puesto.id}&empresa_id=eq.${sesion.empresa_id}`, { ...campos, updated_at: new Date().toISOString() }, { sesion });
  }
  return NextResponse.json({ ok: true, completadas: lista.length, ...(await catalogo(sesion)) });
}

const nombreDe = (e) => String(e.nombre || e.apodo || "").trim() || `Legajo ${e.legajo ?? "?"}`;

/**
 * Puestos de la planta ↔ catálogo (migración 252). Para cada persona activa:
 * 1. con un puesto de la planta y sin el puesto del catálogo, se le pone el
 *    del catálogo de esa etapa (1°, 2° y 3°);
 * 2. con puesto 1° del catálogo, la etapa de la planta sale de sus puestos.
 * Devuelve los cambios ("antes → después") para que la gerencia los revise.
 */
async function revisarPlanta(sesion, puestos, { aplicar = false, soloPuesto = null } = {}) {
  const e = sesion.empresa_id;
  const campos = "id,nombre,apodo,legajo,rol,puesto_planta,puesto_planta_2,puesto_planta_3,puesto_id,puesto_2_id,puesto_3_id";
  const filtro = soloPuesto ? `&or=(puesto_id.eq.${soloPuesto},puesto_2_id.eq.${soloPuesto},puesto_3_id.eq.${soloPuesto})` : "";
  const empleados = await sbGet(`empleados?empresa_id=eq.${e}&activo=eq.true&select=${campos}${filtro}&order=nombre.asc&limit=1000`, { sesion, silent: true });
  if (!empleados) return { falta252: true, cambios: [] };
  const ctx = await contextoPlanta(sesion, puestos);
  const nombre = (id) => ctx.lista.find((p) => p.id === id)?.nombre || (id === "sin_etapa" ? "sin etapa" : id || "—");
  const nombrePuesto = (id) => puestos.find((p) => p.id === id)?.nombre || "—";
  const cambios = [];
  for (const emp of empleados) {
    const catalogo = soloPuesto ? {} : pasarPlantaACatalogo(emp, puestos, ctx.procesos, ctx.lista);
    const conPuestos = { ...emp, ...catalogo };
    // La etapa de la planta solo importa en los operarios (la oficina no se planifica)
    const planta = (emp.rol || "operativo") === "operativo" ? plantaPara(conPuestos, ctx) : null;
    const cambia = planta ? Object.fromEntries(Object.entries(planta).filter(([k, v]) => (emp[k] ?? null) !== (v ?? null))) : {};
    const fila = { ...catalogo, ...cambia };
    if (!Object.keys(fila).length) continue;
    const detalle = [
      ...PUESTOS_PERSONA.filter(({ campo }) => catalogo[campo]).map(({ campo, nombre: n }) => `${n}: ${nombrePuesto(catalogo[campo])}`),
      ...[["puesto_planta", "1°"], ["puesto_planta_2", "2°"], ["puesto_planta_3", "3°"]].filter(([k]) => k in cambia)
        .map(([k, n]) => `Planta ${n}: ${nombre(emp[k])} → ${nombre(cambia[k])}`),
    ];
    cambios.push({ id: emp.id, nombre: nombreDe(emp), detalle, fila });
    if (aplicar) await sbPatch(`empleados?id=eq.${emp.id}&empresa_id=eq.${e}`, fila, { sesion });
  }
  return { cambios: cambios.map(({ fila: _f, ...c }) => c) };
}

async function borrar(sesion, cat, tipo, id) {
  if (!isUUID(id)) return error("id inválido");
  const lista = tipo === "area" ? cat.areas : tipo === "nivel" ? cat.niveles : cat.puestos;
  if (!lista.some((x) => x.id === id)) return error("No encontré eso en la empresa", 404);
  const campo = tipo === "area" ? "area_id" : tipo === "nivel" ? "nivel_id" : null;
  const usados = campo ? cat.puestos.filter((p) => p[campo] === id).length : 0;
  if (usados) return error(`Tiene ${usados === 1 ? "1 puesto" : `${usados} puestos`}: ${tipo === "area" ? "pasalos a otra área o desactivala" : "pasalos a otro nivel o desactivalo"} en vez de borrar`, 409);
  await sbDelete(`${TABLA[tipo]}?id=eq.${id}&empresa_id=eq.${sesion.empresa_id}`, { sesion });
  return NextResponse.json({ ok: true });
}

export async function POST(req) {
  try {
    const { sesion, response } = await sesionOficina(req);
    if (response) return response;
    const sinConfigurar = await rechazarSiNoConfigura(sesion);
    if (sinConfigurar) return sinConfigurar;
    const d = await req.json().catch(() => null);
    if (!d?.accion) return error("Falta la acción");
    if ((d.accion === "guardar" || d.accion === "borrar") && !TABLA[d.tipo]) return error("Tipo desconocido");
    try {
      const cat = await catalogo(sesion);
      if (d.accion === "plantilla") return await cargarPlantilla(sesion, cat);
      if (d.accion === "desde_etapas") return await traerDeEtapas(sesion, cat);
      if (d.accion === "guardar") return await guardar(sesion, cat, d.tipo, d.fila);
      if (d.accion === "borrar") return await borrar(sesion, cat, d.tipo, d.id);
      if (d.accion === "ordenar") return await ordenar(sesion, cat, d.ids);
      if (d.accion === "completar_fichas") return await completarFichas(sesion, cat, d.ids);
      if (d.accion === "perfil") return await guardarPerfil(sesion, cat, d);
      if (d.accion === "pasar_areas") return NextResponse.json({ ok: true, pasadas: await pasarAreasViejas(sesion, cat.areas) });
      if (d.accion === "pasar_planta") {
        const r = await revisarPlanta(sesion, cat.puestos, { aplicar: d.aplicar === true });
        if (r.falta252) return NextResponse.json({ error: "Para elegir el puesto 2° y 3° del catálogo falta correr la migración 252 en Supabase.", falta_migracion: 252 }, { status: 409 });
        return NextResponse.json({ ok: true, aplicado: d.aplicar === true, cambios: r.cambios });
      }
      return error("Acción desconocida");
    } catch (err) {
      if (falta249(err)) return faltaMigracion();
      throw err;
    }
  } catch (err) {
    logger.error("[puestos] POST", err);
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}

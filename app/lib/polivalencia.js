// app/lib/polivalencia.js — 🧩 Matriz de polivalencia (sugerencia H4 del
// manual de gerencia, 20/12). Quién sabe hacer cada puesto de la planta con
// su puesto 1°, 2° y 3° (empleados.puesto_planta, _2 y _3; migraciones 140 y
// 236), cuántas personas cubren cada puesto y cuáles dependen de una sola
// persona (cuello de botella), y quiénes no tienen puesto cargado (la
// planificación no los cuenta en su máquina). Sin migración.

import { catalogoPorArea, puestoPlantaDeEtapa } from "./puestosTrabajo";
const CAMPOS = [["puesto_planta", 1], ["puesto_planta_2", 2], ["puesto_planta_3", 3]];

/** Operarios activos (los de la matriz). */
const operariosActivos = (empleados = []) => empleados.filter((e) => e?.rol === "operativo" && e?.activo !== false);

/**
 * @param {object[]} empleados
 * @param {{ id: string, nombre: string, fuera?: boolean }[]} puestos los de la ficha (puestosPlanta)
 * @returns {{
 *   columnas: { id: string, nombre: string, fuera: boolean, primarios: number, personas: number, riesgo: "nadie"|"una"|null }[],
 *   filas: { id: any, nombre: string, niveles: Record<string, number>, cuantos: number }[],
 *   sinPuesto: { id: any, nombre: string }[],
 *   otraLinea: number,
 * }}
 */
export function matrizPolivalencia(empleados = [], puestos = []) {
  const cols = puestos.filter((p) => p.id !== "otra_linea");
  const ids = new Set(cols.map((p) => p.id));
  const filas = [];
  const sinPuesto = [];
  let otraLinea = 0;
  for (const e of operariosActivos(empleados)) {
    if (e.puesto_planta === "otra_linea" || e.puesto_planta === "sin_etapa") { otraLinea += 1; continue; }
    const niveles = {};
    for (const [campo, nivel] of CAMPOS) {
      const id = e[campo];
      if (id && ids.has(id) && niveles[id] === undefined) niveles[id] = nivel;
    }
    const nombre = String(e.nombre || e.apodo || "").trim() || `Legajo ${e.legajo ?? "?"}`;
    if (!e.puesto_planta) sinPuesto.push({ id: e.id, nombre });
    filas.push({ id: e.id, nombre, niveles, cuantos: Object.keys(niveles).length });
  }
  filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  sinPuesto.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const columnas = cols.map((p) => {
    const personas = filas.filter((f) => f.niveles[p.id] !== undefined).length;
    const primarios = filas.filter((f) => f.niveles[p.id] === 1).length;
    return { id: p.id, nombre: p.nombre, fuera: !!p.fuera, primarios, personas, riesgo: personas === 0 ? "nadie" : personas === 1 ? "una" : null };
  });
  return { columnas, filas, sinPuesto, otraLinea };
}

/** Los puestos de la línea que dependen de una sola persona (o de nadie), para capacitar. */
export function puestosEnRiesgo(matriz) {
  return (matriz?.columnas || []).filter((c) => !c.fuera && c.riesgo);
}

// ─── Grados de 0 a 3 (parte 3 de puestos de trabajo, 21/12; migración 251) ──
// Con el catálogo de puestos (249) y la tabla polivalencia (251), la matriz
// dice qué tan bien sabe cada persona cada puesto, de cualquier área. Sin las
// migraciones sigue la matriz de arriba (1°, 2° y 3° de la planta).

/** La escala que aprobó Tadeo (21/12). */
export const GRADOS = [
  { grado: 0, nombre: "No lo hace", marca: "·" },
  { grado: 1, nombre: "En formación (lo hace con ayuda)", marca: "◔" },
  { grado: 2, nombre: "Lo hace solo, con buena calidad", marca: "◑" },
  { grado: 3, nombre: "Lo domina y puede enseñarlo", marca: "●" },
];
/** Personas con grado 2 o más que debería tener un puesto si no se cargó otra meta. */
export const META_POR_DEFECTO = 2;
/** Una evaluación de más de un año se avisa para repetirla. */
export const DIAS_VENCE = 365;

/** Al tocar la celda: 0 → 1 → 2 → 3 → 0. */
export const siguienteGrado = (g) => ((Number(g) || 0) + 1) % 4;

const activos = (empleados = []) => empleados.filter((e) => e && e.activo !== false);
const nombreDe = (e) => String(e.nombre || e.apodo || "").trim() || `Legajo ${e.legajo ?? "?"}`;
const vencida = (at, hoy) => !!at && (new Date(hoy) - new Date(at)) / 86400000 > DIAS_VENCE;

/**
 * La matriz de un área: columnas = sus puestos activos (del nivel más alto al
 * más bajo), filas = las personas de esa área (por su puesto principal) y las
 * que saben algún puesto de ella. Cada celda tiene el grado, si es su puesto
 * principal y si la evaluación tiene más de un año.
 */
export function matrizGrados({ empleados = [], catalogo = {}, filas = [], areaId = null, hoy = new Date() } = {}) {
  const grupos = catalogoPorArea(catalogo);
  const grupo = grupos.find((g) => (g.area?.id ?? null) === areaId) || { puestos: [] };
  const puestos = grupo.puestos.filter((p) => p.activo !== false);
  const ids = new Set(puestos.map((p) => p.id));
  const porPersona = new Map();
  for (const f of filas) {
    if (!ids.has(f.puesto_id)) continue;
    if (!porPersona.has(f.empleado_id)) porPersona.set(f.empleado_id, new Map());
    porPersona.get(f.empleado_id).set(f.puesto_id, f);
  }
  const personas = activos(empleados)
    .filter((e) => ids.has(e.puesto_id) || [...(porPersona.get(e.id)?.values() || [])].some((f) => f.grado > 0))
    .map((e) => {
      const suyas = porPersona.get(e.id) || new Map();
      const celdas = {};
      for (const p of puestos) {
        const f = suyas.get(p.id);
        celdas[p.id] = { grado: f?.grado ?? 0, evaluado_at: f?.evaluado_at || null, evaluado_por: f?.evaluado_por || null, principal: e.puesto_id === p.id, vencida: f?.grado > 0 && vencida(f.evaluado_at, hoy) };
      }
      return { id: e.id, nombre: nombreDe(e), celdas };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const columnas = puestos.map((p) => {
    const grados = personas.map((x) => x.celdas[p.id].grado);
    const aptos = grados.filter((g) => g >= 2).length;
    const meta = p.meta_polivalencia ?? META_POR_DEFECTO;
    return { id: p.id, nombre: p.nombre, etapa_codigo: p.etapa_codigo || null, aptos, enFormacion: grados.filter((g) => g === 1).length, meta, falta: Math.max(0, meta - aptos), meta_cargada: p.meta_polivalencia != null };
  });
  const vencidas = personas.reduce((n, x) => n + Object.values(x.celdas).filter((c) => c.vencida).length, 0);
  return { area: grupo.area || null, columnas, filas: personas, vencidas };
}

/** Las áreas que tienen puestos activos, para elegir cuál mirar. */
export const areasDeMatriz = (catalogo = {}) => catalogoPorArea(catalogo).filter((g) => g.puestos.some((p) => p.activo !== false)).map((g) => g.area);

/** Los puestos de un área que no llegan a su meta (para capacitar). */
export const puestosBajoMeta = (m) => (m?.columnas || []).filter((c) => c.falta > 0);

/**
 * Para empezar sin cargar todo a mano: lo que ya dice Gypi, con grado 2 ("lo
 * hace solo"): el puesto principal de cada persona y, en la planta, los
 * puestos de sus etapas 1°, 2° y 3°. No pisa nada ya evaluado.
 */
export function semillaGrados(empleados = [], catalogo = {}, filas = [], { procesos = [], puestosPlanta = [] } = {}) {
  const ya = new Set(filas.map((f) => `${f.empleado_id}|${f.puesto_id}`));
  const puestos = (catalogo.puestos || []).filter((p) => p.activo !== false);
  const deEtapa = new Map();
  for (const p of puestos) {
    const id = puestoPlantaDeEtapa(p.etapa_codigo, procesos, puestosPlanta);
    if (id && !deEtapa.has(id)) deEtapa.set(id, p.id);
  }
  const out = [];
  const sumar = (empleado_id, puesto_id) => {
    const k = `${empleado_id}|${puesto_id}`;
    if (!puesto_id || ya.has(k)) return;
    ya.add(k);
    out.push({ empleado_id, puesto_id, grado: 2 });
  };
  for (const e of activos(empleados)) {
    if (puestos.some((p) => p.id === e.puesto_id)) sumar(e.id, e.puesto_id);
    for (const campo of ["puesto_planta", "puesto_planta_2", "puesto_planta_3"]) sumar(e.id, deEtapa.get(e[campo]));
  }
  return out;
}

/**
 * El grado de una persona en cada puesto de la planta (corte, canteado, e5…),
 * para la ficha: el 2° y 3° puesto se eligen entre los que sabe hacer.
 * @returns {Map<string, number>} id de la planta → grado (el mayor si hay varios puestos en la etapa)
 */
export function gradosEnPlanta(empleadoId, filas = [], catalogo = {}, { procesos = [], puestosPlanta = [] } = {}) {
  const porPuesto = new Map((catalogo.puestos || []).map((p) => [p.id, p]));
  const out = new Map();
  for (const f of filas) {
    if (f.empleado_id !== empleadoId) continue;
    const id = puestoPlantaDeEtapa(porPuesto.get(f.puesto_id)?.etapa_codigo, procesos, puestosPlanta);
    if (id) out.set(id, Math.max(out.get(id) ?? 0, f.grado));
  }
  return out;
}

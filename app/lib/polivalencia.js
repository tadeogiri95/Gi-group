// app/lib/polivalencia.js — 🧩 Matriz de polivalencia (sugerencia H4 del
// manual de gerencia, 20/12). Quién sabe hacer cada puesto de la planta con
// su puesto 1°, 2° y 3° (empleados.puesto_planta, _2 y _3; migraciones 140 y
// 236), cuántas personas cubren cada puesto y cuáles dependen de una sola
// persona (cuello de botella), y quiénes no tienen puesto cargado (la
// planificación no los cuenta en su máquina). Sin migración.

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
    if (e.puesto_planta === "otra_linea") { otraLinea += 1; continue; }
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

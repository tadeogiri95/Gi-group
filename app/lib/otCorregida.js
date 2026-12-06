// app/lib/otCorregida.js — Correcciones de una OT hechas en Gypi que la
// planilla no pisa (Tadeo, 06/12: "Gypi recuerda tu corrección"; migración 228).
//
// La OT viene del Plan de trabajo y la sincronización la vuelve a escribir
// cada mañana. Si en Gypi se corrige un dato (cliente, obra, entrega, si está
// terminada…), queda anotado en proyectos.correcciones_app:
//   { campo: { valor, planilla, at, por } }
//   valor     lo que se puso en Gypi
//   planilla  lo que decía la planilla en ese momento
// En cada sincronización (como la SEMANA, 144):
//   - si la planilla ya dice lo mismo que Gypi → la corrección llegó, se borra
//   - si la planilla cambió ese dato después → gana la planilla (es más nueva)
//   - si la planilla sigue igual → queda lo de Gypi
// "Volver a la planilla" borra la corrección y pone lo que dice la planilla.

/** Datos de la OT que trae la planilla y se pueden corregir en Gypi. */
export const CAMPOS_CORREGIBLES = ["cliente", "obra", "proyecto", "division", "descripcion", "fecha_entrega", "cantidad", "total_modulos", "terminado_planilla"];

/** Datos del artículo que trae la planilla MRP y se pueden corregir en Gypi (229). */
export const CAMPOS_ARTICULO_CORREGIBLES = ["nombre", "familia", "tipo", "unidad", "marca", "color"];

export const NOMBRE_CAMPO = {
  cliente: "Cliente",
  obra: "Obra",
  proyecto: "Descripción",
  division: "División",
  descripcion: "Detalle",
  fecha_entrega: "Fecha de entrega",
  cantidad: "Cantidad",
  total_modulos: "Total de módulos",
  terminado_planilla: "Terminada",
  precio: "Precio",
  nombre: "Nombre",
  familia: "Familia",
  tipo: "Tipo",
  unidad: "Unidad",
  marca: "Marca",
  color: "Color",
};

/** Mismo dato aunque uno venga vacío y el otro null, o uno número y el otro texto. */
export function mismoValor(a, b) {
  const norm = (v) => (v == null ? "" : typeof v === "boolean" ? String(v) : String(v).trim());
  return norm(a) === norm(b);
}

const limpio = (c) => (c && typeof c === "object" && !Array.isArray(c) ? c : {});
const oNull = (m) => (Object.keys(m).length ? m : null);

/** Texto para mostrar un valor ("Sí"/"No" en Terminada, "(vacío)"). */
export function textoDatoOt(campo, v) {
  if (campo === "terminado_planilla") return v === true ? "Sí" : v === false ? "No" : "(vacío)";
  if (v == null || String(v).trim() === "") return "(vacío)";
  return String(v);
}

/**
 * Correcciones que quedan después de cambiar datos de la OT en Gypi.
 * @param {object} previa  la OT como está ahora (con correcciones_app)
 * @param {object} cambios  los datos nuevos
 * @param {{ ahora?: string, por?: string|null, campos?: string[] }} [opts]  campos: los que se
 *   pueden corregir (por defecto los de la OT; el precio y los artículos usan los suyos)
 * @returns {object|null} el nuevo correcciones_app
 */
export function anotarCorrecciones(previa, cambios, { ahora = new Date().toISOString(), por = null, campos = CAMPOS_CORREGIBLES } = {}) {
  const corr = { ...limpio(previa?.correcciones_app) };
  for (const c of campos) {
    if (!(c in (cambios || {}))) continue;
    const nuevo = cambios[c];
    if (mismoValor(nuevo, previa?.[c])) continue;
    // Lo que dice la planilla: lo que se anotó en la primera corrección, o lo
    // que tiene la OT ahora (vino de la planilla)
    const planilla = corr[c] ? corr[c].planilla : (previa?.[c] ?? null);
    if (mismoValor(nuevo, planilla)) delete corr[c];
    else corr[c] = { valor: nuevo ?? null, planilla, at: ahora, por: por || null };
  }
  return oNull(corr);
}

/** Lo que se guarda para volver un dato a lo que dice la planilla. */
export function volverAPlanilla(previa, campo) {
  const corr = { ...limpio(previa?.correcciones_app) };
  const c = corr[campo];
  if (!c) return null;
  delete corr[campo];
  return { cambios: { [campo]: c.planilla ?? null }, correcciones_app: oNull(corr) };
}

/**
 * En la sincronización: qué dato queda en cada campo corregido.
 * @param {object|null} correcciones  correcciones_app de la OT en Gypi
 * @param {object} fila  lo que trae ahora la planilla
 * @returns {{ valores: object, correcciones: object|null, ganoPlanilla: string[] }}
 *   valores = los campos donde sigue mandando Gypi
 */
export function resolverCorrecciones(correcciones, fila) {
  const corr = { ...limpio(correcciones) };
  const valores = {};
  const ganoPlanilla = [];
  for (const [campo, c] of Object.entries(corr)) {
    // La planilla no tiene esa columna: no se toca nada
    if (!(campo in (fila || {}))) continue;
    const ahora = fila[campo];
    if (mismoValor(ahora, c?.valor)) { delete corr[campo]; continue; }
    if (!mismoValor(ahora, c?.planilla)) { delete corr[campo]; ganoPlanilla.push(campo); continue; }
    valores[campo] = c.valor ?? null;
  }
  return { valores, correcciones: oNull(corr), ganoPlanilla };
}

/** Campos corregidos en Gypi de una OT, para mostrarlos. */
export function camposCorregidos(p) {
  return Object.keys(limpio(p?.correcciones_app)).filter((c) => CAMPOS_CORREGIBLES.includes(c));
}

// ─── Para /api/proyectos/corregir ───
const TEXTOS = new Set(["cliente", "obra", "proyecto", "division", "descripcion"]);

/** Cambios válidos que llegan del editor de la OT, o { error }. */
export function validarCambios(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return { error: "Faltan los cambios" };
  const out = {};
  for (const [k, v] of Object.entries(c)) {
    if (TEXTOS.has(k)) {
      if (v != null && (typeof v !== "string" || v.length > 300)) return { error: `${k} inválido` };
      out[k] = v == null || v.trim() === "" ? null : v.trim();
    } else if (k === "ot") {
      if (typeof v !== "string" || !v.trim() || v.trim().length > 40) return { error: "Número de OT inválido" };
      out.ot = v.trim();
    } else if (k === "fecha_entrega") {
      if (v != null && v !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return { error: "Fecha de entrega inválida" };
      out.fecha_entrega = v || null;
    } else if (k === "cantidad") {
      if (v != null && v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 99999)) return { error: "Cantidad inválida" };
      out.cantidad = v == null || v === "" ? null : Number(v);
    } else if (k === "total_modulos") {
      if (v != null && v !== "" && (!Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > 9999)) return { error: "Total de módulos inválido" };
      out.total_modulos = v == null || v === "" ? null : Number(v);
    } else if (k === "estado") {
      if (v !== "activo") return { error: "Para cerrar la OT usá el botón Cerrar OT" };
      out.estado = "activo";
    } else {
      return { error: `No se puede cambiar ${k}` };
    }
  }
  return { cambios: out };
}


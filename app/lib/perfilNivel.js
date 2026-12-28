// app/lib/perfilNivel.js — Perfil base según el nivel del puesto (28/12,
// cambio 12 del plan de integración; migración 265: niveles_puesto.perfil).
//
// Hoy lo que ve cada persona sale de cuatro lugares (rol, "solo su división",
// Accesos y marcas sueltas) y el nivel del puesto solo sugería un rol. Ahora
// cada nivel (Ayudante… Dirección) trae su perfil: para cada cosa de Gypi,
// si la puede hacer ("si"), solo en su área ("area"), solo con un permiso
// especial que se tilda por persona ("permiso", cambio 13) o no ("no").
// Es editable por empresa; sin editar, sale de la matriz base por orden del
// nivel (1-3 operario, 4 supervisor, 5 gerente de área, 6 dirección).
// La ficha de la persona toma de su puesto el rol que corresponde al perfil.

export const VALORES_PERFIL = ["si", "area", "permiso", "no"];
export const TEXTO_VALOR = { si: "Sí", area: "Su área", permiso: "Permiso", no: "No" };

/** Lo que se decide por nivel, en el orden de la matriz. */
export const PERMISOS_PERFIL = [
  { id: "basico", texto: "Qué me toca hoy, escanear, retirar material, avisar falla" },
  { id: "ver_ot", texto: "Ver OT, plan y tablero" },
  { id: "aprobar", texto: "Aprobar etapas y permisos de su gente" },
  { id: "pedir_compras", texto: "Pedir compras" },
  { id: "cargar", texto: "Cargar stock, compras y viajes" },
  { id: "costos", texto: "Ver costos y precios de venta" },
  { id: "reparto", texto: "Reparto del día y Minuta" },
  { id: "finanzas_ver", texto: "Finanzas: ver" },
  { id: "finanzas_cargar", texto: "Finanzas: cargar y pagar" },
  { id: "sueldos", texto: "Sueldos" },
  { id: "mi_caja", texto: "Mi caja (si es responsable)" },
  { id: "configurar", texto: "Configurar Gypi" },
];

// La matriz base (informe del 27/12): operario, supervisor, gerente de área, dirección
const BASE = {
  operario: { basico: "si", ver_ot: "area", aprobar: "no", pedir_compras: "permiso", cargar: "no", costos: "no", reparto: "no", finanzas_ver: "no", finanzas_cargar: "no", sueldos: "no", mi_caja: "permiso", configurar: "no" },
  supervisor: { basico: "si", ver_ot: "si", aprobar: "area", pedir_compras: "si", cargar: "permiso", costos: "permiso", reparto: "si", finanzas_ver: "no", finanzas_cargar: "no", sueldos: "no", mi_caja: "permiso", configurar: "no" },
  gerente: { basico: "si", ver_ot: "si", aprobar: "si", pedir_compras: "si", cargar: "si", costos: "permiso", reparto: "si", finanzas_ver: "permiso", finanzas_cargar: "permiso", sueldos: "permiso", mi_caja: "permiso", configurar: "permiso" },
  direccion: { basico: "si", ver_ot: "si", aprobar: "si", pedir_compras: "si", cargar: "si", costos: "si", reparto: "si", finanzas_ver: "si", finanzas_cargar: "si", sueldos: "si", mi_caja: "si", configurar: "si" },
};

/** Qué columna de la matriz base le toca a un nivel por su orden. */
export function tipoDeNivel(orden) {
  const o = Number(orden) || 0;
  if (o >= 6) return "direccion";
  if (o === 5) return "gerente";
  if (o === 4) return "supervisor";
  return "operario";
}
export const NOMBRE_TIPO = { operario: "Operario", supervisor: "Supervisor", gerente: "Gerente de área", direccion: "Dirección" };

/** El perfil base de un nivel por su orden. */
export const perfilBase = (orden) => ({ ...BASE[tipoDeNivel(orden)] });

/** El perfil guardado, limpio: solo permisos conocidos y valores válidos. */
export function limpiarPerfil(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return {};
  const out = {};
  for (const { id } of PERMISOS_PERFIL) if (VALORES_PERFIL.includes(p[id])) out[id] = p[id];
  return out;
}

/** El perfil de un nivel: lo guardado encima de la base. */
export function perfilDe(nivel) {
  return { ...perfilBase(nivel?.orden), ...limpiarPerfil(nivel?.perfil) };
}

/** ¿Lo guardado difiere de la base? (para mostrar "cambiado") */
export function cambiosDeBase(nivel) {
  const base = perfilBase(nivel?.orden);
  const p = perfilDe(nivel);
  return PERMISOS_PERFIL.filter(({ id }) => p[id] !== base[id]).map(({ id }) => id);
}

/**
 * El rol de Gypi que le corresponde al perfil (hasta que el servidor aplique el
 * perfil completo, cambio 14):
 *   Finanzas "Sí" → Dueño (gerencial); aprueba (Sí o su área) → supervisor de
 *   su división; carga stock/compras → Administración; si no, operario.
 * @returns {{ rol: "operativo"|"administrativo"|"gerencial", supervisor: boolean, texto: string }}
 */
export function rolDelPerfil(perfil) {
  const p = perfil || {};
  if (p.finanzas_ver === "si") return { rol: "gerencial", supervisor: false, texto: "Dueño" };
  if (p.aprobar === "si" || p.aprobar === "area") return { rol: "administrativo", supervisor: true, texto: "Supervisor de su división" };
  if (p.cargar === "si") return { rol: "administrativo", supervisor: false, texto: "Administración" };
  return { rol: "operativo", supervisor: false, texto: "Operario" };
}

/** ¿La persona ya tiene el rol que dice su perfil? */
export function rolCoincide(persona, sugerido) {
  if (!persona || !sugerido) return true;
  if ((persona.rol || "operativo") !== sugerido.rol) return false;
  if (sugerido.rol === "administrativo" && persona.solo_su_division !== undefined) return !!persona.solo_su_division === sugerido.supervisor;
  return true;
}

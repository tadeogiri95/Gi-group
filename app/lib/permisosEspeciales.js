// app/lib/permisosEspeciales.js — Permisos especiales por persona y "Ver Gypi
// como…" (28/12, cambio 13 del plan de integración; migración 266).
//
//   - El perfil del nivel del puesto (perfilNivel.js, 265) marca algunas
//     cosas como "Permiso": solo las hace quien tenga ese tilde. Los tildes
//     son por persona (accesos_personas.permisos) y los da el titular.
//   - Un tilde solo vale si el perfil del nivel de la persona dice "Permiso"
//     para esa cosa (lo demás ya es Sí, Su área o No por el nivel).
//   - "Ver Gypi como…" arma, con las mismas reglas del menú (menuGestion.js
//     y accesos.js), lo que esa persona ve hoy: los botones de la barra con
//     sus pestañas y las secciones de Más. Reúne en un lugar lo que hoy sale
//     del rol, "solo su división", Accesos y las marcas de la ficha.
//   - Hasta el cambio 14 el servidor no aplica el perfil: los tildes quedan
//     guardados y se ven acá, pero lo que la persona ve sigue saliendo del
//     rol y de Accesos.
import { PERMISOS_PERFIL, TEXTO_VALOR } from "./perfilNivel";
import { BOTONES_GESTION, opcionesBoton, seccionesMas } from "./menuGestion";
import { modulosDePersona } from "./accesos";
import { tieneModulo } from "./modulos";

export const MAX_PERMISOS = 30;
const IDS = new Set(PERMISOS_PERFIL.map((p) => p.id));

/** Las cosas que el perfil de ese nivel deja tildar por persona. */
export const permisosPosibles = (perfil) => PERMISOS_PERFIL.filter((p) => perfil?.[p.id] === "permiso");

/** Solo ids conocidos, sin repetir. */
export function limpiarPermisos(lista) {
  return [...new Set((Array.isArray(lista) ? lista : []).filter((x) => typeof x === "string" && IDS.has(x)))].slice(0, MAX_PERMISOS);
}

/**
 * Lo que puede la persona por su nivel y sus tildes, cosa por cosa.
 * @returns {{ id, texto, valor: "si"|"area"|"no", porPermiso: boolean, texto_valor: string }[]}
 */
export function perfilEfectivo(perfil, permisos = []) {
  const tildes = new Set(limpiarPermisos(permisos));
  return PERMISOS_PERFIL.map(({ id, texto }) => {
    const v = perfil?.[id] || "no";
    const porPermiso = v === "permiso";
    const valor = porPermiso ? (tildes.has(id) ? "si" : "no") : v;
    return { id, texto, valor, porPermiso, texto_valor: porPermiso ? (tildes.has(id) ? "Sí (permiso especial)" : "No (sin el permiso)") : TEXTO_VALOR[v] };
  });
}

const ROL = { gerencial: "Dueño", administrativo: "Administración", operativo: "Operario" };
/** "Dueño", "Supervisor de su división", "Administración contable"… */
export function textoRol(p) {
  if (p?.rol === "administrativo" && p?.solo_su_division) return "Supervisor de su división";
  if (p?.rol === "administrativo" && p?.acceso?.contable) return "Administración contable";
  return ROL[p?.rol] || "Operario";
}

/**
 * Lo que ve hoy una persona: la empresa (como la ve el titular) con lo que
 * esa persona tiene oculto en Accesos, y las mismas reglas del menú.
 * @param {{ empresa: object, persona: { rol, solo_su_division?, acceso?: { titular, puede_configurar, ocultos, contable }, es_instalador?, es_mantenimiento? } }} d
 * @returns {{ rol: string, personal: boolean, botones: { id, label, pestanas: string[] }[], mas: string[], extras: string[] }}
 */
export function verComo({ empresa, persona }) {
  const acceso = persona?.acceso || { titular: false, puede_configurar: false, ocultos: [], contable: false };
  const extras = [];
  if (persona?.es_instalador) extras.push("Mis instalaciones (es instalador)");
  if (persona?.es_mantenimiento) extras.push("Avisos de mantenimiento (es responsable)");
  if (!persona || (persona.rol !== "gerencial" && persona.rol !== "administrativo")) {
    return { rol: textoRol(persona), personal: true, botones: [], mas: ["Mi cuenta y privacidad"], extras: ["Qué me toca hoy, escanear piezas, retirar material y avisar fallas", "Sus permisos y vacaciones", ...extras] };
  }
  const empresaComo = {
    ...empresa,
    ...(Array.isArray(empresa?.modulos) ? modulosDePersona({ modulos: empresa.modulos, apagados: empresa.modulos_apagados || [] }, acceso.ocultos || []) : {}),
    acceso: { titular: !!acceso.titular, puede_configurar: !!acceso.puede_configurar, contable: !!acceso.contable },
  };
  const usuario = { rol: persona.rol, solo_su_division: !!persona.solo_su_division };
  const botones = Object.entries(BOTONES_GESTION)
    .map(([id, b]) => ({ id, label: b.label, pestanas: opcionesBoton(id, empresaComo, usuario).filter((o) => tieneModulo(empresaComo, o.modulo)).map((o) => o.label) }))
    .filter((b) => b.pestanas.length);
  const mas = seccionesMas({ empresa: empresaComo, usuario }).filter((s) => !s.bloqueado).map((s) => `${s.label}${s.soloLectura ? " (solo mira)" : ""}`);
  return { rol: textoRol({ ...persona, acceso }), personal: false, botones, mas, extras };
}

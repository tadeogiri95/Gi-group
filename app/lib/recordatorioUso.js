// app/lib/recordatorioUso.js — 🔔 Recordatorio de los miércoles al que no
// cargó nada en una semana (auditoría 22/12, U2). Gerencia lo prende en
// Equipo → Uso de Gypi (config_sistema "recordatorio_uso"); arranca apagado.
// Una vez por semana, para que no canse. Lo manda el cron de las 7
// (api/cron/flota-alertas). Servidor en recordatorioUsoServidor.js.
import { desdeDe, tipoUso } from "./usoEquipo";

export const CLAVE_RECORDATORIO_USO = "recordatorio_uso";
export const tocaRecordar = (hoy) => new Date(`${hoy}T12:00:00Z`).getUTCDay() === 3; // miércoles

/**
 * A quién le corresponde: no cargó nada en 7 días. Quedan afuera gerencia,
 * quien está de vacaciones y quien entró a la empresa hace menos de una semana.
 * @param {object} d empleados (id, legajo, rol, created_at), periodos (armarUso), conCelular: Set de legajos con avisos activados
 */
export function aQuienRecordar({ hoy, empleados = [], periodos, conCelular = new Set() }) {
  const datos = new Map(empleados.map((e) => [e.id, e]));
  const mes = new Map((periodos[30]?.personas || []).map((p) => [p.id, p]));
  const desde = desdeDe(hoy, 7);
  return (periodos[7]?.personas || [])
    .filter((p) => {
      const e = datos.get(p.id);
      return e && p.estado !== "carga" && !p.vacaciones && e.rol !== "gerencial" && String(e.created_at || "").slice(0, 10) < desde;
    })
    .map((p) => {
      const { legajo } = datos.get(p.id);
      return { id: p.id, nombre: p.nombre, legajo, celular: conCelular.has(String(legajo)), suele: mes.get(p.id)?.hizo[0]?.tipo || null };
    });
}

export function textoRecordatorio({ suele }) {
  return {
    title: "¿Cargaste lo de esta semana?",
    body: suele
      ? `Hace una semana que no anotás nada en Gypi. Lo que más usás es "${tipoUso(suele).label}": entrá y ponelo al día.`
      : "Hace una semana que no anotás nada en Gypi. Entrá y mirá qué te toca hoy.",
  };
}

// app/lib/recordatorioUsoServidor.js — Lee, guarda y manda el recordatorio de
// los miércoles (auditoría 22/12, U2). Reglas en app/lib/recordatorioUso.js.
import { sbGet, sbGetAll, sbPatch, sbPost } from "./sbHelpers";
import { enviarPushLegajos } from "./pushGerencia";
import { leerUso } from "./usoEquipoServidor";
import { logger } from "./logger";
import { CLAVE_RECORDATORIO_USO, aQuienRecordar, textoRecordatorio, tocaRecordar } from "./recordatorioUso";

const filtroCfg = (e) => `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_RECORDATORIO_USO}`;

async function estaActivo(e) {
  const [cfg] = (await sbGet(`${filtroCfg(e)}&select=valor&limit=1`)) || [];
  return cfg?.valor?.activo === true;
}

// Los legajos con algún celular anotado (sin traer la dirección del celular)
export async function legajosConCelular(e) {
  const { data } = await sbGetAll(`push_tokens?empresa_id=eq.${e}&select=legajo&order=id.asc`);
  return new Set(data.map((t) => String(t.legajo)));
}

/** Para la pantalla: si está prendido y a quién le llegaría hoy. */
export async function leerRecordatorio(e, hoy, { empleados, periodos }, celulares = null) {
  const [activo, conCelular] = await Promise.all([estaActivo(e), celulares || legajosConCelular(e)]);
  return { activo, para: aQuienRecordar({ hoy, empleados, periodos, conCelular }).map(({ id, nombre, celular }) => ({ id, nombre, celular })) };
}

export async function guardarRecordatorio(e, activo) {
  const valor = { activo };
  const ya = await sbGet(`${filtroCfg(e)}&select=clave&limit=1`);
  if (ya?.length) await sbPatch(filtroCfg(e), { valor });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_RECORDATORIO_USO, valor });
}

/** Aviso de prueba, solo a los celulares de quien lo pide. */
export function probarAviso(sesion, { messaging } = {}) {
  return enviarPushLegajos(sesion.empresa_id, [sesion.legajo], {
    title: "Prueba de avisos",
    body: "Si ves esto, los avisos de Gypi llegan a este celular.",
    data: { tipo: "prueba" },
  }, { messaging });
}

/** Lo corre el cron. Devuelve { avisado, push } o null si hoy no toca. */
export async function recordarUso(empresa, hoy, { messaging } = {}) {
  if (!tocaRecordar(hoy)) return null;
  const e = empresa.id;
  if (!(await estaActivo(e))) return null;
  const conCelular = await legajosConCelular(e);
  if (!conCelular.size) return { avisado: false, push: 0 };
  const { empleados, periodos, sin_dato, truncado } = await leerUso(e, hoy);
  // Si un módulo no se pudo leer, alguien que sí cargó podría recibirlo: esta semana no sale
  const faltan = sin_dato.filter((t) => t !== "ingresos");
  if (faltan.length || truncado) {
    logger.warn("[recordatorio-uso] no sale: faltan datos", { empresa: e, faltan, truncado });
    return { avisado: false, push: 0 };
  }
  const para = aQuienRecordar({ hoy, empleados, periodos, conCelular }).filter((p) => p.celular);
  let push = 0;
  for (const p of para) {
    push += await enviarPushLegajos(e, [p.legajo], { ...textoRecordatorio(p), data: { tipo: "recordatorio_uso", url: `/${empresa.slug}` } }, { messaging });
  }
  return { avisado: para.length > 0, push };
}

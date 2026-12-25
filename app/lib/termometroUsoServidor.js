// app/lib/termometroUsoServidor.js — Lee el termómetro de uso y manda el aviso
// del mediodía al supervisor de la etapa que no escaneó (auditoría 25/12, U10).
// Reglas en app/lib/termometroUso.js. El aviso arranca apagado: gerencia lo
// prende en Equipo → Uso de Gypi (config_sistema "aviso_escaneo") y lo manda
// el cron de las 12, de lunes a viernes (api/cron/push-ausencias).
import { sbGet, sbGetAll, sbPatch, sbPost } from "./sbHelpers";
import { requireModuloSesion } from "./accesosServidor";
import { getModulosEmpresa } from "./planEnforcement";
import { enviarPushLegajos } from "./pushGerencia";
import { legajosConCelular } from "./recordatorioUsoServidor";
import { feriadosFinanzas } from "./finanzasDiasHabiles";
import { ausenciasDe } from "./capacidadReal";
import { inicioDelDiaArg } from "./inicioGerencia";
import { logger } from "./logger";
import { CLAVE_AVISO_ESCANEO, armarTermometro, avisosDeEscaneo, etapasDeEscaneo, etapasSinEscanear, supervisoresDe, tramosSemana } from "./termometroUso";

const MAX = 50000;
const leerEtapas = (e, opciones = {}) => sbGet(`etapas?empresa_id=eq.${e}&activa=eq.true&por_pieza=eq.true&select=codigo,nombre,orden,activa,por_pieza&order=orden.asc,codigo.asc`, opciones);
const leerEmpleados = (e) => sbGetAll(`empleados?empresa_id=eq.${e}&activo=eq.true&select=id,legajo,nombre,rol,puesto_planta,puesto_id,puesto_2_id,puesto_3_id&order=nombre.asc,id.asc`).then((r) => r.data);
const leerPuestos = (e) => sbGetAll(`puestos_trabajo?empresa_id=eq.${e}&activo=eq.true&select=id,etapa_codigo,reporta_a&order=id.asc`).then((r) => r.data);

/** Los renglones del Inicio. Mi caja la ve solo el Dueño. */
export async function leerTermometro(sesion, ahora = new Date()) {
  const e = sesion.empresa_id;
  const desde = encodeURIComponent(new Date(tramosSemana(ahora).lunesPasado).toISOString());
  const puede = async (modulo) => !(await requireModuloSesion(sesion, modulo).catch(() => true));
  // Lo que falla o llega cortado queda en null: no se muestra
  const filas = async (modulo, path) => {
    if (!(await puede(modulo))) return null;
    try {
      const r = await sbGetAll(`${path}&created_at=gte.${desde}&order=created_at.asc,id.asc`, { sesion, maxFilas: MAX });
      return r.truncado ? null : r.data;
    } catch (err) {
      logger.warn("[termometro-uso] un renglón quedó sin dato", { modulo, error: String(err?.message || err) });
      return null;
    }
  };
  const [etapas, pasos, retiros, conteos, caja] = await Promise.all([
    leerEtapas(e, { sesion }),
    filas("actividad", `pasos_pieza?empresa_id=eq.${e}&empleado_id=not.is.null&select=etapa,created_at`),
    filas("stock", `movimientos_stock?empresa_id=eq.${e}&tipo=eq.consumo&anulado=eq.false&empleado_id=not.is.null&select=created_at`),
    filas("stock", `conteos_stock?empresa_id=eq.${e}&select=created_at`),
    sesion.rol === "gerencial" ? filas("finanzas", `fin_operaciones?empresa_id=eq.${e}&origen=eq.mi_caja&anulada_at=is.null&select=created_at`) : null,
  ]);
  return armarTermometro({ etapas: etapas || [], pasos, retiros, conteos, caja, ahora });
}

// ─── Aviso del mediodía ─────────────────────────────────────────────────────

const filtroCfg = (e) => `config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_AVISO_ESCANEO}`;

export async function guardarAvisoEscaneo(e, activo) {
  const valor = { activo };
  const ya = await sbGet(`${filtroCfg(e)}&select=clave&limit=1`);
  if (ya?.length) await sbPatch(filtroCfg(e), { valor });
  else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_AVISO_ESCANEO, valor });
}

/** Para la pantalla: si está prendido y a quién le llega cada etapa. null sin etapas donde escanear. */
export async function leerAvisoEscaneo(e, celulares = null) {
  const [cfg, etapas, empleados, puestos, conCelular] = await Promise.all([
    sbGet(`${filtroCfg(e)}&select=valor&limit=1`), leerEtapas(e), leerEmpleados(e), leerPuestos(e), celulares || legajosConCelular(e),
  ]);
  const lista = etapasDeEscaneo(etapas || []);
  if (!lista.length) return null;
  return {
    activo: cfg?.[0]?.valor?.activo === true,
    etapas: lista.map((x) => ({
      codigo: x.codigo,
      nombre: x.nombre,
      para: supervisoresDe(x.codigo, empleados, puestos).map((p) => ({ id: p.id, nombre: p.nombre, celular: conCelular.has(String(p.legajo)) })),
    })),
  };
}

/** El aviso de una empresa que lo tiene prendido. Si algo no se puede leer falla: mejor no avisar que avisar mal. */
export async function avisarSinEscaneo(empresa, hoy, { messaging } = {}) {
  const e = empresa.id;
  const { modulos } = await getModulosEmpresa(e);
  if (!modulos.includes("actividad")) return { etapas: 0, push: 0 };
  const conCelular = await legajosConCelular(e);
  if (!conCelular.size) return { etapas: 0, push: 0 };
  const [plan] = (await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.planificacion&select=valor&limit=1`)) || [];
  if (feriadosFinanzas(plan?.valor).has(hoy)) return { etapas: 0, push: 0 };

  const desde = encodeURIComponent(inicioDelDiaArg(hoy));
  const etapas = etapasDeEscaneo((await leerEtapas(e)) || []);
  // Con una fila alcanza: importa si hay algo, no cuánto. El canto se anota por
  // lados, y el que cargó el avance a mano también cargó.
  const hayCarga = async (codigo) => {
    const filas = await Promise.all(["pasos_pieza?empleado_id=not.is.null&", "lados_pieza?", "avance_manual_historial?"]
      .map((t) => sbGet(`${t}empresa_id=eq.${e}&etapa=eq.${codigo}&created_at=gte.${desde}&select=id&limit=1`)));
    return filas.some((f) => f?.length);
  };
  const cargas = await Promise.all(etapas.map((x) => hayCarga(x.codigo)));
  const conCarga = new Set(etapas.filter((_, i) => cargas[i]).map((x) => Number(x.codigo)));
  if (conCarga.size === etapas.length) return { etapas: 0, push: 0 };

  const [empleados, puestos, solicitudes] = await Promise.all([
    leerEmpleados(e),
    leerPuestos(e),
    sbGetAll(`solicitudes?empresa_id=eq.${e}&estado=eq.aprobado&fecha=lte.${hoy}&or=(fecha_hasta.gte.${hoy},and(fecha_hasta.is.null,fecha.eq.${hoy}))&select=empleado_id,legajo,tipo,estado,fecha,fecha_hasta&order=id.asc`).then((r) => r.data),
  ]);
  const ausentes = new Set([...ausenciasDe(solicitudes, empleados)].filter(([, dias]) => dias.has(hoy)).map(([id]) => id));
  const sinEscanear = etapasSinEscanear({ etapas, conCarga, empleados, puestos, ausentes });
  let push = 0;
  for (const { legajos, title, body } of avisosDeEscaneo({ sinEscanear, empleados, puestos, ausentes, conCelular })) {
    push += await enviarPushLegajos(e, legajos, { title, body, data: { tipo: "aviso_escaneo", url: `/${empresa.slug}` } }, { messaging });
  }
  return { etapas: sinEscanear.length, push };
}

/** Lo corre el cron de las 12. Una empresa que falla no frena a las demás. */
export async function avisarSinEscaneoATodas(hoy, opciones = {}) {
  const { data: prendidas } = await sbGetAll(`config_sistema?clave=eq.${CLAVE_AVISO_ESCANEO}&valor->>activo=eq.true&select=empresa_id&order=empresa_id.asc`);
  if (!prendidas.length) return 0;
  const { data: empresas } = await sbGetAll(`empresa?id=in.(${prendidas.map((c) => c.empresa_id).join(",")})&activa=eq.true&select=id,slug&order=id.asc`);
  let push = 0;
  for (const empresa of empresas) {
    try {
      push += (await avisarSinEscaneo(empresa, hoy, opciones)).push;
    } catch (err) {
      logger.error(`[aviso-escaneo] empresa ${empresa.id}`, err);
    }
  }
  return push;
}

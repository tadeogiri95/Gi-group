// /api/finanzas/resultados — Finanzas, parte F6a (migración 179): el estado
// de resultados (reglas en app/lib/finanzasResultados.js).
//
//   GET ?solo=config → solo la configuración (el % de materiales, 30 % por
//       defecto; uno solo para toda Finanzas desde el 19/11).
//   GET ?hasta=AAAA-MM[&desde=AAAA-MM][&division=X] → los meses de desde a
//       hasta (26/11; sin desde, los 12 que terminan en hasta; por defecto, el
//       mes en curso; como mucho MESES_MAX), ya calculados; con division, lo
//       de esa división y su % de lo compartido. Trae el resumen por división.
//   POST { accion: "config", materiales_pct?, ponderador? } → el % de las
//       entregas con que se estima el costo de materiales (0 = no estimar) y
//       el % de lo compartido que va a cada división (suman 100).
//       materiales_real?: true usa el costo real de materiales de cada OT
//       entregada (auditoría 12/11, parte 4); las demás entregas, el %.
//       materiales_metodo?: "compras" (01/12) = promedio de las compras de
//       Materias Primas + Insumos del lapso; "pct" = % de las entregas;
//       "necesidades" (04/12) = necesidades del MRP de las OT entregadas en
//       el mes × precio del mes (trae materiales_sin_precio y
//       materiales_sin_necesidades para listar lo que falta).
//
// Entregas con valor estimado (13/11): las OT terminadas sin PRECIO en el
// Plan valen materiales de sus necesidades ÷ el % de materiales, como en la cuenta corriente
// de clientes. El mes: el día que la sync de ventas la vio terminada
// (config_sistema "finanzas_entregas_estimadas") o, si no la anotó (cargada
// antes del "desde"), su fecha de entrega del Plan o, si ENTREGA no es una
// fecha, el último día de su SEMANA. Van en un renglón aparte de Entregas.
//
// Entregas a precio del Plan (24/11): las OT terminadas CON precio que Gypi
// no anotó (entraron a Gypi antes de la fecha de inicio de Ventas) suman su
// PRECIO en el mes de su ENTREGA del Plan, en el mismo renglón que las que
// Gypi anotó. Ver app/lib/finanzasEntregasPlan.js.
//
// Detalle de entregas (24/11): entregas_detalle trae cada entrega de la
// ventana (a precio del Plan o estimada) con su origen, para ver un mes entero
// en la pantalla. 25/11: las cargadas a mano en el libro no cuentan.
//
// 20/11: trae plazos_sin_interes { cantidad, importe, certificados }: los
// plazos fijos vencidos cuyo interés todavía no está registrado (aviso).
//
// Solo el rol Dueño, con el pase del usuario (la base también lo exige). La
// configuración va en config_sistema.
import { NextResponse } from "next/server";
import { datosOt, mapaOts } from "../../../lib/nombreOt";
import { sbGet, sbGetAll, sbPatch, sbPost } from "../../../lib/sbHelpers";
import { rechazarSiSinPlan } from "../../../lib/planEnforcement";
import { sesionDueno, errorFinanzas } from "../../../lib/finanzasApi";
import { hoyAr } from "../../../lib/finanzasOperaciones";
import { logger } from "../../../lib/logger";
import { materialesRealesDeOts } from "../../../lib/costoRealServidor";
import { entregasEstimadas, MOTIVOS_NO_ESTIMADA } from "../../../lib/finanzasEntregasEstimadas";
import { entregasDelPlan, detalleEntregas } from "../../../lib/finanzasEntregasPlan";
import { plazosSinInteres } from "../../../lib/finanzasPlazosFijosServidor";
import { necesidadesDeEntregas } from "../../../lib/finanzasMaterialesOt";
import { validarComportamiento } from "../../../lib/finanzasComportamiento";
import { validarBonos } from "../../../lib/finanzasBonos";
import { validarExcluidas } from "../../../lib/finanzasExcluidas";
import { CLAVE_RESULTADOS, METODO_NECESIDADES, METODOS_MATERIALES, configResultados, estadoResultados, finDeMes, mesesEntre, resumenDivisiones, validarPonderador } from "../../../lib/finanzasResultados";

export const maxDuration = 60;

const FALTA_179 = "Para el estado de resultados falta correr la migración 179 en Supabase.";
const falta179 = (err) => /linea_eerr|atribucion/.test(String(err?.message)) && /does not exist|42703|PGRST20[045]|schema cache/.test(String(err?.message));
const COLUMNAS = "id,fecha,cuenta_debe,cuenta_haber,neto,total,total_ars,proyecto_id,centro_costo,estado,origen,anulada_at";

const leer = (sesion, path, maxFilas = 5000) => sbGetAll(path, { sesion, maxFilas }).then((r) => r.data);

/** Materiales reales (MRP + de más + compras sin stock) de las OT con entregas en la ventana, por id de OT. */
async function materialesDeEntregas(sesion, ops, cuentas, otrasIds = []) {
  const ent = new Set(cuentas.filter((c) => /^ING_ENT/i.test(String(c.linea_eerr || ""))).map((c) => c.codigo));
  const ids = [...new Set([...ops.filter((o) => o.proyecto_id && (ent.has(o.cuenta_haber) || ent.has(o.cuenta_debe))).map((o) => Number(o.proyecto_id)), ...otrasIds])].slice(0, 400);
  if (!ids.length) return new Map();
  try {
    const proyectos = [];
    for (let i = 0; i < ids.length; i += 150) proyectos.push(...((await sbGetAll(`proyectos?empresa_id=eq.${sesion.empresa_id}&id=in.(${ids.slice(i, i + 150).join(",")})&select=*`, { sesion, maxFilas: 1000 })).data || []));
    const reales = await materialesRealesDeOts(sesion.empresa_id, proyectos);
    return new Map(proyectos.map((p) => [Number(p.id), reales.get(String(p.ot)) || 0]));
  } catch (err) {
    // Sin las migraciones del costo o la base no respondió: queda el %
    logger.warn(`[finanzas] resultados: materiales reales ${err?.message}`);
    return null;
  }
}

/** Cada entrega de la ventana (24/11); si algo falla, la lista vacía (el estado se arma igual). */
async function entregasDelMes(sesion, e, cuentas, meses, hasta, proyectos, entregasPlan, estimadas) {
  try {
    const codigos = cuentas.filter((c) => /^ING_ENT/i.test(String(c.linea_eerr || ""))).map((c) => c.codigo);
    if (!codigos.length) return [];
    const lista = codigos.map((c) => `"${String(c).replace(/"/g, "")}"`).join(",");
    const ops = await leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${meses[0]}-01&fecha=lte.${finDeMes(hasta)}&origen=eq.entrega_ot&or=(cuenta_haber.in.(${lista}),cuenta_debe.in.(${lista}))&select=id,fecha,cuenta_debe,cuenta_haber,neto,total,total_ars,proyecto_id,estado,origen,entidad&order=fecha.asc,id.asc`, 50000);
    return detalleEntregas({ ops: ops || [], cuentasEntregas: new Set(codigos), proyectos, entregasPlan, estimadas, meses });
  } catch (err) {
    logger.warn(`[finanzas] detalle de entregas ${err?.message}`);
    return [];
  }
}

async function leerConfig(sesion) {
  const cfg = await sbGet(`config_sistema?empresa_id=eq.${sesion.empresa_id}&clave=eq.${CLAVE_RESULTADOS}&select=valor&limit=1`, { sesion, silent: true, fallback: [] });
  return configResultados(cfg?.[0]?.valor);
}

export async function GET(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const e = sesion.empresa_id;
  const q = new URL(request.url).searchParams;
  // 19/11 (punto 9): solo el % de materiales, para Finanzas → Configuración
  if (q.get("solo") === "config") return NextResponse.json({ config: await leerConfig(sesion) });
  const pedido = q.get("hasta");
  const hasta = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(pedido || "")) ? pedido : hoyAr().slice(0, 7);
  const pedidoDesde = q.get("desde");
  const meses = mesesEntre(pedidoDesde, hasta);
  // El "desde" que de verdad se usa (si vino mal o muy largo, son 12 meses)
  const desde = meses[0];
  try {
    const [cuentas, ops, proyectos, config, centros] = await Promise.all([
      leer(sesion, `fin_cuentas?empresa_id=eq.${e}&select=codigo,nombre,rubro,linea_eerr,atribucion&order=codigo.asc`),
      leer(sesion, `fin_operaciones?empresa_id=eq.${e}&anulada_at=is.null&fecha=gte.${meses[0]}-01&fecha=lte.${finDeMes(hasta)}&select=${COLUMNAS}&order=fecha.asc,id.asc`, 200000),
      leer(sesion, `proyectos?empresa_id=eq.${e}&select=id,ot,cliente,obra,descripcion,division&order=id.asc`, 20000),
      leerConfig(sesion),
      leer(sesion, `fin_centros_costo?empresa_id=eq.${e}&select=codigo,division`).catch(() => []),
    ]);
    // Las OT terminadas sin precio en el Plan, con su valor estimado (13/11)
    const [{ estimadas, noEstimadas }, plan] = await Promise.all([
      entregasEstimadas(sesion, `${meses[0]}-01`, finDeMes(hasta)),
      // Las OT terminadas con precio sin entrega anotada (24/11)
      entregasDelPlan(sesion, `${meses[0]}-01`, finDeMes(hasta)),
    ]);
    // Costo real de materiales de cada OT entregada (auditoría 12/11, parte 4), si el Dueño lo eligió
    const materialesOt = config.materiales_real && !config.materiales_metodo ? await materialesDeEntregas(sesion, ops || [], cuentas || [], [...estimadas, ...plan.entregas].map((x) => x.proyecto_id)) : null;
    const otrasIds = [...estimadas, ...plan.entregas].map((x) => x.proyecto_id);
    const necesidadesOt = config.materiales_metodo === METODO_NECESIDADES ? await necesidadesDeEntregas(sesion, ops || [], cuentas || [], otrasIds, proyectos || []).catch((err) => {
      // Sin las necesidades, todas las entregas van con el %
      logger.warn(`[finanzas] resultados: necesidades de las OT ${err?.message}`);
      return null;
    }) : null;
    const base = { ops: ops || [], cuentas: cuentas || [], proyectos: proyectos || [], centros: centros || [], hasta, desde, materialesPct: config.materiales_pct, materialesMetodo: config.materiales_metodo, ponderador: config.ponderador, materialesOt, necesidadesOt, entregasEstimadas: estimadas, entregasPlan: plan.entregas, excluidas: config.excluidas || [] };
    const pedida = q.get("division") || "";
    const division = Object.keys(config.ponderador).includes(pedida) ? pedida : "";
    const estado = estadoResultados({ ...base, division });
    // Las divisiones de las OT, para armar el ponderador
    const divisiones = [...new Set([...(proyectos || []).map((p) => String(p.division || "").trim()).filter(Boolean), ...Object.keys(config.ponderador)])].sort((a, b) => a.localeCompare(b));
    const por_division = Object.keys(config.ponderador).length ? resumenDivisiones(base) : [];
    const estimadas_ot = estimadas.map(({ ot, fecha, valor }) => ({ ot, fecha, valor })).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.ot.localeCompare(b.ot));
    const no_estimadas_ot = noEstimadas
      .map((x) => ({ ...x, motivo_texto: MOTIVOS_NO_ESTIMADA[x.motivo] }))
      .sort((a, b) => a.motivo.localeCompare(b.motivo) || (a.fecha || "").localeCompare(b.fecha || "") || a.ot.localeCompare(b.ot));
    // 20/11: plazos fijos vencidos sin el interés registrado (no entran en el resultado)
    const plazos_sin_interes = await plazosSinInteres(sesion).catch(() => null);
    // Cada entrega de la ventana, con su origen (24/11)
    const entregas_detalle = await entregasDelMes(sesion, e, cuentas || [], meses, hasta, proyectos || [], plan.entregas, estimadas);
    // 17/12 (pedido de Tadeo): cada OT de las listas con su cliente, obra y
    // descripción, para nombrarla completa (app/lib/nombreOt.js)
    const mapa = mapaOts(proyectos || []);
    const conDatos = (x) => {
      const p = mapa.get(String(x?.ot ?? "").trim());
      return p ? { ...x, ot_datos: datosOt(p) } : x;
    };
    if (Array.isArray(estado.materiales_sin_necesidades)) estado.materiales_sin_necesidades = estado.materiales_sin_necesidades.map(conDatos);
    if (Array.isArray(estado.materiales_sin_precio)) estado.materiales_sin_precio = estado.materiales_sin_precio.map((a) => ({ ...a, ots_datos: (a.ots || []).map((ot) => conDatos({ ot })) }));
    return NextResponse.json({ hasta, desde, config, division, divisiones, por_division, estimadas_ot: estimadas_ot.map(conDatos), no_estimadas_ot: no_estimadas_ot.map(conDatos), entregas_detalle: (entregas_detalle || []).map(conDatos), plazos_sin_interes, ...estado });
  } catch (err) {
    if (falta179(err)) return NextResponse.json({ error: FALTA_179, falta_migracion: 179 }, { status: 409 });
    return errorFinanzas(err, "resultados GET");
  }
}

export async function POST(request) {
  const { sesion, response } = await sesionDueno(request);
  if (response) return response;
  const sinPlan = await rechazarSiSinPlan(sesion.empresa_id);
  if (sinPlan) return sinPlan;
  const d = await request.json().catch(() => null);
  if (d?.accion !== "config") return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
  const e = sesion.empresa_id;
  const cambios = {};
  if ("materiales_pct" in d) {
    const n = Number(String(d.materiales_pct ?? "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) return NextResponse.json({ error: "El % de materiales va de 0 a 100" }, { status: 400 });
    cambios.materiales_pct = Math.round(n * 10) / 10;
  }
  if ("materiales_real" in d) cambios.materiales_real = d.materiales_real === true;
  if ("materiales_metodo" in d) {
    if (!METODOS_MATERIALES.includes(d.materiales_metodo)) return NextResponse.json({ error: "El cálculo de materiales no vino bien" }, { status: 400 });
    cambios.materiales_metodo = d.materiales_metodo;
  }
  if ("ponderador" in d) {
    const p = validarPonderador(d.ponderador);
    if (p.error) return NextResponse.json({ error: p.error }, { status: 400 });
    cambios.ponderador = p.ponderador;
  }
  // 13/12 (Budget, parte 3): Variable o Fijo por rubro
  if ("comportamiento" in d) {
    const c = validarComportamiento(d.comportamiento);
    if (c.error) return NextResponse.json({ error: c.error }, { status: 400 });
    cambios.comportamiento = c.comportamiento;
  }
  // 14/12: los tramos del bono (Equilibrio y márgenes)
  if ("bonos" in d) {
    const t = validarBonos(d.bonos);
    if (t.error) return NextResponse.json({ error: t.error }, { status: 400 });
    cambios.bonos = t.bonos;
  }
  // 14/12: cuentas excluidas del Estado de Resultados (y de lo que sale de él)
  if ("excluidas" in d) {
    const x = validarExcluidas(d.excluidas);
    if (x.error) return NextResponse.json({ error: x.error }, { status: 400 });
    cambios.excluidas = x.excluidas;
  }
  if (!Object.keys(cambios).length) return NextResponse.json({ error: "No vino nada para guardar" }, { status: 400 });
  try {
    // Lo que no vino queda como estaba
    const valor = { ...(await leerConfig(sesion)), ...cambios };
    if (!valor.materiales_real) delete valor.materiales_real;
    if (!METODOS_MATERIALES.includes(valor.materiales_metodo) || valor.materiales_metodo === METODOS_MATERIALES[0]) delete valor.materiales_metodo;
    if (!Object.keys(valor.comportamiento || {}).length) delete valor.comportamiento;
    if (!(valor.bonos || []).length) delete valor.bonos;
    if (!(valor.excluidas || []).length) delete valor.excluidas;
    const ya = await sbGet(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_RESULTADOS}&select=clave&limit=1`, { sesion, silent: true, fallback: [] });
    if (ya?.length) await sbPatch(`config_sistema?empresa_id=eq.${e}&clave=eq.${CLAVE_RESULTADOS}`, { valor }, { sesion });
    else await sbPost("config_sistema", { empresa_id: e, clave: CLAVE_RESULTADOS, valor }, { sesion });
    return NextResponse.json({ ok: true, config: valor });
  } catch (err) {
    return errorFinanzas(err, "resultados config");
  }
}

"use client";
// app/components/PlanificacionScreen.jsx — Proyectos → 🗓 Planificación
// (parte 38; diseño en notes/diseno-planificacion-produccion.md). Solo
// gerencia. Dos vistas: la carga de las OT elegidas contra la capacidad de
// la planta (parte 39) y los parámetros de la planta (tiempos, eficiencia,
// relaciones y máquinas; config_sistema clave "planificacion").
// Desde el 29/10 (Tadeo) 📊 Carga va en pasos: ① tildar las OT, ② ordenarlas
// (prioridad de las tildadas; migración 137), ③ ver la carga y ④ el plan para
// confirmar. Un solo criterio de orden: manda el número de prioridad y las sin
// número van después por fecha objetivo; "⚡ Ordenar de la forma más
// eficiente" solo propone esos números.
// El plan (parte 40) programa las OT tildadas con el mismo cálculo que el
// Gantt de Proyectos (secuencia.js) y se guarda como borrador o se confirma
// (parte 41, migración 138): confirmado, la planta lo ve en 📅 Plan de la
// semana y en el Gantt de Proyectos (Tadeo, 29/10: no hace falta otro Gantt acá).
// Desde el 27/10 el plan no tiene límite de semanas (migración 143): va desde
// hoy hasta que terminan las OT tildadas, según las fechas objetivo (SEMANA,
// con horas extra) o según la capacidad de la planta (fechas estimadas). La
// semana o el mes elegidos solo cambian qué parte del plan muestran las tablas.
import { otsEnPausa } from "../lib/pausaOt";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { textoObjetivo, CLAVE_FECHA_OBJETIVO, normalizarModo } from "../lib/semanaObjetivo";
import { hoyArg } from "../lib/dates";
import { fechaCorta } from "../lib/ot";
import { leerAvanceYHoras } from "../lib/otEnCursoDatos";
import {
  periodo, diasDelPeriodo, diasDesde, operariosDePlanta, capacidadPlanta, horasOt, cargaPeriodo,
  preseleccion, modulosPorOt, fmtH, personalPlanta, PUESTOS_PLANTA, conHorasExtra,
} from "../lib/cargaPlanta";
import { leerOperariosPlanta, horasSemanaDeGrilla, personalGantt } from "../lib/ganttPlan";
import { piezasConManual, normalizarAvanceManual } from "../lib/avanceManual";
import AvanceManualOt from "./AvanceManualOt";
import { useConfirm } from "./ui/ConfirmDialog";
import SelectorSemana from "./SelectorSemana";
import { clavePlan } from "../lib/reordenarPlan";
import { puedeVerPrecios, leerPrecios, valorizarPlan, nombreMes, textoValorOt } from "../lib/valorizacion";
import { fmtPesos } from "../lib/costo";
import { planHorizonte, trabajoDelPeriodo, ordenEficiente, genteHorasExtra } from "../lib/planAutomatico";
import { inicioDeSemana } from "../lib/semanaObjetivo";
import { cuerpoPlan } from "../lib/planGuardado";
import { materialOt } from "../lib/ot";
import { MARCA_MRP } from "../lib/materialMrp";
import {
  CLAVE_PLANIFICACION, ETAPAS_PLAN, PARAMETROS, GRUPOS_PARAMETROS,
  leerNumero, errorParametro, normalizarParametros, normalizarFeriados, divisionPlan, etapasPlanDe,
  otsPlanificables, ordenarPorPrioridad, buscarOts, tildadasPrimero, quitarPrioridad, cambiosPrioridad, parametrosFaltantes,
  numerarOt, conOrdenManual, ordenDelPlan, semanaVencida,
  MODOS_MECANIZADO, RELACIONES_TIPO,
} from "../lib/planificacion";
import { TIPOS_PROYECTO, TIPO_GLOBAL, tipoDeOt, nombreTipo } from "../lib/tipoProyecto";
import { Chip } from "./ui";
import { errorInstalacion } from "../lib/instalacionPlan";
import { CLASES_DT, errorDisenoTecnica } from "../lib/disenoTecnicaPlan";
import { limiteProduccion } from "../lib/planInstalacion";
import { feriadosDe } from "../lib/secuencia";
import { TIPOS_FUERA, ausenciasDe, avisosCapacidad, maquinasParadas } from "../lib/capacidadReal";
import NombreOt from "./NombreOt";
import { textoOt } from "../lib/nombreOt";
import SeleccionarTodos from "./ui/SeleccionarTodos";

const VISTAS = [
  { id: "carga", label: "📊 Carga" },
  { id: "parametros", label: "⚙ Parámetros" },
];

const conComa = (n) => (n == null ? "" : String(n).replace(".", ","));

function Cargando() {
  return <div className="gypi-dots py-6" role="status" aria-label="Cargando"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>;
}

export default function PlanificacionScreen({ empresaId }) {
  const { divisiones = [], etapas = [] } = useAuth();
  const [vista, setVista] = useState("carga");
  const [cfg, setCfg] = useState(undefined);

  const cargarCfg = useCallback(async () => {
    try {
      const rows = await sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`);
      setCfg(normalizarParametros(rows?.[0]?.valor));
    } catch {
      setCfg(normalizarParametros(null));
    }
  }, []);
  useEffect(() => { cargarCfg(); }, [cargarCfg]);

  const division = divisionPlan(divisiones, cfg?.division_id);

  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-24">
      <div className="flex gap-2 mb-3 flex-wrap" role="group" aria-label="Vista de la planificación">
        {VISTAS.map((v) => <Chip key={v.id} active={vista === v.id} onClick={() => setVista(v.id)}>{v.label}</Chip>)}
      </div>
      {cfg === undefined ? <Cargando />
        : vista === "carga" ? <CargaPlan empresaId={empresaId} divisiones={divisiones} etapas={etapas} division={division} params={cfg} onParametros={() => setVista("parametros")} />
        : <ParametrosPlan empresaId={empresaId} cfg={cfg} divisiones={divisiones} etapas={etapas} onGuardado={setCfg} />}
    </div>
  );
}

/** Los mismos parámetros, desde Más → Planificación (auditoría 01/11, PR 3:
 *  toda la configuración de la planta en un solo lugar). Lee y guarda la
 *  misma config (CLAVE_PLANIFICACION) que la pestaña ⚙ Parámetros. */
export function ParametrosPlanificacion({ empresaId }) {
  const { divisiones = [], etapas = [] } = useAuth();
  const [cfg, setCfg] = useState(undefined);
  useEffect(() => {
    let vivo = true;
    sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=valor&limit=1`)
      .then((rows) => { if (vivo) setCfg(normalizarParametros(rows?.[0]?.valor)); })
      .catch(() => { if (vivo) setCfg(normalizarParametros(null)); });
    return () => { vivo = false; };
  }, []);
  return (
    <div className="flex-1 overflow-y-auto px-[18px] pb-24">
      {cfg === undefined ? <Cargando /> : <ParametrosPlan empresaId={empresaId} cfg={cfg} divisiones={divisiones} etapas={etapas} onGuardado={setCfg} />}
    </div>
  );
}

// ─── Carga ──────────────────────────────────────────────────────────────────

const TIPOS = [
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mes" },
];

function textoPeriodo(p) {
  if (p.tipo === "mes") {
    const [a, m] = p.desde.split("-").map(Number);
    const nombre = new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("es-AR", { month: "long", timeZone: "UTC" });
    return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${a}`;
  }
  return `Semana del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)}`;
}

// Lo que elige gerencia en Carga queda guardado en el navegador (Tadeo, 27/10:
// al volver del Gantt no tiene que cambiar nada): las OT tildadas, el switch
// del plan y si la lista de OT está abierta.
function leerLocal(clave) {
  try { return JSON.parse(localStorage.getItem(clave) || "null"); } catch { return null; }
}
function guardarLocal(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
}

function CargaPlan({ empresaId, divisiones, etapas, division, params, onParametros }) {
  const [tipo, setTipo] = useState("semana");
  const [paso, setPaso] = useState(0);
  const [modo, setModo] = useState("semana_domingo");
  const [modoEmpresa, setModoEmpresa] = useState("semana_domingo"); // para cambiar la semana de una OT (144)
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [elegidas, setElegidas] = useState(null);
  // Switch del plan: según la capacidad (por defecto) o según las fechas objetivo (SEMANA, con horas extra)
  const [base, setBaseEstado] = useState(() => (leerLocal(clavePlan(empresaId, division?.id, "base")) === "objetivo" ? "objetivo" : "capacidad"));
  const setBase = (b) => { setBaseEstado(b); guardarLocal(clavePlan(empresaId, division?.id, "base"), b); };
  // ① La lista de OT para tildar se puede cerrar para ver lo demás
  const [confirmar, ConfirmDialog] = useConfirm();
  const [listaAbierta, setListaAbiertaEstado] = useState(() => leerLocal(clavePlan(empresaId, division?.id, "lista")) !== false);
  const setListaAbierta = (v) => { setListaAbiertaEstado(v); guardarLocal(clavePlan(empresaId, division?.id, "lista"), v); };
  // ② La prioridad también se puede achicar (Tadeo, 24/11)
  const [prioridadAbierta, setPrioridadAbiertaEstado] = useState(() => leerLocal(clavePlan(empresaId, division?.id, "prioridad")) !== false);
  const setPrioridadAbierta = (v) => { setPrioridadAbiertaEstado(v); guardarLocal(clavePlan(empresaId, division?.id, "prioridad"), v); };
  const [avisoPrioridad, setAvisoPrioridad] = useState(null);
  const guardandoPrioridad = useRef(false);
  // Último plan sin límite de semanas guardado: undefined = leyendo, null = no hay
  const [guardado, setGuardado] = useState(undefined);
  const [faltaMigracion, setFaltaMigracion] = useState(false);
  const [avisoTipo, setAvisoTipo] = useState(null);
  const [busca, setBusca] = useState("");
  // Precio de cada OT (142): solo Dueño y Administración
  const { usuario } = useAuth();
  const verPrecios = puedeVerPrecios(usuario);
  // Valor de cada OT (23/11): el PRECIO del Plan o, si no tiene, estimado por materiales
  const [precios, setPrecios] = useState(() => new Map());
  const [estimadas, setEstimadas] = useState(() => new Set());
  useEffect(() => {
    if (!verPrecios) return;
    let vivo = true;
    leerPrecios().then((v) => { if (vivo) { setPrecios(v.precios); setEstimadas(v.estimadas); } });
    return () => { vivo = false; };
  }, [verPrecios, empresaId]);
  const [manualAbierto, setManualAbierto] = useState(null);

  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    (async () => {
      try {
        const hoyIso = hoyArg();
        const [proy, emp, av, pz, cfgModo, paus, sols, maqs] = await Promise.all([
          sbGetAll(`proyectos?empresa_id=eq.${empresaId}&estado=neq.cerrado&order=id.asc`, { maxFilas: 20000 }),
          leerOperariosPlanta(`empresa_id=eq.${empresaId}&`, "id,legajo,nombre,rol,division,diagrama,activo"),
          leerAvanceYHoras(empresaId).catch(() => ({ avance: [], piezas: [] })),
          sbGetAll(`piezas_ot?empresa_id=eq.${empresaId}&modulo=not.is.null&select=ot,modulo`, { maxFilas: 50000 }).catch(() => ({ data: [] })),
          sb.get(`config_sistema?clave=eq.${CLAVE_FECHA_OBJETIVO}&select=valor&limit=1`).catch(() => null),
          // OT en pausa (151): no se planifican; sin la migración, ninguna
          sbGetAll(`pausas_ot?empresa_id=eq.${empresaId}&hasta=is.null&select=ot`, { maxFilas: 20000 }).catch(() => ({ data: [] })),
          // Capacidad real (12/11, parte 7): vacaciones y ausencias aprobadas de acá en adelante, y máquinas paradas
          sbGetAll(`solicitudes?empresa_id=eq.${empresaId}&estado=eq.aprobado&tipo=in.(${TIPOS_FUERA.join(",")})&or=(fecha_hasta.gte.${hoyIso},fecha.gte.${hoyIso})&select=empleado_id,legajo,tipo,estado,fecha,fecha_hasta&order=id.asc`, { maxFilas: 5000 }).catch(() => ({ data: [] })),
          sbGetAll(`maquinas?empresa_id=eq.${empresaId}&estado=neq.en_servicio&select=id,codigo,nombre,tipo,estado,division,activo&order=id.asc`, { maxFilas: 2000 }).catch(() => ({ data: [] })),
        ]);
        if (!vivo) return;
        // Igual que el Gantt: la semana arranca el domingo, salvo que la empresa cuente de lunes
        setModo(normalizarModo(cfgModo?.[0]?.valor?.modo) === "semana_domingo" ? "semana_domingo" : "semana_lunes");
        setModoEmpresa(normalizarModo(cfgModo?.[0]?.valor?.modo));
        setDatos({ proyectos: proy.data || [], pausadas: otsEnPausa(paus.data), empleados: emp.data || [], avance: av.avance || [], piezasEscaneo: av.piezasEscaneo || av.piezas || [], modulos: modulosPorOt(pz.data), solicitudes: sols.data || [], maquinas: maqs.data || [] });
      } catch (e) {
        if (vivo) setError(e.message || "No se pudieron leer los datos.");
      }
    })();
    return () => { vivo = false; };
  }, [empresaId]);

  const hoy = hoyArg();
  const per = useMemo(() => periodo(tipo, hoy, paso, modo), [tipo, hoy, paso, modo]);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/planificacion?horizonte=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!vivo) return; setGuardado(d?.plan || null); setFaltaMigracion(!!d?.falta_migracion); })
      .catch(() => { if (vivo) setGuardado(null); });
    return () => { vivo = false; };
  }, []);
  const delaDivision = useMemo(() => otsPlanificables(datos?.proyectos || [], divisiones, division), [datos, divisiones, division]);
  const otsBase = useMemo(() => ordenarPorPrioridad(delaDivision.filter((p) => !datos?.pausadas?.has(String(p.ot)))), [delaDivision, datos]);
  const enPausa = delaDivision.length - otsBase.length;
  // Orden armado a mano, sin números (Tadeo, 29/10): arrastrando en ② o
  // confirmando un orden nuevo en el Gantt. Vale el más reciente de los dos.
  const [ordenManual, setOrdenManual] = useState(null); // ids en orden, o null = prioridad y semana
  const ots = useMemo(() => conOrdenManual(otsBase, ordenManual), [otsBase, ordenManual]);
  const guardarOrden = (ids) => {
    setOrdenManual(ids);
    guardarLocal(clavePlan(empresaId, division?.id, "orden"), ids ? { ids, at: new Date().toISOString() } : null);
  };
  // Lo tildado se recuerda: primero lo último que tildó en este navegador,
  // si no las OT del plan guardado, y si no hay nada, las que tienen semana.
  // Siempre se suman las de semana vencida y las OT nuevas con semana (Tadeo,
  // 29/10: una OT atrasada no puede quedar afuera sin que se vea).
  // Cambiar de período no toca lo tildado; cambiar de división sí.
  const preseleccionDe = useRef(null);
  useEffect(() => {
    const clave = division?.id || "";
    if (!datos || guardado === undefined || preseleccionDe.current === clave) return;
    preseleccionDe.current = clave;
    const existen = new Set(otsBase.map((p) => p.id));
    const vistas = leerLocal(clavePlan(empresaId, division?.id, "vistas"));
    const conSemana = otsBase.filter((p) => semanaVencida(p, hoy) || (Array.isArray(vistas) && p.fecha_objetivo && !vistas.includes(p.id))).map((p) => p.id);
    const local = leerLocal(clavePlan(empresaId, division?.id, "ots"));
    const delPlan = new Set([...(guardado?.items || []), ...(guardado?.pendientes || [])].map((i) => String(i.ot)));
    const elegidas = Array.isArray(local) ? new Set([...local.filter((id) => existen.has(id)), ...conSemana])
      : delPlan.size ? new Set([...otsBase.filter((p) => delPlan.has(String(p.ot))).map((p) => p.id), ...conSemana])
        : preseleccion(otsBase);
    setElegidas(elegidas);
    if (Array.isArray(local)) guardarLocal(clavePlan(empresaId, division?.id, "ots"), [...elegidas]);
    guardarLocal(clavePlan(empresaId, division?.id, "vistas"), [...existen]);
    // El orden a mano: el de este navegador, salvo que el plan guardado sea más nuevo
    const orden = leerLocal(clavePlan(empresaId, division?.id, "orden"));
    const idDeOt = new Map(otsBase.map((p) => [String(p.ot), p.id]));
    const delGuardado = ordenDelPlan(guardado?.items).map((ot) => idDeOt.get(ot)).filter((id) => id != null);
    const planEsMasNuevo = delGuardado.length && (!orden?.at || String(guardado?.updated_at || guardado?.confirmado_at || "") > orden.at);
    setOrdenManual(planEsMasNuevo ? delGuardado : Array.isArray(orden?.ids) ? orden.ids : null);
  }, [datos, otsBase, division, guardado, empresaId, hoy]);
  const cambiarElegidas = (f) => setElegidas((s) => {
    const n = f(s);
    guardarLocal(clavePlan(empresaId, division?.id, "ots"), [...n]);
    return n;
  });

  // Escaneo de piezas, con el checkeo manual de cada OT en los procesos sin escaneo (141)
  const piezas = useMemo(() => piezasConManual(datos?.piezasEscaneo || [], datos?.proyectos || []), [datos]);
  const horas = useMemo(() => new Map(ots.map((p) => [p.id, horasOt(p, params, {
    modulosEtiquetas: datos?.modulos.get(String(p.ot)) || null, avance: datos?.avance, piezas,
  })])), [ots, params, datos, piezas]);
  const operarios = useMemo(() => operariosDePlanta(datos?.empleados, divisiones, division), [datos, divisiones, division]);
  // Plan día por día de las OT elegidas, en el orden de prioridad, desde hoy
  // hasta que terminan (se calcula un año de grilla)
  // Sin los feriados ni las vacaciones o ausencias aprobadas (12/11, parte 7)
  const ausencias = useMemo(() => ausenciasDe(datos?.solicitudes, operarios), [datos, operarios]);
  const feriados = useMemo(() => feriadosDe(params), [params]);
  const paradas = useMemo(() => maquinasParadas(datos?.maquinas, division), [datos, division]);
  const capacidadAnio = useMemo(() => capacidadPlanta(operarios, diasDesde(hoy, 366), { ausencias, feriados }), [operarios, hoy, ausencias, feriados]);
  // Solo las OT tildadas, en el orden de prioridad (un solo criterio, 29/10)
  const otsPlan = useMemo(() => ots.filter((p) => elegidas?.has(p.id)), [ots, elegidas]);
  // Fecha límite de producción (parte 45): la semana menos los días de instalación
  const limites = useMemo(() => new Map(ots.map((p) => [p.id, limiteProduccion(p, params, {
    modulosEtiquetas: datos?.modulos.get(String(p.ot)) || null, feriados: feriadosDe(params),
  })?.limite || null])), [ots, params, datos]);
  const trabajos = useMemo(() => otsPlan.map((p) => ({ ...horas.get(p.id), id: p.id, objetivo: limites.get(p.id) || null })), [otsPlan, horas, limites]);
  // El mismo cálculo que el Gantt de Proyectos (Tadeo, 29/10): horas de cada
  // día de la grilla de horarios y los armadores según los puestos
  const horasSemana = useMemo(() => horasSemanaDeGrilla(datos?.empleados, divisiones, params), [datos, divisiones, params]);
  const personal = useMemo(() => personalGantt(datos?.empleados, divisiones, params), [datos, divisiones, params]);
  const plan = useMemo(() => (trabajos.length ? planHorizonte({ trabajos, dias: capacidadAnio.porDia, params, base, modo, horasSemana, personal }) : null),
    [trabajos, capacidadAnio, params, base, modo, horasSemana, personal]);
  // Las tablas muestran lo que el plan pone en el período elegido (de hoy en adelante)
  const desdeVisible = per.desde > hoy ? per.desde : hoy;
  const yaPaso = per.hasta < hoy;
  // Con "Según fechas objetivo" se suman los días de horas extra que el plan pone en el período
  // (24/11: con las horas que el plan de verdad pone esos días, no todo el equipo el día entero)
  const extraPeriodo = base === "objetivo" && plan && !yaPaso ? plan.diasExtra.filter((d) => d.fecha >= desdeVisible && d.fecha <= per.hasta) : [];
  const diasExtraPeriodo = extraPeriodo.length;
  const horasExtraPeriodo = extraPeriodo.reduce((t, d) => t + d.horas, 0);
  const capacidad = useMemo(() => ({
    ...conHorasExtra(capacidadPlanta(operarios, yaPaso ? [] : diasDelPeriodo(desdeVisible, per.hasta), { ausencias, feriados }), diasExtraPeriodo, capacidadAnio.porDia, horasExtraPeriodo),
    paradas,
  }), [operarios, yaPaso, desdeVisible, per.hasta, diasExtraPeriodo, horasExtraPeriodo, capacidadAnio, ausencias, feriados, paradas]);
  const avisosCap = useMemo(() => (yaPaso ? [] : avisosCapacidad({
    operarios, ausencias, dias: diasDelPeriodo(desdeVisible, per.hasta), paradas, feriados,
    cantidades: { corte: params.maquinas_corte || 1, canteado: 1, mecanizado: params.maquinas_cnc || 1 },
  })), [yaPaso, operarios, ausencias, desdeVisible, per.hasta, paradas, feriados, params]);
  const carga = useMemo(() => ({
    ...cargaPeriodo({ ots: plan ? [trabajoDelPeriodo(plan.segmentos, desdeVisible, per.hasta, params.eficiencia)] : [], params, capacidad }),
    ots: ots.filter((p) => elegidas?.has(p.id)).map((p) => horas.get(p.id)),
  }), [plan, desdeVisible, per.hasta, params, capacidad, ots, elegidas, horas]);
  const valor = useMemo(() => (verPrecios ? valorizarPlan({
    ots: ots.filter((p) => elegidas?.has(p.id)).map((p) => ({ id: p.id, ot: p.ot, completo: horas.get(p.id).completo })),
    segmentos: plan?.segmentos, pendientes: plan?.pendientes, precios, estimadas, eficiencia: params.eficiencia, modo,
  }) : null), [verPrecios, ots, elegidas, horas, plan, precios, estimadas, params.eficiencia, modo]);

  if (error) return <div role="alert" className="text-sm text-gypi-red">{error}</div>;
  if (!datos || !elegidas) return <Cargando />;

  const faltan = parametrosFaltantes(params);
  // Tipo de proyecto a mano (139); vacío = vuelve al que sale de la descripción
  const cambiarTipo = async (p, valor) => {
    setAvisoTipo(null);
    try {
      await sb.patch(`proyectos?id=eq.${p.id}`, { tipo_proyecto: valor || null });
      setDatos((d) => ({ ...d, proyectos: d.proyectos.map((x) => (x.id === p.id ? { ...x, tipo_proyecto: valor || null } : x)) }));
    } catch (e) {
      setAvisoTipo(/tipo_proyecto/.test(String(e.message)) ? "Para cambiar el tipo a mano falta correr la migración 139 en Supabase." : `No se pudo cambiar el tipo: ${e.message}`);
    }
  };
  // ② Prioridad: se guarda en cada OT (137); si falla, vuelve a como estaba
  const sinColumnaPrioridad = datos.proyectos.length > 0 && !datos.proyectos.some((p) => "prioridad" in p);
  const aplicarPrioridad = async (antes, nueva) => {
    if (guardandoPrioridad.current) return;
    const cambios = cambiosPrioridad(antes, nueva);
    if (!cambios.length) return;
    const anterior = datos.proyectos;
    const porId = new Map(cambios.map((c) => [c.id, c.prioridad]));
    setDatos((d) => ({ ...d, proyectos: d.proyectos.map((p) => (porId.has(p.id) ? { ...p, prioridad: porId.get(p.id) } : p)) }));
    guardandoPrioridad.current = true;
    setAvisoPrioridad(null);
    try {
      await Promise.all(cambios.map((c) => sb.patch(`proyectos?id=eq.${c.id}`, { prioridad: c.prioridad })));
      setAvisoPrioridad("✅ Prioridad guardada");
    } catch (e) {
      setDatos((d) => ({ ...d, proyectos: anterior }));
      setAvisoPrioridad(`No se pudo guardar: ${e.message}`);
    } finally {
      guardandoPrioridad.current = false;
    }
  };
  // ⚡ Propone los números: el orden más eficiente de las tildadas, del 1 en adelante
  const ordenarEficiente = () => {
    const orden = ordenEficiente({ trabajos, dias: capacidadAnio.porDia, params, horasSemana, personal });
    const porId = new Map(otsPlan.map((p) => [p.id, p]));
    guardarOrden(null);
    aplicarPrioridad(otsPlan, orden.map((t, i) => ({ ...porId.get(t.id), prioridad: i + 1 })));
  };
  // Arrastrar o ▲▼ en ②: cambia el orden sin poner números
  const ordenarTildadas = (ids) => guardarOrden(conOrdenManual(ots, ids).map((p) => p.id));
  // Escribir un número: la OT va a ese lugar entre las numeradas y la lista vuelve a ordenarse por número y semana
  const numerar = (id, n) => {
    guardarOrden(null);
    aplicarPrioridad(otsPlan, numerarOt(otsPlan, id, n));
  };
  // Borrar prioridades (Tadeo, 29/10): todas las OT de la división quedan sin número y van por semana
  const conNumeroDivision = ots.filter((p) => Number.isInteger(p.prioridad) && p.prioridad > 0).length;
  const borrarPrioridades = async () => {
    const ok = await confirmar(`Se borra el número de prioridad de ${conNumeroDivision === 1 ? "1 OT" : `las ${conNumeroDivision} OT`} de ${division?.label || "la planta"}. Van a quedar ordenadas por semana de entrega. ¿Seguro?`,
      { title: "Borrar prioridades", confirmLabel: "Borrar", destructive: true });
    if (ok) { guardarOrden(null); aplicarPrioridad(ots, ots.map((p) => ({ ...p, prioridad: null }))); }
  };
  const tildar = (id) => cambiarElegidas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Arriba de todo las de semana vencida, después las tildadas
  const vencidasPrimero = (l) => [...l.filter((p) => semanaVencida(p, hoy)), ...l.filter((p) => !semanaVencida(p, hoy))];
  const visibles = vencidasPrimero(tildadasPrimero(buscarOts(ots, busca), elegidas));
  // Avisos (Tadeo, 27/10): OT tildadas sin precio y sin placas, fondos ni canto
  const tildadas = ots.filter((p) => elegidas.has(p.id));
  const sinPrecio = verPrecios ? tildadas.filter((p) => !precios.has(String(p.ot))) : [];
  const sinTiempos = tildadas.filter((p) => !(horas.get(p.id).completo > 0));

  return (
    <section aria-label="Carga de la planta">
      <AvisosOt sinTiempos={sinTiempos} sinPrecio={sinPrecio} />
      {base === "objetivo" && plan?.diasExtra.length > 0 && (
        <CartelHorasExtra dias={genteHorasExtra(plan.diasExtra, plan.segmentos, Math.max(0, ...(horasSemana || [])))} />
      )}

      {faltan.length > 0 && (
        <div role="alert" className="g-card mb-3 text-[13px]">
          <div className="text-gypi-red font-bold mb-1">Faltan parámetros</div>
          <div className="text-gypi-dim mb-2">Sin estos datos las horas salen en cero: {faltan.join(", ")}.</div>
          <button type="button" onClick={onParametros} className="g-btn g-btn-secondary">Cargar parámetros</button>
        </div>
      )}

      <div className="g-card mb-3" aria-label="Elegir OT">
        <button type="button" onClick={() => setListaAbierta(!listaAbierta)} aria-expanded={listaAbierta}
          className="w-full flex items-center gap-2 bg-transparent border-0 p-0 min-h-11 cursor-pointer text-left text-gypi-text">
          <span className="g-label flex-1">① OT para planificar · {elegidas.size === 1 ? "1 tildada" : `${elegidas.size} tildadas`} de {ots.length}</span>
          <span className="text-xs font-bold text-gypi-amber-ink">{listaAbierta ? "Cerrar ▲" : "Abrir ▼"}</span>
        </button>
        {listaAbierta && (
          <div className="mt-2">
        {enPausa > 0 && <div className="text-xs font-bold text-gypi-dim mb-2">⏸ {enPausa === 1 ? "1 OT está en pausa y no aparece" : `${enPausa} OT están en pausa y no aparecen`}: se reanudan desde el detalle de la OT.</div>}
        <div className="text-xs text-gypi-dim mb-2">Vienen tildadas las que tienen semana y las de semana vencida siempre (arriba de todo, en rojo); después se ven las tildadas. Destildá o sumá las que quieras. El tipo de proyecto sale de la descripción; si no es el correcto, cambialo.</div>
        {avisoTipo && <div role="alert" className="text-[13px] text-gypi-red mb-2">{avisoTipo}</div>}
        <div className="flex gap-2 mb-2 items-center">
          <input type="search" className="g-input flex-1 min-w-0" value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar OT, cliente o proyecto" aria-label="Buscar OT" />
        </div>
        <SeleccionarTodos etiqueta="las OT" total={visibles.length} elegidos={visibles.filter((p) => elegidas.has(p.id)).length}
          onTodos={() => cambiarElegidas((s) => new Set([...s, ...visibles.map((p) => p.id)]))}
          onNinguno={() => cambiarElegidas((s) => { const n = new Set(s); for (const p of visibles) n.delete(p.id); return n; })} />
        <div className="text-xs text-gypi-dim mb-2" role="status">
          {elegidas.size === 1 ? "1 OT tildada" : `${elegidas.size} OT tildadas`} de {ots.length}
          {busca.trim() ? ` · ${visibles.length === 1 ? "1 coincide" : `${visibles.length} coinciden`} con la búsqueda${visibles.length ? " (el botón tilda o destilda solo esas)" : ""}` : ""}
        </div>
        {busca.trim() && !visibles.length && <div className="text-[13px] text-gypi-dim mb-2">Ninguna OT coincide con “{busca.trim()}”.</div>}
        <ul className="list-none m-0 p-0 flex flex-col gap-1.5" aria-label="OT para planificar">
          {visibles.map((p) => {
            const h = horas.get(p.id);
            return (
              <li key={p.id} className="bg-gypi-surface rounded-xl p-2.5 border border-gypi-border">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input type="checkbox" className="mt-1 w-5 h-5" checked={elegidas.has(p.id)} onChange={() => tildar(p.id)} aria-label={`Planificar OT ${p.ot}`} />
                  <div className="flex-1 min-w-0">
                    <NombreOt proyecto={p} truncar className="block text-[14px]" />
                    {semanaVencida(p, hoy) && <div className="text-xs font-bold text-gypi-red" data-vencida>🔴 Semana vencida · {textoObjetivo(p)}</div>}
                    <div className="text-xs text-gypi-dim truncate">
                      {[textoObjetivo(p) || "sin semana", h.sinDatos ? "sin datos de la planilla" : `${(Math.round(h.placas * 10) / 10).toLocaleString("es-AR")} placas · ${(Math.round(h.mecanizados * 10) / 10).toLocaleString("es-AR")} mec. · ${(Math.round(h.gabinetes * 10) / 10).toLocaleString("es-AR")} gab.`, h.algunoDelMrp ? MARCA_MRP : null].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[13px] font-bold whitespace-nowrap">{fmtH(h.total / ((params.eficiencia || 100) / 100))}</div>
                    {verPrecios && (precios.has(String(p.ot))
                      ? <div className="text-xs text-gypi-dim whitespace-nowrap">{textoValorOt(precios.get(String(p.ot)), estimadas.has(String(p.ot)), fmtPesos)}</div>
                      : <div className="text-xs text-gypi-amber-ink font-bold whitespace-nowrap">sin valor</div>)}
                  </div>
                </label>
                <TipoOt proyecto={p} onCambiar={(v) => cambiarTipo(p, v)} />
                <div className="pl-[30px] mt-1.5">
                  <button type="button" className="bg-transparent border-none p-0 text-xs font-bold text-gypi-amber-ink cursor-pointer min-h-[44px]"
                    aria-expanded={manualAbierto === p.id} onClick={() => setManualAbierto(manualAbierto === p.id ? null : p.id)}>
                    ✍ Checkeo manual{normalizarAvanceManual(p.avance_manual).activo ? " (activo)" : ""} {manualAbierto === p.id ? "▲" : "▼"}
                  </button>
                  {manualAbierto === p.id && (
                    <div className="mt-1.5">
                      <AvanceManualOt proyecto={p} etapas={etapas} divisiones={divisiones} piezas={datos.piezasEscaneo}
                        onGuardado={(v) => setDatos((d) => ({ ...d, proyectos: d.proyectos.map((x) => (x.id === p.id ? { ...x, avance_manual: v } : x)) }))} />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
          </div>
        )}
      </div>

      <PrioridadTildadas ots={otsPlan} sinColumna={sinColumnaPrioridad} aviso={avisoPrioridad}
        onAplicar={(nueva) => aplicarPrioridad(otsPlan, nueva)} onOrdenar={ordenarTildadas} onNumero={numerar} onEficiente={ordenarEficiente}
        onBorrar={borrarPrioridades} conNumeroDivision={conNumeroDivision}
        modo={modoEmpresa} hoy={hoy} onSemana={(c) => setDatos((d) => ({ ...d, proyectos: d.proyectos.map((p) => (p.id === c.id ? { ...p, ...c } : p)) }))}
        abierta={prioridadAbierta} onAbrir={setPrioridadAbierta} />
      {ConfirmDialog}

      <div className="g-label mb-1.5">③ Carga de la planta</div>
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        {TIPOS.map((t) => <Chip key={t.id} active={tipo === t.id} onClick={() => { setTipo(t.id); setPaso(0); }}>{t.label}</Chip>)}
      </div>
      <div className="flex items-center gap-2 mb-3">
        <button type="button" aria-label="Período anterior" onClick={() => setPaso(paso - 1)} className="min-w-[44px] min-h-[44px] bg-gypi-surface border border-gypi-border rounded-xl cursor-pointer text-gypi-text">◀</button>
        <div className="flex-1 text-center font-heading font-bold">{textoPeriodo(per)}</div>
        <button type="button" aria-label="Período siguiente" onClick={() => setPaso(paso + 1)} className="min-w-[44px] min-h-[44px] bg-gypi-surface border border-gypi-border rounded-xl cursor-pointer text-gypi-text">▶</button>
      </div>

      <div className="g-card mb-3" aria-label="Resultado">
        <div className="font-heading text-lg font-bold mb-1">
          {!carga.ots.length ? "Elegí las OT que querés planificar" : yaPaso ? "Ese período ya pasó" : `El plan usa ${carga.uso == null ? "—" : `${Math.round(carga.uso * 100)} %`} de las horas de la gente`}
        </div>
        {!yaPaso && carga.ots.length > 0 && (
          <div className="text-xs text-gypi-dim mb-1">Lo que el plan pone del {fechaCorta(desdeVisible)} al {fechaCorta(per.hasta)}. El plan sigue hasta que terminan todas las OT; la semana o el mes de arriba solo eligen qué parte se ve acá. Si las OT llegan a su fecha lo dice el paso ④.</div>
        )}
        <div className="text-[13px] text-gypi-dim mb-2">
          {carga.ots.length === 1 ? "1 OT elegida" : `${carga.ots.length} OT elegidas`} · {capacidad.personas === 1 ? "1 operario" : `${capacidad.personas} operarios`} de {division?.label || "la planta"} · eficiencia {params.eficiencia ?? "—"} %
        </div>
        <div className="grid grid-cols-2 gap-2 mb-2">
          <Dato label="Horas que usa el plan" valor={fmtH(carga.necesarias)} />
          <Dato label="Horas de la planta" valor={fmtH(carga.disponibles)} />
        </div>
        {avisosCap.length > 0 && (
          <div role="status" aria-label="Lo que baja la capacidad" className="rounded-lg border border-gypi-amber bg-gypi-amber/10 p-2 mb-2 text-[13px]">
            <div className="font-semibold text-gypi-amber-ink mb-0.5">⚠ La capacidad ya descuenta:</div>
            <ul className="m-0 pl-4">{avisosCap.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        {capacidad.horasExtra > 0 && (
          <div className="text-[13px] text-gypi-amber-ink mb-1">Las horas de la planta incluyen {fmtH(capacidad.horasExtra)} de horas extra en este período ({capacidad.diasExtra === 1 ? "1 día" : `${capacidad.diasExtra} días`}) que el plan pone para llegar a las fechas.</div>
        )}
        {!yaPaso && carga.cuello && carga.ots.length > 0 && <FrenoDelPlan carga={carga} params={params} />}
      </div>

      <div className="g-card mb-3" aria-label="Horas de máquina">
        <div className="g-label mb-1">🏭 Máquinas</div>
        <div className="text-xs text-gypi-dim mb-2">
          Cada máquina puede trabajar las horas en que la planta está abierta ({fmtH(capacidad.maquina)} en el período, del primero que entra al último que sale) × la cantidad de máquinas.
        </div>
        <table className="w-full text-[13px]">
          <thead><tr className="text-gypi-dim text-left"><th className="font-normal">Máquina</th><th className="font-normal text-right">Necesita</th><th className="font-normal text-right">Disponible</th><th className="font-normal text-right">Resultado</th></tr></thead>
          <tbody>
            {carga.maquinas.map((m) => {
              const dif = m.disponibles - m.necesarias;
              return (
                <tr key={m.id} className="border-t border-gypi-border">
                  <td className="py-1.5">{m.nombre}{m.cantidad > 1 ? ` (${m.cantidad})` : ""}{m.paradas > 0 && <span className="block text-xs text-gypi-red">{m.paradas === 1 ? "1 parada" : `${m.paradas} paradas`}</span>}</td>
                  <td className="text-right">{fmtH(m.necesarias)}</td>
                  <td className="text-right">{fmtH(m.disponibles)}</td>
                  <td className={`text-right font-bold ${dif < -0.05 ? "text-gypi-red" : "text-gypi-green"}`}>{dif < -0.05 ? `Faltan ${fmtH(-dif)}` : `Libres ${fmtH(dif)}`}</td>
                </tr>
              );
            })}
            {/* Armado también es una fila: una OT a la vez con hasta N armadores (24/11) */}
            <tr className="border-t border-gypi-border">
              <td className="py-1.5">Armado<span className="block text-xs text-gypi-dim">hasta {carga.armado.personas === 1 ? "1 persona" : `${carga.armado.personas} personas`} a la vez</span></td>
              <td className="text-right">{fmtH(carga.armado.necesarias)}</td>
              <td className="text-right">{fmtH(carga.armado.disponibles)}</td>
              <td className={`text-right font-bold ${carga.armado.extra > 0.05 ? "text-gypi-red" : "text-gypi-green"}`}>{carga.armado.extra > 0.05 ? `Faltan ${fmtH(carga.armado.extra)}` : `Libres ${fmtH(carga.armado.disponibles - carga.armado.necesarias)}`}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="g-card mb-3" aria-label="Horas de gente">
        <div className="g-label mb-1">👷 Gente</div>
        <div className="text-xs text-gypi-dim mb-2">
          Los operarios de producción se reparten entre etapas (el que no tiene trabajo en su máquina pasa a Armado; los de Otra línea no cuentan), así que se suma todo y se compara con las horas de los turnos de {capacidad.personas === 1 ? "1 operario" : `${capacidad.personas} operarios`}. En la canteadora con 2 personas cuenta el doble de horas que la máquina.
        </div>
        <table className="w-full text-[13px]">
          <tbody>
            {Object.values(carga.porEtapa).map((e) => (
              <tr key={e.id} className="border-t border-gypi-border first:border-t-0">
                <td className="py-1.5">{e.nombre}</td>
                <td className="text-right">{fmtH(e.gente)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-gypi-border font-bold">
              <td className="py-1.5">Necesita</td>
              <td className="text-right">{fmtH(carga.necesarias)}</td>
            </tr>
            <tr>
              <td className="py-1.5">Disponible</td>
              <td className="text-right">{fmtH(carga.disponibles)}</td>
            </tr>
            <tr className={`font-bold ${carga.extra > 0 ? "text-gypi-red" : "text-gypi-green"}`}>
              <td className="py-1.5">Resultado</td>
              <td className="text-right">{carga.extra > 0 ? `Faltan ${fmtH(carga.extra)}` : `Libres ${fmtH(carga.disponibles - carga.necesarias)}`}</td>
            </tr>
          </tbody>
        </table>
        <div className="text-xs text-gypi-dim mt-2">Horas de reloj, con la eficiencia ya aplicada.</div>
      </div>

      <div className="g-card mb-3" aria-label="Plan automático">
        <div className="g-label mb-2">④ Plan y confirmar</div>
        <EstadoGuardado guardado={guardado} faltaMigracion={faltaMigracion} empleados={datos.empleados} />
        <div className="text-[13px] text-gypi-dim mb-2">Gypi programa solo las OT tildadas, en el orden del paso ②, desde hoy hasta que terminan: en cada OT Corte → Canteado → Mecanizado → Armado, por cada máquina una OT a la vez y Armado con los armadores. Es el mismo cálculo del Gantt de Proyectos: al confirmar, ahí ves cómo quedó.</div>
        <div className="flex gap-2 flex-wrap mb-1" role="group" aria-label="Armar el plan según">
          <Chip active={base === "capacidad"} onClick={() => setBase("capacidad")}>🏭 Según capacidad de la planta</Chip>
          <Chip active={base === "objetivo"} onClick={() => setBase("objetivo")}>📅 Según fechas objetivo (SEMANA)</Chip>
        </div>
        <div className="text-xs text-gypi-dim mb-2">
          {base === "objetivo"
            ? "Cada OT tiene que terminar antes de su fecha límite (la semana de entrega menos los días de instalación): si no llega, Gypi suma horas extra antes (primero sábados, después domingos) y te dice cuántas hacen falta por semana. El orden de las OT no cambia."
            : "Solo el horario normal: cada OT sale con la fecha en que terminaría, y se marcan las que terminan después de su fecha límite. El orden de las OT no cambia."}
        </div>
        {plan && plan.desde && <ResumenHorizonte plan={plan} base={base} modo={modo} ots={otsPlan} />}
        {plan && (
          <>
            <FinDeCadaOt plan={plan} ots={otsPlan} limites={limites} />
            {!faltaMigracion && plan.segmentos.length > 0 && (
              <GuardarPlan cuerpo={(estado) => cuerpoPlan({ per: { tipo: "horizonte", desde: plan.desde, hasta: plan.hasta }, plan, division, ots: otsPlan, estado })}
                confirmado={guardado?.estado === "confirmado"} onGuardado={setGuardado} onFaltaMigracion={() => setFaltaMigracion(true)} />
            )}
          </>
        )}
      </div>

      {valor && <Valorizacion valor={valor} conPlan={!!plan} per={per} />}

    </section>
  );
}

// 💲 Valorización (142): precio de las OT tildadas y lo que el plan fabrica,
// por semana o por mes según cómo se ve la planificación (Tadeo, 27/10): el
// valor del período que se está viendo, el de cada semana o mes, y el total.
function Valorizacion({ valor, conPlan, per }) {
  const fila = (key, label, v, { fuerte = false, actual = false } = {}) => (
    <tr key={key} aria-current={actual ? "true" : undefined}
      className={`border-t border-gypi-border first:border-t-0 ${actual ? "bg-gypi-amber/15" : ""}`}>
      <td className={`py-1 pr-2 ${fuerte || actual ? "font-bold" : ""}`}>{label}</td>
      <td className={`py-1 pl-2 text-right whitespace-nowrap ${fuerte || actual ? "font-bold" : ""}`}>{fmtPesos(v)}</td>
    </tr>
  );
  const porMes = per.tipo === "mes";
  const filas = porMes
    ? valor.porMes.map((m) => ({ key: m.mes, label: nombreMes(m.mes), valor: m.valor, actual: m.mes === per.desde.slice(0, 7) }))
    : valor.porSemana.map((s) => ({ key: s.desde, label: `Semana del ${fechaCorta(s.desde)}`, valor: s.valor, actual: s.desde === per.desde }));
  const delPeriodo = filas.find((f) => f.actual)?.valor || 0;
  return (
    <div className="g-card mb-3" aria-label="Valorización">
      <div className="g-label mb-1">💲 Valorización</div>
      <div className="flex items-baseline gap-2 mb-1">
        <div className="text-[13px] flex-1">OT tildadas con valor: {valor.conPrecio}</div>
        <div className="font-heading text-lg font-bold">{fmtPesos(valor.total)}</div>
      </div>
      {valor.estimadas > 0 && <div className="text-xs text-gypi-dim mb-1">De eso, ≈ {fmtPesos(valor.totalEstimado)} es estimado: {valor.estimadas === 1 ? "1 OT no tiene" : `${valor.estimadas} OT no tienen`} PRECIO en el Plan y se valoriza{valor.estimadas === 1 ? "" : "n"} por sus materiales.</div>}
      {valor.sinPrecio > 0 && <div className="text-xs text-gypi-dim mb-1">{valor.sinPrecio === 1 ? "1 OT tildada no tiene" : `${valor.sinPrecio} OT tildadas no tienen`} PRECIO en el Plan ni materiales para estimar su valor.</div>}
      {!conPlan ? (
        <div className="text-xs text-gypi-dim">Tildá OT para ver cuánto se fabrica cada {porMes ? "mes" : "semana"}.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 my-2">
            <div className="bg-gypi-surf-hi rounded-xl p-2.5" aria-label="Valor del período">
              <div className="text-xs text-gypi-dim">{textoPeriodo(per)}</div>
              <div className="text-base font-bold">{fmtPesos(delPeriodo)}</div>
            </div>
            <div className="bg-gypi-surf-hi rounded-xl p-2.5" aria-label="Total del plan">
              <div className="text-xs text-gypi-dim">Total del plan</div>
              <div className="text-base font-bold">{fmtPesos(valor.enPlan)}</div>
            </div>
          </div>
          <div className="text-xs text-gypi-dim mb-1">Cada OT reparte su valor según las horas que el plan pone en cada {porMes ? "mes" : "semana"}. Con ◀ ▶ arriba cambiás {porMes ? "el mes" : "la semana"} que se ve.</div>
          <table className="w-full text-[13px] mb-2" aria-label={porMes ? "Valorización por mes" : "Valorización por semana"}>
            <tbody>
              {filas.map((f) => fila(f.key, f.label, f.valor, { actual: f.actual }))}
              {fila("total", "Total del plan", valor.enPlan, { fuerte: true })}
            </tbody>
          </table>
          {(valor.pasa > 0.5 || valor.hecho > 0.5 || valor.sinHoras > 0.5) && (
            <table className="w-full text-[13px]">
              <tbody>
                {valor.pasa > 0.5 && fila("pasa", "No entra en el próximo año", valor.pasa)}
                {valor.hecho > 0.5 && fila("hecho", "Ya fabricado antes", valor.hecho)}
                {valor.sinHoras > 0.5 && fila("sin", "Sin horas para repartir (faltan datos de la planilla)", valor.sinHoras)}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

// ⚠ Avisos de la planificación: cuántas OT tildadas no tienen PRECIO (solo
// para quien ve precios) y cuántas no tienen placas, fondos ni canto en la
// planilla (sin eso no se calculan sus tiempos). Cada aviso abre la lista.
function AvisosOt({ sinTiempos, sinPrecio }) {
  const [abierto, setAbierto] = useState(null);
  const avisos = [
    { id: "tiempos", lista: sinTiempos, texto: (n) => `${n === 1 ? "1 OT tildada no tiene" : `${n} OT tildadas no tienen`} placas, fondos ni canto: sin eso no se calculan sus tiempos y no entran en el plan.` },
    { id: "precio", lista: sinPrecio, texto: (n) => `${n === 1 ? "1 OT tildada no tiene" : `${n} OT tildadas no tienen`} PRECIO en el Plan de trabajo ni materiales para estimarlo: no suman a la valorización.` },
  ].filter((a) => a.lista.length);
  if (!avisos.length) return null;
  return (
    <div role="alert" aria-label="Avisos de la planificación" className="g-card mb-3 border-gypi-amber/60 bg-gypi-amber/10">
      {avisos.map((a) => (
        <div key={a.id} className="text-[13px] mb-1.5 last:mb-0" data-aviso={a.id}>
          <div className="flex items-start gap-2">
            <span aria-hidden="true">⚠️</span>
            <div className="flex-1"><b>{a.texto(a.lista.length)}</b></div>
            <button type="button" className="bg-transparent border-none p-0 text-xs font-bold text-gypi-amber-ink cursor-pointer min-h-[44px] whitespace-nowrap"
              aria-expanded={abierto === a.id} onClick={() => setAbierto(abierto === a.id ? null : a.id)}>
              {abierto === a.id ? "Ocultar ▲" : "Ver cuáles ▼"}
            </button>
          </div>
          {abierto === a.id && (
            <ul className="list-none m-0 mt-1 pl-6 p-0 text-xs">
              {a.lista.map((p) => <li key={p.id}>{textoOt(p)}</li>)}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

function TipoOt({ proyecto, onCambiar }) {
  const { id, manual } = tipoDeOt(proyecto);
  const automatico = manual ? tipoDeOt({ descripcion: proyecto.descripcion }).id : id;
  return (
    <div className="flex items-center gap-2 mt-1.5 pl-[30px]">
      <label htmlFor={`tipo-${proyecto.id}`} className="text-xs text-gypi-dim whitespace-nowrap">Tipo</label>
      <select id={`tipo-${proyecto.id}`} aria-label={`Tipo de proyecto de la OT ${proyecto.ot}`} className="g-input flex-1 min-w-0"
        value={manual ? id : ""} onChange={(e) => onCambiar(e.target.value)}>
        <option value="">{automatico ? `${nombreTipo(automatico)} (automático)` : "Sin tipo (sin descripción)"}</option>
        {TIPOS_PROYECTO.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
      </select>
    </div>
  );
}

const nombreDia = (f) => new Date(`${f}T00:00:00Z`).toLocaleDateString("es-AR", { weekday: "short", timeZone: "UTC" });

function textoTarde(t) {
  const semana = t.objetivo ? `su fecha límite era el ${fechaCorta(t.objetivo)}` : "";
  if (t.motivo === "sin_capacidad") return "no entra en el próximo año con la gente cargada";
  if (t.motivo === "atrasada") return `${semana}${t.fin ? `; termina el ${fechaCorta(t.fin)}` : ""}`;
  const hasta = `fecha límite el ${fechaCorta(t.objetivo)}`;
  if (t.motivo === "no_llega") return `${hasta}; ni con sábados y domingos llega: termina el ${fechaCorta(t.fin)}`;
  return `${hasta}; termina el ${fechaCorta(t.fin)}`;
}

const cuantas = (n) => (n === 1 ? "1 OT" : `${n} OT`);
const personasTxt = (n) => (n === 1 ? "1 persona" : `${n} personas`);

/**
 * Cartel de horas extra, arriba de todo (Tadeo, 24/11: "debe resaltarse esa
 * necesidad para que visualmente se entienda rápido"): cada día extra con
 * cuántas personas y en qué proceso.
 */
function CartelHorasExtra({ dias }) {
  const total = dias.reduce((t, d) => t + d.horas, 0);
  return (
    <div role="alert" aria-label="Horas extra necesarias" className="rounded-xl border-2 border-gypi-red bg-gypi-red/10 p-3 mb-3">
      <div className="font-heading text-lg font-bold text-gypi-red mb-1">⏱ Hacen falta {fmtH(total)} de horas extra</div>
      <div className="text-[13px] text-gypi-dim mb-2">Para que las OT lleguen a su fecha límite, en {dias.length === 1 ? "1 día" : `${dias.length} días`} que hoy no se trabajan:</div>
      <ul className="list-none m-0 p-0 text-[14px]">
        {dias.map((d) => (
          <li key={d.fecha} className="py-1 border-t border-gypi-red/30 first:border-t-0">
            <b>{nombreDia(d.fecha)} {fechaCorta(d.fecha)}</b>: {personasTxt(d.personas)}, {fmtH(d.horas)}
            <span className="block text-[13px]">{d.procesos.map((x) => `${x.personas} en ${x.nombre} (${fmtH(x.horas)})`).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Qué frena el plan en el período (Tadeo, 24/11): lo más ocupado entre cada
 * máquina, Armado y la gente. Si la gente tiene horas libres pero otra cosa
 * está llena, lo dice: sumar gente no hace llegar más OT.
 */
function FrenoDelPlan({ carga, params }) {
  const c = carga.cuello;
  const pct = (u) => (Number.isFinite(u) ? `${Math.round(u * 100)} %` : "sin horas disponibles");
  const porque = c.id === "armado"
    ? `${carga.armado.ots > 1 ? `hasta ${carga.armado.ots} OT a la vez` : "va de a una OT por vez"}, con hasta ${carga.armado.personas === 1 ? "1 armador" : `${carga.armado.personas} armadores`} en total`
    : c.id === "gente" ? "no alcanzan las horas de los operarios"
      : `cada máquina hace una OT a la vez${carga.maquinas.find((m) => m.id === c.id)?.cantidad > 1 ? ` (hay ${carga.maquinas.find((m) => m.id === c.id).cantidad})` : ""}`;
  const libres = Math.max(0, carga.disponibles - carga.necesarias);
  const genteTraba = c.id !== "gente" && carga.uso != null && Number.isFinite(c.uso) && c.uso - carga.uso > 0.15 && libres > 0.5;
  return (
    <div className="rounded-lg border border-gypi-border p-2 mt-1 text-[13px]" aria-label="Lo que frena el plan">
      <div>🔻 Lo que frena el plan: <b>{c.nombre}</b> ({pct(c.uso)} ocupado): {porque}.</div>
      {genteTraba && (
        <div className="text-gypi-dim mt-1">
          La gente tiene {fmtH(libres)} libres, pero no se pueden usar para adelantar OT: el plan va en fila (Corte → Canteado → Mecanizado → Armado, una OT a la vez en cada máquina). Para que lleguen más OT hay que destrabar {c.nombre}{c.id === "armado" ? ` (por ejemplo, en ⚙ Parámetros subir el máximo de armadores por OT, hoy ${params.max_armadores_ot || 1}, o las OT a la vez en Armado, hoy ${params.ots_armado_paralelo || 1})` : ""}, no sumar gente.
        </div>
      )}
    </div>
  );
}

// Resumen de todo el plan: hasta cuándo va, horas extra por semana (según
// fechas objetivo) y las OT que no llegan a su semana.
function ResumenHorizonte({ plan, base, modo, ots = [] }) {
  const porId = new Map(ots.map((p) => [p.id, p]));
  const horasExtra = plan.diasExtra.reduce((t, d) => t + d.horas, 0);
  const dias = (Date.parse(`${plan.hasta}T00:00:00Z`) - Date.parse(`${plan.desde}T00:00:00Z`)) / 86400000 + 1;
  const semanas = Math.ceil(dias / 7);
  const vencidas = plan.tarde.filter((t) => t.motivo === "atrasada");
  const noLlegan = plan.tarde.filter((t) => t.motivo !== "atrasada");
  return (
    <div className="mb-2 text-[13px]" aria-label="Resumen del plan">
      {plan.segmentos.length > 0 && (
        <div className="mb-2">🗓 El plan va del <b>{fechaCorta(plan.desde)}</b> al <b>{fechaCorta(plan.hasta)}</b> ({semanas === 1 ? "1 semana" : `${semanas} semanas`}).</div>
      )}
      {base === "objetivo" && plan.diasExtra.length > 0 && (
        <div className="mb-2" aria-label="Horas extra por semana">
          <div className="font-bold text-gypi-red mb-1">⏱ Horas extra en todo el plan (todas las semanas): {fmtH(horasExtra)}</div>
          <ul className="list-none m-0 p-0">
            {plan.extraPorSemana.map((s) => (
              <li key={s.desde}>
                Semana del {fechaCorta(s.desde)}: <b>{fmtH(s.horas)}</b>
                <span className="text-gypi-dim"> ({plan.diasExtra.filter((d) => inicioDeSemana(d.fecha, modo) === s.desde).map((d) => `${nombreDia(d.fecha)} ${fechaCorta(d.fecha)}`).join(", ")})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!plan.tarde.length && plan.segmentos.length > 0 && (
        <div className="font-bold text-gypi-green mb-2">
          {base === "capacidad" ? "✅ Con el horario normal todas las OT llegan a su fecha límite." : plan.diasExtra.length ? "✅ Con esas horas extra todas las OT llegan a su fecha límite." : "✅ Todas las OT llegan a su fecha límite sin horas extra."}
        </div>
      )}
      {/* Las que ya estaban vencidas, aparte (Tadeo, 24/11): ninguna hora extra las salva */}
      {noLlegan.length > 0 && (
        <div className="mb-2" aria-label="OT que no llegan a su fecha límite">
          <div className="font-bold text-gypi-red mb-1">{base === "capacidad" ? `🔴 ${cuantas(noLlegan.length)} ${noLlegan.length === 1 ? "termina" : "terminan"} después de su fecha límite` : `🔴 ${cuantas(noLlegan.length)} no ${noLlegan.length === 1 ? "llega" : "llegan"} a su fecha límite`}</div>
          <ul className="list-none m-0 p-0">
            {noLlegan.map((t) => <li key={t.id} className="text-gypi-red-ink">{textoOt(porId.get(t.id) || t)}: {textoTarde(t)}</li>)}
          </ul>
        </div>
      )}
      {vencidas.length > 0 && (
        <div className="mb-2" aria-label="OT ya vencidas">
          <div className="font-bold text-gypi-red mb-1">⚫ {cuantas(vencidas.length)} ya {vencidas.length === 1 ? "tenía" : "tenían"} la fecha límite vencida antes de hoy</div>
          <div className="text-xs text-gypi-dim mb-1">No hay horas extra que las hagan llegar: conviene ponerles fecha nueva o terminarlas primero.</div>
          <ul className="list-none m-0 p-0">
            {vencidas.map((t) => <li key={t.id} className="text-gypi-red-ink">{textoOt(porId.get(t.id) || t)}: {textoTarde(t)}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function FinDeCadaOt({ plan, ots, limites }) {
  const fin = (id) => plan.finPorOt.get(id);
  const pendiente = new Set(plan.pendientes.map((p) => p.id));
  return (
    <ul className="list-none m-0 p-0 mt-2 text-xs text-gypi-dim" aria-label="Fin de cada OT">
      {ots.filter((p) => fin(p.id)).map((p) => (
        pendiente.has(p.id)
          ? <li key={p.id}>{textoOt(p)} avanza hasta el {fechaCorta(fin(p.id))} y no termina en el próximo año</li>
          : <li key={p.id}>{textoOt(p)} termina el {fechaCorta(fin(p.id))}{limites.get(p.id) && fin(p.id) > limites.get(p.id) ? ` · después de su fecha límite (${fechaCorta(limites.get(p.id))})` : ""}</li>
      ))}
    </ul>
  );
}

const fechaHora = (iso) => new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

function EstadoGuardado({ guardado, faltaMigracion, empleados }) {
  if (faltaMigracion) return <div role="alert" className="text-[13px] text-gypi-red mb-2">Para guardar el plan falta correr la migración 138 en Supabase.</div>;
  if (!guardado) return null;
  const nombre = (id) => (empleados || []).find((e) => e.id === id)?.nombre;
  if (guardado.estado === "confirmado") {
    const quien = nombre(guardado.confirmado_por);
    return (
      <div role="status" className="text-[13px] font-bold text-gypi-green mb-2">
        ✅ Plan confirmado{guardado.confirmado_at ? ` el ${fechaHora(guardado.confirmado_at)}` : ""}{quien ? ` por ${quien}` : ""}. La planta lo ve en 📅 Plan de la semana.
      </div>
    );
  }
  return <div role="status" className="text-[13px] text-gypi-amber-ink font-bold mb-2">📝 Hay un borrador guardado{guardado.updated_at ? ` (${fechaHora(guardado.updated_at)})` : ""}. La planta todavía no lo ve.</div>;
}

function GuardarPlan({ cuerpo, confirmado, onGuardado, onFaltaMigracion }) {
  const [enviando, setEnviando] = useState(null);
  const [error, setError] = useState(null);
  const guardar = async (estado) => {
    setEnviando(estado); setError(null);
    try {
      const r = await apiFetch("/api/planificacion", { method: "POST", body: JSON.stringify(cuerpo(estado)) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 409) onFaltaMigracion();
      if (!r.ok) throw new Error(d.error || "No se pudo guardar el plan.");
      onGuardado(d.plan);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(null);
    }
  };
  return (
    <div className="mt-3">
      {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => guardar("borrador")} disabled={!!enviando} className="g-btn g-btn-secondary">
          {enviando === "borrador" ? "Guardando…" : confirmado ? "Volver a borrador" : "Guardar borrador"}
        </button>
        <button type="button" onClick={() => guardar("confirmado")} disabled={!!enviando} className="g-btn g-btn-primary">
          {enviando === "confirmado" ? "Confirmando…" : confirmado ? "Confirmar de nuevo" : "Confirmar plan"}
        </button>
      </div>
      <div className="text-xs text-gypi-dim mt-1">El borrador lo ve solo gerencia. Al confirmar, la planta ve qué OT y qué etapa toca cada día. Confirmar reemplaza, desde hoy, el plan confirmado anterior.</div>
    </div>
  );
}

function Dato({ label, valor }) {
  return (
    <div className="bg-gypi-surf-hi rounded-xl p-2.5">
      <div className="text-xs text-gypi-dim">{label}</div>
      <div className="text-base font-bold">{valor}</div>
    </div>
  );
}

// ─── Prioridad ──────────────────────────────────────────────────────────────

/**
 * Número de prioridad que se escribe a mano (Tadeo, 28/10): al salir de la
 * casilla o con Enter, la OT pasa a ese lugar; vacía, se le quita la prioridad.
 */
function NumeroPrioridad({ p, total, disabled, onNumero, onQuitar }) {
  const [texto, setTexto] = useState(p.prioridad ? String(p.prioridad) : "");
  const confirmar = () => {
    const n = Number(texto);
    if (!texto.trim()) { if (p.prioridad) onQuitar(); return; }
    if (!Number.isInteger(n) || n < 1) { setTexto(p.prioridad ? String(p.prioridad) : ""); return; }
    if (n !== p.prioridad) onNumero(Math.min(n, total));
  };
  return (
    <input type="number" inputMode="numeric" min={1} max={total} value={texto} disabled={disabled}
      onChange={(e) => setTexto(e.target.value)} onBlur={confirmar}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      aria-label={`Prioridad de la OT ${p.ot}`} placeholder="—"
      className={`g-input w-[64px] shrink-0 text-center text-[14px] font-bold ${p.prioridad ? "text-gypi-amber-ink" : "text-gypi-dim"}`} />
  );
}

/**
 * ② Prioridad de las OT tildadas (Tadeo, 29/10: solo las tildadas). Arrastrar
 * o ▲▼ cambia el orden sin poner números (onOrdenar); el número lo pone solo
 * quien lo escribe (onNumero) o ⚡, que propone los del orden más eficiente.
 * Sin número ni orden a mano, van por fecha objetivo.
 */
function PrioridadTildadas({ ots, sinColumna, aviso, onAplicar, onOrdenar, onNumero, onEficiente, onBorrar, conNumeroDivision = 0, modo, hoy, onSemana, abierta = true, onAbrir = () => {} }) {
  const [arrastre, setArrastre] = useState(null);
  // Buscador (Tadeo, 29/10): filtra lo que se ve; los lugares siguen siendo los de toda la lista
  const [busca, setBusca] = useState("");
  const lista = useMemo(() => {
    let n = 0;
    return ots.map((p) => (Number.isInteger(p.prioridad) && p.prioridad > 0 ? { ...p, prioridad: ++n } : { ...p, prioridad: null }));
  }, [ots]);
  const aplicar = (nueva) => onAplicar(nueva);
  const mover = (desde, hasta) => {
    const ids = lista.map((p) => p.id);
    const [x] = ids.splice(desde, 1);
    ids.splice(hasta, 0, x);
    onOrdenar(ids);
  };

  // Arrastrar con el dedo o el mouse desde la manija ⠿
  const filtrando = busca.trim() !== "";
  const visibles = new Set(buscarOts(lista, busca).map((p) => p.id));
  const empezar = (e, i) => {
    if (sinColumna || filtrando) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastre({ desde: i, sobre: i });
  };
  const moverPuntero = (e) => {
    if (!arrastre || typeof document === "undefined" || !document.elementFromPoint) return;
    const fila = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-fila]");
    const i = fila ? Number(fila.getAttribute("data-fila")) : null;
    if (i != null && i !== arrastre.sobre) setArrastre({ ...arrastre, sobre: i });
  };
  const soltar = () => {
    if (!arrastre) return;
    const { desde, sobre } = arrastre;
    setArrastre(null);
    if (desde !== sobre) mover(desde, sobre);
  };

  const conNumero = lista.filter((p) => p.prioridad > 0).length;
  return (
    <section aria-label="Prioridad de las OT" className="g-card mb-3">
      {/* Se puede achicar (Tadeo, 24/11: "ocupa mucho espacio"); se recuerda en este navegador */}
      <button type="button" onClick={() => onAbrir(!abierta)} aria-expanded={abierta}
        className="w-full flex items-center gap-2 bg-transparent border-0 p-0 min-h-11 cursor-pointer text-left text-gypi-text">
        <span className="g-label flex-1">② Prioridad de las tildadas · {lista.length === 1 ? "1 OT" : `${lista.length} OT`}</span>
        <span className="text-xs font-bold text-gypi-amber-ink">{abierta ? "Cerrar ▲" : "Abrir ▼"}</span>
      </button>
      {aviso && !abierta && <div role="status" className="text-[13px] text-gypi-dim mt-1">{aviso}</div>}
      {abierta && (
      <div className="mt-1">
      <div className="text-[13px] text-gypi-dim mb-2 leading-normal">
        Arrastrá las OT desde ⠿ o usá ▲▼ para cambiar el orden: no les pone número. El número lo ponés vos escribiéndolo (la 1 es la más urgente) o ⚡; al escribir uno, la lista vuelve a ordenarse por número y, sin número, por semana de entrega (la SEMANA del Plan de trabajo, que podés cambiar acá y pasa a la planilla). Es el único orden que usa el plan. 🧹 Borrar prioridades saca los números de todas las OT de la división.
      </div>
      {sinColumna && <div role="alert" className="text-[13px] text-gypi-red mb-2">Para ordenar las OT falta correr la migración 137 en Supabase.</div>}
      {aviso && <div role="status" className="text-[13px] text-gypi-dim mb-2">{aviso}</div>}
      {!lista.length ? (
        <div className="text-sm text-gypi-dim py-3 text-center">Tildá en ① las OT que querés planificar.</div>
      ) : (
        <>
          <div className="flex gap-2 mb-1">
            <button type="button" onClick={onEficiente} disabled={sinColumna || lista.length < 2} className="g-btn g-btn-secondary flex-1">⚡ Ordenar de la forma más eficiente</button>
            <button type="button" onClick={onBorrar} disabled={sinColumna || !conNumeroDivision} className="g-btn g-btn-secondary flex-1">🧹 Borrar prioridades</button>
          </div>
          <div className="text-xs text-gypi-dim mb-2">
            Pone los números por vos (después los podés cambiar): arranca por la semana de entrega más cercana (las sin semana van al final) y prueba cambiar de lugar las OT vecinas. Se queda con el cambio si, con el horario normal, 1) llegan más OT a su semana; si empatan, 2) suman menos días de atraso; si empatan, 3) terminan todas antes.
          </div>
          <input type="search" className="g-input w-full mb-1" value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar OT, cliente u obra" aria-label="Buscar en la prioridad" />
          {filtrando && (
            <div className="text-xs text-gypi-dim mb-2">
              {!visibles.size ? `Ninguna OT coincide con “${busca.trim()}”.` : `${visibles.size === 1 ? "1 OT" : `${visibles.size} OT`} de ${lista.length}. Mientras buscás, movelas con ▲▼ o escribiendo su número (arrastrar se apaga).`}
            </div>
          )}
          <ol className="list-none m-0 p-0 flex flex-col gap-1.5">
            {lista.map((p, i) => {
              if (!visibles.has(p.id)) return null;
              const destino = arrastre && arrastre.sobre === i && arrastre.desde !== i;
              const material = materialOt(p).map((m) => `${m.label} ${m.valor}`).join(" · ");
              return (
                <li key={p.id} data-fila={i} aria-label={`OT ${p.ot}`}
                  className={`flex items-center gap-2 bg-gypi-surface rounded-xl p-2.5 border ${destino ? "border-gypi-amber" : "border-gypi-border"} ${arrastre?.desde === i ? "opacity-60" : ""}`}>
                  <button type="button" aria-label={`Arrastrar OT ${p.ot}`} disabled={sinColumna || filtrando}
                    onPointerDown={(e) => empezar(e, i)} onPointerMove={moverPuntero} onPointerUp={soltar} onPointerCancel={() => setArrastre(null)}
                    className="touch-none select-none min-w-[44px] min-h-[44px] bg-transparent border-none text-xl text-gypi-dim cursor-grab">⠿</button>
                  <NumeroPrioridad key={`${p.id}-${p.prioridad || 0}`} p={p} total={lista.length} disabled={sinColumna}
                    onNumero={(n) => onNumero(p.id, n)} onQuitar={() => aplicar(quitarPrioridad(lista, p.id))} />
                  <div className="flex-1 min-w-0">
                    <NombreOt proyecto={p} truncar className="block text-[14px]" />
                    {semanaVencida(p, hoy) && <div className="text-xs font-bold text-gypi-red" data-vencida>🔴 Semana vencida · {textoObjetivo(p)}</div>}
                    <div className="text-xs text-gypi-dim truncate">{[p.obra, modo === "entrega" ? textoObjetivo(p, modo) || "sin entrega" : null, material].filter(Boolean).join(" · ")}</div>
                    <SelectorSemana proyecto={p} modo={modo} hoy={hoy} onCambio={onSemana} compacto />
                  </div>
                  <div className="flex flex-col">
                    <button type="button" aria-label={`Subir OT ${p.ot}`} disabled={sinColumna || i === 0} onClick={() => mover(i, i - 1)}
                      className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-dim cursor-pointer disabled:opacity-30">▲</button>
                    <button type="button" aria-label={`Bajar OT ${p.ot}`} disabled={sinColumna || i === lista.length - 1} onClick={() => mover(i, i + 1)}
                      className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-dim cursor-pointer disabled:opacity-30">▼</button>
                  </div>
                  {p.prioridad > 0 && (
                    <button type="button" aria-label={`Quitar prioridad de la OT ${p.ot}`} onClick={() => aplicar(quitarPrioridad(lista, p.id))}
                      className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-dim cursor-pointer">✕</button>
                  )}
                </li>
              );
            })}
          </ol>
          {conNumero > 0 && <div className="text-xs text-gypi-dim mt-2">{conNumero === 1 ? "1 OT ordenada a mano" : `${conNumero} OT ordenadas a mano`}.</div>}
        </>
      )}
      </div>
      )}
    </section>
  );
}

// ─── Parámetros ─────────────────────────────────────────────────────────────

const TIPOS_TABLA = [...TIPOS_PROYECTO, TIPO_GLOBAL];

function RelacionesPorTipo({ textos, errores, onChange }) {
  const cambiar = (tipo, rel, valor) => onChange((t) => ({ ...t, [tipo]: { ...t[tipo], [rel]: valor } }));
  return (
    <div aria-label="Relaciones por tipo de proyecto">
      <div className="text-[13px] font-bold mb-1">Por tipo de proyecto</div>
      <div className="text-xs text-gypi-dim mb-2">Vienen cargados con el estudio de la planta (mecanizados de las OT con mecanizado). Gabinetes por placa se usa cuando la OT no tiene módulos ni etiquetas de módulo. &quot;Sin tipo&quot; es para las OT sin descripción.</div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-gypi-dim text-left"><th className="font-normal">Tipo</th>{RELACIONES_TIPO.map((r) => <th key={r.id} className="font-normal">{r.label}</th>)}</tr></thead>
        <tbody>
          {TIPOS_TABLA.map((t) => (
            <tr key={t.id} className="border-t border-gypi-border align-top">
              <td className="py-1.5 pr-2">
                {t.nombre}
                {errores[t.id] && <div className="text-xs text-gypi-red">{errores[t.id]}</div>}
              </td>
              {RELACIONES_TIPO.map((r) => (
                <td key={r.id} className="py-1 pr-1">
                  <input className="g-input w-full" inputMode="decimal" aria-label={`${r.label} de ${t.nombre}`}
                    value={textos[t.id][r.id]} onChange={(e) => cambiar(t.id, r.id, e.target.value)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ParametrosPlan({ empresaId, cfg, divisiones, etapas, onGuardado }) {
  const [textos, setTextos] = useState(() => Object.fromEntries(PARAMETROS.map((p) => [p.id, conComa(cfg[p.id])])));
  const [divisionId, setDivisionId] = useState(cfg.division_id || divisionPlan(divisiones, null)?.id || "");
  const division = divisionPlan(divisiones, divisionId);
  const [elegidas, setElegidas] = useState(() => etapasPlanDe(etapas, division, cfg.etapas));
  const [modoMec, setModoMec] = useState(cfg.modo_mecanizado || "tipo");
  const [textosTipo, setTextosTipo] = useState(() => Object.fromEntries(TIPOS_TABLA.map((t) => [t.id,
    Object.fromEntries(RELACIONES_TIPO.map((r) => [r.id, conComa(cfg.por_tipo?.[t.id]?.[r.id])]))])));
  const [feriados, setFeriados] = useState(() => cfg.feriados || []);
  // 🔧 Instalación (parte 42): instaladores por OT y gabinetes por persona por día de cada tipo
  const [textosInst, setTextosInst] = useState(() => ({
    personas_por_ot: conComa(cfg.instalacion?.personas_por_ot),
    gab_por_dia: Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, conComa(cfg.instalacion?.gab_por_dia?.[t.id])])),
  }));
  // 📐 Diseño y Técnica (parte 47): días de Diseño, jornada, horas por tipo × clase y arquitectas
  const [textosDt, setTextosDt] = useState(() => textosDisenoTecnica(cfg.diseno_tecnica));
  const [estado, setEstado] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const valores = Object.fromEntries(PARAMETROS.map((p) => [p.id, leerNumero(textos[p.id])]));
  const errores = Object.fromEntries(PARAMETROS.map((p) => [p.id,
    textos[p.id].trim() && valores[p.id] == null ? "Escribí solo el número" : errorParametro(p, valores[p.id])]));
  const valoresTipo = Object.fromEntries(TIPOS_TABLA.map((t) => [t.id,
    Object.fromEntries(RELACIONES_TIPO.map((r) => [r.id, leerNumero(textosTipo[t.id][r.id])]))]));
  const erroresTipo = Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, RELACIONES_TIPO.map((r) => {
    const txt = textosTipo[t.id][r.id].trim(), v = valoresTipo[t.id][r.id];
    if (!txt) return `${r.label}: falta el número`;
    return v == null ? `${r.label}: escribí solo el número` : (errorParametro(r, v) ? `${r.label}: ${errorParametro(r, v)}` : null);
  }).filter(Boolean).join(" · ")]));
  const valoresInst = {
    personas_por_ot: leerNumero(textosInst.personas_por_ot),
    gab_por_dia: Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, leerNumero(textosInst.gab_por_dia[t.id])])),
  };
  const erroresInst = {
    personas_por_ot: !textosInst.personas_por_ot.trim() ? "Falta el número"
      : valoresInst.personas_por_ot == null ? "Escribí solo el número" : errorInstalacion("personas", valoresInst.personas_por_ot, { entero: true }),
    ...Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, textosInst.gab_por_dia[t.id].trim() && valoresInst.gab_por_dia[t.id] == null
      ? "Escribí solo el número" : errorInstalacion("gab_por_dia", valoresInst.gab_por_dia[t.id])])),
  };
  const { valores: valoresDt, errores: erroresDt } = leerDisenoTecnica(textosDt);
  const hayError = Object.values(errores).some(Boolean) || Object.values(erroresTipo).some(Boolean) || Object.values(erroresInst).some(Boolean)
    || Object.values(erroresDt).some(Boolean);
  const productivas = (etapas || []).filter((e) => e.codigo > 0);

  const guardar = async () => {
    if (hayError) return;
    setGuardando(true);
    setEstado(null);
    const valor = { ...valores, modo_mecanizado: modoMec, por_tipo: valoresTipo, division_id: division?.id || null, etapas: elegidas, feriados: normalizarFeriados(feriados), instalacion: valoresInst, diseno_tecnica: valoresDt };
    try {
      const rows = await sb.get(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}&select=clave&limit=1`);
      if (rows?.length) await sb.patch(`config_sistema?clave=eq.${CLAVE_PLANIFICACION}`, { valor });
      else await sb.post("config_sistema", { clave: CLAVE_PLANIFICACION, valor });
      onGuardado(normalizarParametros(valor));
      setEstado("✅ Parámetros guardados");
    } catch (e) {
      setEstado(`No se pudo guardar: ${e.message}`);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section aria-label="Parámetros de la planificación">
      <div className="text-[13px] text-gypi-dim mb-3 leading-normal">
        Con estos datos Gypi calcula cuántas horas lleva cada OT y cuántas horas tiene la planta por semana.
      </div>

      <div className="g-card mb-3.5">
        <div className="g-label mb-2">🪵 División y etapas</div>
        <label htmlFor="plan-division" className="text-xs text-gypi-dim block mb-1">División que se planifica</label>
        <select id="plan-division" className="g-input w-full mb-3" value={division?.id || ""} onChange={(e) => setDivisionId(e.target.value)}>
          <option value="">Elegí la división</option>
          {(divisiones || []).filter((d) => d.id).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
        {ETAPAS_PLAN.map((ep) => (
          <div key={ep.id} className="mb-2">
            <label htmlFor={`plan-etapa-${ep.id}`} className="text-xs text-gypi-dim block mb-1">{ep.nombre} es la etapa…</label>
            <select id={`plan-etapa-${ep.id}`} className="g-input w-full" value={elegidas[ep.id] ?? ""}
              onChange={(e) => setElegidas({ ...elegidas, [ep.id]: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Ninguna</option>
              {productivas.map((e) => <option key={e.codigo} value={e.codigo}>{e.icon ? `${e.icon} ` : ""}{e.nombre}</option>)}
            </select>
          </div>
        ))}
      </div>

      {GRUPOS_PARAMETROS.map((g) => (
        <div key={g.id} className="g-card mb-3.5">
          <div className="g-label mb-2">{g.titulo}</div>
          {g.id === "relaciones" && (
            <div className="mb-3">
              <div className="text-[13px] font-bold mb-1">Cómo se calculan los mecanizados</div>
              <div className="flex gap-2 flex-wrap" role="group" aria-label="Cálculo de los mecanizados">
                {MODOS_MECANIZADO.map((m) => <Chip key={m.id} active={modoMec === m.id} onClick={() => setModoMec(m.id)}>{m.label}</Chip>)}
              </div>
              <div className="text-xs text-gypi-dim mt-1">{MODOS_MECANIZADO.find((m) => m.id === modoMec)?.ayuda} Si la planilla trae MECANIZADOS, se usa ese número.</div>
            </div>
          )}
          {PARAMETROS.filter((p) => p.grupo === g.id && (p.id !== "pct_mecanizado" || modoMec === "porcentaje")).map((p) => (
            <div key={p.id} className="mb-3">
              <label htmlFor={`plan-${p.id}`} className="text-[13px] font-bold block mb-1">{p.label} <span className="font-normal text-gypi-dim">({p.unidad})</span></label>
              <input id={`plan-${p.id}`} className="g-input w-full" inputMode="decimal" value={textos[p.id]}
                onChange={(e) => setTextos({ ...textos, [p.id]: e.target.value })} placeholder="Sin cargar" />
              {errores[p.id] ? <div className="text-xs text-gypi-red mt-1">{errores[p.id]}</div>
                : p.ayuda && <div className="text-xs text-gypi-dim mt-1">{p.ayuda}</div>}
            </div>
          ))}
          {g.id === "relaciones" && <RelacionesPorTipo textos={textosTipo} errores={erroresTipo} onChange={setTextosTipo} />}
          {g.id === "personal" && <PersonalPorPuesto empresaId={empresaId} divisiones={divisiones} division={division} valores={valores} />}
        </div>
      ))}

      <InstalacionParametros textos={textosInst} errores={erroresInst} onChange={setTextosInst} />

      <DisenoTecnicaParametros empresaId={empresaId} textos={textosDt} errores={erroresDt} onChange={setTextosDt} />

      <FeriadosPlan feriados={feriados} onChange={setFeriados} />

      {estado && <div role="status" className="text-[13px] text-gypi-dim mb-2">{estado}</div>}
      <button type="button" onClick={guardar} disabled={guardando || hayError} className="g-btn g-btn-primary w-full">
        {guardando ? "Guardando…" : "Guardar parámetros"}
      </button>
    </section>
  );
}

// 🔧 Instalación (parte 42; app/lib/instalacionPlan.js): con esto Gypi calcula
// los días de obra de cada OT = gabinetes ÷ (gabinetes por persona por día) ÷
// instaladores, de a medio día. En el Detalle de la OT se corrige a mano.
function InstalacionParametros({ textos, errores, onChange }) {
  return (
    <div className="g-card mb-3.5" aria-label="Parámetros de la instalación">
      <div className="g-label mb-2">🔧 Instalación</div>
      <div className="text-xs text-gypi-dim mb-3">Días de obra de cada OT = gabinetes ÷ gabinetes que instala una persona por día ÷ instaladores que van. Se redondea de a medio día. En el Detalle de la OT se puede corregir a mano.</div>
      <label htmlFor="inst-personas" className="text-[13px] font-bold block mb-1">Instaladores por OT <span className="font-normal text-gypi-dim">(personas, si la OT no dice otra cosa)</span></label>
      <input id="inst-personas" className="g-input w-full" inputMode="numeric" value={textos.personas_por_ot}
        onChange={(e) => onChange((t) => ({ ...t, personas_por_ot: e.target.value }))} />
      {errores.personas_por_ot && <div className="text-xs text-gypi-red mt-1">{errores.personas_por_ot}</div>}
      <div className="text-[13px] font-bold mt-3 mb-1">Gabinetes que instala una persona por día</div>
      <div className="text-xs text-gypi-dim mb-2">Por tipo de proyecto. Vacío = las OT de ese tipo usan &quot;Sin tipo&quot;; si también está vacío, hay que poner los días a mano.</div>
      <table className="w-full text-[13px]">
        <tbody>
          {TIPOS_TABLA.map((t) => (
            <tr key={t.id} className="border-t border-gypi-border align-top">
              <td className="py-1.5 pr-2">
                {t.nombre}
                {errores[t.id] && <div className="text-xs text-gypi-red">{errores[t.id]}</div>}
              </td>
              <td className="py-1 w-[40%]">
                <input className="g-input w-full" inputMode="decimal" placeholder="Sin cargar" aria-label={`Gabinetes que instala una persona por día en ${t.nombre}`}
                  value={textos.gab_por_dia[t.id]} onChange={(e) => onChange((x) => ({ ...x, gab_por_dia: { ...x.gab_por_dia, [t.id]: e.target.value } }))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 📐 Diseño y Técnica (parte 47; app/lib/disenoTecnicaPlan.js): Diseño lleva
// días hábiles fijos; Técnica, las horas de la tabla tipo × clase A/B/C. Las
// arquitectas se eligen del personal con qué % de su tiempo hace Técnica.
function textosDisenoTecnica(dt) {
  return {
    dias_diseno: conComa(dt?.dias_diseno),
    horas_dia: conComa(dt?.horas_dia),
    horas: Object.fromEntries(TIPOS_TABLA.map((t) => [t.id, Object.fromEntries(CLASES_DT.map((c) => [c, conComa(dt?.horas?.[t.id]?.[c])]))])),
    arquitectas: (dt?.arquitectas || []).map((a) => ({ id: a.id, pct_tecnica: conComa(a.pct_tecnica) })),
  };
}

function leerDisenoTecnica(t) {
  const num = (txt) => leerNumero(txt);
  const err = (txt, campo, opts) => {
    if (!String(txt ?? "").trim()) return null;
    const n = num(txt);
    return n == null ? "Escribí solo el número" : errorDisenoTecnica(campo, n, opts);
  };
  const valores = {
    dias_diseno: num(t.dias_diseno),
    horas_dia: num(t.horas_dia),
    horas: Object.fromEntries(TIPOS_TABLA.map((x) => [x.id, Object.fromEntries(CLASES_DT.map((c) => [c, num(t.horas[x.id][c])]))])),
    arquitectas: t.arquitectas.map((a) => ({ id: a.id, pct_tecnica: num(a.pct_tecnica) })),
  };
  const errores = {
    dias_diseno: !t.dias_diseno.trim() ? "Falta el número" : err(t.dias_diseno, "dias_diseno"),
    horas_dia: !t.horas_dia.trim() ? "Falta el número" : err(t.horas_dia, "horas_dia"),
    ...Object.fromEntries(TIPOS_TABLA.map((x) => [`h_${x.id}`, CLASES_DT.map((c) => {
      const e = err(t.horas[x.id][c], "horas_tecnica");
      return e ? `${c}: ${e}` : null;
    }).filter(Boolean).join(" · ") || null])),
    ...Object.fromEntries(t.arquitectas.map((a) => [`a_${a.id}`, !String(a.pct_tecnica).trim() ? "Falta el %" : err(a.pct_tecnica, "pct_tecnica", { entero: true })])),
  };
  return { valores, errores };
}

function DisenoTecnicaParametros({ empresaId, textos, errores, onChange }) {
  const [personal, setPersonal] = useState(null);
  const [nueva, setNueva] = useState("");
  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    sbGetAll(`empleados?empresa_id=eq.${empresaId}&activo=eq.true&select=id,nombre&order=nombre.asc`, { maxFilas: 2000 })
      .then((r) => { if (vivo) setPersonal(r?.data || []); })
      .catch(() => { if (vivo) setPersonal([]); });
    return () => { vivo = false; };
  }, [empresaId]);
  const nombre = (id) => (personal || []).find((e) => String(e.id) === String(id))?.nombre || "Persona que ya no está activa";
  const elegidas = new Set(textos.arquitectas.map((a) => String(a.id)));
  const libres = (personal || []).filter((e) => !elegidas.has(String(e.id)));
  const cambiarHoras = (tipo, clase, valor) => onChange((t) => ({ ...t, horas: { ...t.horas, [tipo]: { ...t.horas[tipo], [clase]: valor } } }));
  const cambiarPct = (id, valor) => onChange((t) => ({ ...t, arquitectas: t.arquitectas.map((a) => (a.id === id ? { ...a, pct_tecnica: valor } : a)) }));
  const agregar = () => {
    if (!nueva) return;
    onChange((t) => ({ ...t, arquitectas: [...t.arquitectas, { id: nueva, pct_tecnica: "100" }] }));
    setNueva("");
  };
  const quitar = (id) => onChange((t) => ({ ...t, arquitectas: t.arquitectas.filter((a) => a.id !== id) }));

  return (
    <div className="g-card mb-3.5" aria-label="Parámetros de Diseño y Técnica">
      <div className="g-label mb-2">📐 Diseño y Técnica</div>
      <div className="text-xs text-gypi-dim mb-3">Diseño (relevamiento, diseño y aprobación) lleva siempre los mismos días hábiles. Técnica lleva las horas de la tabla según el tipo de proyecto y la clase A, B o C de la OT. En el Detalle de la OT se pueden corregir a mano.</div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="dt-dias" className="text-[13px] font-bold block mb-1">Días de Diseño <span className="font-normal text-gypi-dim">(días hábiles)</span></label>
          <input id="dt-dias" className="g-input w-full" inputMode="decimal" value={textos.dias_diseno}
            onChange={(e) => onChange((t) => ({ ...t, dias_diseno: e.target.value }))} />
          {errores.dias_diseno && <div className="text-xs text-gypi-red mt-1">{errores.dias_diseno}</div>}
        </div>
        <div>
          <label htmlFor="dt-horas-dia" className="text-[13px] font-bold block mb-1">Jornada <span className="font-normal text-gypi-dim">(horas por día)</span></label>
          <input id="dt-horas-dia" className="g-input w-full" inputMode="decimal" value={textos.horas_dia}
            onChange={(e) => onChange((t) => ({ ...t, horas_dia: e.target.value }))} />
          {errores.horas_dia ? <div className="text-xs text-gypi-red mt-1">{errores.horas_dia}</div>
            : <div className="text-xs text-gypi-dim mt-1">8:30 a 17:30 = 9 horas.</div>}
        </div>
      </div>

      <div className="text-[13px] font-bold mt-3 mb-1">Horas de Técnica por tipo y clase</div>
      <div className="text-xs text-gypi-dim mb-2">Horas de una arquitecta para hacer la planilla técnica de una OT. Vacío = las OT de ese tipo usan &quot;Sin tipo&quot;; si también está vacío, hay que poner las horas a mano en la OT.</div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-gypi-dim text-left"><th className="font-normal">Tipo</th>{CLASES_DT.map((c) => <th key={c} className="font-normal">Clase {c}</th>)}</tr></thead>
        <tbody>
          {TIPOS_TABLA.map((t) => (
            <tr key={t.id} className="border-t border-gypi-border align-top">
              <td className="py-1.5 pr-2">
                {t.nombre}
                {errores[`h_${t.id}`] && <div className="text-xs text-gypi-red">{errores[`h_${t.id}`]}</div>}
              </td>
              {CLASES_DT.map((c) => (
                <td key={c} className="py-1 pr-1">
                  <input className="g-input w-full" inputMode="decimal" placeholder="—" aria-label={`Horas de Técnica de ${t.nombre} clase ${c}`}
                    value={textos.horas[t.id][c]} onChange={(e) => cambiarHoras(t.id, c, e.target.value)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="text-[13px] font-bold mt-3 mb-1">Arquitectas</div>
      <div className="text-xs text-gypi-dim mb-2">Qué parte de su tiempo hace Técnica; el resto es Diseño. Cada una hace una planilla por vez.</div>
      {textos.arquitectas.length === 0 && <div className="text-xs text-gypi-dim mb-2">Todavía no hay arquitectas elegidas.</div>}
      {textos.arquitectas.map((a) => {
        const pct = leerNumero(a.pct_tecnica);
        return (
          <div key={a.id} className="mb-2">
          <div className="flex items-center gap-2">
            <span className="flex-1 min-w-0 text-[13px] truncate">{personal ? nombre(a.id) : "…"}</span>
            <input className="g-input w-[90px]" inputMode="numeric" aria-label={`% de Técnica de ${personal ? nombre(a.id) : "la arquitecta"}`}
              value={a.pct_tecnica} onChange={(e) => cambiarPct(a.id, e.target.value)} />
            <span className="text-xs text-gypi-dim w-[120px]">{pct != null && pct >= 0 && pct <= 100 ? `% Técnica · ${100 - pct} % Diseño` : "% Técnica"}</span>
            <button type="button" className="g-btn g-btn-secondary" aria-label={`Quitar a ${personal ? nombre(a.id) : "la arquitecta"}`} onClick={() => quitar(a.id)}>✕</button>
          </div>
            {errores[`a_${a.id}`] && <div className="text-xs text-gypi-red mt-1">{errores[`a_${a.id}`]}</div>}
          </div>
        );
      })}
      <div className="flex gap-2">
        <select className="g-input flex-1" aria-label="Elegir arquitecta" value={nueva} onChange={(e) => setNueva(e.target.value)} disabled={!personal}>
          <option value="">{personal ? "Elegí una persona del personal" : "Cargando personal…"}</option>
          {libres.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
        <button type="button" className="g-btn g-btn-secondary" disabled={!nueva} onClick={agregar}>➕ Agregar</button>
      </div>
    </div>
  );
}

// Feriados (Tadeo, 01/11): ese día no se planifica aunque la grilla de
// horarios tenga horas; en el Gantt queda vacío como un fin de semana.
function FeriadosPlan({ feriados, onChange }) {
  const [fecha, setFecha] = useState("");
  const [nombre, setNombre] = useState("");
  const agregar = () => {
    if (!fecha) return;
    onChange(normalizarFeriados([...feriados, { fecha, nombre }]));
    setFecha("");
    setNombre("");
  };
  const corta = (f) => `${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}/${f.slice(0, 4)}`;
  return (
    <section className="g-card mb-3.5" aria-label="Feriados">
      <div className="g-label mb-2">📅 Feriados</div>
      <div className="text-xs text-gypi-dim mb-2">El plan sigue la grilla de horarios. Un feriado no se trabaja aunque la grilla tenga horas, salvo que el plan le ponga horas extra.</div>
      <div className="flex flex-wrap gap-2 mb-2">
        <input type="date" aria-label="Fecha del feriado" className="g-input flex-1 min-w-0" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <input aria-label="Nombre del feriado" className="g-input flex-1 min-w-0" placeholder="Nombre (opcional)" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <button type="button" className="g-btn" onClick={agregar} disabled={!fecha}>Agregar</button>
      </div>
      {feriados.length === 0 ? <div className="text-xs text-gypi-dim">No hay feriados cargados.</div> : (
        <ul className="list-none m-0 p-0">
          {feriados.map((f) => (
            <li key={f.fecha} className="flex items-center justify-between border-t border-gypi-border py-1 text-[13px]">
              <span><b>{corta(f.fecha)}</b>{f.nombre ? ` · ${f.nombre}` : ""}</span>
              <button type="button" className="g-btn min-h-11" aria-label={`Quitar el feriado del ${corta(f.fecha)}`} onClick={() => onChange(feriados.filter((x) => x.fecha !== f.fecha))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className="text-xs text-gypi-dim mt-2">Se guarda con &quot;Guardar parámetros&quot;.</div>
    </section>
  );
}

// Operarios de la grilla por puesto (ficha de cada uno) contra lo que piden
// las máquinas. Los de "Otra línea" no cuentan para la planificación.
function PersonalPorPuesto({ empresaId, divisiones, division, valores }) {
  const [empleados, setEmpleados] = useState(null);
  useEffect(() => {
    if (!empresaId) return;
    let vivo = true;
    leerOperariosPlanta(`empresa_id=eq.${empresaId}&`).then((r) => { if (vivo) setEmpleados(r.data || []); }).catch(() => { if (vivo) setEmpleados([]); });
    return () => { vivo = false; };
  }, [empresaId]);
  if (empleados === null) return <Cargando />;
  const otraLinea = operariosDePlanta(empleados.filter((e) => e.puesto_planta === "otra_linea")
    .map((e) => ({ ...e, puesto_planta: null })), divisiones, division).length;
  const p = personalPlanta(operariosDePlanta(empleados, divisiones, division), valores);
  const sinMigracion = empleados.length > 0 && empleados.every((e) => e.puesto_planta === undefined);
  const fila = (nombre, hay, hacen) => (
    <tr key={nombre} className="border-t border-gypi-border">
      <td className="py-1 pr-2">{nombre}</td>
      <td className="py-1 px-2 text-right font-bold">{hay}</td>
      <td className="py-1 pl-2 text-right text-gypi-dim">{hacen ?? "—"}</td>
    </tr>
  );
  return (
    <div className="mt-1" aria-label="Operarios por puesto">
      <div className="text-[13px] font-bold mb-1">Operarios de la grilla de horarios ({p.total})</div>
      {sinMigracion ? (
        <div className="text-xs text-gypi-dim mb-2">Falta correr la migración 140 para cargar el puesto de cada operario.</div>
      ) : (
        <div className="text-xs text-gypi-dim mb-2">El puesto se elige en la ficha de cada operario (Personal → editar). Los de Otra línea, como Puertas, no se planifican.</div>
      )}
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-xs text-gypi-dim text-left">
            <th className="font-normal pr-2">Puesto</th>
            <th className="font-normal px-2 text-right">Hay</th>
            <th className="font-normal pl-2 text-right">Hacen falta</th>
          </tr>
        </thead>
        <tbody>
          {PUESTOS_PLANTA.filter((x) => x.id !== "otra_linea" && x.id !== "armado").map((x) => fila(x.nombre, p.categorizados ? p.porPuesto[x.id] : "—", p.necesarios[x.id]))}
          {fila("Armado", p.armadores, null)}
          {p.categorizados && p.sinPuesto > 0 && fila("Sin puesto (arman)", p.sinPuesto, null)}
          {otraLinea > 0 && fila("Otra línea (no se planifica)", otraLinea, null)}
        </tbody>
      </table>
      {!p.categorizados && p.total > 0 && (
        <div className="text-xs text-gypi-dim mt-2">Nadie tiene puesto todavía: arman los que sobran de las máquinas.</div>
      )}
      {p.avisos.map((a) => <div key={a} role="alert" className="text-xs text-gypi-red mt-1">⚠ {a}</div>)}
    </div>
  );
}

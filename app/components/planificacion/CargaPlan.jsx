// app/components/planificacion/CargaPlan.jsx — 🗓 Planificación → 📊 Carga:
// ① tildar las OT, ② ordenarlas, ③ ver la carga y ④ el plan para confirmar
// (ver el encabezado de PlanificacionScreen.jsx).
import { otsEnPausa } from "../../lib/pausaOt";
import { useEffect, useMemo, useRef, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { textoObjetivo, CLAVE_FECHA_OBJETIVO, normalizarModo } from "../../lib/semanaObjetivo";
import { hoyArg } from "../../lib/dates";
import { fechaCorta } from "../../lib/ot";
import { leerAvanceYHoras } from "../../lib/otEnCursoDatos";
import {
  periodo, periodoEntreFechas, sumarDias, diasDelPeriodo, diasDesde, operariosDePlanta, capacidadPlanta, horasOt, cargaPeriodo,
  preseleccion, modulosPorOt, fmtH, conHorasExtra, leerPiezasPlan, panelesPorOt, cuelloTodaLaCarga, usaPaneles, conPersonalDisponible, cargaDeHoras, personasPorEtapaGente, fueraDelCalculo, personalPlanta,
} from "../../lib/cargaPlanta";
import { leerOperariosPlanta, horasSemanaDeGrilla, personalGantt } from "../../lib/ganttPlan";
import { piezasConManual, normalizarAvanceManual } from "../../lib/avanceManual";
import AvanceManualOt from "../AvanceManualOt";
import { useConfirm } from "../ui/ConfirmDialog";
import { clavePlan } from "../../lib/reordenarPlan";
import { puedeVerPrecios, leerPrecios, valorizarPlan, textoValorOt } from "../../lib/valorizacion";
import { fmtPesos } from "../../lib/costo";
import { planHorizonte, trabajoDelPeriodo, ordenEficiente, genteHorasExtra } from "../../lib/planAutomatico";
import { cuerpoPlan } from "../../lib/planGuardado";
import { MARCA_MRP } from "../../lib/materialMrp";
import {
  otsPlanificables, ordenarPorPrioridad, buscarOts, tildadasPrimero, cambiosPrioridad,
  parametrosFaltantes, numerarOt, conOrdenManual, ordenDelPlan, semanaVencida, etapasPlanDe, procesosDeEmpresa,
} from "../../lib/planificacion";
import { Chip } from "../ui";
import { limiteProduccion } from "../../lib/planInstalacion";
import { feriadosDe } from "../../lib/secuencia";
import { TIPOS_FUERA, ausenciasDe, avisosCapacidad, maquinasParadas, conDiasFuera } from "../../lib/capacidadReal";
import NombreOt from "../NombreOt";
import SeleccionarTodos from "../ui/SeleccionarTodos";
import { Cargando, textoPeriodo, FueraDelCalculo } from "./comun";
import { usePuestosCatalogo } from "../../lib/usePuestosCatalogo";
import PrioridadTildadas from "./PrioridadTildadas";
import {
  Valorizacion, AvisosOt, TipoOt, CartelHorasExtra, FrenoDelPlan, TableroCarga, BarrasProcesos, ResumenHorizonte, FinDeCadaOt, EstadoGuardado, GuardarPlan, Dato,
} from "./ResumenPlan";

// ─── Carga ──────────────────────────────────────────────────────────────────

const TIPOS = [
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mes" },
  // Tadeo, 02/12: elegir el período entre dos fechas
  { id: "rango", label: "Entre fechas" },
  // Tadeo, 02/12: ver la carga contra todo el plan, de hoy hasta que termina
  { id: "plan", label: "Todo el plan" },
];

// Lo que elige gerencia en Carga queda guardado en el navegador (Tadeo, 27/10:
// al volver del Gantt no tiene que cambiar nada): las OT tildadas, el switch
// del plan y si la lista de OT está abierta.
function leerLocal(clave) {
  try { return JSON.parse(localStorage.getItem(clave) || "null"); } catch { return null; }
}
function guardarLocal(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
}

const redondo = (n) => Math.round(n || 0).toLocaleString("es-AR");
/** "120 paneles (despiece): 90 con canto · 80 mec. · 80 a armado". */
function textoPaneles(pn) {
  return `${redondo(pn.total)} paneles (${pn.origen === "despiece" ? "despiece" : "estimados"}): ${redondo(pn.canteado)} con canto · ${redondo(pn.mecanizado)} mec. · ${redondo(pn.armado)} a armado`;
}

export default function CargaPlan({ empresaId, divisiones, etapas, division, params: paramsCfg, onParametros }) {
  const [tipo, setTipo] = useState("semana");
  const [paso, setPaso] = useState(0);
  const [rango, setRango] = useState(() => { const h = hoyArg(); return { desde: h, hasta: sumarDias(h, 27) }; });
  const [modo, setModo] = useState("semana_domingo");
  const [modoEmpresa, setModoEmpresa] = useState("semana_domingo"); // para cambiar la semana de una OT (144)
  const [datos, setDatos] = useState(null);
  // Tadeo, 10/12: cada máquina se usa solo si hay operarios de su puesto (de esta división y línea)
  // (sin la 2ª persona de las máquinas que la aceptan: eso se decide con la carga, más abajo)
  const paramsBase = useMemo(() => conPersonalDisponible(paramsCfg, operariosDePlanta(datos?.empleados, divisiones, division, paramsCfg), false),
    [paramsCfg, datos, divisiones, division]);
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
  // Paneles (02/12): con "Calcular por: Paneles" o con etapas configuradas por paneles (09/12)
  const modoCalculo = usaPaneles(paramsBase) ? "paneles" : "medidas";
  // Proceso → código de etapa: el de las etapas configuradas o el elegido/parecido de siempre
  const codigosPlan = useMemo(() => (paramsBase.procesos ? paramsBase.etapas : etapasPlanDe(etapas, division, paramsBase.etapas)), [paramsBase, etapas, division]);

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
          // Con "Calcular por: Paneles" (02/12) todas las piezas; si no, las que tienen módulo
          leerPiezasPlan(sbGetAll, `empresa_id=eq.${empresaId}&`, { modo_calculo: modoCalculo }).then((data) => ({ data })),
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
        setDatos({ proyectos: proy.data || [], pausadas: otsEnPausa(paus.data), empleados: conDiasFuera(emp.data || [], sols.data || []), avance: av.avance || [], piezasEscaneo: av.piezasEscaneo || av.piezas || [], modulos: modulosPorOt(pz.data), piezasPlan: modoCalculo === "paneles" ? pz.data : [], solicitudes: sols.data || [], maquinas: maqs.data || [] });
      } catch (e) {
        if (vivo) setError(e.message || "No se pudieron leer los datos.");
      }
    })();
    return () => { vivo = false; };
  }, [empresaId, modoCalculo]);

  const hoy = hoyArg();
  const perElegido = useMemo(() => (tipo === "rango" ? periodoEntreFechas(rango.desde, rango.hasta, hoy) : periodo(tipo, hoy, paso, modo)), [tipo, hoy, paso, modo, rango]);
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
  // Equivalencia por paneles (02/12): las piezas del despiece de cada OT
  const paneles = useMemo(() => (datos?.piezasPlan?.length ? panelesPorOt(datos.piezasPlan, codigosPlan) : null),
    [datos, codigosPlan]);
  // La 2ª persona en la canteadora (Tadeo, 13/12): solo si con ella las OT
  // elegidas terminan antes, o si esa persona no tendría otra cosa que hacer
  const params = useMemo(() => {
    const ops = operariosDePlanta(datos?.empleados, divisiones, division, paramsCfg);
    const opc = { avance: datos?.avance, piezas, paneles };
    const carga = cargaDeHoras(ots.filter((p) => elegidas?.has(p.id))
      .map((p) => horasOt(p, paramsBase, { ...opc, modulosEtiquetas: datos?.modulos.get(String(p.ot)) || null })));
    return conPersonalDisponible(paramsCfg, ops, carga);
  }, [paramsCfg, paramsBase, datos, divisiones, division, ots, elegidas, piezas, paneles]);
  const horas = useMemo(() => new Map(ots.map((p) => [p.id, horasOt(p, params, {
    modulosEtiquetas: datos?.modulos.get(String(p.ot)) || null, avance: datos?.avance, piezas, paneles,
  })])), [ots, params, datos, piezas, paneles]);
  const operarios = useMemo(() => operariosDePlanta(datos?.empleados, divisiones, division, paramsCfg), [datos, divisiones, division, paramsCfg]);
  // Quiénes no cuentan o no suman horas (Tadeo, 13/12)
  const catalogoPuestos = usePuestosCatalogo();
  const fuera = useMemo(() => fueraDelCalculo(datos?.empleados, divisiones, division, paramsCfg, etapas, catalogoPuestos), [datos, divisiones, division, paramsCfg, etapas, catalogoPuestos]);
  // Plan día por día de las OT elegidas, en el orden de prioridad, desde hoy
  // hasta que terminan (se calcula un año de grilla)
  // Sin los feriados ni las vacaciones o ausencias aprobadas (12/11, parte 7)
  const ausencias = useMemo(() => ausenciasDe(datos?.solicitudes, operarios), [datos, operarios]);
  const feriados = useMemo(() => feriadosDe(params), [params]);
  const paradas = useMemo(() => maquinasParadas(datos?.maquinas, division), [datos, division]);
  const personasEtapa = useMemo(() => personasPorEtapaGente(operarios, params), [operarios, params]);
  // Etapas de gente sin nadie con ese puesto (13/12): las hacen los sin puesto, o nadie
  const sinNadie = useMemo(() => (operarios.length ? personalPlanta(operarios, params).sinNadie : []), [operarios, params]);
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
  // "Todo el plan": de hoy hasta el último día del plan
  const per = useMemo(() => (tipo === "plan" ? { tipo: "plan", desde: hoy, hasta: plan?.hasta && plan.hasta > hoy ? plan.hasta : hoy } : perElegido), [tipo, hoy, plan, perElegido]);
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
    // Las personas de cada etapa de gente (13/12): Armado con los armadores, no con todos
    personasEtapa,
  }), [operarios, yaPaso, desdeVisible, per.hasta, diasExtraPeriodo, horasExtraPeriodo, capacidadAnio, ausencias, feriados, paradas, personasEtapa]);
  const avisosCap = useMemo(() => (yaPaso ? [] : avisosCapacidad({
    operarios, ausencias, dias: diasDelPeriodo(desdeVisible, per.hasta), paradas, feriados,
    cantidades: { corte: params.maquinas_corte || 1, canteado: 1, mecanizado: params.maquinas_cnc || 1 },
  })), [yaPaso, operarios, ausencias, desdeVisible, per.hasta, paradas, feriados, params]);
  // O2: cada proceso con el nombre de la etapa de la empresa
  const nombres = useMemo(() => Object.fromEntries(procesosDeEmpresa(etapas, codigosPlan, params).map((q) => [q.id, q.nombre])), [etapas, codigosPlan, params]);
  const carga = useMemo(() => ({
    ...cargaPeriodo({ ots: plan ? [trabajoDelPeriodo(plan.segmentos, desdeVisible, per.hasta, params.eficiencia, params)] : [], params, capacidad, nombres }),
    ots: ots.filter((p) => elegidas?.has(p.id)).map((p) => horas.get(p.id)),
  }), [plan, desdeVisible, per.hasta, params, capacidad, ots, elegidas, horas, nombres]);
  // Qué frena toda la carga (02/12, como el archivo de capacidad de Tadeo): todas las OT tildadas
  const cuelloTotal = useMemo(() => cuelloTodaLaCarga({
    ots: carga.ots, params, horasSemana: (capacidadAnio.maquina || 0) * 7 / 366,
    personas: personasEtapa || capacidadAnio.personas, paradas, nombres,
  }), [carga.ots, params, capacidadAnio, paradas, nombres, personasEtapa]);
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
        <CartelHorasExtra dias={genteHorasExtra(plan.diasExtra, plan.segmentos, Math.max(0, ...(horasSemana || [])), params)} />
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
                      {[textoObjetivo(p) || "sin semana", h.sinDatos ? "sin datos de la planilla" : h.paneles ? textoPaneles(h.paneles) : `${(Math.round(h.placas * 10) / 10).toLocaleString("es-AR")} placas · ${(Math.round(h.mecanizados * 10) / 10).toLocaleString("es-AR")} mec. · ${(Math.round(h.gabinetes * 10) / 10).toLocaleString("es-AR")} gab.`, h.algunoDelMrp ? MARCA_MRP : null].filter(Boolean).join(" · ")}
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
      {tipo === "plan" ? (
        <div className="text-center font-heading font-bold mb-3">{textoPeriodo(per)}</div>
      ) : tipo === "rango" ? (
        <div className="mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs text-gypi-dim flex-1 min-w-[140px]">Desde
              <input type="date" className="g-input w-full" aria-label="Desde" value={rango.desde} onChange={(e) => e.target.value && setRango((r) => ({ ...r, desde: e.target.value }))} />
            </label>
            <label className="text-xs text-gypi-dim flex-1 min-w-[140px]">Hasta
              <input type="date" className="g-input w-full" aria-label="Hasta" value={rango.hasta} onChange={(e) => e.target.value && setRango((r) => ({ ...r, hasta: e.target.value }))} />
            </label>
          </div>
          <div className="text-center font-heading font-bold mt-2">{textoPeriodo(per)}</div>
        </div>
      ) : (
        <div className="flex items-center gap-2 mb-3">
          <button type="button" aria-label="Período anterior" onClick={() => setPaso(paso - 1)} className="min-w-[44px] min-h-[44px] bg-gypi-surface border border-gypi-border rounded-xl cursor-pointer text-gypi-text">◀</button>
          <div className="flex-1 text-center font-heading font-bold">{textoPeriodo(per)}</div>
          <button type="button" aria-label="Período siguiente" onClick={() => setPaso(paso + 1)} className="min-w-[44px] min-h-[44px] bg-gypi-surface border border-gypi-border rounded-xl cursor-pointer text-gypi-text">▶</button>
        </div>
      )}

      <div className="g-card mb-3" aria-label="Resultado">
        {(!carga.ots.length || yaPaso) && (
          <div className="font-heading text-lg font-bold mb-1">{!carga.ots.length ? "Elegí las OT que querés planificar" : "Ese período ya pasó"}</div>
        )}
        {!yaPaso && carga.ots.length > 0 && <TableroCarga carga={carga} total={cuelloTotal} />}
        {!yaPaso && carga.ots.length > 0 && (
          <div className="text-xs text-gypi-dim mb-1">Lo que el plan pone del {fechaCorta(desdeVisible)} al {fechaCorta(per.hasta)}. El plan sigue hasta que terminan todas las OT; el período de arriba solo elige qué parte se ve acá. Si las OT llegan a su fecha lo dice el paso ④.</div>
        )}
        <div className="text-[13px] text-gypi-dim mb-2">
          {carga.ots.length === 1 ? "1 OT elegida" : `${carga.ots.length} OT elegidas`} · {capacidad.personas === 1 ? "1 operario" : `${capacidad.personas} operarios`} de {division?.label || "la planta"} · eficiencia {params.eficiencia ?? "—"} %
        </div>
        <FueraDelCalculo fuera={fuera} />
        <div className="text-xs text-gypi-dim mb-1">Horas de la gente (todos los operarios juntos)</div>
        <div className="grid grid-cols-2 gap-2 mb-2">
          <Dato label="Horas que usa el plan" valor={fmtH(carga.necesarias)} />
          <Dato label="Horas de la planta" valor={fmtH(carga.disponibles)} />
        </div>
        {sinNadie.map((x) => (
          <div key={x.id} role={x.sinPuesto ? "status" : "alert"} className={`text-[13px] mb-1 ${x.sinPuesto ? "text-gypi-amber-ink" : "text-gypi-red font-semibold"}`}>
            ⚠ {nombres[x.id] || x.nombre}: {x.sinPuesto ? `nadie tiene este puesto; la ${x.sinPuesto === 1 ? "hace el único" : `hacen los ${x.sinPuesto}`} sin puesto fijo (que también ${x.sinPuesto === 1 ? "arma" : "arman"}).` : "no hay nadie que la pueda hacer. El plan la cuenta con 1 persona hasta que cargues ese puesto en la ficha de alguien (Personal → editar)."}
          </div>
        ))}
        {avisosCap.length > 0 && (
          <div role="status" aria-label="Lo que baja la capacidad" className="rounded-lg border border-gypi-amber bg-gypi-amber/10 p-2 mb-2 text-[13px]">
            <div className="font-semibold text-gypi-amber-ink mb-0.5">⚠ La capacidad ya descuenta:</div>
            <ul className="m-0 pl-4">{avisosCap.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        {capacidad.horasExtra > 0 && (
          <div className="text-[13px] text-gypi-amber-ink mb-1">Las horas de la planta incluyen {fmtH(capacidad.horasExtra)} de horas extra en este período ({capacidad.diasExtra === 1 ? "1 día" : `${capacidad.diasExtra} días`}) que el plan pone para llegar a las fechas.</div>
        )}
        {!yaPaso && carga.cuello && carga.ots.length > 0 && <FrenoDelPlan carga={carga} params={params} total={cuelloTotal} />}
      </div>

      {!yaPaso && carga.ots.length > 0 && <BarrasProcesos carga={carga} horasMaquina={capacidad.maquina} />}

      <div className="g-card mb-3" aria-label="Horas de gente">
        <div className="g-label mb-1">👷 Gente</div>
        <div className="text-xs text-gypi-dim mb-2">
          Los operarios de producción se reparten entre etapas (el que no tiene trabajo en su máquina pasa a Armado; los de Otra línea no cuentan), así que se suma todo y se compara con las horas de los turnos de {capacidad.personas === 1 ? "1 operario" : `${capacidad.personas} operarios`}. En la canteadora con 2 personas cuenta el doble de horas que la máquina.
        </div>
        <table className="w-full text-[13px]">
          <tbody>
            {Object.values(carga.porEtapa).filter((e) => e.activo).map((e) => (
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

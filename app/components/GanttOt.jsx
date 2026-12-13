'use client';
// app/components/GanttOt.jsx — 📅 Gantt de OT (Proyectos → OT). Muestra el
// plan de producción confirmado en Proyectos → Planificación (migración 138),
// pensado para verse en un televisor. Cada OT tiene 4 renglones, uno por
// proceso (Corte, Canteado, Mecanizado, Armado), cada uno con su color fijo:
// azul, naranja, violeta y marrón claro. En la OT un proceso arranca cuando
// termina el anterior, y por cada proceso pasa una sola OT a la vez, con las
// horas de la grilla de horarios del personal operativo (procesosPlan). Al
// lado de cada barra van sus horas y al lado de la OT las horas totales (la
// suma de sus procesos); en Armado, cuántos armadores trabajan en la OT.
// Plan vivo (Tadeo, 29/10, planVivo): el plan confirmado fija el orden y las
// fechas se arman de nuevo cada vez desde hoy, con lo que falta de cada
// proceso y los parámetros de ahora; lo no terminado pasa al día siguiente y
// todo se corre. Cada barra va desde que el proceso arrancó (más clara hasta
// hoy) hasta que termina. Dos alertas: contorno rojo y ⚠ si termina después
// de su semana; contorno amarillo cortado y ↪ si se corrió del plan
// confirmado. Uno completo queda más claro.
// La escala se estira para que lo elegido ocupe todo el ancho; la fila de las fechas queda fija arriba al
// bajar y "Pantalla completa" lo abre en toda la pantalla.
// Dos formas de verlo (Tadeo, 27/10): "Procesos por OT" (4 renglones por OT)
// u "OT por proceso": un bloque por proceso con un renglón por OT, en el
// orden en que pasan por esa máquina (una barra termina y abajo empieza la
// siguiente). La elección queda guardada en el navegador.
// Se puede elegir ver 1, 2 o 3 días, 1 o 2 semanas o 1 mes desde hoy, o todo
// el plan (Tadeo, 29/10): solo se muestran las OT y los procesos que caen ahí,
// y lo elegido ocupa todo el ancho de la pantalla (los rótulos de arriba pasan
// solos de días a semanas o meses según lo que entre). Filas bajas para que
// entren más OT.
// Gerencia puede reordenar las OT en "Procesos por OT" arrastrándolas desde ⠿
// o con ▲▼ (Tadeo, 29/10): al soltar, el plan se vuelve a armar en el momento
// (vista previa, reordenarPlan.js) y con "✅ Confirmar nuevo orden" se guarda
// como el plan confirmado (Planificación toma ese orden, sin poner números); "↩ Deshacer"
// vuelve al plan confirmado. En "OT por proceso" se reordena cada proceso por
// separado (Tadeo, 29/10): por ejemplo, cortar primero una OT y cantear
// primero otra. Ese orden queda solo en el plan confirmado; si después se
// reordena por OT o se confirma desde Planificación, todos los procesos
// vuelven al orden de la OT.
// Retrabajo (Tadeo, 30/10; migración 147): las horas de retrabajo sin
// terminar se suman al final del proceso y esa parte de la barra va en rojo;
// se cargan y se marcan terminadas tocando la barra (también en un proceso
// completo). Ya terminado sigue en rojo, de cuándo se cargó a cuándo se
// terminó; uno mal cargado se elimina (148).
// "🔄 Refrescar" (Tadeo, 30/10) vuelve a leer las OT, el avance, el plan y los
// ajustes sin salir de la pantalla completa.
import { pausasAbiertas, textoPausa } from "../lib/pausaOt";
import { lustradoPorOt, estadoLustrado, lustradoAtrasado, textoLustrado, tramoLustrado, fechaCortaLustrado, diasEnLustrador, DIAS_PREVISTOS_LUSTRADO } from "../lib/lustradoOt";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chip } from "./ui";
import { useEscape } from "../hooks/useEscape";
import { pedirPantallaCompleta, salirPantallaCompleta } from "../lib/pantallaCompleta";
import { nombreDivisionOt } from "../lib/avance";
import { escalaGantt, diasDesde, nombreProyecto, ventanaGantt, enVentana, escalaAncho, HORIZONTES_GANTT } from "../lib/gantt";
import { diaLaborable, feriadosDe } from "../lib/secuencia";
import { textoDias } from "../lib/instalacionPlan";
import { finesVencidos, minutosArg } from "../lib/finProceso";
import { ventanasDeGrilla } from "../lib/leadTimeHoras";
import { itemsVigentes, itemsConFuera, otsFueraDelPlan, motivoSinDibujar, diasExtraVigentes, planVivo, etapasDelPlan, leerPlanesConfirmados, horasSemanaDeGrilla, personalGantt, planVigente, ultimaConfirmacion, paramsPlanta, cargaDeItems } from "../lib/ganttPlan";
import { ETAPAS_PLAN, divisionPlan, buscarOts, procesosDeEmpresa } from "../lib/planificacion";
import { procesosDe } from "../lib/etapasProduccion";
import { MODO_POR_DEFECTO, normalizarModo } from "../lib/semanaObjetivo";
import { planReordenado, baseGuardada, mover } from "../lib/reordenarPlan";
import { modulosPorOt, leerPiezasPlan, panelesPorOt, usaPaneles } from "../lib/cargaPlanta";
import { sbGetAll, apiFetch } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { fechaCorta } from "../lib/ot";
import { fmtH } from "../lib/cargaPlanta";
import { faltanManual, atrasosSinMotivo } from "../lib/ajustesTiempo";
import { retrabajoPendiente, retrabajosDe, retrabajosHechos } from "../lib/retrabajo";
import AjusteTiempo from "./AjusteTiempo";
import GanttInstalacion from "./GanttInstalacion";
import GanttDisenoTecnica, { usePlanDisenoTecnica } from "./GanttDisenoTecnica";
import { noAntesDeTecnica } from "../lib/planDisenoTecnica";
import NombreOt from "./NombreOt";

const FILA = 26; // alto del renglón de cada proceso
const FILA_OT = 34; // alto del renglón de cada OT en "OT por proceso"
const CLAVE_FORMA = "gypi_gantt_forma";
const ETIQUETAS = 260; // ancho de las columnas fijas de la izquierda
const MARGEN_FIN = 56; // lugar para las horas de la última barra
const CLAVE_HORIZONTE = "gypi_gantt_horizonte";
const BARRA = { y: 4, alto: 18 };
const LINEA = 4; // alto de la línea finita de lo ya hecho
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const CAB = 44; // alto de la fila de las fechas
const COLOR = { corte: "fill-proc-corte", canteado: "fill-proc-canteado", mecanizado: "fill-proc-mecanizado", armado: "fill-proc-armado" };
const TRAZO = { corte: "stroke-proc-corte", canteado: "stroke-proc-canteado", mecanizado: "stroke-proc-mecanizado", armado: "stroke-proc-armado" };
const MUESTRA = { corte: "bg-proc-corte", canteado: "bg-proc-canteado", mecanizado: "bg-proc-mecanizado", armado: "bg-proc-armado" };
// Etapas nuevas (09/12, "e" + código): 4 colores más, según el código
const EXTRA = {
  COLOR: ["fill-proc-e1", "fill-proc-e2", "fill-proc-e3", "fill-proc-e4"],
  TRAZO: ["stroke-proc-e1", "stroke-proc-e2", "stroke-proc-e3", "stroke-proc-e4"],
  MUESTRA: ["bg-proc-e1", "bg-proc-e2", "bg-proc-e3", "bg-proc-e4"],
};
const deProceso = (mapa, extras, id) => mapa[id] || extras[(Number(String(id).replace(/\D/g, "")) || 0) % extras.length];
const colorProc = (id) => deProceso(COLOR, EXTRA.COLOR, id);
const trazoProc = (id) => deProceso(TRAZO, EXTRA.TRAZO, id);
const muestraProc = (id) => deProceso(MUESTRA, EXTRA.MUESTRA, id);
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const SIN_EMPLEADOS = [];
const DIA_MS = 86400000;
const sumarDias = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const diaSemana = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

const diaMes = (iso) => { const [, m, d] = String(iso).split("-"); return `${Number(d)}/${Number(m)}`; };
const estadoDe = (q) => (q.tarde ? "tarde" : q.corrido ? "corrido" : q.completo ? "completo" : "pendiente");
const CONTORNO = { tarde: "stroke-gypi-red", corrido: "stroke-proc-margen" };
const SIN_MODULOS = new Map();
const GRUPO_FUERA = "⚠ Fuera del plan confirmado";
const dias = (n) => `${n} ${n === 1 ? "día" : "días"}`;
/** Las alertas de un proceso, para leer en voz alta. */
/** "12/11; entrega 14/11 − 2 días de instalación" (parte 45). */
export const textoLimite = (r) => (r.diasInstalacion != null && r.entrega
  ? `${fechaCorta(r.objetivo)}; entrega ${fechaCorta(r.entrega)} − ${textoDias(r.diasInstalacion)} de instalación`
  : fechaCorta(r.objetivo));
const alertasTexto = (q) => [q.tarde ? `termina ${dias(q.diasTarde)} después de su fecha límite` : "", q.corrido ? `se corrió ${dias(q.diasCorrido)} del plan confirmado` : "", q.completo ? "completo" : ""].filter(Boolean).join(", ");

/**
 * @param {object} props
 * @param {object[]} [props.planes]  planes confirmados con sus días; si no viene, se leen
 * @param {object} [props.cfgValor]  parámetros de la planificación (qué etapa es cada proceso)
 * @param {object[]} [props.empleados]  personal operativo con su grilla de horarios (junto con planes)
 */
const SIN_PAUSAS = [];
const SIN_LUSTRADOS = [];
const SIN_LISTA = []; // por defecto fijos: el Gantt de instalación se vuelve a dibujar cuando cambia el plan vivo

function GanttProduccion({ proyectos = SIN_LISTA, etapas = SIN_LISTA, divisiones = SIN_LISTA, avanceHoras = null, modo = MODO_POR_DEFECTO, planes: planesProp, cfgValor: cfgProp, empleados: empleadosProp = SIN_EMPLEADOS, onVerDetalle, empresaId = null, puedeReordenar = false, puedeAjustar = false, usuarioNombre = null, onRefrescar = null, pausas = SIN_PAUSAS, lustrados = SIN_LUSTRADOS, onPlanVivo = null, planDT = null }) {
  const hoy = hoyArg();
  // Cada "🔄 Refrescar" suma una vuelta y se vuelve a leer todo
  const [vuelta, setVuelta] = useState(0);
  const [refrescando, setRefrescando] = useState(false);
  const refrescar = async () => {
    setRefrescando(true);
    try { await onRefrescar?.(); } catch { /* queda lo que había */ }
    setVuelta((v) => v + 1);
    setRefrescando(false);
  };
  const [leido, setLeido] = useState(null);
  useEffect(() => {
    if (planesProp !== undefined) return;
    let vivo = true;
    leerPlanesConfirmados().then((d) => { if (vivo) setLeido(d); });
    return () => { vivo = false; };
  }, [planesProp, vuelta]);
  // El plan que se acaba de confirmar desde acá reemplaza al leído
  const [confirmadoAca, setConfirmadoAca] = useState(null);
  const planesLeidos = planesProp !== undefined ? planesProp : leido?.planes;
  const cfgValor = planesProp !== undefined ? cfgProp : leido?.cfgValor;
  const empleados = planesProp !== undefined ? empleadosProp : leido?.empleados;

  // Reordenar (gerencia): la división de la planificación y su plan confirmado
  // Con las etapas de Configuración → Etapas, si alguna se planifica (09/12)
  // La 2ª persona de la canteadora (13/12): con lo que le falta al plan confirmado
  const params = useMemo(() => paramsPlanta(cfgValor, etapas, divisiones, empleados, cargaDeItems(itemsVigentes(planesLeidos || []), hoy)),
    [cfgValor, etapas, divisiones, empleados, planesLeidos, hoy]);
  const conPaneles = usaPaneles(params);
  // O2 (28/11): los procesos que hace la empresa, con el nombre de sus etapas
  const procesos = useMemo(() => procesosDeEmpresa(etapas, etapasDelPlan(cfgValor, etapas, divisiones), params), [etapas, cfgValor, divisiones, params]);
  const division = divisionPlan(divisiones, params.division_id);
  const divId = division?.id || null;
  const planesConfirmados = useMemo(() => (planesLeidos && confirmadoAca
    ? [...planesLeidos.filter((p) => (p.division_id || null) !== (confirmadoAca.division_id || null)), confirmadoAca]
    : planesLeidos), [planesLeidos, confirmadoAca]);
  // Vista previa: { ots: OT en el orden nuevo, etapas: orden propio de cada proceso (o null = el de las OT) }
  const [cambio, setCambio] = useState(null);
  const [modulos, setModulos] = useState(null);
  const [piezasPlan, setPiezasPlan] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  // Las etiquetas de módulo cuentan en las horas de Armado (plan vivo y reordenar)
  useEffect(() => {
    let vivo = true;
    // Con "Calcular por: Paneles" (02/12) también las piezas de cada OT
    leerPiezasPlan(sbGetAll, empresaId ? `empresa_id=eq.${empresaId}&` : "", { modo_calculo: conPaneles ? "paneles" : "medidas" })
      .then((data) => { if (vivo) { setModulos(modulosPorOt(data)); setPiezasPlan(conPaneles ? data : []); } });
    return () => { vivo = false; };
  }, [empresaId, vuelta, conPaneles]);
  const paneles = useMemo(() => (piezasPlan.length ? panelesPorOt(piezasPlan, etapasDelPlan(cfgValor, etapas, divisiones)) : null),
    [piezasPlan, cfgValor, etapas, divisiones]);
  // "⏱ Faltan X h" y motivos de los corrimientos (145): gerencia, supervisores y administración
  const [ajustes, setAjustes] = useState(null);
  useEffect(() => {
    if (!puedeAjustar) return;
    let vivo = true;
    sbGetAll("ajustes_tiempo_ot?select=ot,etapa,tipo,horas,pendiente,dias,motivo,detalle,created_at&order=created_at.asc", { maxFilas: 20000 })
      .then((r) => { if (vivo) setAjustes(r.data); })
      .catch(() => { if (vivo) setAjustes([]); }); // sin la migración 145, como si no hubiera
    return () => { vivo = false; };
  }, [puedeAjustar, vuelta]);
  const manual = useMemo(() => faltanManual(ajustes || []), [ajustes]);
  // Retrabajo (147): sin la migración, como si no hubiera
  const [retrabajos, setRetrabajos] = useState([]);
  useEffect(() => {
    let vivo = true;
    // Sin la 148 no hay anulado_at: se lee sin esa columna
    const leer = (extra) => sbGetAll(`retrabajos_ot?select=id,ot,etapa,horas,motivo,detalle,creado_nombre,created_at,terminado_at${extra}&order=created_at.asc`, { maxFilas: 20000 });
    leer(",anulado_at").catch(() => leer(""))
      .then((r) => { if (vivo) setRetrabajos(r.data || []); })
      .catch(() => { if (vivo) setRetrabajos([]); });
    return () => { vivo = false; };
  }, [vuelta]);
  const retrabajo = useMemo(() => retrabajoPendiente(retrabajos), [retrabajos]);
  const retrabajoHecho = useMemo(() => retrabajosHechos(retrabajos), [retrabajos]);
  const [editar, setEditar] = useState(null);
  const abiertasPorOt = useMemo(() => new Map(proyectos.filter((p) => p.estado !== "cerrado").map((p) => [String(p.ot), p])), [proyectos]);
  // En pausa (151): salen del plan vivo y las otras toman su lugar
  const pausaPorOt = useMemo(() => pausasAbiertas(pausas), [pausas]);
  const pausadas = useMemo(() => new Set(pausaPorOt.keys()), [pausaPorOt]);
  const lustradoDeOt = useMemo(() => lustradoPorOt(lustrados), [lustrados]);
  const enPausa = useMemo(() => [...pausaPorOt].filter(([ot]) => abiertasPorOt.has(ot)).map(([ot, p]) => ({ ot, pausa: p, proyecto: abiertasPorOt.get(ot) })), [pausaPorOt, abiertasPorOt]);
  const previa = useMemo(() => {
    if (!cambio || !modulos) return null;
    return planReordenado({
      orden: cambio.ots.map((ot) => abiertasPorOt.get(ot)).filter(Boolean), ordenEtapa: cambio.etapas,
      params, empleados: empleados || [], divisiones, division, avance: avanceHoras?.avance || [], piezas: avanceHoras?.piezas || [],
      modulos, paneles, hoy, base: baseGuardada(empresaId, divId), modo: normalizarModo(modo) === "semana_domingo" ? "semana_domingo" : "semana_lunes",
    });
  }, [cambio, modulos, paneles, abiertasPorOt, params, empleados, divisiones, division, avanceHoras, hoy, empresaId, divId, modo]);
  const planes = useMemo(() => (previa && planesConfirmados
    ? [...planesConfirmados.filter((p) => (p.division_id || null) !== divId), { division_id: divId, confirmado_at: "9999", desde: previa.desde, items: previa.items, dias_extra: previa.dias_extra }]
    : planesConfirmados), [previa, planesConfirmados, divId]);
  // Las OT que se pueden mover: las del plan confirmado de la división
  const delPlan = useMemo(() => new Set((planVigente(planesConfirmados, divId)?.items || []).map((i) => String(i.ot))), [planesConfirmados, divId]);

  // Técnica sin terminar (parte 49): no antes del día hábil siguiente a su fin; con EXCEL hecho, solo aviso
  const espera = planDT?.espera || null;
  const noAntes = useMemo(() => (espera ? noAntesDeTecnica(espera) : null), [espera]);
  // Lo que necesita el plan vivo (también para ver cuánto se corre con un "Faltan X h" nuevo)
  // Las OT abiertas que no están en el último plan confirmado (Tadeo, 19/11:
  // M-7877 estaba planificada y no salía): van al final, en su propio grupo
  const fuera = useMemo(() => (planes ? otsFueraDelPlan({ planes, proyectos: abiertasPorOt, pausadas }) : []), [planes, abiertasPorOt, pausadas]);
  const fueraSet = useMemo(() => new Set(fuera), [fuera]);
  const vivoCon = useMemo(() => {
    if (!planes) return null;
    const items = itemsConFuera(itemsVigentes(planes), fuera, hoy, params);
    const opciones = {
      proyectos: abiertasPorOt, modulos: modulos || SIN_MODULOS, paneles,
      etapasCodigo: etapasDelPlan(cfgValor, etapas, divisiones),
      avance: avanceHoras?.avance || [], piezas: avanceHoras?.piezas || [],
      terminadas: new Set(proyectos.filter((p) => p.terminado_planilla).map((p) => String(p.ot))), hoy,
      params, horasSemana: horasSemanaDeGrilla(empleados, divisiones, cfgValor),
      personal: personalGantt(empleados, divisiones, params), diasExtra: diasExtraVigentes(planes), pausadas, noAntes,
      nombres: Object.fromEntries(procesos.map((q) => [q.id, q.nombre])),
    };
    return (m) => planVivo(items, { ...opciones, manual: m, retrabajo, retrabajoHecho });
  }, [planes, fuera, abiertasPorOt, modulos, paneles, cfgValor, params, empleados, proyectos, etapas, divisiones, avanceHoras, hoy, retrabajo, retrabajoHecho, pausadas, noAntes, procesos]);

  // Días que se trabajan: con horas en la grilla de horarios o de horas extra del plan
  const feriados = useMemo(() => feriadosDe(params), [params]);
  const laborable = useMemo(() => diaLaborable(horasSemanaDeGrilla(empleados, divisiones, cfgValor), planes ? diasExtraVigentes(planes) : null, feriados),
    [empleados, divisiones, cfgValor, planes, feriados]);

  const { renglones, todos, escala, grupos, tardes, corridas, sinMotivo } = useMemo(() => {
    // Mientras carga, listas vacías: los avisos se cuentan antes de saber si hay renglones
    if (!vivoCon) return { renglones: null, todos: null, tardes: [], corridas: [], sinMotivo: [] };
    const abiertas = abiertasPorOt;
    const procesos = vivoCon(manual);
    // En el orden del plan: la que arranca primero arriba
    const todos = [...procesos.values()].filter((r) => abiertas.has(r.ot)).map((r) => ({ ...r, proyecto: abiertas.get(r.ot), fuera: fueraSet.has(r.ot) }));
    const grupos = new Map();
    for (const r of todos) {
      const n = r.fuera ? GRUPO_FUERA : nombreDivisionOt(divisiones, r.proyecto.division);
      if (!grupos.has(n)) grupos.set(n, []);
      grupos.get(n).push(r);
    }
    // Los avisos y el Gantt de instalación siguen siendo solo del plan confirmado
    const renglones = todos.filter((r) => !r.fuera);
    return {
      renglones,
      todos,
      escala: escalaGantt(todos, { hoy, modo }),
      grupos: [...grupos].sort((a, b) => (a[0] === GRUPO_FUERA) - (b[0] === GRUPO_FUERA) || a[0].localeCompare(b[0], "es")),
      tardes: renglones.filter((r) => r.tarde).sort((a, b) => b.diasTarde - a.diasTarde),
      corridas: renglones.filter((r) => r.diasCorrido > 0).sort((a, b) => b.diasCorrido - a.diasCorrido),
      // Corridos solos por el plan vivo sin motivo anotado desde que se confirmó el plan
      sinMotivo: puedeAjustar && ajustes ? atrasosSinMotivo(new Map(renglones.map((r) => [r.ot, r])), ajustes, ultimaConfirmacion(planes)) : [],
    };
  }, [vivoCon, manual, abiertasPorOt, fueraSet, divisiones, hoy, modo, puedeAjustar, ajustes, planes]);
  // El Gantt de instalación usa el fin de producción de este mismo plan vivo (parte 43)
  useEffect(() => {
    if (onPlanVivo && renglones) onPlanVivo({ renglones, cfgValor, modulos: modulos || SIN_MODULOS });
  }, [onPlanVivo, renglones, cfgValor, modulos]);
  // ⏰ Procesos de hoy que ya llegaron a su hora de fin y no se terminaron
  // (Tadeo, 01/11): se revisa cada minuto; el celular lo avisa el cron fin-proceso
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const ventanasDia = useMemo(() => ventanasDeGrilla(empleados, divisiones, cfgValor), [empleados, divisiones, cfgValor]);
  const porTerminar = useMemo(() => {
    if (!renglones?.length) return [];
    const porOt = new Map(renglones.map((r) => [r.ot, r]));
    return finesVencidos(porOt, { hoy, ahoraMin: minutosArg(new Date(ahora)), ventanas: ventanasDia }).map((v) => ({ ...v, fila: porOt.get(v.ot) }));
  }, [renglones, hoy, ahora, ventanasDia]);
  const abrirAjuste = (r, q, soloMotivo = false) => {
    if (!puedeAjustar || !q) return;
    if (grande) cerrarGrande();
    // Un proceso completo solo puede tener retrabajo
    setEditar({ ot: r.ot, etapa: q.etapa, nombre: q.nombre, horas: q.horas, pendiente: q.pendiente ?? null, diasCorrido: q.diasCorrido || 0, soloMotivo,
      completo: !!q.completo || (q.pendiente ?? 1) <= 0, retrabajos: retrabajosDe(retrabajos, r.ot, q.etapa) });
  };
  // Cuántos días queda corrido el proceso con esas horas
  const diasCon = (ot, etapa) => (horas) => {
    const m = new Map(manual);
    m.set(`${ot}|${etapa}`, { horas, pendiente: null });
    return vivoCon(m).get(ot)?.procesos.find((q) => q.etapa === etapa)?.diasCorrido || 0;
  };

  // Orden de las OT que se pueden mover, como se ven ahora
  const ordenVisto = useMemo(() => (renglones || []).filter((r) => delPlan.has(r.ot)).map((r) => r.ot), [renglones, delPlan]);
  // Orden en que pasan por cada proceso, como se ven ahora
  const ordenVistoEtapa = useMemo(() => Object.fromEntries(procesosDe(params).map(({ id }) => [id, (renglones || [])
    .filter((r) => delPlan.has(r.ot)).map((r) => ({ ot: r.ot, q: r.procesos.find((z) => z.etapa === id) })).filter((x) => x.q)
    .sort((a, b) => a.q.t0 - b.q.t0).map((x) => x.ot)])), [renglones, delPlan, params]);
  const reordenar = puedeReordenar && ordenVisto.length > 1;
  const ordenOts = cambio?.ots || ordenVisto;
  const ordenDe = (etapa) => (etapa ? (cambio?.etapas || ordenVistoEtapa)[etapa] || [] : ordenOts);
  // Mover por OT pone todos los procesos en ese orden; mover en un proceso cambia solo ese
  const moverA = (ot, destino, etapa = null) => {
    const base = ordenDe(etapa);
    const i = base.indexOf(ot);
    if (i < 0 || destino < 0 || destino >= base.length || destino === i) return;
    setAviso(null);
    setCambio(etapa
      ? { ots: ordenOts, etapas: { ...(cambio?.etapas || ordenVistoEtapa), [etapa]: mover(base, i, destino) } }
      : { ots: mover(base, i, destino), etapas: null });
  };
  const [arrastre, setArrastre] = useState(null); // { ot, sobre, etapa }
  const empezarArrastre = (e, ot, etapa = null) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastre({ ot, sobre: ot, etapa });
  };
  const moverArrastre = (e) => {
    if (!arrastre || typeof document === "undefined" || !document.elementFromPoint) return;
    const fila = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-reordenable]");
    if ((fila?.getAttribute("data-etapa") || null) !== arrastre.etapa) return; // solo dentro del mismo proceso
    const ot = fila?.getAttribute("data-ot");
    if (ot && ot !== arrastre.sobre) setArrastre({ ...arrastre, sobre: ot });
  };
  const soltarArrastre = () => {
    if (!arrastre) return;
    const { ot, sobre, etapa } = arrastre;
    setArrastre(null);
    if (sobre !== ot) moverA(ot, ordenDe(etapa).indexOf(sobre), etapa);
  };
  const deshacer = () => { setCambio(null); setAviso(null); };
  // ▲ ⠿ ▼ de una OT (en un proceso, si viene `etapa`)
  const controles = (ot, etapa = null) => {
    const lista = ordenDe(etapa);
    const lugar = lista.indexOf(ot);
    const de = etapa ? ` en ${(procesos.find((e) => e.id === etapa) || ETAPAS_PLAN.find((e) => e.id === etapa))?.nombre}` : "";
    const boton = "bg-transparent border-none text-gypi-dim cursor-pointer disabled:opacity-30";
    return (
      <>
        <button type="button" aria-label={`Subir OT ${ot}${de}`} disabled={lugar <= 0 || confirmando} onClick={() => moverA(ot, lugar - 1, etapa)}
          className={`${boton} ${etapa ? "min-w-[28px] h-full" : "w-full min-h-[44px]"}`}>▲</button>
        <button type="button" aria-label={`Arrastrar OT ${ot}${de}`} disabled={confirmando}
          onPointerDown={(e) => empezarArrastre(e, ot, etapa)} onPointerMove={moverArrastre} onPointerUp={soltarArrastre} onPointerCancel={() => setArrastre(null)}
          className={`touch-none select-none bg-transparent border-none text-xl text-gypi-dim cursor-grab ${etapa ? "min-w-[28px] h-full" : "w-full min-h-[44px]"}`}>⠿</button>
        <button type="button" aria-label={`Bajar OT ${ot}${de}`} disabled={lugar < 0 || lugar >= lista.length - 1 || confirmando} onClick={() => moverA(ot, lugar + 1, etapa)}
          className={`${boton} ${etapa ? "min-w-[28px] h-full" : "w-full min-h-[44px]"}`}>▼</button>
      </>
    );
  };
  const confirmarOrden = async () => {
    if (!previa || confirmando) return;
    setConfirmando(true);
    setAviso(null);
    try {
      const r = await apiFetch("/api/planificacion", { method: "POST", body: JSON.stringify(previa) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo confirmar el plan.");
      // Sin números de prioridad (Tadeo, 29/10): Planificación toma el orden del plan confirmado
      setConfirmadoAca({ ...(d.plan || {}), items: d.plan?.items || previa.items, dias_extra: d.plan?.dias_extra || previa.dias_extra });
      setCambio(null);
      setAviso("✅ Plan confirmado con el orden nuevo. La planta ya lo ve.");
    } catch (e) {
      setAviso(e.message);
    } finally {
      setConfirmando(false);
    }
  };

  // Ancho visible del Gantt, para estirar las semanas elegidas a toda la pantalla
  const [anchoVisible, setAnchoVisible] = useState(0);
  const scrollRef = useRef(null);
  const observador = useRef(null);
  const medir = useCallback((el) => {
    scrollRef.current = el;
    observador.current?.disconnect();
    observador.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    observador.current = new ResizeObserver(() => setAnchoVisible(el.clientWidth));
    observador.current.observe(el);
  }, []);
  // "procesos" = procesos por OT; "ots" = OT por proceso
  const [forma, setForma] = useState(() => { try { return localStorage.getItem(CLAVE_FORMA) === "ots" ? "ots" : "procesos"; } catch { return "procesos"; } });
  const cambiarForma = (f) => { setForma(f); try { localStorage.setItem(CLAVE_FORMA, f); } catch { /* sin almacenamiento */ } };
  const [horizonte, setHorizonte] = useState(() => { try { const h = localStorage.getItem(CLAVE_HORIZONTE); return HORIZONTES_GANTT.some((x) => x.id === h) ? h : "todo"; } catch { return "todo"; } });
  const cambiarHorizonte = (h) => { setHorizonte(h); setCorrimiento(0); try { localStorage.setItem(CLAVE_HORIZONTE, h); } catch { /* sin almacenamiento */ } };
  const recortado = horizonte !== "todo";
  // Navegar (Tadeo, 29/10): con lo elegido, ◀ ▶ corren la ventana; con Todo, mueven la barra de desplazamiento
  const [corrimiento, setCorrimiento] = useState(0);
  const [grande, setGrande] = useState(false);
  // Siempre minimizada al abrir (Tadeo, 05/11): el Gantt se ve entero
  const [verAvisos, setVerAvisos] = useState(false);
  // 📐 Técnica: las que esperan su fin y las que arrancan con EXCEL hecho pero Técnica sin terminar
  const enPlan = new Set((renglones || []).map((r) => r.ot));
  const esperanTecnica = (renglones || []).filter((r) => r.esperaTecnica);
  const tecnicaAbierta = espera ? [...espera].filter(([ot, e]) => enPlan.has(ot) && (e.excel || e.sinPlan)).map(([ot, e]) => ({ ot, ...e, proyecto: abiertasPorOt.get(ot) })) : [];
  // 🎨 Lustrado tercerizado (221): las que están en el lustrador (las atrasadas primero)
  const enLustrador = [...lustradoDeOt].filter(([ot, l]) => abiertasPorOt.has(ot) && estadoLustrado(l) === "en_lustrador")
    .map(([ot, l]) => ({ ot, l, atrasado: lustradoAtrasado(l), proyecto: abiertasPorOt.get(ot) }))
    .sort((a, b) => b.atrasado - a.atrasado || diasEnLustrador(b.l) - diasEnLustrador(a.l));
  const hayAvisos = enLustrador.length > 0 || porTerminar.length > 0 || enPausa.length > 0 || tardes.length > 0 || corridas.length > 0 || sinMotivo.length > 0 || esperanTecnica.length > 0 || tecnicaAbierta.length > 0;
  const cantAvisos = enLustrador.length + porTerminar.length + enPausa.length + tardes.length + corridas.length + sinMotivo.length + esperanTecnica.length + tecnicaAbierta.length;
  // En pantalla completa en el celular, botones, colores y avisos ocupaban media pantalla (Tadeo, 05/11):
  // quedan plegados detrás de "☰ Opciones" y "🔔" para que el Gantt use toda la pantalla.
  const [verOpciones, setVerOpciones] = useState(false);
  const [buscar, setBuscar] = useState("");
  const cerrarGrande = () => { setGrande(false); setVerOpciones(false); setVerAvisos(false); salirPantallaCompleta(); };
  useEscape(cerrarGrande, grande);
  useEffect(() => () => { salirPantallaCompleta(); }, []);

  const ventana = ventanaGantt(escala, horizonte, hoy, corrimiento);
  const semanas = ventana.semanas;
  const totalDias = ventana.dias;
  const { px, vista } = escalaAncho(anchoVisible - ETIQUETAS - MARGEN_FIN - 2, totalDias);
  const ancho = totalDias * px + MARGEN_FIN;
  const desde = ventana.desde || hoy;
  const finVentana = recortado ? totalDias * px : Infinity; // con horizonte, las barras se cortan al final
  const x = (fecha) => Math.min(finVentana, Math.max(0, diasDesde(desde, fecha) * px));
  const xHoy = x(hoy);
  const xSem = (s) => x(s.desde);
  const anchoSem = (s) => diasDesde(s.desde, s.hasta) * px;
  // Se abre mostrando la semana actual (con una semana antes), no la más vieja
  const [scroll, setScroll] = useState({ x: 0, max: 0 });
  const leerScroll = () => {
    const el = scrollRef.current;
    if (el) setScroll({ x: el.scrollLeft, max: Math.max(0, el.scrollWidth - el.clientWidth) });
  };
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = Math.max(0, xHoy - 7 * px);
    leerScroll();
  }, [xHoy, px, grande]);
  const desplazar = (x) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, x);
    leerScroll();
  };
  const navegar = (paso) => {
    if (recortado) { setCorrimiento((c) => c + paso); return; }
    desplazar((scrollRef.current?.scrollLeft || 0) + paso * 7 * px);
  };
  const irAHoy = () => (recortado ? setCorrimiento(0) : desplazar(xHoy - 7 * px));

  if (!renglones) return <div className="gypi-dots py-6" role="status" aria-label="Cargando"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>;
  if (!todos.length) {
    return (
      <div className="g-card py-8 px-6 text-center">
        <div className="text-[28px] mb-2">📅</div>
        <div className="text-sm font-bold text-gypi-text mb-1">No hay OT planificadas</div>
        <div className="text-xs text-gypi-dim">Acá se ve el plan confirmado en Producción → Planificación: armalo en 📊 Carga con &quot;Ordenar automáticamente&quot; y tocá &quot;Confirmar plan&quot;.</div>
      </div>
    );
  }

  // Días sin trabajo (sin horas en la grilla ni horas extra): quedan vacíos y las barras los saltan
  const sinTrabajo = Array.from({ length: totalDias }, (_, d) => sumarDias(desde, d)).filter((f) => !laborable(f));
  const huecos = sinTrabajo.map((f) => [x(f), Math.min(finVentana, x(f) + px)]);
  /** Los pedazos de [a, b] que caen en días de trabajo. */
  const tramosX = (a, b) => {
    const out = [];
    let ini = a;
    for (const [h0, h1] of huecos) {
      if (h1 <= ini || h0 >= b) continue;
      if (h0 > ini) out.push([ini, h0]);
      ini = Math.max(ini, h1);
    }
    if (b > ini) out.push([ini, b]);
    return out.length ? out : [[a, b]];
  };
  // Fondo de cada renglón: días sin trabajo más oscuros, separadores de semana y la línea de hoy
  const fondoDe = (alto) => (
    <g>
      {vista !== "mes" && sinTrabajo.map((f) => <rect key={f} data-sin-trabajo={f} data-feriado={feriados.has(f) ? f : undefined} x={x(f)} y={0} width={px} height={alto} className="fill-gypi-surf-hi" />)}
      {vista !== "mes" && semanas.map((s) => <rect key={s.inicio} x={xSem(s)} y={0} width={1} height={alto} className="fill-gypi-border" />)}
      {vista === "mes" && Array.from({ length: totalDias }, (_, d) => sumarDias(desde, d)).filter((f) => f.endsWith("-01"))
        .map((f) => <rect key={f} x={x(f)} y={0} width={1} height={alto} className="fill-gypi-border" />)}
      <rect x={xHoy} y={0} width={2} height={alto} className="fill-gypi-amber" fillOpacity={0.7} />
    </g>
  );
  const fondo = fondoDe(FILA);
  const fondoOt = fondoDe(FILA_OT);
  // Barra de un proceso con sus horas al lado (la misma en las dos formas)
  const barra = (q, etapa, dy = 0) => {
    if (q.hasta < desde) return null; // queda antes de lo que se ve
    const x0 = q.desde < desde ? 0 : Math.min(finVentana, x(q.desde) + q.ini * px);
    const x1 = Math.min(finVentana, x(q.hasta) + q.fin * px);
    const estado = estadoDe(q);
    // Lo ya pasado (desde que arrancó hasta hoy) como una línea finita (Tadeo,
    // 01/11); lo que falta, lleno. Los días sin trabajo quedan vacíos.
    const corte = q.completo ? x1 : Math.min(Math.max(x0, xHoy), x1);
    const pasado = corte > x0 ? tramosX(x0, corte) : [];
    // Empezado pero esperando su turno (Tadeo, 05/11): de hoy hasta que se
    // vuelve a trabajar, línea punteada; lleno solo cuando se trabaja
    const xTrabaja = q.trabajaDesde && !q.completo ? Math.min(x1, Math.max(corte, q.trabajaDesde < desde ? 0 : Math.min(finVentana, x(q.trabajaDesde) + (q.trabajaIni || 0) * px))) : corte;
    const espera = xTrabaja > corte ? tramosX(corte, xTrabaja) : [];
    const futuro = x1 > xTrabaja ? tramosX(xTrabaja, Math.max(xTrabaja + 3, x1)) : [];
    const contorno = futuro.length ? futuro : tramosX(x0, Math.max(x0 + 3, x1));
    return (
      <>
        {pasado.map(([a, b], i) => <rect key={`p${i}`} data-pasado={i === 0 ? etapa : undefined} x={a} y={BARRA.y + dy + (BARRA.alto - LINEA) / 2} width={Math.max(1, b - a)} height={LINEA} rx={2} className={colorProc(etapa)} />)}
        {espera.map(([a, b], i) => <line key={`e${i}`} data-espera={i === 0 ? etapa : undefined} x1={a} x2={b} y1={BARRA.y + dy + BARRA.alto / 2} y2={BARRA.y + dy + BARRA.alto / 2} strokeWidth={LINEA} strokeDasharray="4 6" className={trazoProc(etapa)} />)}
        {futuro.map(([a, b], i) => <rect key={`f${i}`} data-falta={i === 0 ? etapa : undefined} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3} className={colorProc(etapa)} />)}
        {(q.hechos || []).map((h, i) => {
          // Retrabajo terminado: de cuándo se cargó a cuándo se terminó
          const a = h.fecha < desde ? 0 : Math.min(finVentana, x(h.fecha) + h.frac * px);
          const b = h.hastaFecha < desde ? 0 : Math.min(finVentana, x(h.hastaFecha) + h.hastaFrac * px);
          return b >= a ? <rect key={i} data-retrabajo-hecho={etapa} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3} className="fill-gypi-red" fillOpacity={0.6} /> : null;
        })}
        {q.retrabajo > 0 && q.retrabajoDesde && (() => {
          // Retrabajo (147): la parte final de la barra, en rojo
          const xr = q.retrabajoDesde < desde ? 0 : Math.min(finVentana, x(q.retrabajoDesde) + (q.retrabajoIni || 0) * px);
          return x1 > xr ? tramosX(xr, x1).map(([a, b], i) => <rect key={`r${i}`} data-retrabajo={i === 0 ? etapa : undefined} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3} className="fill-gypi-red" />) : null;
        })()}
        {contorno.map(([a, b], i) => (
          <rect key={`c${i}`} data-proceso={i === 0 ? etapa : undefined} data-estado={i === 0 ? estado : undefined} x={a} y={BARRA.y + dy} width={Math.max(3, b - a)} height={BARRA.alto} rx={3}
            className={CONTORNO[estado] || undefined} fill="transparent" strokeWidth={CONTORNO[estado] ? 3 : 0} strokeDasharray={estado === "corrido" ? "6 3" : undefined} />
        ))}
        <text x={Math.max(x0, x1) + 6} y={18 + dy} className={`text-[13px] font-bold ${q.tarde ? "fill-gypi-red" : "fill-gypi-text"}`}>
          {q.completo ? "✓" : fmtH(q.horas)}{q.personas && !q.completo ? ` · 👷 ${q.personas}` : ""}{q.manual && !q.completo ? " ⏱" : ""}{q.retrabajo > 0 ? ` 🔁 ${fmtH(q.retrabajo)}` : ""}{q.tarde ? " ⚠" : q.corrido ? " ↪" : ""}
        </text>
      </>
    );
  };
  // 🎨 Lustrado (221): el tiempo afuera, sin horas de planta. Estimado = solo contorno punteado
  const tramoDe = (r) => {
    const l = lustradoDeOt.get(String(r.ot));
    return l ? tramoLustrado(l, r, hoy) : null;
  };
  const barraLustrado = (r) => {
    const t = tramoDe(r);
    if (!t || t.hasta < desde) return null;
    const x0 = t.desde < desde ? 0 : x(t.desde);
    const x1 = Math.max(x0 + 3, Math.min(finVentana, x(t.hasta) + px));
    const l = lustradoDeOt.get(String(r.ot));
    const previstos = Number(l?.dias_previstos) || DIAS_PREVISTOS_LUSTRADO;
    const texto = t.estado === "volvio" ? "✓ volvió" : t.estado === "en_lustrador" ? (t.atrasado ? `⚠ día ${Math.floor(diasEnLustrador(l)) + 1}, eran ${previstos}` : `vuelve ~${fechaCortaLustrado(t.hasta)}`) : `sale ~${fechaCortaLustrado(t.desde)} · ${previstos} d`;
    return (
      <>
        <rect data-lustrado={t.estado} data-estimado={t.estimado ? "si" : undefined} x={x0} y={BARRA.y} width={x1 - x0} height={BARRA.alto} rx={3}
          className={t.estimado ? "stroke-pink-500" : t.atrasado ? "fill-pink-500 stroke-gypi-red" : "fill-pink-500"}
          fill={t.estimado ? "transparent" : undefined} fillOpacity={t.estado === "volvio" ? 0.4 : undefined}
          strokeWidth={t.estimado || t.atrasado ? 3 : 0} strokeDasharray={t.estimado ? "6 3" : undefined} />
        <text x={x1 + 6} y={18} className={`text-[13px] font-bold ${t.atrasado ? "fill-gypi-red" : "fill-gypi-text"}`}>{texto}</text>
      </>
    );
  };
  // OT por proceso: en cada proceso, las OT en el orden en que pasan por la máquina
  const porProceso = (filas) => procesos.map((e) => ({
    etapa: e,
    filas: filas.map((r) => ({ r, q: r.procesos.find((z) => z.etapa === e.id) })).filter((f) => f.q && (!recortado || enVentana(f.q, ventana)))
      .sort((a, b) => a.q.desde.localeCompare(b.q.desde) || a.q.ini - b.q.ini),
  })).filter((g) => g.filas.length);

  const cabeceraSemanas = semanas.map((s) => (
    <g key={s.inicio}>
      {s.actual && <rect x={xSem(s)} y={0} width={anchoSem(s)} height={CAB} className="fill-gypi-amber" fillOpacity={0.15} />}
      <rect x={xSem(s)} y={0} width={1} height={CAB} className="fill-gypi-border" />
      <text x={xSem(s) + anchoSem(s) / 2} y={19} textAnchor="middle" className={`text-[14px] font-bold ${s.actual ? "fill-gypi-text" : "fill-gypi-dim"}`}>{s.numero != null ? `S${s.numero}` : diaMes(s.inicio)}</text>
      {s.numero != null && <text x={xSem(s) + anchoSem(s) / 2} y={37} textAnchor="middle" className="text-[13px] fill-gypi-mute">{diaMes(s.inicio)}</text>}
    </g>
  ));
  // Por días: arriba la semana, abajo cada día (sábado y domingo más claros;
  // con lugar, el nombre del día y la fecha)
  const conNombre = px >= 80;
  const cabeceraDias = semanas.map((s) => (
    <g key={s.inicio}>
      {s.actual && <rect x={xSem(s)} y={0} width={anchoSem(s)} height={20} className="fill-gypi-amber" fillOpacity={0.15} />}
      <rect x={xSem(s)} y={0} width={1} height={CAB} className="fill-gypi-border" />
      <text x={xSem(s) + 6} y={16} className={`text-[14px] font-bold ${s.actual ? "fill-gypi-text" : "fill-gypi-dim"}`}>
        {s.numero != null ? `S${s.numero} · ${diaMes(s.inicio)}` : diaMes(s.inicio)}
      </text>
      {Array.from({ length: diasDesde(s.desde, s.hasta) }, (_, d) => {
        const dia = sumarDias(s.desde, d);
        const finde = !laborable(dia);
        return (
          <g key={dia}>
            {dia === hoy && <rect x={x(dia)} y={21} width={px} height={CAB - 21} className="fill-gypi-amber" fillOpacity={0.35} />}
            {conNombre && d > 0 && <rect x={x(dia)} y={21} width={1} height={CAB - 21} className="fill-gypi-border" />}
            <text x={x(dia) + px / 2} y={39} textAnchor="middle" className={`text-[14px] ${finde ? "fill-gypi-mute" : "fill-gypi-text font-bold"}`}>
              {conNombre ? `${feriados.has(dia) ? "Feriado" : DIAS[diaSemana(dia)]} ${diaMes(dia)}` : Number(dia.slice(8))}
            </text>
          </g>
        );
      })}
    </g>
  ));
  // Por mes: el nombre de cada mes y, abajo, el número de semana
  const meses = [];
  for (let d = 0; d < totalDias; d++) {
    const f = sumarDias(desde, d);
    if (d === 0 || f.endsWith("-01")) meses.push({ f, x: d * px });
  }
  const cabeceraMes = (
    <g>
      {meses.map((m, i) => {
        const fin = meses[i + 1]?.x ?? totalDias * px;
        const actual = hoy.slice(0, 7) === m.f.slice(0, 7);
        return (
          <g key={m.f}>
            {actual && <rect x={m.x} y={0} width={fin - m.x} height={20} className="fill-gypi-amber" fillOpacity={0.15} />}
            <rect x={m.x} y={0} width={1} height={CAB} className="fill-gypi-border" />
            <text x={m.x + 6} y={16} className={`text-[14px] font-bold ${actual ? "fill-gypi-text" : "fill-gypi-dim"}`}>{fin - m.x > 60 ? `${MESES[Number(m.f.slice(5, 7)) - 1]} ${m.f.slice(0, 4)}` : ""}</text>
          </g>
        );
      })}
      {semanas.map((s) => s.numero != null && <text key={s.inicio} x={xSem(s) + anchoSem(s) / 2} y={38} textAnchor="middle" className="text-[13px] fill-gypi-mute">S{s.numero}</text>)}
    </g>
  );

  const verDetalle = (p) => { if (grande) cerrarGrande(); onVerDetalle?.(p); };
  // Con un horizonte elegido, solo las OT con algún proceso en esas semanas
  // 🔎 Buscar (19/11): solo cambia lo que se ve; el orden y el plan siguen con todas
  const buscadas = buscar.trim() ? new Set(buscarOts(todos.map((r) => r.proyecto), buscar).map((p) => String(p.ot))) : null;
  const enLoElegido = (r) => !recortado || r.procesos.some((q) => enVentana(q, ventana));
  const gruposVistos = grupos
    .map(([division, filas]) => [division, filas.filter((r) => (!buscadas || buscadas.has(r.ot)) && enLoElegido(r))])
    .filter(([, filas]) => filas.length);
  // Lo buscado que no se ve, con el motivo
  const noSeVen = buscar.trim() ? (() => {
    const dibujadas = new Map(todos.map((r) => [r.ot, r]));
    const vigentes = new Set(itemsVigentes(planes || []).map((i) => String(i.ot)));
    return buscarOts([...abiertasPorOt.values()], buscar).slice(0, 20).map((p) => {
      const r = dibujadas.get(String(p.ot));
      if (r) return enLoElegido(r) ? null : { p, texto: `Arranca el ${fechaCorta(r.inicio)} y termina el ${fechaCorta(r.fin)}: queda fuera de lo elegido arriba. Tocá "Ver: Todo".` };
      return { p, texto: motivoSinDibujar(p, { dibujadas: new Set(dibujadas.keys()), pausadas, fuera: fueraSet, vigentes }) };
    }).filter((x) => x?.texto);
  })() : [];

  const verControles = !grande || verOpciones;
  // En pantalla completa, botones más angostos para que entren en una sola fila del celular
  const boton = grande ? "min-h-11 px-3 rounded-xl border border-gypi-border bg-gypi-surface text-gypi-text text-[14px] font-bold cursor-pointer" : "g-btn g-btn-secondary";
  const navegacion = (
    <div className={`flex items-center gap-2 mb-2 ${grande ? "shrink-0 flex-wrap" : ""}`} role="group" aria-label="Moverse en el Gantt">
        <button type="button" onClick={() => navegar(-1)} aria-label={recortado ? "Ver antes" : "Una semana para atrás"} className={`${boton} min-w-11`}>◀</button>
        <button type="button" onClick={irAHoy} className={boton}>Hoy</button>
        <button type="button" onClick={() => navegar(1)} aria-label={recortado ? "Ver después" : "Una semana para adelante"} className={`${boton} min-w-11`}>▶</button>
        {!grande && !recortado && scroll.max > 0 && (
          <input type="range" min={0} max={Math.round(scroll.max)} value={Math.round(scroll.x)} onChange={(e) => desplazar(Number(e.target.value))}
            aria-label="Desplazar el Gantt hacia atrás o adelante" className="flex-1 min-w-0 accent-gypi-amber" />
        )}
        {!grande && recortado && <span className="text-[14px] text-gypi-dim">{corrimiento === 0 ? "Desde hoy" : `Del ${fechaCorta(ventana.desde)} al ${fechaCorta(sumarDias(ventana.hasta, -1))}`}</span>}
      {grande && (
        <>
          <button type="button" onClick={() => setVerOpciones((v) => !v)} aria-expanded={verOpciones} className={boton}>
            {verOpciones ? "▾ Opciones" : "☰ Opciones"}
          </button>
          {hayAvisos && (
            <button type="button" onClick={() => setVerAvisos((v) => !v)} aria-expanded={verAvisos} aria-label={`🔔 ${cantAvisos} avisos`}
              className={`${boton} ${tardes.length || porTerminar.length ? "text-gypi-red" : ""}`}>🔔 {cantAvisos}</button>
          )}
          <button type="button" onClick={cerrarGrande} className={boton}>✕ Salir</button>
        </>
      )}
    </div>
  );

  return (
    <div className={grande ? "fixed inset-0 z-[300] bg-gypi-bg p-2 flex flex-col" : ""} role={grande ? "dialog" : undefined} aria-label={grande ? "Gantt de OT en pantalla completa" : undefined}>
      {grande && navegacion}
      <div className={grande ? "shrink-0 max-h-[50vh] overflow-auto" : ""}>
      {verControles && (
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className="flex gap-1.5" role="group" aria-label="Forma del Gantt">
          <Chip active={forma === "procesos"} onClick={() => cambiarForma("procesos")}>Procesos por OT</Chip>
          <Chip active={forma === "ots"} onClick={() => cambiarForma("ots")}>OT por proceso</Chip>
        </div>
        <input type="search" className="g-input !w-auto min-w-[180px] min-h-11" value={buscar} onChange={(e) => setBuscar(e.target.value)}
          placeholder="🔎 Buscar OT" aria-label="Buscar una OT en el Gantt" />
        <div className="flex flex-wrap gap-1.5 items-center" role="group" aria-label="Qué se ve">
          <span className="text-[14px] text-gypi-dim">Ver:</span>
          {HORIZONTES_GANTT.map((h) => (
            <Chip key={h.id} active={horizonte === h.id} onClick={() => cambiarHorizonte(h.id)}>{h.label}</Chip>
          ))}
        </div>
        <button type="button" onClick={refrescar} disabled={refrescando}
          className="ml-auto min-h-11 px-3 rounded-xl border border-gypi-border bg-gypi-surface text-gypi-text text-[14px] font-bold cursor-pointer disabled:opacity-60">
          {refrescando ? "Refrescando…" : "🔄 Refrescar"}
        </button>
        {!grande && (
          <button type="button" onClick={() => { setGrande(true); pedirPantallaCompleta(); }}
            className="min-h-11 px-3 rounded-xl border border-gypi-border bg-gypi-surface text-gypi-text text-[14px] font-bold cursor-pointer">
            ⛶ Pantalla completa
          </button>
        )}
      </div>
      )}
      {verControles && (
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[15px] text-gypi-text mb-2" aria-label="Colores del Gantt">
        {procesos.map((e) => (
          <span key={e.id} className="flex items-center gap-1.5"><span aria-hidden="true" className={`inline-block w-4 h-4 rounded-sm ${muestraProc(e.id)}`} />{e.nombre}</span>
        ))}
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-4 h-4 rounded-sm border-[3px] border-gypi-red" /><span className={tardes.length ? "text-gypi-red font-bold" : ""}>⚠ Termina después de su fecha límite {tardes.length}</span></span>
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-4 h-4 rounded-sm border-[3px] border-dashed border-proc-margen" /><span className={corridas.length ? "font-bold" : ""}>↪ Se corrió del plan {corridas.length}</span></span>
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-4 h-4 rounded-sm bg-gypi-red" />🔁 Retrabajo</span>
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-5 border-t-4 border-dotted border-gypi-dim" />Espera su turno</span>
      </div>
      )}
      {hayAvisos && (!grande || verAvisos) && (
        <section aria-label="Avisos del Gantt" className="mb-2 rounded-xl border border-gypi-border bg-gypi-surface px-3 shrink-0">
          {/* Los avisos tapaban el Gantt (Tadeo, 05/11): una sola barra que arranca siempre minimizada */}
          <button type="button" onClick={() => setVerAvisos((v) => !v)} aria-expanded={verAvisos}
            className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 bg-transparent border-0 p-0 min-h-11 cursor-pointer text-left text-[15px] font-bold text-gypi-text">
            <span>🔔 Avisos:</span>
            {porTerminar.length > 0 && <span className="text-gypi-amber-ink">⏰ {porTerminar.length} por terminar</span>}
            {enPausa.length > 0 && <span>⏸ {enPausa.length} en pausa</span>}
            {enLustrador.length > 0 && <span className={enLustrador.some((x) => x.atrasado) ? "text-gypi-red" : ""}>🎨 {enLustrador.length} en el lustrador</span>}
            {tardes.length > 0 && <span className="text-gypi-red">⚠ {tardes.length} después de su fecha límite</span>}
            {corridas.length > 0 && <span className="text-gypi-amber-ink">↪ {corridas.length} {corridas.length === 1 ? "corrida" : "corridas"} del plan</span>}
            {sinMotivo.length > 0 && <span>📝 {sinMotivo.length} sin motivo</span>}
            {esperanTecnica.length > 0 && <span>📐 {esperanTecnica.length} esperan Técnica</span>}
            {tecnicaAbierta.length > 0 && <span className="text-gypi-amber-ink">📐 {tecnicaAbierta.length} con Técnica sin terminar</span>}
            <span className="ml-auto text-[14px] text-gypi-dim font-normal">{verAvisos ? "▾ Minimizar" : "▸ Ver"}</span>
          </button>
          {verAvisos && (
            <div className={`pb-3 flex flex-col gap-2 ${grande ? "" : "overflow-auto max-h-[45vh]"}`}>
              {porTerminar.length > 0 && (
              <section aria-label="Procesos por terminar" className="rounded-xl border-2 border-gypi-amber bg-gypi-amber/10 p-3">
                <div className="text-[15px] font-bold text-gypi-text mb-1">⏰ Ya tenían que terminar · {porTerminar.length}</div>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {porTerminar.map((v) => (
                    <li key={v.clave} className="flex flex-wrap items-center gap-2 text-[15px] text-gypi-text">
                      <span className="flex-1 min-w-0"><NombreOt proyecto={v.fila?.proyecto || abiertasPorOt.get(String(v.ot)) || { ot: v.ot }} /> · {v.nombre} tenía que terminar a las {v.hora}</span>
                      {puedeAjustar && (
                        <button type="button" onClick={() => abrirAjuste(v.fila, v.fila.procesos.find((q) => q.etapa === v.etapa))}
                          aria-label={`⏱ ${v.nombre} de la OT ${v.ot} necesita más tiempo`} className="g-btn g-btn-secondary">⏱ Necesita más tiempo</button>
                      )}
                      <button type="button" onClick={() => verDetalle(v.fila.proyecto)} aria-label={`Ver la OT ${v.ot} para marcar ${v.nombre} terminado`} className="g-btn g-btn-secondary">✅ Ver / marcar terminado</button>
                    </li>
                  ))}
                </ul>
              </section>
              )}
              {(esperanTecnica.length > 0 || tecnicaAbierta.length > 0) && (
              <section aria-label="Técnica antes de Producción" className="rounded-xl border-2 border-proc-margen bg-proc-margen/10 p-3">
                <div className="text-[15px] font-bold text-gypi-text mb-1">📐 Técnica antes de Producción</div>
                <div className="text-[13px] text-gypi-dim mb-1">Producción arranca el día hábil siguiente a que termina la Técnica de la OT (en el Gantt 📐 Diseño y Técnica). Si EXCEL ya está hecho puede arrancar antes, pero conviene esperar que esté todo.</div>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {esperanTecnica.map((r) => (
                    <li key={`e-${r.ot}`}>
                      <button type="button" onClick={() => verDetalle(r.proyecto)} className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-text">
                        <NombreOt proyecto={r.proyecto} /> · espera Técnica: arranca el {fechaCorta(r.esperaTecnica)}
                      </button>
                    </li>
                  ))}
                  {tecnicaAbierta.map((x) => (
                    <li key={`a-${x.ot}`}>
                      <button type="button" onClick={() => verDetalle(x.proyecto)} className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-amber-ink font-bold">
                        <NombreOt proyecto={x.proyecto || { ot: x.ot }} /> · ⚠ {x.excel ? "Técnica sin terminar (EXCEL hecho)" : "Técnica sin planificar (faltan horas o arquitectas)"}{x.finTecnica ? `: termina el ${fechaCorta(x.finTecnica)}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              )}
              {enLustrador.length > 0 && (
              <section aria-label="OT en el lustrador" className="rounded-xl border border-gypi-border bg-gypi-bg p-3">
                <div className="text-[15px] font-bold mb-1">🎨 En el lustrador · {enLustrador.length}</div>
                <div className="text-[13px] text-gypi-dim mb-1">No se pueden entregar ni instalar hasta que vuelvan. Si el lustrado es antes del armado, se arma lo demás.</div>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {enLustrador.map((x) => (
                    <li key={x.ot}>
                      <button type="button" onClick={() => verDetalle(x.proyecto)}
                        className={`w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] ${x.atrasado ? "text-gypi-red font-bold" : "text-gypi-text"}`}>
                        <NombreOt proyecto={x.proyecto || { ot: x.ot }} /> · {textoLustrado(x.l).replace(/^🎨 /, "")}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              )}
              {enPausa.length > 0 && (
              <section aria-label="OT en pausa" className="rounded-xl border border-gypi-border bg-gypi-bg p-3">
                <div className="text-[15px] font-bold mb-1">⏸ En pausa · {enPausa.length}</div>
                <div className="text-[13px] text-gypi-dim mb-1">No están en el Gantt: las otras OT ocupan su lugar. Al reanudarlas vuelven al plan desde ese día.</div>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {enPausa.map((x) => (
                    <li key={x.ot}>
                      <button type="button" onClick={() => verDetalle(x.proyecto)}
                        className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-text">
                        <NombreOt proyecto={x.proyecto || { ot: x.ot }} /> · {textoPausa(x.pausa).replace(/^⏸ /, "")}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              )}
              {(tardes.length > 0 || corridas.length > 0) && (
              <section aria-label="Alertas del plan" className="rounded-xl border border-gypi-red/40 bg-gypi-red/5 p-3">
                <div className="text-[15px] font-bold text-gypi-red mb-1">⚠ {tardes.length} después de su fecha límite · ↪ {corridas.length} corridas del plan</div>
                <ul className="list-none m-0 p-0 flex flex-col gap-1">
                  {[...tardes, ...corridas.filter((r) => !r.tarde)].map((r) => (
                    <li key={r.ot}>
                      <button type="button" onClick={() => verDetalle(r.proyecto)}
                        className="w-full text-left bg-transparent border-0 p-0 min-h-11 cursor-pointer text-[15px] text-gypi-text">
                        <NombreOt proyecto={r.proyecto || abiertasPorOt.get(String(r.ot)) || { ot: r.ot }} /> · termina el {fechaCorta(r.fin)}
                        {r.tarde && <span className="text-gypi-red font-bold"> · ⚠ {dias(r.diasTarde)} después de su fecha límite ({textoLimite(r)})</span>}
                        {r.diasCorrido > 0 && <span className="text-gypi-amber-ink font-bold"> · ↪ se corrió {dias(r.diasCorrido)} del plan confirmado</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                {sinMotivo.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-gypi-border" role="group" aria-label="Atrasos sin motivo">
                    <div className="text-[15px] font-bold text-gypi-amber-ink mb-1">📝 Atrasos sin motivo · {sinMotivo.length}</div>
                    <ul className="list-none m-0 p-0 flex flex-col gap-1">
                      {sinMotivo.map((a) => (
                        <li key={`${a.ot}-${a.etapa}`} className="flex items-center gap-2 text-[15px] text-gypi-text">
                          <span className="flex-1 min-w-0"><NombreOt proyecto={a.fila?.proyecto || abiertasPorOt.get(String(a.ot)) || { ot: a.ot }} /> · {a.nombre} · ↪ se corrió {dias(a.dias)}</span>
                          <button type="button" onClick={() => abrirAjuste(a.fila, a.fila.procesos.find((q) => q.etapa === a.etapa), true)}
                            aria-label={`Anotar por qué se corrió ${a.nombre} de la OT ${a.ot}`} className="g-btn g-btn-secondary">Anotar motivo</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
              )}
            </div>
          )}
        </section>
      )}
      {reordenar && (cambio ? (
        <div role="status" aria-label="Orden nuevo sin confirmar" className="mb-2 rounded-xl border-2 border-gypi-amber bg-gypi-amber/10 p-3 shrink-0">
          <div className="text-[15px] font-bold text-gypi-text mb-1">Vista previa del orden nuevo</div>
          <div className="text-[14px] text-gypi-dim mb-2">
            {!modulos ? "Calculando…" : previa ? "Así quedaría el plan, con el mismo cálculo de Planificación. La planta sigue viendo el plan confirmado hasta que confirmes." : "Con este orden no queda nada para planificar (no hay horas pendientes o nadie en la grilla de horarios)."}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={confirmarOrden} disabled={!previa || confirmando} className="g-btn g-btn-primary">{confirmando ? "Confirmando…" : "✅ Confirmar nuevo orden"}</button>
            <button type="button" onClick={deshacer} disabled={confirmando} className="g-btn g-btn-secondary">↩ Deshacer</button>
          </div>
        </div>
      ) : verControles && (
        <div className="text-[14px] text-gypi-dim mb-2">
          {forma === "procesos"
            ? "Para cambiar el orden, arrastrá una OT desde ⠿ o usá ▲▼ (todos los procesos quedan en ese orden): antes de confirmar ves cómo queda."
            : "Para cambiar el orden de un solo proceso, arrastrá una OT desde ⠿ o usá ▲▼ dentro de ese proceso: antes de confirmar ves cómo queda."}
        </div>
      ))}
      {aviso && <div role="status" className="text-[14px] font-bold text-gypi-text mb-2">{aviso}</div>}
      </div>
      {!grande && navegacion}
      {/* Con scroll propio para que la fila de las fechas quede fija arriba al bajar */}
      <div ref={medir} onScroll={leerScroll} className={`overflow-auto rounded-xl border border-gypi-border ${grande ? "flex-1 min-h-0" : "max-h-[75vh]"}`}>
        <div className="min-w-max">
          <div className="flex border-b border-gypi-border sticky top-0 z-20 bg-gypi-bg">
            <div className="sticky left-0 z-30 w-[260px] shrink-0 bg-gypi-bg px-2 flex items-end pb-1 text-[14px] font-bold text-gypi-dim">OT · horas que faltan</div>
            <svg width={ancho} height={CAB} aria-hidden="true" className="block">
              {vista === "dias" ? cabeceraDias : vista === "semanas" ? cabeceraSemanas : cabeceraMes}
            </svg>
          </div>
          {noSeVen.length > 0 && (
            <ul aria-label="OT buscadas que no se ven" className="sticky left-0 w-[min(100%,640px)] list-none m-0 px-3 py-2 flex flex-col gap-1 text-[15px] text-gypi-text">
              {noSeVen.map(({ p, texto }) => <li key={p.id ?? p.ot}><b>{p.ot}</b>: {texto}</li>)}
            </ul>
          )}
          {!gruposVistos.length && !noSeVen.length && <div className="px-3 py-6 text-[15px] text-gypi-dim">No hay procesos planificados {horizonte === "1d" ? "para hoy" : `en lo elegido (${HORIZONTES_GANTT.find((h) => h.id === horizonte)?.label} desde hoy)`}.</div>}
          {gruposVistos.map(([division, filas]) => (
            <div key={division}>
              <div className="sticky left-0 w-[260px] px-2 pt-2 pb-1 text-[15px] font-bold text-gypi-text bg-gypi-bg">{division} · {filas.length}</div>
              {division === GRUPO_FUERA && (
                <p className="sticky left-0 w-[min(100%,640px)] m-0 px-2 pb-1 text-[14px] text-gypi-dim">Están abiertas y no figuran en el último plan confirmado. Van al final, después de todas las del plan. Para darles su lugar, volvé a confirmar el plan en Planificación.</p>
              )}
              {forma === "ots" && porProceso(filas).map(({ etapa: e, filas: enProceso }) => (
                <section key={e.id} aria-label={`${e.nombre}: ${enProceso.length} OT`} data-bloque={e.id}>
                  <div className="sticky left-0 w-[260px] px-2 pt-2 pb-1 flex items-center gap-1.5 text-[15px] font-bold text-gypi-text bg-gypi-bg">
                    <span aria-hidden="true" className={`inline-block w-4 h-4 rounded-sm shrink-0 ${muestraProc(e.id)}`} />{e.nombre} · {enProceso.length} OT
                  </div>
                  {enProceso.map(({ r, q }) => {
                    const p = r.proyecto;
                    const movible = reordenar && delPlan.has(r.ot);
                    const sobre = arrastre && arrastre.etapa === e.id && arrastre.sobre === r.ot && arrastre.ot !== r.ot;
                    return (
                      <div key={p.id ?? p.ot} className={`flex border-t ${sobre ? "border-t-2 border-gypi-amber" : "border-gypi-border"} ${arrastre?.etapa === e.id && arrastre.ot === r.ot ? "opacity-60" : ""}`}
                        data-ot={p.ot} {...(movible ? { "data-reordenable": "", "data-etapa": e.id } : {})}>
                        {movible && (
                          <div className="sticky left-0 z-20 w-[84px] h-[34px] shrink-0 bg-gypi-bg flex items-stretch border-r border-gypi-border">
                            {controles(r.ot, e.id)}
                          </div>
                        )}
                        <button type="button" onClick={() => verDetalle(p)}
                          aria-label={`OT ${p.ot}, ${e.nombre}: ${q.completo ? "" : `${fmtH(q.horas)}, `}del ${fechaCorta(q.desde)} al ${fechaCorta(q.hasta)}${alertasTexto(q) ? `, ${alertasTexto(q)}` : ""}. Ver detalle`}
                          className={`sticky ${movible ? "left-[84px] w-[176px]" : "left-0 w-[260px]"} z-10 shrink-0 bg-gypi-bg px-2 text-left border-0 border-r border-gypi-border cursor-pointer h-[34px] flex flex-col justify-center`}>
                          <div className={`text-[14px] font-bold leading-tight truncate ${q.tarde ? "text-gypi-red" : "text-gypi-text"}`}>
                            <span className="font-mono">{q.tarde ? "⚠ " : q.corrido ? "↪ " : ""}{p.ot}</span> · <span className="font-normal" data-cliente>{p.cliente || "—"}</span>
                          </div>
                          <div className="text-[12px] text-gypi-dim leading-tight truncate">
                            {[p.obra, nombreProyecto(p)].filter(Boolean).join(" · ")}
                          </div>
                        </button>
                        <svg width={ancho} height={FILA_OT} aria-hidden="true" className={`block ${puedeAjustar ? "cursor-pointer" : ""}`} onClick={() => abrirAjuste(r, q)}>
                          {fondoOt}
                          {barra(q, e.id, (FILA_OT - FILA) / 2)}
                        </svg>
                      </div>
                    );
                  })}
                </section>
              ))}
              {forma === "procesos" && filas.map((r) => {
                const p = r.proyecto;
                const texto = `faltan ${fmtH(r.horas)}${r.tarde ? `, termina ${dias(r.diasTarde)} después de su fecha límite` : ""}${r.diasCorrido > 0 ? `, se corrió ${dias(r.diasCorrido)} del plan confirmado` : ""}; `
                  + r.procesos.map((q) => `${q.nombre}${q.completo ? "" : ` ${fmtH(q.horas)}`}${q.personas && !q.completo ? ` con ${q.personas} ${q.personas === 1 ? "armador" : "armadores"}` : ""}, del ${fechaCorta(q.desde)} al ${fechaCorta(q.hasta)}${alertasTexto(q) ? `, ${alertasTexto(q)}` : ""}`).join("; ");
                const movible = reordenar && delPlan.has(r.ot);
                const sobre = arrastre && !arrastre.etapa && arrastre.sobre === r.ot && arrastre.ot !== r.ot;
                return (
                  <div key={p.id ?? p.ot} className={`flex border-t-2 ${sobre ? "border-gypi-amber" : "border-gypi-border"} ${!arrastre?.etapa && arrastre?.ot === r.ot ? "opacity-60" : ""}`} data-ot={p.ot} {...(movible ? { "data-reordenable": "" } : {})}>
                    {movible && (
                      <div className="sticky left-0 z-20 w-[28px] shrink-0 bg-gypi-bg flex flex-col items-center justify-between border-r border-gypi-border">
                        {controles(r.ot)}
                      </div>
                    )}
                    <button type="button" onClick={() => verDetalle(p)} aria-label={`OT ${p.ot}: ${texto}. Ver detalle`}
                      className={`sticky ${movible ? "left-[28px] w-[122px]" : "left-0 w-[150px]"} z-10 shrink-0 bg-gypi-bg px-2 py-1 text-left border-0 border-r border-gypi-border cursor-pointer flex flex-col justify-center`}>
                      <div className={`font-mono text-[16px] font-bold leading-tight ${r.tarde ? "text-gypi-red" : "text-gypi-text"}`}>
                        {r.tarde ? "⚠ " : ""}{p.ot} <span className="text-[14px]">· {fmtH(r.horas)}</span>
                      </div>
                      {(r.esperaTecnica || espera?.get(r.ot)?.excel) && (
                        <div className="text-[12px] font-bold leading-tight text-gypi-amber-ink" data-tecnica>
                          {r.esperaTecnica ? `📐 espera Técnica: ${fechaCorta(r.esperaTecnica)}` : "📐 Técnica sin terminar"}
                        </div>
                      )}
                      {/* Las dos alertas, cada una con su marca (Tadeo, 29/10) */}
                      {(r.tarde || r.diasCorrido > 0) && (
                        <div className="text-[12px] font-bold leading-tight" data-alertas>
                          {r.tarde && <span className="text-gypi-red">⚠ +{r.diasTarde} d de su fecha límite</span>}
                          {r.tarde && r.diasCorrido > 0 && " · "}
                          {r.diasCorrido > 0 && <span className="text-gypi-amber-ink">↪ +{r.diasCorrido} d del plan</span>}
                        </div>
                      )}
                      {/* Columnas A, D, E y F del Plan de trabajo: OT, cliente, obra y descripción (Tadeo, 27/10) */}
                      <div className="text-[13px] leading-tight text-gypi-dim truncate" data-cliente>{p.cliente || "—"}</div>
                      {p.obra && <div className="text-[13px] leading-tight text-gypi-dim truncate" data-obra>{p.obra}</div>}
                      {nombreProyecto(p) && <div className="text-[13px] text-gypi-text font-bold leading-tight line-clamp-2" data-proyecto title={nombreProyecto(p)}>{nombreProyecto(p)}</div>}
                    </button>
                    <div className="sticky left-[150px] z-10 w-[110px] shrink-0 bg-gypi-bg border-r border-gypi-border">
                      {procesos.map((e) => {
                        const q = r.procesos.find((z) => z.etapa === e.id);
                        const nombre = <><span aria-hidden="true" className={`inline-block w-3 h-3 rounded-sm shrink-0 ${muestraProc(e.id)}`} />{e.nombre}</>;
                        // ⏱ Faltan X h o 🔁 retrabajo: se toca el proceso (o su barra), también si está completo
                        return puedeAjustar && q ? (
                          <button key={e.id} type="button" onClick={() => abrirAjuste(r, q)} aria-label={q.completo || (q.pendiente ?? 1) <= 0 ? `🔁 ${e.nombre} de la OT ${r.ot}: retrabajo` : `⏱ ${e.nombre} de la OT ${r.ot}: cuánto falta`}
                            className="w-full h-[26px] px-2 flex items-center gap-1.5 text-[13px] text-gypi-text bg-transparent border-0 cursor-pointer text-left">
                            {nombre}{q.retrabajo > 0 ? <span className="ml-auto" aria-hidden="true">🔁</span> : q.manual && <span className="ml-auto" aria-hidden="true">⏱</span>}
                          </button>
                        ) : (
                          <div key={e.id} className="h-[26px] px-2 flex items-center gap-1.5 text-[13px] text-gypi-text">{nombre}</div>
                        );
                      })}
                      {tramoDe(r) && (
                        <div className="h-[26px] px-2 flex items-center gap-1.5 text-[13px] text-gypi-text" data-lustrado-etiqueta>
                          <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm shrink-0 bg-pink-500" />Lustrado
                        </div>
                      )}
                    </div>
                    <div>
                      {procesos.map((e) => {
                        const q = r.procesos.find((z) => z.etapa === e.id);
                        return (
                          <svg key={e.id} width={ancho} height={FILA} aria-hidden="true" className={`block ${puedeAjustar && q ? "cursor-pointer" : ""}`} onClick={() => abrirAjuste(r, q)}>
                            {fondo}
                            {q && barra(q, e.id)}
                          </svg>
                        );
                      })}
                      {tramoDe(r) && (
                        <svg width={ancho} height={FILA} aria-hidden="true" className="block">
                          {fondo}
                          {barraLustrado(r)}
                        </svg>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {editar && (
        <AjusteTiempo {...editar} porNombre={usuarioNombre} diasCon={diasCon(editar.ot, editar.etapa)} onClose={() => setEditar(null)}
          onGuardado={(fila) => { setAjustes((a) => [...(a || []), fila]); setEditar(null); }}
          onRetrabajo={(fila) => { setRetrabajos((l) => [...l.filter((x) => x.id == null || x.id !== fila.id), fila]); setEditar(null); }} />
      )}
      {!grande && <p className="text-[13px] text-gypi-mute mt-2 mb-0">Plan vivo: el orden es el del plan confirmado y las fechas se vuelven a armar cada día desde hoy, con lo que falta de cada proceso (escaneo o checkeo manual), los parámetros y la grilla de horarios de ahora (los días sin nadie puesto no se trabajan). Lo que no se terminó pasa al día siguiente y todo se corre. En cada OT un proceso arranca cuando termina el anterior, por cada máquina pasa una OT a la vez y Armado va de a una OT por vez, con hasta el máximo de armadores por OT. La línea finita es lo que ya pasó y la punteada, un proceso empezado que espera su turno; los días sin trabajo (sin horas en la grilla) quedan vacíos y la barra sigue el próximo día. Lo que una máquina ya empezó lo termina antes de tomar otra OT. Tocá una OT para ver su detalle.</p>}
    </div>
  );
}

const CLAVE_TIPO = "gypi_gantt_tipo";

/**
 * 📅 Gantt: diagramas separados (Tadeo, 02/11): 📐 Diseño y Técnica (parte 48,
 * antes de Producción), 🏭 Producción (el plan
 * vivo de siempre) y 🔧 Instalación (parte 43), que toma el fin de producción
 * de ese mismo plan. El de producción queda armado aunque se mire el otro.
 */
export default function GanttOt(props) {
  // tipoInicial: si se pide un tipo; si no, el último elegido
  const [tipo, setTipo] = useState(() => { if (props.tipoInicial) return props.tipoInicial; try { const t = localStorage.getItem(CLAVE_TIPO); return t === "instalacion" || t === "diseno" ? t : "produccion"; } catch { return "produccion"; } });
  const cambiar = (t) => { setTipo(t); try { localStorage.setItem(CLAVE_TIPO, t); } catch { /* sin almacenamiento */ } };
  const [vivo, setVivo] = useState(null);
  // Diseño y Técnica (parte 49): Producción espera que termine Técnica
  const planDT = usePlanDisenoTecnica({ proyectos: props.proyectos, divisiones: props.divisiones, pausas: props.pausas, empresaId: props.empresaId });
  return (
    <>
      <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="Qué Gantt ver">
        <Chip active={tipo === "diseno"} onClick={() => cambiar("diseno")}>📐 Diseño y Técnica</Chip>
        <Chip active={tipo === "produccion"} onClick={() => cambiar("produccion")}>🏭 Producción</Chip>
        <Chip active={tipo === "instalacion"} onClick={() => cambiar("instalacion")}>🔧 Instalación</Chip>
      </div>
      <div className={tipo !== "produccion" ? "hidden" : ""}>
        <GanttProduccion {...props} onPlanVivo={setVivo} planDT={planDT} />
      </div>
      {tipo === "diseno" && (
        planDT ? <GanttDisenoTecnica calculo={planDT} vivo={vivo} onVerDetalle={props.onVerDetalle} puedeReordenar={!!props.puedeReordenar} onRefrescar={props.onRefrescar} puedeAjustar={!!props.puedeAjustar} usuarioNombre={props.usuarioNombre} />
          : <div className="gypi-dots py-6" role="status" aria-label="Cargando"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>
      )}
      {tipo === "instalacion" && (
        <GanttInstalacion vivo={vivo} proyectos={props.proyectos} etapas={props.etapas} divisiones={props.divisiones}
          avanceHoras={props.avanceHoras} pausas={props.pausas} lustrados={props.lustrados} empresaId={props.empresaId} onVerDetalle={props.onVerDetalle} puedeConfirmar={!!props.puedeAjustar} usuarioNombre={props.usuarioNombre} />
      )}
    </>
  );
}

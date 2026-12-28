"use client";
// Inicio del operario (R8): solo lo de todos los días — cómo está, fichar y
// los botones grandes del trabajo (escanear piezas, retirar material, carga y,
// para el responsable de mantenimiento, 🔧 Mi mantenimiento con sus vehículos y
// máquinas; parte 34, migración 133). Desde el 04/11, 📄 Ver PDF de una OT
// escaneando su QR, si la carpeta de Drive de los PDF está conectada.
// Pedir permiso está en la pestaña "Permisos" y horario, fichadas, documentos,
// PIN y salir en la pestaña "Mi cuenta" (revisión de la interfaz, 2026-10).
// Sin estilos sueltos (R11).
import { claseModulo } from "../../lib/identidadModulos";
import { Children, cloneElement, isValidElement, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { fmtDate } from "../../lib/theme";
import { hoyArg, ahoraArg } from "../../lib/dates";
import BotonFichar from "../BotonFichar";
import { notificacionAprobada } from "../../lib/textos";
import EstadoConexion from "../EstadoConexion";
import { useColaOffline } from "../../hooks/useColaOffline";
import { fichadaConPendientes } from "../../lib/colaOffline";
import { tieneModulo } from "../../lib/modulos";
import ElegirOtCarga from "../ElegirOtCarga";
import { BotonMoverStock } from "../MoverStock";
import RecordatorioConteo from "../RecordatorioConteo";
import { BotonAvance } from "../BotonAvance";
import PiezasOtOperario from "../PiezasOtOperario";
import ChecklistVehiculo from "../ChecklistVehiculo";
import MiMantenimiento, { useMiMantenimiento } from "../MiMantenimiento";
import MiCaja, { useMiCaja, detalleMiCaja } from "../MiCaja";
import MisViajes, { useMisViajes } from "../MisViajes";
import MiRepartoHoy, { useMiReparto } from "../MiRepartoHoy";
import { detalleMisViajes } from "../../lib/logistica";
import AvisarFalla from "../AvisarFalla";
import PlanSemana from "../PlanSemana";
import QueMeTocaHoy from "../QueMeTocaHoy";
import SectorDelMes from "../SectorDelMes";
import { CarteleraAvisos } from "../AvisosEmpresa";
import VerPdfOt from "../VerPdfOt";
import MisPlanillas, { detalleMisPlanillas, useMisPlanillas } from "../MisPlanillas";
import { usePdfsOt } from "../../hooks/usePdfsOt";
import { CAMPOS_VEHICULO, conResponsables, detalleMiMantenimiento, resumenMiMantenimiento } from "../../lib/mantenimiento";
import { sb, apiFetch } from "../../lib/supabase";
import { botonesDelPuesto } from "../../lib/inicioPorPuesto";
import { esDeDiseno } from "../../lib/presupuestos";
// 🧮 Presupuestos (233): solo el área Diseño; se baja recién al abrirlo
const PresupuestosScreen = dynamic(() => import("../PresupuestosScreen"), { ssr: false });

// Botón de una acción del trabajo: se toca fácil con guantes o apurado.
// 03/12 (parte 2): en tarjetas de a dos, con el ícono arriba; "ancha" ocupa
// toda la fila (lo principal y lo urgente), con el ícono al costado.
function BotonAccion({ icono, titulo, detalle, destacado = false, ancha = false, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className={`w-full rounded-[18px] border-[1.5px] cursor-pointer font-body text-left ${ancha ? "col-span-2 min-h-[80px] flex items-center gap-4 px-4 py-3" : "min-h-[112px] flex flex-col items-start gap-2 p-3.5"} ${destacado ? "bg-gypi-amber/10 border-gypi-amber/40" : "bg-gypi-surface border-gypi-border"}`}>
      <span aria-hidden="true" className={`rounded-2xl flex items-center justify-center bg-gypi-surf-hi shrink-0 ${ancha ? "w-12 h-12 text-[26px]" : "w-11 h-11 text-[24px]"}`}>{icono}</span>
      <span className="flex-1 min-w-0 w-full">
        <span className={`block font-bold text-gypi-text font-heading leading-tight ${ancha ? "text-[18px]" : "text-[16px]"}`}>{titulo}</span>
        <span className={`block text-gypi-dim mt-0.5 leading-snug ${ancha ? "text-[14px]" : "text-[13px]"}`}>{detalle}</span>
      </span>
    </button>
  );
}

/**
 * Un grupo del Inicio (03/12, parte 2): título y botones en tarjetas de a
 * dos. Sin botones no aparece; si queda uno solo o el último sin pareja, va
 * a lo ancho.
 */
// D1 (manual de gerencia): cada sección con el color de su módulo
const MODULO_SECCION = { "Producción": "proyectos", "Materiales": "inventario", "Logística": "logistica", "Mantenimiento": "mantenimiento", "Mi caja": "finanzas" };

function Seccion({ titulo, children }) {
  const botones = Children.toArray(children).filter(Boolean);
  if (!botones.length) return null;
  const sinPareja = botones.filter((b) => !b.props?.ancha).length % 2 === 1;
  let ultimoAngosto = -1;
  botones.forEach((b, i) => { if (!b.props?.ancha) ultimoAngosto = i; });
  return (
    <section aria-label={titulo} className={`mb-[18px] ${claseModulo(MODULO_SECCION[titulo])}`}>
      <h3 className={`m-0 mb-2 px-1 text-[13px] font-bold uppercase tracking-wide text-gypi-dim font-heading${MODULO_SECCION[titulo] ? " mod-barra" : ""}`}>{titulo}</h3>
      <div className="grid grid-cols-2 gap-2.5">
        {botones.map((b, i) => (sinPareja && i === ultimoAngosto && isValidElement(b) ? cloneElement(b, { ancha: true }) : b))}
      </div>
    </section>
  );
}

export default function HomeEmp({ usuario, ctx, empresa, tareaActiva = null, etapas = [], reload, demo = false, onAbrirCarga }) {
  // Lo que se muestra según los módulos de la empresa (ítem 36). El operario
  // ya no inicia tareas ni usa el asistente (2026-10): el avance sale de los
  // escaneos de piezas.
  const conTareas = tieneModulo(empresa, "actividad");
  const conFichaje = tieneModulo(empresa, "fichaje");
  const [elegirCarga, setElegirCarga] = useState(false);
  // 🧩 Piezas de una OT (26/11): elegir la OT y mirar cuántas piezas van escaneadas
  const [elegirPiezas, setElegirPiezas] = useState(false);
  const [piezasDe, setPiezasDe] = useState(null);
  // 📄 PDF de las OT (carpeta de Drive): sin carpeta conectada no hay botón
  const conProyectos = !demo && tieneModulo(empresa, "proyectos");
  const pdfsOt = usePdfsOt(conProyectos);
  const [verPdf, setVerPdf] = useState(false);
  const [misVehiculos, setMisVehiculos] = useState([]);
  const [checklist, setChecklist] = useState(false);
  const [sinCircular, setSinCircular] = useState([]);
  // Stock y Flota son módulos propios (131): apagados no aparecen sus botones
  const conStock = !demo && tieneModulo(empresa, "stock");
  const conFlota = !demo && tieneModulo(empresa, "flota");
  const conMaquinaria = !demo && tieneModulo(empresa, "maquinaria");
  // Parte 34 (133): lo que tiene a cargo como responsable de mantenimiento o suplente
  const mant = useMiMantenimiento(demo ? null : usuario?.id, { conFlota, conMaquinaria });
  const [verMant, setVerMant] = useState(false);
  // 📱 Mi caja (Finanzas F3b, 176): solo para el responsable de una caja
  const miCaja = useMiCaja(!demo && tieneModulo(empresa, "finanzas"));
  const [verCaja, setVerCaja] = useState(false);
  // 🚚 Mis viajes (Logística, parte 3, 205): solo quien tiene viajes asignados
  const viajes = useMisViajes(usuario?.id, !demo && tieneModulo(empresa, "logistica"));
  const [verViajes, setVerViajes] = useState(false);
  // 🚐 Reparto del día (27/12, 263): en qué vehículo va hoy, con quién y a qué obra
  const reparto = useMiReparto(!demo && tieneModulo(empresa, "logistica"));
  // 📐 Mis planillas (parte 50): solo para las arquitectas de Diseño y Técnica
  const planillas = useMisPlanillas(conProyectos);
  const [verPlanillas, setVerPlanillas] = useState(false);
  // 🧮 Presupuestos (Tadeo, 10/12; 233): las personas del área Diseño presupuestan
  const conPresupuestos = !demo && tieneModulo(empresa, "presupuestos") && esDeDiseno(usuario?.area);
  const [verPresupuestos, setVerPresupuestos] = useState(false);
  const [avisarFalla, setAvisarFalla] = useState(false);
  // Cambio 15 (28/12): primero lo que sirve para su puesto; lo demás atrás de "Ver todas las opciones"
  const [miPuesto, setMiPuesto] = useState(null);
  const [verTodo, setVerTodo] = useState(false);
  useEffect(() => {
    if (demo) return;
    let vivo = true;
    apiFetch("/api/puestos/mio").then((r) => (r.ok ? r.json() : null)).then((d) => { if (vivo && d?.puesto) setMiPuesto(d); }).catch(() => {});
    return () => { vivo = false; };
  }, [demo]);
  const delPuesto = botonesDelPuesto(miPuesto, { es_instalador: !!usuario?.es_instalador });
  const ve = (id) => verTodo || !delPuesto || delPuesto.has(id);
  const conMiMant = !mant.cargando && (usuario?.es_mantenimiento || mant.items.length > 0);
  const resumenMant = resumenMiMantenimiento(mant.items);
  // Los vehículos de los que es chofer (Mantenimiento, parte 29). Sin la
  // migración 126 o sin vehículos, no aparece el botón. Con la 133 el
  // checklist pasa al responsable de mantenimiento: al chofer le queda solo el
  // aviso de que su vehículo no puede circular.
  useEffect(() => {
    if (!conFlota || !usuario?.id) return;
    let vivo = true;
    sb.get(`vehiculos?responsable_id=eq.${usuario.id}&activo=eq.true&select=*&order=patente.asc`)
      .then(async (v) => {
        if (!vivo) return;
        setMisVehiculos((v || []).filter((x) => !conResponsables(x, CAMPOS_VEHICULO)));
        // Parte 31 (129): lo que deja su vehículo sin poder circular
        if (!v?.length) return;
        const arr = await sb.get(`vehiculo_arreglos?vehiculo_id=in.(${v.map((x) => x.id).join(",")})&estado=eq.pendiente&prioridad=eq.no_circula&select=id,vehiculo_id,descripcion&order=id.asc`).catch(() => []);
        if (vivo) setSinCircular((arr || []).map((a) => ({ ...a, patente: v.find((x) => x.id === a.vehiculo_id)?.patente })));
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, [conFlota, usuario?.id]);
  // Lo fichado sin señal todavía no está en ctx: se suma para que el botón no ofrezca fichar de nuevo (ítem 21)
  const cola = useColaOffline(demo ? null : usuario.id, { alTerminar: reload });
  const fichadasSinEnviar = cola.pendientes.filter((op) => op.tipo === "fichar");
  const fichadaHoy = fichadaConPendientes(ctx.fichadaHoy, fichadasSinEnviar, hoyArg());
  const salidaSinEnviar = fichadasSinEnviar.some((op) => op.body?.accion === "egreso");
  const fichadaAbierta = salidaSinEnviar && !fichadaHoy?.ingreso ? null : ctx.fichadaAbierta;
  const dH = ahoraArg().diaKey;
  const diagH = usuario.diagrama?.[dH];

  const fichado = !!fichadaHoy?.ingreso;

  const notisResolucion = (() => {
    const { fecha: hoy, hora: ahora } = ahoraArg();
    if (diagH) { const [hS, mS] = diagH.out.split(":").map(Number); const [hA, mA] = ahora.split(":").map(Number); if (hA * 60 + mA >= hS * 60 + mS) return []; }
    const todasResol = (ctx.notificaciones || []).filter(n => n.tipo === "aprobacion" && n.created_at?.startsWith(hoy));
    return todasResol.length > 0 ? [todasResol[0]] : [];
  })();

  return (
    <div className="g-fade-in safe-top flex-1 overflow-y-auto px-4 pb-8">
      {/* Saludo y estado */}
      {/* 03/12 (parte 4): con el logo, el nombre y el color de la empresa, para que se sienta de la casa */}
      <section aria-label="Tu día" className={`rounded-[22px] px-5 py-[22px] mb-[18px] border-[1.5px] border-l-[6px] border-l-gypi-amber bg-gypi-surface ${fichado ? "border-gypi-green/20" : "border-gypi-border"}`}>
        {(empresa?.logo_url || empresa?.nombre_corto || empresa?.nombre) && (
          <div className="flex items-center gap-2 mb-2.5">
            {empresa?.logo_url && <img src={empresa.logo_url} alt="" width={28} height={28} className="w-7 h-7 rounded-lg object-contain bg-gypi-surf-hi" />}
            <span className="text-[13px] font-bold uppercase tracking-wide text-gypi-amber-ink truncate">{empresa.nombre_corto || empresa.nombre}</span>
          </div>
        )}
        <div className="text-[14px] text-gypi-dim font-medium mb-1.5">{fmtDate(new Date())}</div>
        <h2 className="m-0 font-heading text-[26px] font-extrabold text-gypi-text tracking-tight leading-[1.1]">Hola, {usuario.apodo}</h2>
        {diagH && <div className="text-[15px] text-gypi-dim mt-1.5">Tu horario hoy: <span className="text-gypi-text font-bold">{diagH.in} a {diagH.out}</span></div>}
        {!diagH && usuario.diagrama && <div className="text-[15px] text-gypi-green-ink font-bold mt-1.5">Hoy es franco</div>}
        {/* Con el fichaje apagado (la empresa usa su propio control) no se habla de fichar (auditoría 01/11) */}
        {conFichaje && <div className={`mt-3.5 flex items-center gap-2 py-2 px-3 rounded-xl ${fichado ? "bg-gypi-green/10" : "bg-gypi-amber/10"}`}>
          <span className={`w-2 h-2 rounded-full shrink-0 ${fichado ? "bg-gypi-green" : "bg-gypi-amber"}`} aria-hidden="true" />
          <span className={`text-[15px] font-bold ${fichado ? "text-gypi-green-ink" : "text-gypi-amber-ink"}`}>
            {fichado
              ? `Entrada ${fichadaHoy.ingreso.slice(0, 5)}${fichadaHoy?.egreso ? " · Salida " + fichadaHoy.egreso.slice(0, 5) : ""}`
              : "Todavía no fichaste"}
          </span>
        </div>}
      </section>

      {/* Respuesta a un permiso pedido hoy */}
      {notisResolucion.length > 0 && (
        <div className="mb-[18px]" role="status">
          {notisResolucion.map(n => {
            const aprobada = notificacionAprobada(n.asunto);
            return (
              <div key={n.id} className={`rounded-[14px] px-4 py-3.5 mb-2 border-[1.5px] ${aprobada ? "bg-gypi-green/[0.06] border-gypi-green/20" : "bg-gypi-red/[0.06] border-gypi-red/20"}`}>
                <div className="text-[15px] font-bold text-gypi-text">{n.asunto}</div>
                <div className="text-[14px] text-gypi-dim mt-1 leading-[1.4]">{n.detalle}</div>
              </div>
            );
          })}
        </div>
      )}

      <EstadoConexion cola={cola} />

      {/* Botón grande de fichar (D6). Sin él si la empresa apagó el fichaje
          (usa su propio control de acceso), para que nadie dude si fichar acá */}
      {conFichaje && (
        <BotonFichar
          usuario={usuario}
          fichadaHoy={fichadaHoy}
          fichadaAbierta={fichadaAbierta}
          onFichado={reload}
          demo={demo}
        />
      )}

      {/* 03/12 (parte 2): lo urgente arriba, después el trabajo por tema en
          tarjetas de a dos (Producción, Materiales, Logística, Mantenimiento) */}
      {(() => {
        const hoy = hoyArg();
        const conViajes = viajes.viajes.length > 0 || viajes.maneja;
        const viajeHoy = viajes.viajes.some((v) => v.estado === "en_camino" || (v.estado === "planificado" && v.fecha <= hoy));
        const mantVencido = conMiMant && resumenMant.vencidas > 0;
        const cajaPendiente = (miCaja.para_confirmar?.length || 0) > 0;
        const botonViajes = <BotonAccion icono="🚚" titulo="Mis viajes" detalle={detalleMisViajes(viajes.viajes, hoy)} destacado={viajeHoy} ancha={viajeHoy} onClick={() => setVerViajes(true)} />;
        const botonMant = <BotonAccion icono="🔧" titulo="Mi mantenimiento" detalle={detalleMiMantenimiento(mant.items)} destacado={mantVencido} ancha={mantVencido} onClick={() => setVerMant(true)} />;
        const botonCaja = <BotonAccion icono="📱" titulo="Mi caja" detalle={detalleMiCaja(miCaja.cajas, miCaja.para_confirmar)} destacado={cajaPendiente} ancha={cajaPendiente} onClick={() => setVerCaja(true)} />;
        return (<>
          {/* N8 (auditoría 17/12): 🎯 Qué me toca hoy = sus OT del plan de hoy (según su
              puesto), si el material está, y sus avisos (antes "Para hoy") */}
          <QueMeTocaHoy usuario={usuario} etapas={etapas} empresaId={usuario.empresa_id || empresa?.id}
            conPlan={!demo && !usuario?.es_instalador && tieneModulo(empresa, "proyectos")}>
            {reparto && <MiRepartoHoy hoy={reparto} />}
            {sinCircular.length > 0 && (
              <div role="alert" className="col-span-2 p-3 rounded-[14px] bg-gypi-red/10 text-[14px] font-semibold text-gypi-red">
                {sinCircular.map((a) => <div key={a.id}>🔴 {a.patente} no puede circular: {a.descripcion}</div>)}
              </div>
            )}
            {conViajes && viajeHoy && botonViajes}
            {mantVencido && botonMant}
            {miCaja.cajas.length > 0 && cajaPendiente && botonCaja}
          </QueMeTocaHoy>
          {/* 03/12 (parte 4): lo que avisa la oficina y el plan de los próximos días, antes del trabajo */}
          {!demo && <CarteleraAvisos />}
          {/* H5 (manual de gerencia): el sector del mes pasado, sin nombres de personas */}
          {!demo && !usuario?.es_instalador && tieneModulo(empresa, "proyectos") && <SectorDelMes />}
          {/* Parte 41 (138): lo que gerencia confirmó para la semana, solo lectura.
              El instalador trabaja en obra: el plan de la planta no le sirve (auditoría 01/11) */}
          {!demo && !usuario?.es_instalador && tieneModulo(empresa, "proyectos") && <PlanSemana divisionUsuario={usuario?.division} />}
          <Seccion titulo="Producción">
            {/* P2 (07/12): el mismo 📈 Avance de la OT y del Tablero, directo a lo que más se usa en planta */}
            {conTareas && !demo && ve("escanear") && (
              <BotonAvance usuario={usuario} etapas={etapas} tareaActiva={tareaActiva} directo="escanear"
                boton={(abrir) => <BotonAccion icono="🧩" titulo="Escanear piezas" detalle="Marcá por qué etapa pasó cada pieza" destacado ancha onClick={abrir} />} />
            )}
            {conTareas && !demo && ve("terminar") && (
              <BotonAvance usuario={usuario} etapas={etapas} directo="terminar"
                boton={(abrir) => <BotonAccion icono="✅" titulo="Terminé una etapa" detalle="Avisás que terminaste la etapa" onClick={abrir} />} />
            )}
            {conTareas && !demo && ve("piezas") && <BotonAccion icono="📋" titulo="Piezas de una OT" detalle="Cuántas van escaneadas" onClick={() => setElegirPiezas(true)} />}
            {conProyectos && pdfsOt && ve("pdf") && <BotonAccion icono="📄" titulo="Ver PDF de una OT" detalle="Escaneá su QR" onClick={() => setVerPdf(true)} />}
            {planillas && <BotonAccion icono="📐" titulo="Mis planillas" detalle={detalleMisPlanillas(planillas)} onClick={() => setVerPlanillas(true)} />}
            {conPresupuestos && <BotonAccion icono="🧮" titulo="Presupuestos" detalle="Presupuestar ítems y materiales" onClick={() => setVerPresupuestos(true)} />}
          </Seccion>
          <Seccion titulo="Materiales">
            {/* B5 (auditoría 17/12): si hoy todavía no se contaron 5 artículos, el recordatorio */}
            {conStock && <RecordatorioConteo usuario={usuario} empresaId={usuario.empresa_id || empresa?.id} ancha />}
            {/* S2 (07/12): un solo 📦 Mover stock (retiro, devolución, placas cortadas, material de una OT) */}
            {conStock && ve("retirar") && (
              <BotonMoverStock usuario={usuario} empresaId={usuario.empresa_id || empresa?.id} directo="retiro"
                boton={(abrir) => <BotonAccion icono="📦" titulo="Retirar material" detalle="Retiro o devolución (con el QR)" onClick={abrir} />} />
            )}
            {conStock && ve("placas") && (
              <BotonMoverStock usuario={usuario} empresaId={usuario.empresa_id || empresa?.id} directo="placas"
                boton={(abrir) => <BotonAccion icono="🪚" titulo="Placas cortadas" detalle="Anotá las placas que cortaste" onClick={abrir} />} />
            )}
          </Seccion>
          <Seccion titulo="Logística">
            {conViajes && !viajeHoy && botonViajes}
            {/* Acopio y carga: el responsable elige la OT sin depender del QR de un rótulo */}
            {conTareas && onAbrirCarga && ve("carga") && <BotonAccion icono="🏷️" titulo="Carga de una OT" detalle="Bultos, rótulos y camión" onClick={() => setElegirCarga(true)} />}
          </Seccion>
          <Seccion titulo="Mantenimiento">
            {conMiMant && !mantVencido && botonMant}
            {/* Parte 35 (134): cualquiera avisa que una máquina tiene un problema */}
            {conMaquinaria && ve("falla") && <BotonAccion icono="⚠️" titulo="Avisar una falla" detalle="Una máquina anda mal o se paró" onClick={() => setAvisarFalla(true)} />}
            {misVehiculos.length > 0 && (
              <BotonAccion icono="🚐" titulo="Checklist de mi vehículo" detalle={`${misVehiculos.map((v) => v.patente).join(", ")}: fluidos, neumáticos, luces y papeles`} onClick={() => setChecklist(true)} />
            )}
          </Seccion>
          <Seccion titulo="Mi caja">
            {miCaja.cajas.length > 0 && !cajaPendiente && botonCaja}
          </Seccion>
          {delPuesto && (
            <div className="mb-[18px] flex flex-col items-center gap-1">
              <button type="button" onClick={() => setVerTodo((v) => !v)} aria-expanded={verTodo}
                className="min-h-[44px] px-4 rounded-xl border border-gypi-border bg-gypi-surface text-[14px] font-semibold text-gypi-text cursor-pointer font-body">
                {verTodo ? "Ver solo lo de mi puesto" : "➕ Ver todas las opciones"}
              </button>
              <span className="text-[12px] text-gypi-dim">{verTodo ? "Estás viendo todo" : `Ves lo que usa tu puesto: ${miPuesto?.puesto || "instalación"}`}</span>
            </div>
          )}
        </>);
      })()}
      {elegirPiezas && (
        <ElegirOtCarga empresaId={usuario.empresa_id || empresa?.id} titulo="¿De qué OT querés ver las piezas?" verbo="Ver las piezas de"
          textoEscanear="📷 Escanear la OT, una pieza o un módulo" ayudaEscaner="Apuntá a la etiqueta de una pieza o de un módulo, o al QR de la OT"
          onClose={() => setElegirPiezas(false)} onElegir={(ot) => { setElegirPiezas(false); setPiezasDe(ot); }} />
      )}
      {piezasDe && <PiezasOtOperario empresaId={usuario.empresa_id || empresa?.id} ot={piezasDe} onClose={() => setPiezasDe(null)} />}
      {verPlanillas && <MisPlanillas datos={planillas} onClose={() => setVerPlanillas(false)} />}
      {verPresupuestos && <PresupuestosScreen onCerrar={() => setVerPresupuestos(false)} />}
      {verPdf && <VerPdfOt onClose={() => setVerPdf(false)} />}
      {avisarFalla && <AvisarFalla onClose={() => { setAvisarFalla(false); mant.cargar(); }} />}
      {verViajes && <MisViajes empleadoId={usuario.id} empresaNombre={empresa?.nombre || ""} puedeCargar={viajes.maneja} onClose={() => { setVerViajes(false); viajes.cargar(); }} onCambio={viajes.cargar} />}
      {verCaja && <MiCaja datos={miCaja} onClose={() => setVerCaja(false)} onCambio={miCaja.cargar} />}
      {verMant && <MiMantenimiento items={mant.items} empresaNombre={empresa?.nombre || ""} onClose={() => setVerMant(false)} onCambio={mant.cargar} />}
      {checklist && <ChecklistVehiculo vehiculos={misVehiculos} empresaNombre={empresa?.nombre || ""} onClose={() => setChecklist(false)} />}
      {elegirCarga && (
        <ElegirOtCarga empresaId={usuario.empresa_id || empresa?.id} onClose={() => setElegirCarga(false)}
          onElegir={(ot) => { setElegirCarga(false); onAbrirCarga(ot); }} />
      )}
    </div>
  );
}

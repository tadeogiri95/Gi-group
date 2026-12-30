"use client";
// Pantalla de un botón de la barra de gestión (menú nuevo, parte 32):
// Producción (OT, Reportes, Planificación y Minuta, estas dos solo para gerencia), Materiales (Stock y Compras) y Mantenimiento
// (Flota vehicular y Maquinaria, parte 33). Reemplaza a la pestaña "Planta".
// Stock (ítem 40), Compras (ítem 41), Flota y Maquinaria (Mantenimiento, ítem
// 43) son módulos propios que vienen con las OT (131, 132). Lo que la empresa
// apagó en Más → Módulos no aparece; lo que no contrató se ve con 🔒.
// "Reportes" son los de producción (Del día, Indicadores, Lead time, Obra);
// los del personal están en Equipo (revisión de la interfaz, 2026-10).
import AyudaPantalla from "../AyudaPantalla";
import { claseModulo } from "../../lib/identidadModulos";
import { useEffect, useState } from "react";
import { anotarPantalla } from "../../lib/usoPantallas";
import dynamic from "next/dynamic";
import { tieneModulo } from "../../lib/modulos";
import { BOTONES_GESTION, opcionesBoton, renglonDe, RENGLONES_JUNTOS } from "../../lib/menuGestion";
import ModuloBloqueado from "../ModuloBloqueado";
import ErrorBoundary from "../ErrorBoundary";
import Pestanas from "../ui/Pestanas";
import { Spinner } from "../ui";
import { pedirCarga } from "../../lib/cargaPendiente";
import { GRUPOS_FINANZAS } from "../../lib/finanzasInicio";
import { INFORME_DE } from "../../lib/finanzasInformesJuntos";
import { esContable } from "../../lib/accesos";
import { ContableContext } from "../FinanzasContable";

/**
 * Las pestañas de arriba en el celular. En Finanzas no van las 14 (auditoría
 * 12/11, parte 13): en su Inicio ninguna (las tarjetas por tema son el menú);
 * en otra pantalla, Inicio y las de su mismo tema.
 */
export function pestanasCelular(boton, opciones, actualId) {
  // C1 (auditoría 04/12): un renglón que junta pantallas (🧺 Por acomodar en
  // Materiales) es una sola pestaña arriba; sus pantallas, pestañas debajo
  if (boton !== "finanzas") {
    // N3 (12/12): lo que no va en el menú (la Minuta, que se abre desde Más)
    // solo se ve como pestaña mientras está abierto
    if (opciones.some((o) => o.enMenu === false && o.id !== actualId)) opciones = opciones.filter((o) => o.enMenu !== false || o.id === actualId);
    if (!opciones.some((o) => renglonDe(o.id))) return opciones;
    const vistos = new Set();
    return opciones.flatMap((o) => {
      const r = renglonDe(o.id);
      if (!r) return [o];
      if (vistos.has(r.id)) return [];
      vistos.add(r.id);
      const hijos = r.hijos.filter((id) => opciones.some((x) => x.id === id));
      const elegida = hijos.includes(actualId) ? actualId : hijos[0];
      return [{ ...opciones.find((x) => x.id === elegida), label: r.label }];
    });
  }
  if (actualId === "fin-inicio") return [];
  // Las que no tienen renglón propio (19/11) muestran las pestañas de donde se abren
  const deGrupo = { "fin-cuenta-ot": "fin-cuentas", "fin-unificados": "fin-personas" }[actualId] || actualId;
  const grupo = GRUPOS_FINANZAS.find((g) => g.opciones.includes(deGrupo));
  if (!grupo) return opciones.filter((o) => o.enMenu !== false);
  return opciones.filter((o) => o.id === "fin-inicio" || o.id === actualId || grupo.opciones.includes(o.id));
}

// G1 (auditoría 04/12): cada pantalla se baja recién cuando se abre (antes
// todas venían juntas en un archivo de 730 KB al tocar cualquier botón).
// (Next pide las opciones escritas en cada dynamic(), no en una variable)
const Cargando = () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
const GerenciaActividadScreen = dynamic(() => import("../../gerencia_actividad_screen"), { ssr: false, loading: Cargando });
const ProyectosScreen = dynamic(() => import("../../proyectos_screen.jsx"), { ssr: false, loading: Cargando });
const StockScreen = dynamic(() => import("../StockScreen"), { ssr: false, loading: Cargando });
const ComprasScreen = dynamic(() => import("../ComprasScreen"), { ssr: false, loading: Cargando });
const InventarioScreen = dynamic(() => import("../InventarioScreen"), { ssr: false, loading: Cargando });
const MovimientosScreen = dynamic(() => import("../MovimientosScreen"), { ssr: false, loading: Cargando });
const CantoUsado = dynamic(() => import("../CantoUsado"), { ssr: false, loading: Cargando });
const PlacasPorAsignar = dynamic(() => import("../PlacasPorAsignar"), { ssr: false, loading: Cargando });
const StockARevisar = dynamic(() => import("../StockARevisar"), { ssr: false, loading: Cargando });
const CerradosSinConsumo = dynamic(() => import("../CerradosSinConsumo"), { ssr: false, loading: Cargando });
const FlotaScreen = dynamic(() => import("../FlotaScreen"), { ssr: false, loading: Cargando });
const MaquinariaScreen = dynamic(() => import("../MaquinariaScreen"), { ssr: false, loading: Cargando });
// Logística: Viajes (204) y Lugares y obras (203)
const LogisticaScreen = dynamic(() => import("../LogisticaScreen"), { ssr: false, loading: Cargando });
const LogisticaViajes = dynamic(() => import("../LogisticaViajes"), { ssr: false, loading: Cargando });
const LogisticaTablero = dynamic(() => import("../LogisticaTablero"), { ssr: false, loading: Cargando });
const RepartoDia = dynamic(() => import("../RepartoDia"), { ssr: false, loading: Cargando });
const PlanificacionScreen = dynamic(() => import("../PlanificacionScreen"), { ssr: false, loading: Cargando });
// Presupuestero (233)
const PresupuestosScreen = dynamic(() => import("../PresupuestosScreen"), { ssr: false, loading: Cargando });
const ClientesComercial = dynamic(() => import("../ClientesComercial"), { ssr: false, loading: Cargando });
const BalanceoLinea = dynamic(() => import("../BalanceoLinea"), { ssr: false, loading: Cargando });
const MinutaPestana = dynamic(() => import("../MinutaPestana"), { ssr: false, loading: Cargando });
const FinanzasConfig = dynamic(() => import("../FinanzasConfig"), { ssr: false, loading: Cargando });
const FinanzasBanco = dynamic(() => import("../FinanzasBanco"), { ssr: false, loading: Cargando });
const FinanzasTesoreria = dynamic(() => import("../FinanzasTesoreria"), { ssr: false, loading: Cargando });
const FinanzasCuentasCorrientes = dynamic(() => import("../FinanzasCuentasCorrientes"), { ssr: false, loading: Cargando });
const FinanzasSueldos = dynamic(() => import("../FinanzasSueldos"), { ssr: false, loading: Cargando });
const FinanzasLibroManual = dynamic(() => import("../FinanzasLibroManual"), { ssr: false, loading: Cargando });
// N11 (24/12): Resultados, Situación patrimonial y Flujo, con las pestañas de los informes que juntan
const FinanzasInformeJunto = dynamic(() => import("../FinanzasInformeJunto"), { ssr: false, loading: Cargando });
const FinanzasCierre = dynamic(() => import("../FinanzasCierre"), { ssr: false, loading: Cargando });
const FinanzasMayor = dynamic(() => import("../FinanzasMayor"), { ssr: false, loading: Cargando });
const FinanzasDevengamiento = dynamic(() => import("../FinanzasDevengamiento"), { ssr: false, loading: Cargando });
const FinanzasPagos = dynamic(() => import("../FinanzasPagos"), { ssr: false, loading: Cargando });
const FinanzasPersonas = dynamic(() => import("../FinanzasPersonas"), { ssr: false, loading: Cargando });
const FinanzasInicio = dynamic(() => import("../FinanzasInicio"), { ssr: false, loading: Cargando });
const InversionesPagina = dynamic(() => import("../FinanzasPaginas").then((m) => m.InversionesPagina), { ssr: false, loading: Cargando });
const VentanaComoPagina = dynamic(() => import("../FinanzasPaginas").then((m) => m.VentanaComoPagina), { ssr: false, loading: Cargando });

// Panel de control de la producción (23/11): se carga recién al abrirlo
const PanelProduccion = dynamic(() => import("../PanelProduccion"), { ssr: false, loading: () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div> });
// N2 (28/11): Reportes junta producción, compras, flota, maquinaria y la plata
const ReportesGerencia = dynamic(() => import("../ReportesGerencia"), { ssr: false, loading: () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div> });

// Nombres viejos o con un pedido extra que abren una pestaña: Movimientos quedó
// dentro de 💰 Tesorería (13/11) y el Panel de control abre Flota o Maquinaria
// directo en 🔔 Alertas.
// Clientes y Proveedores quedaron juntos en 📒 Cuentas corrientes (19/11).
// La pestaña Instalaciones de Producción se sacó (23/11): los enlaces viejos abren OT.
// N1 (28/11): el nombre de un renglón que junta pantallas abre la primera.
const ALIAS_JUNTOS = Object.fromEntries(RENGLONES_JUNTOS.map((r) => [r.id, r.hijos[0]]));

/** En la computadora: las pestañas del renglón que junta pantallas (N1). */
export function pestanasJuntas(opciones, actualId) {
  const r = renglonDe(actualId);
  if (!r) return [];
  return r.hijos.map((id) => opciones.find((o) => o.id === id)).filter(Boolean);
}

// N6 (17/12): los renglones viejos de Finanzas (Cierre de mes; Libro y S.O.S) abren su pantalla de siempre
// N10 (24/12): Cheques vive en 🏛 Banco; "fin-cheques" (avisos, enlaces) abre Banco en esa pestaña
// N11 (24/12): Cuentas a cobrar y pagar, el Consolidado y el Reporte de Tesorería abren su informe en esa pestaña
const ALIAS = { instalaciones: "ot", "fin-cheques": "fin-banco", ...INFORME_DE, "fin-clientes": "fin-cuentas", "fin-proveedores": "fin-cuentas", "fin-movimientos": "fin-tesoreria", "flota-alertas": "flota", "maquinaria-alertas": "maquinaria", "fin-cierre-mes": "fin-cierre", "fin-libro-sos": "fin-libro", ...ALIAS_JUNTOS };

/** Modo "Lo esencial" (29/12): si un enlace o un aviso abre una pantalla
 *  escondida, se muestra igual (sumada a las de todos los días). Si el botón
 *  entero está escondido (Finanzas, Comercial), se ven todas sus pestañas. */
export function opcionesConPedida(boton, empresa, usuario, pedida) {
  const ops = opcionesBoton(boton, empresa, usuario);
  if (!usuario?.esencial) return ops;
  const todas = opcionesBoton(boton, empresa, { ...usuario, esencial: false });
  if (ops.length === 0) return todas;
  if (!pedida || ops.some((o) => o.id === pedida)) return ops;
  const extra = todas.find((o) => o.id === pedida);
  return extra ? todas.filter((o) => o === extra || ops.includes(o)) : ops;
}

export default function BotonGestionScreen({ boton, empresa, usuario, onVerPlanes, seccion = null, onSeccion = null, onIr = null }) {
  const OPCIONES = opcionesConPedida(boton, empresa, usuario, ALIAS[seccion] || seccion);
  const primera = OPCIONES.find((o) => tieneModulo(empresa, o.modulo)) || OPCIONES[0];
  // seccion: la pestaña abierta (?sec= en la dirección). Con onSeccion, cambiar
  // de pestaña cambia la dirección y el botón Atrás vuelve a la anterior
  // (revisión de la navegación, 13/11); sin onSeccion, queda en la pantalla.
  const pedida = ALIAS[seccion] || seccion;
  const [opcionLocal, setOpcionLocal] = useState(OPCIONES.some((o) => o.id === pedida) ? pedida : primera?.id);
  const opcion = onSeccion ? pedida : ALIAS[opcionLocal] || opcionLocal;
  const pedidaCruda = onSeccion ? seccion : opcionLocal;
  const pidioCheques = pedidaCruda === "fin-cheques";
  const setOpcion = onSeccion || setOpcionLocal;
  // 🤝 Comercial → Clientes (N2, 12/12): "Ver sus presupuestos" abre la pestaña
  // Presupuestos ya buscando ese cliente; N13 (25/12): al Dueño la ficha le muestra también la cuenta
  const [buscarPresupuesto, setBuscarPresupuesto] = useState("");
  const verPresupuestos = (nombre) => { setBuscarPresupuesto(nombre); setOpcion("presupuestar"); };
  const veCuentas = usuario?.rol === "gerencial" && tieneModulo(empresa, "finanzas");
  // 📥 Cargar ingreso / 📤 Cargar consumo (17/11): van a Movimientos con el formulario abierto
  const irACargar = (tipo) => { pedirCarga(tipo); setOpcion("movimientos"); };
  const conMovimientos = OPCIONES.some((o) => o.id === "movimientos");
  // B3 (auditoría 17/12): el tablero de Materiales abre Compras o Stock a revisar
  const abrirPestana = (id) => {
    const o = OPCIONES.find((x) => x.id === id);
    if (!o || !tieneModulo(empresa, o.modulo)) return false;
    setOpcion(id);
    return true;
  };
  // Uso de pantallas (29/12, migración 268): qué pestaña abre la oficina
  const idAbierta = (OPCIONES.find((o) => o.id === opcion) || primera)?.id;
  const deOficina = usuario?.rol === "gerencial" || usuario?.rol === "administrativo";
  useEffect(() => { if (idAbierta && deOficina) anotarPantalla(`${boton}:${idAbierta}`); }, [boton, idAbierta, deOficina]);
  // Con todo apagado el botón no aparece en la barra; por las dudas, nada
  if (!primera) return null;
  const actual = OPCIONES.find((o) => o.id === opcion) || primera;
  const bloqueado = !tieneModulo(empresa, actual.modulo);
  // P1 (20/12): Administración contable ve las pantallas de carga de Finanzas sin lo que hace el Dueño
  const contable = esContable(empresa, usuario);
  const pestanas = pestanasCelular(boton, OPCIONES, actual.id);
  const juntas = pestanasJuntas(OPCIONES, actual.id);
  const empresaId = usuario?.empresa_id || empresa?.id;
  // Links de las planillas: en Más → Planillas conectadas (auditoría 01/11).
  // Solo la oficina (no el responsable de mantenimiento).
  const oficina = usuario?.rol === "gerencial" || usuario?.rol === "administrativo";
  const onPlanillas = onIr && oficina ? () => onIr("config:planillas") : null;

  return (
    <div className={`flex-1 flex flex-col overflow-hidden ${claseModulo(boton)}`}>
      {/* D1 (manual de gerencia): la franja con el color del módulo, como en el menú */}
      <div aria-hidden="true" className="mod-franja shrink-0" />
      {/* En la computadora las opciones están en el menú de la izquierda (auditoría 01/11, PR 5) */}
      {pestanas.length > 0 && (
        <div className="solo-cel shrink-0">
          <Pestanas label={BOTONES_GESTION[boton].label} opciones={pestanas} actual={actual.id} onElegir={setOpcion} bloqueada={(o) => !tieneModulo(empresa, o.modulo)} />
        </div>
      )}
      {/* N1 (28/11): Informes, Cierre de mes y Libro y S.O.S son un renglón del
          menú de la izquierda; sus pantallas, pestañas acá arriba */}
      {juntas.length > 1 && (
        <div className={`${boton === "finanzas" ? "solo-pc " : ""}shrink-0 pt-3`}>
          <Pestanas label={renglonDe(actual.id).label} opciones={juntas} actual={actual.id} onElegir={setOpcion} bloqueada={(o) => !tieneModulo(empresa, o.modulo)} />
        </div>
      )}
      <div role="tabpanel" aria-label={actual.label} className="flex-1 overflow-hidden flex flex-col">
        {/* Cada pestaña con su propio aviso de error (13/11): si una falla, las
            pestañas de arriba siguen a la vista y al cambiar de pestaña se va */}
        <ErrorBoundary key={actual.id} name={actual.label}>
        {/* Ayuda corta (29/12): para qué sirve y qué mirar primero. OT lleva una por vista */}
        {!bloqueado && actual.id !== "ot" && <AyudaPantalla id={actual.id} className="mx-[18px] mt-3 shrink-0" />}
        {bloqueado && <ModuloBloqueado modulo={actual.modulo} empresa={empresa} rol={usuario?.rol} onVerPlanes={onVerPlanes} />}
        {!bloqueado && actual.id === "vivo" && <GerenciaActividadScreen empresaId={empresaId} />}
        {!bloqueado && actual.id === "ot" && <ProyectosScreen empresaId={empresaId} onPlanillas={onPlanillas} />}
        {!bloqueado && actual.id === "stock" && <StockScreen empresa={empresa} empresaId={empresaId} usuario={usuario} onPlanillas={onPlanillas} onCargar={conMovimientos ? irACargar : null} onAbrir={abrirPestana} />}
        {!bloqueado && actual.id === "inventario-valorizado" && <InventarioScreen empresa={empresa} usuario={usuario} onCargar={conMovimientos ? irACargar : null} />}
        {!bloqueado && actual.id === "movimientos" && <MovimientosScreen usuario={usuario} />}
        {!bloqueado && actual.id === "canto-usado" && <CantoUsado />}
        {!bloqueado && actual.id === "placas-por-asignar" && <PlacasPorAsignar />}
        {!bloqueado && actual.id === "stock-a-revisar" && <StockARevisar usuario={usuario} />}
        {!bloqueado && actual.id === "cerrado-sin-consumo" && <CerradosSinConsumo />}
        {!bloqueado && actual.id === "compras" && <ComprasScreen empresaId={empresaId} empresa={empresa} usuario={usuario} />}
        {!bloqueado && actual.id === "flota" && <FlotaScreen empresaId={empresaId} empresa={empresa} usuario={usuario} vistaInicial={seccion === "flota-alertas" ? "alertas" : "vehiculos"} />}
        {!bloqueado && actual.id === "maquinaria" && <MaquinariaScreen empresaId={empresaId} empresa={empresa} usuario={usuario} vistaInicial={seccion === "maquinaria-alertas" ? "alertas" : "maquinas"} />}
        {!bloqueado && actual.id === "log-tablero" && <LogisticaTablero empresaId={empresaId} />}
        {!bloqueado && actual.id === "log-reparto" && <RepartoDia empresaId={empresaId} usuario={usuario} conLogistica={tieneModulo(empresa, "logistica")} />}
        {!bloqueado && actual.id === "log-viajes" && <LogisticaViajes empresaId={empresaId} usuario={usuario} />}
        {!bloqueado && actual.id === "log-lugares" && <LogisticaScreen empresaId={empresaId} usuario={usuario} />}
        {!bloqueado && actual.id === "planificacion" && <PlanificacionScreen empresaId={empresaId} />}
        {!bloqueado && actual.id === "presupuestar" && <PresupuestosScreen buscarInicial={buscarPresupuesto} />}
        {!bloqueado && actual.id === "com-clientes" && <ClientesComercial onVerPresupuestos={verPresupuestos} conCuenta={veCuentas} />}
        {!bloqueado && actual.id === "balanceo" && <BalanceoLinea empresaId={empresaId} />}
        {!bloqueado && actual.id === "minuta" && <MinutaPestana empresa={empresa} />}
        {!bloqueado && actual.id === "panel" && <PanelProduccion />}
        {!bloqueado && actual.id === "reportes" && <ReportesGerencia empresa={empresa} usuario={usuario} />}
        {!bloqueado && actual.id === "fin-inicio" && <FinanzasInicio opciones={OPCIONES} conCompras={Boolean(onIr) && tieneModulo(empresa, "compras")} onIr={(id) => (onIr ? onIr(id.includes(":") ? id : `${boton}:${id}`) : setOpcion(id))} />}
        {!bloqueado && actual.id === "fin-banco" && <FinanzasBanco key={pidioCheques ? "cheques" : "banco"} vistaInicial={pidioCheques ? "cheques" : "resumen"} onIr={setOpcion} />}
        {!bloqueado && actual.id === "fin-tesoreria" && <ContableContext.Provider value={contable}><FinanzasTesoreria onIr={contable ? null : setOpcion} /></ContableContext.Provider>}
        {!bloqueado && actual.id === "fin-cuentas" && <ContableContext.Provider value={contable}><FinanzasCuentasCorrientes seccion={seccion} /></ContableContext.Provider>}
        {!bloqueado && actual.id === "fin-sueldos" && <FinanzasSueldos />}
        {!bloqueado && ["fin-resultados", "fin-patrimonio", "fin-flujo"].includes(actual.id) && <FinanzasInformeJunto key={`${actual.id}:${pedidaCruda}`} informe={actual.id} pedida={pedidaCruda} />}
        {!bloqueado && actual.id === "fin-cierre" && <FinanzasCierre />}
        {!bloqueado && actual.id === "fin-libro" && <FinanzasLibroManual />}
        {!bloqueado && actual.id === "fin-mayor" && <FinanzasMayor />}
        {!bloqueado && actual.id === "fin-devengamiento" && <FinanzasDevengamiento onIr={setOpcion} />}
        {!bloqueado && actual.id === "fin-pagos" && <ContableContext.Provider value={contable}><FinanzasPagos /></ContableContext.Provider>}
        {!bloqueado && actual.id === "fin-personas" && <FinanzasPersonas />}
        {!bloqueado && actual.id === "fin-config" && <FinanzasConfig />}
        {!bloqueado && actual.id === "fin-inversiones" && <InversionesPagina />}
        {!bloqueado && ["fin-cuenta-ot", "fin-sos", "fin-unificados"].includes(actual.id) && <VentanaComoPagina id={actual.id} onIr={setOpcion} />}
        </ErrorBoundary>
      </div>
    </div>
  );
}

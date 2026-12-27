"use client";
// Pestaña "Equipo" de gestión: todo lo del personal en un solo lugar
// (revisión de la interfaz, 2026-10). Antes Horarios, Calendario, Reportes y
// Documentación estaban en "Más", mezclados con los ajustes. Los reportes de
// acá son los del personal (Asistencia, Descargar, Liquidación); los de
// producción están en Proyectos. Cada pestaña se baja recién al abrirla.
import { useState } from "react";
import dynamic from "next/dynamic";
import { MODULO_SECCION_GESTION, seccionBloqueada, seccionApagada } from "../../lib/modulos";
import ModuloBloqueado from "../ModuloBloqueado";
import Pestanas from "../ui/Pestanas";
import { Spinner } from "../ui";

const cargando = () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
const perezosa = (importar) => dynamic(importar, { ssr: false, loading: cargando });
const GestionPersonalScreen = perezosa(() => import("../../gestion_personal_screen"));
const GrillaHorarioScreen = perezosa(() => import("../../grilla_horario_screen"));
const CalendarioScreen = perezosa(() => import("../../calendario_screen"));
const ReportesScreen = perezosa(() => import("../../reportes_screen"));
const DocumentosEmpleadoScreen = perezosa(() => import("../../documentos_empleado_screen"));
const InduccionScreen = perezosa(() => import("../InduccionScreen"));
const UsoEquipo = perezosa(() => import("../UsoEquipo"));

export const OPCIONES_EQUIPO = [
  { id: "personas", label: "Personas" },
  { id: "horarios", label: "Horarios" },
  { id: "calendario", label: "Calendario" },
  { id: "reportes", label: "Reportes" },
  { id: "documentacion", label: "Documentos" },
  // H1 del manual (20/12): el checklist de las personas nuevas
  { id: "induccion", label: "Inducción" },
  // U1 (auditoría 22/12): quién carga y quién no
  { id: "uso", label: "Uso de Gypi", soloDueno: true },
];

export default function EquipoScreen({ empresa, usuario, onVerPlanes, seccion = null, onSeccion = null, buscar = "" }) {
  // buscar: a quién mostrar en Personas (lo manda el buscador general)
  // seccion: la pestaña con la que abre (los primeros pasos mandan "horarios")
  // Lo que la empresa apagó en Más → Módulos no aparece (Calendario, Reportes)
  const opciones = OPCIONES_EQUIPO.filter((o) => !seccionApagada(o.id, empresa) && (!o.soloDueno || usuario?.rol === "gerencial"));
  const [opcionLocal, setOpcionLocal] = useState(opciones.some((o) => o.id === seccion) ? seccion : "personas");
  // Con onSeccion la pestaña va en la dirección (?sec=) y Atrás vuelve a la anterior (13/11)
  const opcion = onSeccion ? (seccion || "personas") : opcionLocal;
  const setOpcion = onSeccion || setOpcionLocal;
  const actual = opciones.find((o) => o.id === opcion) || opciones[0];
  const bloqueado = seccionBloqueada(actual.id, empresa);
  const empresaId = usuario?.empresa_id || empresa?.id;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <Pestanas label="Equipo" opciones={opciones} actual={actual.id} onElegir={setOpcion} bloqueada={(o) => seccionBloqueada(o.id, empresa)} />
      <div role="tabpanel" aria-label={actual.label} className="flex-1 overflow-hidden flex flex-col">
        {bloqueado && <ModuloBloqueado modulo={MODULO_SECCION_GESTION[actual.id]} empresa={empresa} rol={usuario?.rol} onVerPlanes={onVerPlanes} />}
        {!bloqueado && actual.id === "personas" && <GestionPersonalScreen empresaId={empresaId} buscar={buscar} />}
        {!bloqueado && actual.id === "horarios" && <GrillaHorarioScreen empresaId={empresaId} />}
        {!bloqueado && actual.id === "calendario" && <CalendarioScreen empresaId={empresaId} />}
        {!bloqueado && actual.id === "reportes" && <ReportesScreen grupo="personal" />}
        {!bloqueado && actual.id === "documentacion" && <DocumentosEmpleadoScreen empresaId={empresaId} />}
        {!bloqueado && actual.id === "induccion" && <InduccionScreen />}
        {!bloqueado && actual.id === "uso" && <UsoEquipo />}
      </div>
    </div>
  );
}

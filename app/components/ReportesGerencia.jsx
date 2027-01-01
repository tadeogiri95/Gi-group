"use client";
// ReportesGerencia — Un solo lugar de Reportes (N2, auditoría 28/11; era el
// M5 del 12/11). Producción → 📊 Reportes junta los reportes de gerencia que
// estaban en cinco lugares: producción, compras, flota, maquinaria y la plata
// (los informes de Finanzas, solo el Dueño) y, desde el 20/12, el
// presupuestado contra real por OT (Dueño y Supervisor). Cada pestaña muestra el mismo
// reporte que sigue estando en su pantalla de siempre: no hay dos versiones.
// Quien no es de la oficina ve lo de antes (solo Producción, sin pestañas).
// Cambio 6 (auditoría 01/01): es el único "¿Cómo vamos?". Arriba, Hoy (los
// escaneos del día), Semana (el Panel de control, que sale del menú) y Mes
// (el Tablero del mes); después, los informes de siempre.
import { useContext, useState } from "react";
import { AuthContext } from "../context/AuthContext";
import dynamic from "next/dynamic";
import { tieneModulo, moduloApagado } from "../lib/modulos";
import { BOTONES_GESTION, comoDueno, RENGLONES_JUNTOS } from "../lib/menuGestion";
import { Chip, FilaDeslizable, Spinner } from "./ui";
import { REPORTES_ESENCIALES } from "../lib/modoEsencial";

const cargando = () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
// Cada reporte se baja recién al abrir su pestaña
const ReportesScreen = dynamic(() => import("../reportes_screen"), { ssr: false, loading: cargando });
const ReportesCompras = dynamic(() => import("./ReportesCompras"), { ssr: false, loading: cargando });
const FlotaScreen = dynamic(() => import("./FlotaScreen"), { ssr: false, loading: cargando });
const TableroMes = dynamic(() => import("./TableroMes"), { ssr: false, loading: cargando });
const PresupuestadoVsReal = dynamic(() => import("./PresupuestadoVsReal"), { ssr: false, loading: cargando });
const PanelProduccion = dynamic(() => import("./PanelProduccion"), { ssr: false, loading: cargando });
const EscaneosEnVivo = dynamic(() => import("./EscaneosEnVivo"), { ssr: false, loading: cargando });
const MaquinariaScreen = dynamic(() => import("./MaquinariaScreen"), { ssr: false, loading: cargando });
// N11 (24/12): Resultados, Situación patrimonial y Flujo traen adentro las pestañas de los otros 3 informes
const FinanzasInformeJunto = dynamic(() => import("./FinanzasInformeJunto"), { ssr: false, loading: cargando });
const junto = (informe) => function Informe() { return <FinanzasInformeJunto informe={informe} />; };
const INFORMES_FINANZAS = {
  "fin-resultados": junto("fin-resultados"),
  "fin-patrimonio": junto("fin-patrimonio"),
  "fin-flujo": junto("fin-flujo"),
  "fin-mayor": dynamic(() => import("./FinanzasMayor"), { ssr: false, loading: cargando }),
};

const usa = (empresa, modulo) => tieneModulo(empresa, modulo) && !moduloApagado(empresa, modulo);

/** Las pestañas que ve esta persona en esta empresa. */
export function areasReportes(empresa, usuario) {
  const oficina = usuario?.rol === "gerencial" || usuario?.rol === "administrativo";
  const gerencia = comoDueno(usuario);
  const conOt = gerencia && usa(empresa, "proyectos");
  return [
    // Cambio 6 (01/01): primero cómo vamos hoy, esta semana y este mes
    conOt && { id: "hoy", label: "🟢 Hoy" },
    conOt && { id: "semana", label: "📈 Semana" },
    // Sugerencia A5 del manual (20/12): los 8 números de la reunión mensual (usa Finanzas: solo el Dueño)
    usuario?.rol === "gerencial" && usa(empresa, "finanzas") && { id: "tablero", label: "🎯 Mes" },
    { id: "produccion", label: "🏭 Producción" },
    // Sugerencia A6 del manual (20/12): costo previsto contra real por OT
    gerencia && usa(empresa, "proyectos") && { id: "costo-ot", label: "📐 Presupuestado vs real" },
    // Salen de las órdenes de compra: sin ellas no hay nada que mostrar
    gerencia && usa(empresa, "compras") && !moduloApagado(empresa, "ordenes_compra") && { id: "compras", label: "🛒 Compras" },
    oficina && usa(empresa, "flota") && { id: "flota", label: "🚚 Flota" },
    oficina && usa(empresa, "maquinaria") && { id: "maquinaria", label: "⚙️ Maquinaria" },
    usuario?.rol === "gerencial" && usa(empresa, "finanzas") && { id: "plata", label: "💰 Plata" },
  ].filter(Boolean)
    // Modo "Lo esencial" (29/12): solo el informe de Producción
    .filter((a) => !usuario?.esencial || REPORTES_ESENCIALES.has(a.id));
}

/** Los informes de Finanzas, con el nombre de su pantalla. */
export function informesPlata() {
  const hijos = RENGLONES_JUNTOS.find((r) => r.id === "fin-informes").hijos;
  return hijos.map((id) => ({ id, label: BOTONES_GESTION.finanzas.opciones.find((o) => o.id === id)?.label || id }));
}

function Plata() {
  const informes = informesPlata();
  const [actual, setActual] = useState(informes[0].id);
  const Informe = INFORMES_FINANZAS[actual];
  return (
    <div className="flex-1 overflow-hidden flex flex-col">
      <FilaDeslizable role="group" aria-label="Informes de Finanzas" activa={actual} className="gap-1.5 mx-[18px] mb-2 shrink-0">
        {informes.map((i) => <Chip key={i.id} active={actual === i.id} onClick={() => setActual(i.id)}>{i.label}</Chip>)}
      </FilaDeslizable>
      <div className="flex-1 overflow-hidden flex flex-col">{Informe && <Informe />}</div>
    </div>
  );
}

export default function ReportesGerencia({ empresa, usuario }) {
  const areas = areasReportes(empresa, usuario);
  // Sin el proveedor (pruebas) no hay etapas: la tarjeta de hoy igual anda
  const etapas = useContext(AuthContext)?.etapas || [];
  const [area, setArea] = useState(null);
  const empresaId = usuario?.empresa_id || empresa?.id;
  // Sin otras áreas, igual que antes
  if (areas.length < 2) return <ReportesScreen grupo="produccion" />;
  // Arranca en la semana (el Panel) si la ve; si no, en Producción
  const actual = areas.some((a) => a.id === area) ? area : areas.some((a) => a.id === "semana") ? "semana" : "produccion";
  return (
    <div className="flex-1 overflow-hidden flex flex-col">
      <FilaDeslizable role="group" aria-label="Reportes de" activa={actual} className="gap-1.5 mx-[18px] mt-1 mb-3 shrink-0">
        {areas.map((a) => <Chip key={a.id} active={actual === a.id} onClick={() => setArea(a.id)}>{a.label}</Chip>)}
      </FilaDeslizable>
      <div className="flex-1 overflow-hidden flex flex-col">
        {actual === "hoy" && <div className="flex-1 overflow-y-auto px-[18px] pb-6"><EscaneosEnVivo empresaId={empresaId} etapas={etapas} /></div>}
        {actual === "semana" && <PanelProduccion />}
        {actual === "produccion" && <ReportesScreen grupo="produccion" />}
        {actual === "compras" && <div className="flex-1 overflow-y-auto px-[18px] pb-6"><ReportesCompras empresaId={empresaId} /></div>}
        {actual === "flota" && <FlotaScreen empresaId={empresaId} empresa={empresa} usuario={usuario} vistaInicial="costos" soloReporte />}
        {actual === "maquinaria" && <MaquinariaScreen empresaId={empresaId} empresa={empresa} usuario={usuario} vistaInicial="indicadores" soloReporte />}
        {actual === "costo-ot" && <PresupuestadoVsReal />}
        {actual === "tablero" && <TableroMes empresaId={empresaId} />}
        {actual === "plata" && <Plata />}
      </div>
    </div>
  );
}

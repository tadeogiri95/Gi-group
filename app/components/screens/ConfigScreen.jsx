"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import CuentaDatos from "../CuentaDatos";
import { useAuth } from "../../context/AuthContext";
import ModuloBloqueado from "../ModuloBloqueado";
import { MODULO_SECCION_GESTION, seccionBloqueada } from "../../lib/modulos";
import { seccionesMas, GRUPOS, CONFIGURACION, esConfiguracion } from "../../lib/menuGestion";
import ListItem from "../ui/ListItem";
import { Spinner } from "../ui";
import { MENSAJE_SIN_CONFIGURAR } from "../../lib/accesos";

// Cada sección se baja recién cuando se abre (app liviana): antes "Más"
// descargaba el código de las 10 pantallas juntas (~200 KB) para mostrar una lista.
const cargando = () => <div className="flex-1 flex items-center justify-center py-10"><Spinner /></div>;
const perezosa = (importar) => dynamic(importar, { ssr: false, loading: cargando });
const ProyectosScreen = perezosa(() => import("../../proyectos_screen.jsx"));
const GeolocalizacionScreen = perezosa(() => import("../../geolocalizacion_screen"));
const ReglasScreen = perezosa(() => import("./ReglasScreen"));
const AdminEmpresaScreen = perezosa(() => import("../../admin_empresa_screen"));
const AsistenciaReglasScreen = perezosa(() => import("./AsistenciaReglasScreen"));
const ModulosScreen = perezosa(() => import("./ModulosScreen"));
const AccesosScreen = perezosa(() => import("./AccesosScreen"));
const PuestosScreen = perezosa(() => import("../PuestosScreen"));
const PlanillasConectadas = perezosa(() => import("../PlanillasConectadas"));
const ParametrosPlanificacion = perezosa(() => import("../PlanificacionScreen").then((m) => m.ParametrosPlanificacion));
import CerrarSesion from "../CerrarSesion";
import { BotonInstalar } from "../InstalarApp";
import MisColores from "../MisColores";
import { anotarPantalla } from "../../lib/usoPantallas";
import ModoEsencial from "../ModoEsencial";

// Gypi no muestra publicidad (D20): solo usa lo necesario para la sesión.
function PrivacidadPanel({ usuario, empresa }) {
  const { logout } = useAuth();
  return (
    <div className="px-4 py-6 flex flex-col gap-5 overflow-y-auto flex-1">
      <div>
        <p className="g-overline text-gypi-dim mb-1">Tu sesión</p>
        <CerrarSesion usuario={usuario} />
      </div>
      <CuentaDatos usuario={usuario} empresa={empresa} onLogout={logout} />
      <div>
        <p className="g-overline text-gypi-dim mb-1">Cookies</p>
        <div className="bg-gypi-surface border border-gypi-border rounded-xl p-4">
          <p className="text-[13px] text-gypi-text m-0">
            Gypi no muestra publicidad ni usa cookies de seguimiento. Solo guarda lo necesario para mantener tu sesión iniciada y proteger los formularios.
          </p>
        </div>
      </div>
      <div>
        <p className="g-overline text-gypi-dim mb-1">Más información</p>
        <div className="bg-gypi-surface border border-gypi-border rounded-xl">
          <Link href="/privacy#cookies" className="flex items-center justify-between px-4 py-3 text-[13px] text-gypi-text no-underline">
            <span>Política de privacidad y cookies</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </Link>
        </div>
      </div>
    </div>
  );
}

// Pantalla "Más" de gestión (reforma UX R5), agrupada por tema (auditoría
// 01/11, PR 3): Personas, Cómo trabaja la planta, Empresa y Tu cuenta. Cada
// renglón abre su pantalla con "← Más"; Permisos y Equipo abren la suya. Toda
// la configuración de la planta está en "Cómo trabaja la planta".
export default function ConfigScreen({ ctx, reload, usuario, empresa, onUpdateEmpresa, divisiones = [], etapas = [], onVerPlanes, seccion: seccionInicial = null, onSeccion, onIr, pendientes = 0 }) {
  const [seccionLocal, setSeccionLocal] = useState(seccionInicial);
  const seccionId = onSeccion ? seccionInicial : seccionLocal;
  const abrir = (id) => {
    if (id === "facturacion") { onVerPlanes?.(); return; }
    const pantalla = secciones.find((x) => x.id === id)?.pantalla;
    if (pantalla) { onIr?.(pantalla); return; }
    if (onSeccion) onSeccion(id); else setSeccionLocal(id);
  };
  const empresaId = usuario?.empresa_id || empresa?.id;
  const secciones = seccionesMas({ empresa, usuario });
  const seccion = secciones.find((x) => x.id === seccionId) || null;
  // Uso de pantallas (29/12, migración 268): qué renglón de Más se abre
  useEffect(() => { if (seccion?.id) anotarPantalla(`config:${seccion.id}`); }, [seccion?.id]);

  if (!seccion) {
    // N4 (auditoría 12/12): arriba lo del día a día; todo lo que se configura
    // una vez, en un renglón "⚙️ Configuración" que abre su propia lista
    const enConfig = seccionId === CONFIGURACION;
    const deConfig = secciones.filter(esConfiguracion);
    const renglon = (x) => (
      <ListItem
        key={x.id}
        icon={x.icono}
        title={x.label}
        detail={x.bloqueado ? "No está en tu plan" : x.detalle}
        right={<span aria-hidden="true" className="flex items-center gap-2 text-gypi-dim">
          {x.conPendientes && pendientes > 0 && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-gypi-red text-white text-xs font-extrabold font-mono flex items-center justify-center">{pendientes > 99 ? "99+" : pendientes}</span>}
          {x.bloqueado ? "🔒" : "›"}
        </span>}
        label={x.bloqueado ? `${x.label} (no está en tu plan)` : x.conPendientes && pendientes > 0 ? `${x.label} (${pendientes} pendientes)` : x.label}
        onClick={() => abrir(x.id)}
      />
    );
    const grupo = (g, items) => items.length === 0 ? null : (
      <div key={g.id} className="flex flex-col gap-2">
        <h2 className="g-overline m-0">{g.titulo}</h2>
        {items.map(renglon)}
      </div>
    );
    if (enConfig) {
      return (
        <nav aria-label="Configuración" className="flex-1 overflow-y-auto px-[18px] pb-[110px] flex flex-col gap-5">
          <div>
            <button onClick={() => abrir(null)} className="min-h-[44px] -ml-1 px-1 bg-transparent border-none cursor-pointer text-[15px] font-semibold text-gypi-text">
              ← Más
            </button>
            <h2 className="m-0 text-[20px] font-bold text-gypi-text font-heading">⚙️ Configuración</h2>
            <p className="m-0 mt-1 text-[13px] text-gypi-dim">Lo que se configura una vez: cómo trabaja la planta, la empresa, los módulos y quién ve qué.</p>
          </div>
          {GRUPOS.map((g) => grupo(g, deConfig.filter((x) => x.grupo === g.id)))}
        </nav>
      );
    }
    const diario = secciones.filter((x) => !esConfiguracion(x));
    return (
      <nav aria-label="Más opciones" className="flex-1 overflow-y-auto px-[18px] pb-[110px] flex flex-col gap-5">
        {/* Modo "Lo esencial" (29/12): arriba, para prenderlo o ver todo de un toque */}
        <ModoEsencial />
        {GRUPOS.filter((g) => g.id !== "cuenta").map((g) => grupo(g, diario.filter((x) => x.grupo === g.id)))}
        {deConfig.length > 0 && (
          <div className="flex flex-col gap-2">
            <h2 className="g-overline m-0">Configuración</h2>
            <ListItem icon="⚙️" title="Configuración" detail="Producción, planificación, planillas, empresa, módulos y accesos"
              right={<span aria-hidden="true" className="text-gypi-dim">›</span>} label="Configuración" onClick={() => abrir(CONFIGURACION)} />
          </div>
        )}
        {GRUPOS.filter((g) => g.id === "cuenta").map((g) => grupo(g, diario.filter((x) => x.grupo === g.id)))}
        <MisColores />
        <BotonInstalar />
        <CerrarSesion usuario={usuario} />
      </nav>
    );
  }
  const id = seccion.id;
  // Sin permiso para configurar (Más → Accesos, 181) se mira sin cambiar nada.
  // Ubicaciones no se traba entera: tiene filtros y el mapa; el servidor no guarda.
  const soloLectura = !!seccion.soloLectura;
  const trabar = soloLectura && id !== "ubicaciones" && id !== "admin" && id !== "produccion";
  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="px-[18px] pb-1 shrink-0">
        {/* Lo que está en ⚙️ Configuración vuelve a esa lista (N4, 12/12) */}
        <button onClick={() => abrir(esConfiguracion(seccion) ? CONFIGURACION : null)} className="min-h-[44px] -ml-1 px-1 bg-transparent border-none cursor-pointer text-[15px] font-semibold text-gypi-text">
          {esConfiguracion(seccion) ? "← Configuración" : "← Más"}
        </button>
        <h2 className="m-0 mb-2 text-[20px] font-bold text-gypi-text font-heading">{seccion.label}</h2>
      </div>
      <div role="region" aria-label={seccion.label} className="flex-1 overflow-hidden flex flex-col">
        {seccionBloqueada(id, empresa) && <ModuloBloqueado modulo={MODULO_SECCION_GESTION[id]} empresa={empresa} rol={usuario?.rol} onVerPlanes={onVerPlanes} />}
        {soloLectura && (
          <div role="status" className="mx-[18px] mb-2 px-3 py-2 rounded-lg bg-gypi-amber/15 text-gypi-amber-ink text-[13px] font-semibold shrink-0">
            🔒 Solo lectura. {MENSAJE_SIN_CONFIGURAR}
          </div>
        )}
        {!seccionBloqueada(id, empresa) && <fieldset disabled={trabar} className="contents border-0 p-0 m-0 min-w-0">
        {id === "proyectos"     && <ProyectosScreen empresaId={empresaId} />}
        {id === "ubicaciones"   && <GeolocalizacionScreen empresaId={empresaId} />}
        {id === "asistencia"    && <AsistenciaReglasScreen />}
        {id === "puestos"       && <PuestosScreen etapas={etapas} empresa={empresa} divisiones={divisiones} onEtapas={reload} />}
        {id === "reglas"        && <ReglasScreen ctx={ctx} reload={reload} usuario={usuario} />}
        {id === "admin"         && <AdminEmpresaScreen grupo="empresa" soloLectura={soloLectura} empresa={empresa} empresaId={usuario?.empresa_id} onUpdate={onUpdateEmpresa} divisiones={divisiones} etapas={etapas} />}
        {id === "produccion"    && <AdminEmpresaScreen grupo="produccion" soloLectura={soloLectura} empresa={empresa} empresaId={usuario?.empresa_id} onUpdate={onUpdateEmpresa} divisiones={divisiones} etapas={etapas} />}
        {id === "planificacion" && <ParametrosPlanificacion empresaId={empresaId} />}
        {id === "planillas"     && <PlanillasConectadas empresa={empresa} />}
        {id === "modulos"       && <ModulosScreen onUpdateEmpresa={onUpdateEmpresa} />}
        {id === "accesos"       && <AccesosScreen empresa={empresa} />}
        {id === "privacidad"    && <PrivacidadPanel usuario={usuario} empresa={empresa} />}
        </fieldset>}
      </div>
    </div>
  );
}

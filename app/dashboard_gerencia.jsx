import { useState, useEffect, useCallback, useMemo } from "react";
import Image from "next/image";
import { fmtTime, fmtDate } from "./lib/theme";
import { sbGetAll } from "./lib/supabase";
import { hoyArg } from "./lib/dates";
import TrialBanner from "./components/TrialBanner";
import ChecklistActivacion from "./components/ChecklistActivacion";
import BillingScreen from "./components/BillingScreen";
import { tieneModulo } from "./lib/modulos";
import { getDivisionesConTodas } from "./lib/constants";
import { useAuth } from "./context/AuthContext";
import { esSupervisor } from "./lib/menuGestion";
import { Tag } from "./components/ui";
import AvisoMigraciones from "./components/AvisoMigraciones";
import { contarPorDivision, nombreDivisionOt } from "./lib/avance";
import { leerAvanceYHoras } from "./lib/otEnCursoDatos";
import { alertasVehiculo, urgentes as alertasUrgentes } from "./lib/alertasFlota";
import { textoVencimiento, SEMAFORO } from "./lib/flota";
import { alertasMantenimiento } from "./lib/panelMantenimiento";
import { otEnProduccion } from "./lib/inicioGerencia";
import NombreOt from "./components/NombreOt";
import MisPlanillas, { detalleMisPlanillas, useMisPlanillas } from "./components/MisPlanillas";
import MiCaja, { detalleMiCaja, useMiCaja } from "./components/MiCaja";
import { AvisosOficina } from "./components/AvisosEmpresa";
import ParaDecidirHoy from "./components/ParaDecidirHoy";
import TarjetaCadena from "./components/TarjetaCadena";
import TermometroUso from "./components/TermometroUso";
import EscaneosEnVivo from "./components/EscaneosEnVivo";
import SectorDelMes from "./components/SectorDelMes";
import { otAtrasadas } from "./lib/paraDecidirHoy";
import { avancePorOt } from "./lib/piezas";
import { apiFetch } from "./lib/supabase";
import { conBoton } from "./lib/menuGestion";
import InicioFinanzas from "./components/InicioFinanzas";
import { pedirFiltro } from "./lib/filtroPendiente";

/* ═══════════════════════════════════════════════════════
   PANEL DE CONTROL (Inicio de gerencia)
   Pedido de Tadeo (23/11): solo cuatro bloques y en este orden:
   Equipo · OT en curso en producción · Escaneos de hoy · Flota.
   La asistencia todavía no corre por Gypi: no se muestra.
   Arriba de los cuatro, "Para decidir hoy" (auditoría 04/12, C3): lo que
   espera una decisión de la oficina, cada renglón con su pantalla.
   28/12 (cambio 10 del plan de integración, OK de Tadeo): 5 bloques, en este
   orden: 🏭 Producción (OT en curso, atrasadas y equipo, con el detalle a un
   toque) · 💰 Finanzas (solo el Dueño) · 🌡️ Lo que se cargó esta semana ·
   🧩 Escaneos en vivo · 🏅 Sector del mes. Para decidir hoy, la cadena y la
   Flota van a la 🔔 campana de arriba, con el número de temas. Mis planillas,
   Avisos al equipo y Mi caja quedan al pie como atajos.
   ═══════════════════════════════════════════════════════ */

// R11: colores por token. El color dice si algo está bien, para atender o mal;
// el de la empresa es solo para lo principal.
const MARCA = "var(--color-empresa-primary)";
const TONO = {
  bien: { txt: "text-gypi-green-ink", fondo: "bg-gypi-green/10", borde: "border-gypi-green/25", relleno: "fill-gypi-green" },
  mal: { txt: "text-gypi-red-ink", fondo: "bg-gypi-red/10", borde: "border-gypi-red/25", relleno: "fill-gypi-red" },
  marca: { relleno: "fill-(--color-empresa-primary)" },
};

/** Título de cada tarjeta del tablero. */
const Titulo = ({ children }) => <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">{children}</h3>;

/** Barra de porcentaje: un SVG con el ancho como atributo (sin estilos sueltos). */
function Barra({ pct, alto = 6, className = "" }) {
  return (
    <svg className={`w-full block rounded-sm bg-gypi-surf-hi ${className}`} height={alto} viewBox={`0 0 100 ${alto}`} preserveAspectRatio="none" aria-hidden="true">
      <rect width={Math.max(0, Math.min(pct, 100))} height={alto} rx="1" className={TONO.marca.relleno} />
    </svg>
  );
}

/* ─── Punto que late ("en vivo") ─── */
const PulseDot = () => <span className="inline-block w-2 h-2 rounded-full animate-pulse bg-gypi-green" aria-hidden="true" />;

/** Botón del pie de una tarjeta que lleva a su pantalla. */
function BotonIr({ onClick, children }) {
  return (
    <button onClick={onClick}
      className="flex-1 w-full mt-3 p-3 min-h-12 rounded-(--radius-md) font-body text-[14px] font-bold cursor-pointer flex items-center justify-center gap-1.5 bg-gypi-surf-hi border border-gypi-border text-gypi-text"
    >
      {children} &rarr;
    </button>
  );
}

/** 📐 Mis planillas de la arquitecta que entra (parte 50); nada si no es arquitecta. */
function TarjetaMisPlanillas() {
  const datos = useMisPlanillas(true);
  const [ver, setVer] = useState(false);
  if (!datos) return null;
  return (
    <section aria-label="Mis planillas" className="card-hover g-card mb-4">
      <button type="button" onClick={() => setVer(true)} className="w-full flex items-center gap-3 bg-transparent border-none p-0 cursor-pointer text-left font-body text-gypi-text">
        <span aria-hidden="true" className="text-[26px]">📐</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[16px] font-bold">Mis planillas</span>
          <span className="block text-[14px] text-gypi-dim">{detalleMisPlanillas(datos)}</span>
        </span>
      </button>
      {ver && <MisPlanillas datos={datos} onClose={() => setVer(false)} />}
    </section>
  );
}

/** 📱 Mi caja del que entra (Finanzas F3b, 176); nada si no es responsable de una caja. */
function TarjetaMiCaja() {
  const datos = useMiCaja(true);
  const [ver, setVer] = useState(false);
  if (!datos.cajas.length) return null;
  return (
    <section aria-label="Mi caja" className="card-hover g-card mb-4">
      <button type="button" onClick={() => setVer(true)} className="w-full flex items-center gap-3 bg-transparent border-none p-0 cursor-pointer text-left font-body text-gypi-text">
        <span aria-hidden="true" className="text-[26px]">📱</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[16px] font-bold">Mi caja</span>
          <span className="block text-[14px] text-gypi-dim">{detalleMiCaja(datos.cajas, datos.para_confirmar)}</span>
        </span>
      </button>
      {ver && <MiCaja datos={datos} onClose={() => setVer(false)} onCambio={datos.cargar} />}
    </section>
  );
}

/* ═══════════════════════════════════════════════════════
   COMPONENTE PRINCIPAL: DashboardGerencia
   ═══════════════════════════════════════════════════════ */
export default function DashboardGerencia({ goto, onBuscar, ctx, reload, empresa, isDemo = false }) {
  const { divisiones: divisionesCtx, etapas: etapasCtx, usuario } = useAuth();
  // El supervisor de división no paga ni pone en marcha la empresa: sin el
  // cartel de la prueba ni los primeros pasos del dueño (auditoría 01/11)
  const supervisor = esSupervisor(usuario);
  const DIVISIONES = getDivisionesConTodas(divisionesCtx);
  const [now, setNow] = useState(new Date());
  const [showBilling, setShowBilling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // null = no se pudo leer o la empresa no usa ese módulo: la tarjeta no aparece
  const [otCurso, setOtCurso] = useState(null);
  const [flota, setFlota] = useState(null);
  // Para decidir hoy (auditoría 04/12, C3): OT atrasadas y una vuelta por cada "Actualizar"
  const [atrasadas, setAtrasadas] = useState(null);
  // N7 (17/12): las OT abiertas y su avance, para la tarjeta "La cadena"
  const [proyectosAbiertos, setProyectosAbiertos] = useState(null);
  const [avanceOt, setAvanceOt] = useState(() => new Map());
  const [vuelta, setVuelta] = useState(0);
  // 🔔 La campana (cambio 10): abierta o no, y los temas de "Para decidir hoy"
  const [campana, setCampana] = useState(false);
  const [decidir, setDecidir] = useState(0);
  const [detalleProd, setDetalleProd] = useState(false);

  const hoy = hoyArg();
  const empleados = ctx.empleados || [];
  const empActivos = empleados.filter(e => e.activo !== false);

  const empresaId = empresa?.id;
  // OT y Flota son módulos propios (131): apagado o no contratado, su tarjeta no aparece
  const conOt = tieneModulo(empresa, "proyectos");
  const conFlota = tieneModulo(empresa, "flota");

  /* ─── Timer del reloj ─── */
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  /* ─── OT en curso: el avance real (escaneo de piezas o % cargado a mano) ─── */
  const cargarOt = useCallback(async () => {
    if (isDemo || !empresaId || !conOt) return;
    try {
      const [proy, avHs] = await Promise.all([
        sbGetAll(`proyectos?empresa_id=eq.${empresaId}&estado=neq.cerrado&select=*&order=id.asc`, { maxFilas: 20000 }),
        leerAvanceYHoras(empresaId),
      ]);
      setOtCurso(otEnProduccion(proy.data || [], avHs.piezas || []));
      const pct = new Map([...avancePorOt(avHs.piezas || [])].map(([ot, a]) => [ot, a?.porcentaje]));
      setAtrasadas(otAtrasadas(proy.data || [], hoyArg(), pct).length);
      setProyectosAbiertos(proy.data || []);
      setAvanceOt(pct);
    } catch (e) {
      console.error("Panel OT en curso:", e);
      setOtCurso(null);
    }
  }, [isDemo, empresaId, conOt]);

  /* ─── Flota: vehículos con lo que necesitan para sus alertas (Mantenimiento parte 30) ─── */
  const cargarFlota = useCallback(async () => {
    if (isDemo || !empresaId || !conFlota) return;
    try {
      // Sin la migración 126 no hay flota: la tarjeta no aparece
      const [veh, pap, chk, cho, arr] = await Promise.all([
        sbGetAll(`vehiculos?activo=eq.true&order=patente.asc,id.asc`, { maxFilas: 2000 }),
        sbGetAll(`vehiculo_papeles?order=created_at.desc,id.desc`, { maxFilas: 20000 }).catch(() => ({ data: [] })),
        sbGetAll(`vehiculo_checklists?select=id,vehiculo_id,created_at,km,secciones&order=created_at.desc,id.desc`, { maxFilas: 2000 }).catch(() => ({ data: [] })),
        sbGetAll(`empleados?activo=eq.true&select=id,nombre,licencia_categoria,licencia_vencimiento&order=id.asc`, { maxFilas: 5000 }).catch(() => ({ data: [] })),
        sbGetAll(`vehiculo_arreglos?estado=eq.pendiente&select=id,vehiculo_id,descripcion,prioridad,estado&order=id.asc`, { maxFilas: 5000 }).catch(() => ({ data: [] })),
      ]);
      setFlota({ vehiculos: veh.data || [], papeles: pap.data || [], checklists: chk.data || [], choferes: cho.data || [], arreglos: arr.data || [] });
    } catch (e) {
      console.error("Panel flota:", e);
      setFlota(null);
    }
  }, [isDemo, empresaId, conFlota]);

  useEffect(() => { cargarOt(); cargarFlota(); }, [cargarOt, cargarFlota]);

  // Alertas de los vehículos: lo vencido y lo que vence pronto, lo más urgente primero
  const alertasFlota = useMemo(() => {
    if (!flota?.vehiculos.length) return null;
    const porId = new Map(flota.choferes.map(e => [e.id, e]));
    const alertas = alertasUrgentes(flota.vehiculos.flatMap(v => alertasVehiculo(v, {
      papeles: flota.papeles.filter(p => p.vehiculo_id === v.id), checklists: flota.checklists, arreglos: flota.arreglos, responsable: porId.get(v.responsable_id), hoy,
    }).map(a => ({ ...a, patente: v.patente }))));
    return alertasMantenimiento({ alertasFlota: alertas, hoy, textoVencimiento });
  }, [flota, hoy]);

  // 💰 Finanzas, solo el Dueño: una lectura que comparten el bloque y "Para decidir hoy"
  const duenoFinanzas = !isDemo && usuario?.rol === "gerencial" && conBoton("finanzas", empresa, usuario);
  const pedidoFinanzas = useMemo(() => (duenoFinanzas
    ? apiFetch("/api/finanzas/inicio").then((r) => (r.ok ? r.json() : null)).catch(() => null)
    : null
  // eslint-disable-next-line react-hooks/exhaustive-deps -- vuelta: se relee con "Actualizar"
  ), [duenoFinanzas, vuelta]);
  // Abre el detalle de Producción y baja hasta la parte que se tocó
  const abrirDetalle = (id) => {
    setDetalleProd(true);
    setTimeout(() => document.getElementById(id)?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 50);
  };
  const flotaVencidas = alertasFlota ? alertasFlota.filter((a) => a.nivel === "vencido").length : 0;
  const enCampana = decidir + flotaVencidas;

  /* ═══ RENDER ═══ */
  return (
    <div className="g-fade-in safe-top font-body flex-1 overflow-y-auto px-4 pb-28">

      {/* ─── Header con fecha/hora ─── */}
      <header className="mb-5 pt-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            {empresa?.logo_url && <Image src={empresa.logo_url} alt="" width={44} height={44} className="rounded-[14px] object-contain shadow-sm" />}
            <div>
              <div className="text-[13px] text-gypi-dim font-medium">{fmtDate(now)} &middot; {fmtTime(now)}</div>
              <h2 className="mt-0.5 font-heading text-[28px] font-extrabold text-gypi-text tracking-tight leading-none">Panel de control</h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!isDemo && (
              <button type="button" onClick={() => setCampana((x) => !x)} aria-expanded={campana} aria-controls="inicio-campana"
                aria-label={enCampana ? `Avisos: ${enCampana} para mirar` : "Avisos: nada esperando"}
                className="relative w-11 h-11 rounded-xl bg-gypi-surface text-gypi-text border border-gypi-border flex items-center justify-center cursor-pointer shadow-sm">
                <span aria-hidden="true">🔔</span>
                {enCampana > 0 && <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-gypi-red text-white text-[12px] font-bold leading-5 text-center">{enCampana > 99 ? "99+" : enCampana}</span>}
              </button>
            )}
            {onBuscar && (
              <button type="button" onClick={onBuscar} aria-label="Buscar en Gypi" className="solo-cel w-11 h-11 rounded-xl bg-gypi-surface text-gypi-dim border border-gypi-border flex items-center justify-center cursor-pointer shadow-sm">
                <span aria-hidden="true">🔍</span>
              </button>
            )}
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${TONO.bien.fondo} ${TONO.bien.borde}`}>
              <PulseDot />
              <span className={`text-[12px] font-bold ${TONO.bien.txt}`}>En vivo</span>
            </div>
            <button
              onClick={async () => { setRefreshing(true); try { setVuelta((v) => v + 1); await Promise.all([reload?.(), cargarOt(), cargarFlota()]) } finally { setNow(new Date()); setRefreshing(false) } }}
              aria-label="Actualizar datos"
              className="w-11 h-11 rounded-xl bg-gypi-surface text-gypi-dim border border-gypi-border flex items-center justify-center cursor-pointer shadow-sm"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className={refreshing ? "animate-spin text-gypi-amber-ink" : ""}><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>
            </button>
          </div>
        </div>
      </header>

      {/* ─── Avisos del sistema: prueba gratis, primeros pasos, migraciones ─── */}
      {!supervisor && <TrialBanner onUpgrade={() => setShowBilling(true)} reload={reload} />}
      {!isDemo && !supervisor && <ChecklistActivacion empresa={empresa} goto={goto} />}
      {!isDemo && usuario?.rol === "gerencial" && <AvisoMigraciones />}
      {/* ─── 🔔 La campana (cambio 10): lo que espera a la oficina, en un solo lugar ─── */}
      {!isDemo && (
        <section id="inicio-campana" aria-label="Avisos" hidden={!campana} className="mb-4 p-3 rounded-[14px] border-2 border-gypi-amber bg-gypi-surf-hi">
          <div className="flex items-center justify-between mb-2">
            <h3 className="m-0 font-heading text-[15px] font-bold text-gypi-text">🔔 Avisos</h3>
            <button type="button" onClick={() => setCampana(false)} className="g-btn g-btn-secondary min-h-11">Cerrar</button>
          </div>
          {!isDemo && conOt && <TarjetaCadena usuario={usuario} proyectos={proyectosAbiertos} avance={avanceOt} enPlanta={otCurso ? otCurso.length : null} goto={goto} vuelta={vuelta} />}
          {!isDemo && <ParaDecidirHoy empresa={empresa} usuario={usuario} goto={goto} vuelta={vuelta}
        permisos={(ctx.solicitudes || []).filter((x) => x.estado === "pendiente").length} atrasadas={atrasadas}
        onCantidad={setDecidir} pedidoFinanzas={pedidoFinanzas} />}
      {/* ─── 4. Flota vehicular: papeles, services y arreglos (Mantenimiento → Flota) ─── */}
      {alertasFlota && (() => {
        const vencidas = alertasFlota.filter(a => a.nivel === "vencido").length;
        const pronto = alertasFlota.length - vencidas;
        return (
          <section aria-label="Flota" className="card-hover g-card mb-4">
            <div className="flex justify-between items-center mb-2 gap-2">
              <Titulo>🚚 Flota</Titulo>
              <div className="flex gap-1.5 flex-wrap justify-end">
                {vencidas > 0 && <Tag color="var(--color-red)">{vencidas} vencida{vencidas !== 1 ? "s" : ""}</Tag>}
                {pronto > 0 && <Tag color={MARCA}>{pronto} para pronto</Tag>}
              </div>
            </div>
            {alertasFlota.length === 0 ? (
              <p className="m-0 text-[13px] text-gypi-dim">✅ Vehículos al día.</p>
            ) : (
              <div className="max-h-[240px] overflow-y-auto">
                {alertasFlota.slice(0, 10).map(a => (
                  <button key={a.clave} type="button" onClick={() => goto?.(a.destino)}
                    className="w-full flex items-center gap-2.5 py-2 min-h-11 bg-transparent border-0 border-b border-gypi-border last:border-b-0 text-left font-body cursor-pointer text-gypi-text">
                    <span aria-hidden="true">{SEMAFORO[a.nivel].emoji}</span>
                    <span className="flex-1 min-w-0 text-[13px] truncate">{a.texto}</span>
                    <span className="font-mono text-[12px] font-bold text-gypi-dim shrink-0">{a.quien}</span>
                  </button>
                ))}
                {alertasFlota.length > 10 && <p className="m-0 pt-2 text-[12px] text-gypi-dim">Y {alertasFlota.length - 10} más.</p>}
              </div>
            )}
            <BotonIr onClick={() => goto?.("mantenimiento:flota-alertas")}>Ir a Flota</BotonIr>
          </section>
        );
      })()}

        </section>
      )}
      {showBilling && <BillingScreen onClose={() => setShowBilling(false)} />}
      {/* ─── 1. 🏭 Producción: los números de la planta, con el detalle a un toque ─── */}
      {conOt && (
        <section aria-label="Producción" className="card-hover g-card mb-4">
          <h3 className="m-0 mb-2.5 font-heading text-[15px] font-bold text-gypi-text">🏭 Producción</h3>
          <ul className="m-0 p-0 list-none grid grid-cols-3 gap-2">
            {[
              // 28/12 (cambio 11): cada número abre su lista exacta. Las atrasadas, la
              // lista de OT ya filtrada; en curso y personas, el detalle acá abajo
              { id: "curso", texto: "OT en curso", valor: otCurso ? otCurso.length : "…", ir: null, bajar: "inicio-ot-curso" },
              { id: "atrasadas", texto: "OT atrasadas", valor: atrasadas ?? "…", rojo: atrasadas > 0, ir: "proyectos:ot", filtro: "ot:atrasadas" },
              { id: "equipo", texto: "Personas activas", valor: empActivos.length, ir: null, bajar: "inicio-equipo" },
            ].map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => { if (t.ir) { pedirFiltro(t.filtro); goto?.(t.ir); } else abrirDetalle(t.bajar); }}
                  className={`w-full h-full flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border text-left cursor-pointer ${t.rojo ? `${TONO.mal.fondo} ${TONO.mal.borde}` : "border-gypi-border bg-gypi-surface"}`}>
                  <span className="text-[12px] font-bold text-gypi-dim leading-tight">{t.texto}</span>
                  <span className={`mt-1 font-heading text-[24px] font-extrabold leading-none tabular-nums ${t.rojo ? TONO.mal.txt : "text-gypi-text"}`}>{t.valor}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setDetalleProd((x) => !x)} aria-expanded={detalleProd} className="g-btn g-btn-secondary w-full mt-2.5">
            {detalleProd ? "Ocultar el detalle" : "Ver el equipo y las OT en curso"}
          </button>
        </section>
      )}
      {(detalleProd || !conOt) && (
        <>
      {/* ─── 1. Equipo: con qué personal cuenta la empresa ─── */}
      <section id="inicio-equipo" aria-label="Equipo" className="card-hover g-card mb-4">
        <div className="flex justify-between items-center mb-3.5">
          <Titulo>👥 Equipo</Titulo>
          <Tag color="var(--color-cyan)">{empActivos.length} activos</Tag>
        </div>
        <div className="flex gap-2">
          {DIVISIONES.filter(d => d.id !== "todas").map(d => {
            const count = empActivos.filter(e => e.division === d.id).length;
            return (
              <div key={d.id} className="flex-1 text-center px-1 py-2 rounded-[10px] bg-gypi-surf-hi">
                <div className="text-sm" aria-hidden="true">{d.icon}</div>
                <div className="font-mono text-sm font-bold mt-0.5 text-gypi-text">{count}</div>
                <div className="text-[12px] text-gypi-dim font-semibold mt-px">{d.label}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── 2. OT en curso en producción: avance real por escaneo o % a mano ─── */}
      {otCurso && (
        <section id="inicio-ot-curso" aria-label="OT en curso" className="card-hover g-card mb-4">
          <div className="flex justify-between items-center mb-1">
            <Titulo>🏭 OT en curso en producción</Titulo>
            <Tag color={MARCA}>{otCurso.length}</Tag>
          </div>
          <p className="m-0 mb-2.5 text-[12px] text-gypi-dim">Con piezas escaneadas o % cargado a mano, sin llegar al 100 %.</p>
          {otCurso.length === 0 ? (
            <p className="m-0 text-[13px] text-gypi-dim">Ninguna OT tiene avance en producción ahora.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {contarPorDivision(otCurso, divisionesCtx || []).map(d => (
                  <span key={d.nombre} className="px-2.5 py-1 rounded-lg bg-gypi-surf-hi text-[12px] font-semibold text-gypi-text">{d.nombre}: {d.cantidad}</span>
                ))}
              </div>
              <div className="max-h-[320px] overflow-y-auto">
                {otCurso.map(f => (
                  <div key={f.proyecto.id ?? f.proyecto.ot} className="py-2 border-b border-gypi-border last:border-b-0">
                    <div className="flex items-center gap-2.5">
                      <span className="min-w-[52px] font-mono text-[13px] font-bold text-gypi-text">{f.proyecto.ot}</span>
                      <div className="flex-1 min-w-0">
                        <NombreOt proyecto={f.proyecto} sinCodigo truncar className="block text-[13px] text-gypi-text" />
                        <div className="text-[12px] text-gypi-dim truncate">{nombreDivisionOt(divisionesCtx || [], f.proyecto.division)}</div>
                      </div>
                      <span className="shrink-0 font-mono text-[14px] font-bold text-gypi-text">{f.porcentaje}%</span>
                    </div>
                    <Barra pct={f.porcentaje} className="mt-1.5" />
                  </div>
                ))}
              </div>
            </>
          )}
          <BotonIr onClick={() => goto?.("proyectos:ot")}>Ver las OT</BotonIr>
        </section>
      )}

        </>
      )}
      {/* ─── 2. 💰 Finanzas (solo el Dueño) ─── */}
      {duenoFinanzas && <InicioFinanzas pedido={pedidoFinanzas} goto={goto} />}
      {/* ─── 3. 🌡️ Lo que se cargó esta semana ─── */}
      {!isDemo && <TermometroUso usuario={usuario} goto={goto} vuelta={vuelta} />}
      {/* ─── 3. Escaneos de hoy en vivo, por puesto (pedido de Tadeo, 25/12) ─── */}
      {!isDemo && conOt && <EscaneosEnVivo empresaId={empresaId} etapas={etapasCtx} vuelta={vuelta} />}

      {/* ─── 5. 🏅 Sector del mes ─── */}
      {!isDemo && conOt && <SectorDelMes oficina={usuario?.rol === "gerencial" || usuario?.rol === "administrativo"} vuelta={vuelta} />}
      {/* ─── Atajos personales, al final: solo le aparecen a quien es responsable de una
           caja (es la única forma de cargar sus gastos) o arquitecta de Diseño y Técnica ─── */}
      {!isDemo && conOt && <TarjetaMisPlanillas />}
      {/* 03/12 (operario en el celular, parte 4): avisos que el equipo ve en su Inicio */}
      {!isDemo && <AvisosOficina />}
      {!isDemo && tieneModulo(empresa, "finanzas") && <TarjetaMiCaja />}

      {/* ─── Footer info ─── */}
      <footer className="text-center py-2 pb-3">
        <div className="text-xs text-gypi-mute">
          Los escaneos aparecen solos &middot; Última vez: {fmtTime(now)}
        </div>
      </footer>
    </div>
  );
}

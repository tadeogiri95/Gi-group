import { useState, useEffect, useRef } from "react";
import InstaladorScreen from "./instalador_screen";
import { moduloApagado, tieneModulo } from "./lib/modulos";

/* ═══ CONSTANTES UI ═══ */
const TIPOS = [
  { cod: "N", nombre: "Normal", color: "#16A34A" },
  { cod: "R", nombre: "Retrabajo", color: "#DC2626" },
  { cod: "E", nombre: "Corrige un error previo", color: "var(--color-empresa-primary, #F97316)" },
  { cod: "C", nombre: "Cambio pedido por el cliente", color: "#7C3AED" },
];

/* ═══ HELPERS ═══ */
import { fmtTime } from "./lib/theme";
const fmtElapsed = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
};

import { Tag } from "./components/ui";
import Icon from "./components/Icon";
import EscanerCodigo, { escanerDisponible } from "./components/EscanerCodigo";
import { otDesdeCodigo, recordarOT, otsRecientes } from "./lib/ot";
import { apiFetch } from "./lib/supabase";
import { pendientes } from "./lib/colaOffline";
import { vibrar } from "./lib/vibrar";
import { etapasParaOperario, otPasaPorEtapa } from "./lib/rutas";
import { causasDe, nombreCausa } from "./lib/causas";
import CantidadTarea from "./components/CantidadTarea";
import NoConformeForm from "./components/NoConformeForm";
import NombreOt from "./components/NombreOt";
import { detalleOt, otCompleta, textoOt } from "./lib/nombreOt";

/* ═══ HELPERS de etapas ═══ */
function getEtapaInfo(etapas, codigo) {
  return etapas.find(e => e.codigo === codigo) || { codigo, nombre: "?", icon: "❓", color: "var(--color-text-muted)" };
}

/* ═══ MAIN COMPONENT ═══ */
// Entrada fichada sin señal que todavía no llegó al servidor (ítem 21)
function ingresoSinEnviar(empleadoId) {
  return !!empleadoId && pendientes(empleadoId).some((op) => op.tipo === "fichar" && op.body?.accion === "ingreso");
}

export default function ActividadScreen({
  tareaActiva,
  elapsed,
  historial,
  etapas = [],
  divisiones = [],
  causas = [],
  defectos = [],
  proyectos = [],
  proyectosLoading = false,
  loading,
  horasHoy,
  iniciarTarea: onIniciar,
  finalizarTarea: onFinalizar,
  cambiarTarea: onCambiar,
  usuario,
  empresa,
  fichadaHoy,
  onIrAInicio,
  recargarProyectos,
  recargar,
}) {
  // Causas de parada de la empresa (099); sin lista propia, las de siempre
  const CAUSAS = causasDe(causas);
  const [state, setState] = useState("idle");
  const [showReporte, setShowReporte] = useState(false);
  const [proyectoSeleccionado, setProyectoSeleccionado] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [manualOT, setManualOT] = useState("");
  const [modoManual, setModoManual] = useState(false);
  const [etapaSeleccionada, setEtapaSeleccionada] = useState(null);
  const [tipoSeleccionado, setTipoSeleccionado] = useState("N");
  const [showHistorial, setShowHistorial] = useState(false);
  const [step, setStep] = useState(1);
  const [verTipos, setVerTipos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [avanceMsg, setAvanceMsg] = useState(null);
  // Pieza con defecto (OP parte 6): formulario abierto y aviso al guardar
  const [verNoConforme, setVerNoConforme] = useState(false);
  const [noConformeMsg, setNoConformeMsg] = useState(null);
  const inputRef = useRef(null);
  const manualInputRef = useRef(null);
  // Escáner de OT (D8): solo si la empresa lo activó y el navegador puede leer códigos
  const puedeEscanear = !!empresa?.escaner_ot && escanerDisponible();
  const [escaneando, setEscaneando] = useState(false);
  const [avisoEscaneo, setAvisoEscaneo] = useState("");
  // Órdenes de Producción, parte 2: con ruta en su división, el operario ve solo
  // esas etapas, y al elegir una, solo las OT cuya división pasa por ella.
  const etapasVisibles = etapasParaOperario(etapas, divisiones, usuario?.division);
  const enRutaDeEtapa = (p) => !(etapaSeleccionada > 0) || otPasaPorEtapa(p, divisiones, etapaSeleccionada);
  const recientes = otsRecientes(usuario?.id, proyectos).filter(enRutaDeEtapa);

  // OT que la app todavía no tiene: se trae la planilla de nuevo (el servidor
  // lo hace como mucho una vez cada 5 minutos) y se recarga la lista.
  const [buscandoPlanilla, setBuscandoPlanilla] = useState(false);
  const planillaEnCurso = useRef(false);
  const busquedasSinResultado = useRef(new Set());
  const traerDePlanilla = async () => {
    if (!recargarProyectos || planillaEnCurso.current) return null;
    planillaEnCurso.current = true;
    setBuscandoPlanilla(true);
    try {
      await apiFetch("/api/proyectos/sync-csv", { method: "POST" }).catch(() => null);
      return (await recargarProyectos()) || null;
    } finally {
      planillaEnCurso.current = false;
      setBuscandoPlanilla(false);
    }
  };

  const alEscanear = async (texto) => {
    if (planillaEnCurso.current) return;
    let p = otDesdeCodigo(texto, proyectos);
    if (!p && recargarProyectos) {
      setAvisoEscaneo("Buscando la OT en la planilla…");
      const nuevos = await traerDePlanilla();
      p = nuevos ? otDesdeCodigo(texto, nuevos) : null;
    }
    if (!p) {
      setAvisoEscaneo(`El código «${String(texto).slice(0, 40)}» no coincide con ninguna OT de la lista.`);
      return;
    }
    setEscaneando(false);
    setAvisoEscaneo("");
    iniciarTarea(p.ot);
  };

  useEffect(() => {
    if (tareaActiva && !tareaActiva.hora_fin) {
      setState("active");
    } else if (!loading && !tareaActiva) {
      setState((s) => (s === "active" ? "idle" : s));
    }
  }, [tareaActiva, loading]);

  useEffect(() => {
    if (state === "selecting" && step === 2 && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [state, step]);

  const coincidencias = proyectos.filter(p => {
    if (!busqueda.trim()) return true;
    const q = busqueda.toLowerCase();
    return (
      p.ot?.toLowerCase().includes(q) ||
      p.cliente?.toLowerCase().includes(q) ||
      p.proyecto?.toLowerCase().includes(q) ||
      p.obra?.toLowerCase().includes(q) ||
      p.descripcion?.toLowerCase().includes(q) ||
      p.codigo?.toLowerCase().includes(q)
    );
  });

  // Búsqueda sin resultados: probar una vez con la planilla actualizada
  const proyectosFiltrados = coincidencias.filter(enRutaDeEtapa);
  const ocultasPorRuta = coincidencias.length - proyectosFiltrados.length;
  const sinResultados = busqueda.trim().length >= 3 && coincidencias.length === 0;
  useEffect(() => {
    if (!sinResultados || !recargarProyectos) return;
    const q = busqueda.trim().toLowerCase();
    if (busquedasSinResultado.current.has(q)) return;
    const t = setTimeout(() => { busquedasSinResultado.current.add(q); traerDePlanilla(); }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinResultados, busqueda]);

  // Reforma UX R7: elegir la OT ya inicia la tarea (etapa + OT = 2 toques).
  // El tipo es "Normal" salvo que se marque otro antes de elegir la OT.
  const iniciarTarea = async (ot) => {
    const otFinal = ot ?? (modoManual ? manualOT.trim() : proyectoSeleccionado?.ot);
    if (!otFinal || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await onIniciar({
        etapa: etapaSeleccionada,
        codigo_proyecto: etapaSeleccionada === 0 ? null : (otFinal ? Number(otFinal) || otFinal : null),
        tipo: tipoSeleccionado,
        causa: null,
      });
      if (etapaSeleccionada !== 0) recordarOT(usuario?.id, otFinal);
      vibrar();
      setProyectoSeleccionado(null);
      setBusqueda("");
      setManualOT("");
      setModoManual(false);
      setEtapaSeleccionada(null);
      setTipoSeleccionado("N");
      setStep(1);
      setState("active");
    } catch (e) { console.error(e); setErrorMsg(e?.message || "Error al iniciar la tarea. Intentá de nuevo."); }
    setSaving(false);
  };

  // "Cambiar tarea" ya no cierra la actual antes de elegir la nueva (U-05): al
  // iniciar la nueva, el servidor cierra la anterior. Si vuelve atrás, sigue igual.
  const cambiarTarea = () => { setErrorMsg(null); setState("selecting"); setStep(1); };

  // Después de estar parado: volver a lo último que estaba haciendo (U-07)
  const ultimaProductiva = [...(historial || [])].reverse().find((r) => r.etapa > 0 && r.codigo_proyecto);
  const seguirConLoMismo = async () => {
    if (!ultimaProductiva) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await onIniciar({ etapa: ultimaProductiva.etapa, codigo_proyecto: ultimaProductiva.codigo_proyecto, tipo: ultimaProductiva.tipo || "N", causa: null });
      vibrar();
    } catch (e) { setErrorMsg(e?.message || "No se pudo retomar la tarea. Intentá de nuevo."); }
    setSaving(false);
  };

  const finalizarTarea = async (nextAction = "idle") => {
    setSaving(true);
    setErrorMsg(null);
    try { await onFinalizar(); } catch (e) { console.error(e); setErrorMsg(e?.message || "Error al finalizar la tarea. Intentá de nuevo."); setSaving(false); return; }
    setSaving(false);
    if (nextAction === "cambiar") {
      setState("selecting");
      setStep(1);
    } else {
      setState("idle");
    }
  };

  // "Terminé esta etapa" (OP parte 5): la etapa queda terminada (26/12: sin firma)
  const terminarEtapa = async () => {
    if (!tareaActiva?.codigo_proyecto || !(tareaActiva.etapa > 0)) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const r = await apiFetch("/api/avance", {
        method: "POST",
        body: JSON.stringify({ accion: "terminar", ot: String(tareaActiva.codigo_proyecto), etapa: tareaActiva.etapa }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "No se pudo marcar la etapa");
      vibrar();
      // El aviso es de esta tarea: al cambiar de tarea vuelve el botón
      setAvanceMsg({
        tareaId: tareaActiva.id,
        texto: data.avance?.estado === "no_aplica"
          ? "Esta etapa está marcada como que no aplica."
          : "Listo: la etapa quedó terminada. Podés cambiar de tarea.",
      });
    } catch (e) { setErrorMsg(e?.message || "No se pudo marcar la etapa. Intentá de nuevo."); }
    setSaving(false);
  };

  const confirmarPausa = async (causa) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      // La parada queda en la OT en la que se estaba (099)
      await onIniciar({ etapa: 0, codigo_proyecto: tareaActiva?.codigo_proyecto || null, tipo: "N", causa });
      vibrar();
      setState("active");
    } catch (e) { console.error(e); setErrorMsg(e?.message || "No se pudo registrar que estás parado. Intentá de nuevo."); }
    setSaving(false);
  };

  const etapaActiva = tareaActiva ? getEtapaInfo(etapas, tareaActiva.etapa) : null;
  const etapaSelInfo = etapaSeleccionada != null ? getEtapaInfo(etapas, etapaSeleccionada) : null;
  const proyectoActivo = tareaActiva?.codigo_proyecto
    ? proyectos.find(p => String(p.ot) === String(tareaActiva.codigo_proyecto))
    : null;

  // ═══ RENDER: LOADING ═══
  if (loading && !tareaActiva && historial.length === 0) {
    return (
      <div className="gypi-dots">
        <span className="bg-gypi-amber" />
        <span className="bg-gypi-amber" />
        <span className="bg-gypi-amber" />
      </div>
    );
  }

  // Módulos de la empresa (ítem 36): tareas sobre OT y/o reporte de obra
  const conTareas = tieneModulo(empresa, "actividad");
  const conObra = tieneModulo(empresa, "obra");

  // ═══ RENDER: REPORTE DE INSTALACIÓN ═══
  // Sin el módulo de tareas, la pestaña es directamente el reporte de obra
  if (!conTareas && conObra) {
    return (
      <div className="font-body flex flex-col flex-1 overflow-hidden">
        <InstaladorScreen usuario={usuario} empresa={empresa} />
      </div>
    );
  }
  if (showReporte) {
    return (
      <div className="font-body flex flex-col flex-1 overflow-hidden">
        <div className="py-3 px-5 flex items-center gap-3 shrink-0">
          <button onClick={() => setShowReporte(false)} aria-label="Volver" className="min-w-[48px] min-h-[48px] -ml-2 bg-transparent border-none text-gypi-text cursor-pointer text-2xl flex items-center justify-center">←</button>
          <div>
            <div className="g-overline text-gypi-cyan">Reporte</div>
            <div className="text-base font-bold font-heading">Instalación</div>
          </div>
        </div>
        <InstaladorScreen usuario={usuario} empresa={empresa} />
      </div>
    );
  }

  /* ── Error banner (reusable) ── */
  const errorBanner = errorMsg ? (
    <div className="p-3 rounded-[10px] text-xs flex items-center justify-between mb-3.5 bg-gypi-red/10 text-gypi-red">
      <span>{errorMsg}</span>
      <span className="flex items-center gap-1 shrink-0">
        {onIrAInicio && !fichadaHoy?.ingreso && (
          <button onClick={onIrAInicio} className="min-h-[44px] px-3 rounded-lg border-none cursor-pointer text-xs font-bold bg-gypi-red text-white">Ir a fichar</button>
        )}
        <button onClick={() => setErrorMsg(null)} aria-label="Cerrar aviso" className="min-w-[44px] min-h-[44px] bg-transparent border-none cursor-pointer text-sm font-bold text-gypi-red">✕</button>
      </span>
    </div>
  ) : null;

  // ═══ RENDER: IDLE ═══
  if (state === "idle" && !showHistorial) {
    return (
      <div className="font-body flex flex-col flex-1 overflow-y-auto">
        <div className="py-6 px-5 flex-1">
          {errorBanner}
          <div className="rounded-3xl p-8 text-center relative overflow-hidden bg-gypi-surface border border-gypi-border">
            <div className="relative">
              <div className="w-[72px] h-[72px] rounded-[20px] flex items-center justify-center mx-auto mb-4 text-gypi-amber-ink bg-gypi-amber/10"><Icon name="hammer" size={32} /></div>
              <div className="text-lg font-bold font-heading mb-2">Sin tarea activa</div>
              <div className="text-[13px] text-gypi-dim mb-6 leading-normal">Elegí la etapa y la OT en la que vas a trabajar.</div>
              <button
                onClick={() => { if (!fichadaHoy?.ingreso && !ingresoSinEnviar(usuario?.id)) { setErrorMsg("Primero fichá tu entrada en Inicio."); return; } setState("selecting"); setStep(1); }}
                className="w-full py-4 px-6 rounded-2xl border-none text-base font-bold font-body cursor-pointer flex items-center justify-center gap-2 bg-gypi-amber text-gypi-on-amber"
              >
                <Icon name="play" size={18} /> Iniciar tarea
              </button>
            </div>
          </div>

          {/* "Terminar tarea" no ficha la salida (U-02): se lo recordamos y lo llevamos */}
          {onIrAInicio && fichadaHoy?.ingreso && !fichadaHoy?.egreso && (
            <button onClick={onIrAInicio} className="w-full mt-3 min-h-[48px] py-3 px-4 rounded-2xl bg-gypi-surface border border-gypi-border text-gypi-text text-sm font-semibold font-body cursor-pointer">
              ¿Terminaste el día? Fichá tu salida en Inicio →
            </button>
          )}

          {conObra && (
            <button onClick={() => setShowReporte(true)} className="w-full mt-3 py-4 px-6 rounded-2xl border-none text-base font-bold font-body cursor-pointer flex items-center justify-center gap-2 bg-gypi-cyan text-black">
              <Icon name="clipboard" size={18} /> Reporte de Instalación
            </button>
          )}

          {historial.length > 0 && (
            <button onClick={() => setShowHistorial(true)} className="w-full mt-4 p-4 rounded-2xl bg-gypi-surface border border-gypi-border text-gypi-text text-sm font-semibold font-body cursor-pointer flex items-center justify-between">
              <span className="flex items-center gap-2"><Icon name="clipboard" size={15} /> Historial de hoy</span>
              <Tag color="var(--color-text-muted)">{historial.length} tramos</Tag>
            </button>
          )}
        </div>
      </div>
    );
  }

  // ═══ RENDER: HISTORIAL ═══
  if (showHistorial) {
    return (
      <div className="font-body flex-1 overflow-y-auto">
        <div className="pt-5 px-5 flex items-center gap-3">
          <button onClick={() => setShowHistorial(false)} aria-label="Volver" className="min-w-[48px] min-h-[48px] -ml-2 bg-transparent border-none text-gypi-text cursor-pointer text-2xl flex items-center justify-center">←</button>
          <h2 className="m-0 font-heading text-[22px] font-bold flex-1">Historial de hoy</h2>
          <Tag color="#16A34A">{historial.length} tramos</Tag>
        </div>
        <div className="p-5 flex flex-col gap-2.5">
          {historial.map((r, i) => {
            const etapa = getEtapaInfo(etapas, r.etapa);
            const horaIni = r.hora_inicio ? fmtTime(new Date(r.hora_inicio)) : "—";
            const horaFin = r.hora_fin ? fmtTime(new Date(r.hora_fin)) : "—";
            const proy = r.codigo_proyecto ? proyectos.find(p => String(p.ot) === String(r.codigo_proyecto)) : null;
            return (
              <div key={r.id || i} className="bg-gypi-surface rounded-[14px] p-3.5 border border-gypi-border">
                <div className="flex justify-between items-start mb-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center text-base" style={{ background: `${etapa.color}22` }}>{etapa.icon}</div>
                    <div>
                      <div className="text-[13px] font-bold">{etapa.nombre}</div>
                      {r.codigo_proyecto && (
                        <div className="text-xs text-gypi-dim font-mono">
                          {textoOt(otCompleta(r.codigo_proyecto, null, proy || {}))}
                        </div>
                      )}
                    </div>
                  </div>
                  <Tag color={TIPOS.find(t => t.cod === r.tipo)?.color}>{r.tipo}</Tag>
                </div>
                <div className="flex justify-between text-xs text-gypi-dim mt-1">
                  <span className="font-mono">{horaIni} → {horaFin}</span>
                </div>
                {r.causa && <div className="mt-1.5 text-xs text-gypi-red">Causa: {nombreCausa(causas, r.causa)}</div>}
                {r.etapa > 0 && r.hora_fin && !r.sinEnviar && (
                  <CantidadTarea key={r.id} tareaId={r.id} unidad={etapa.unidad} valor={r.cantidad} onGuardada={() => recargar?.()} />
                )}
              </div>
            );
          })}
          {historial.length === 0 && (
            <div className="bg-gypi-surface rounded-2xl p-8 text-center border border-gypi-border">
              <div className="text-[28px] mb-2">🔨</div>
              <div className="text-sm font-bold text-gypi-text">Sin registros todavía</div>
              <div className="text-xs text-gypi-dim mt-1.5">Tus tareas del día aparecerán acá una vez que las inicies.</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ═══ RENDER: SELECTING (wizard) ═══
  if (state === "selecting") {
    return (
      <div className="font-body flex flex-col flex-1 overflow-y-auto">
        <div className="pt-5 px-5 flex items-center gap-3">
          <button onClick={() => { setState(tareaActiva ? "active" : "idle"); setStep(1); setBusqueda(""); setProyectoSeleccionado(null); }} aria-label="Volver" className="min-w-[48px] min-h-[48px] -ml-2 bg-transparent border-none text-gypi-text cursor-pointer text-2xl flex items-center justify-center">←</button>
          <div className="flex-1">
            <div className="g-overline text-gypi-amber-ink">Nueva tarea</div>
            <div className="text-base font-bold font-heading">Paso {Math.min(step, 2)} de 2</div>
          </div>
          <div className="flex gap-1">
            {[1, 2].map(s => (
              <div key={s} className={`h-2 rounded transition-all ${s <= step ? 'bg-gypi-amber' : 'bg-gypi-surf-hi'}`} style={{ width: s === step ? 24 : 8 }} />
            ))}
          </div>
        </div>

        <div className="p-5 flex-1">
          {/* STEP 1: Etapa */}
          {step === 1 && (
            <div>
              <div className="text-[15px] font-bold mb-1 font-heading">¿Qué vas a hacer?</div>
              <div className="text-xs text-gypi-dim mb-4">Elegí la etapa de trabajo</div>
              <div className="grid grid-cols-2 gap-2">
                {etapasVisibles.map(e => (
                  <button key={e.codigo} onClick={() => { setEtapaSeleccionada(e.codigo); setStep(2); }} className="bg-gypi-surface border border-gypi-border rounded-[14px] py-3.5 px-3 cursor-pointer text-left flex items-center gap-2.5 font-body transition-all">
                    <div className="w-9 h-9 rounded-[10px] flex items-center justify-center text-lg shrink-0" style={{ background: `${e.color}22`, color: e.color }}>{e.icon}</div>
                    <div>
                      <div className="text-xs font-bold text-gypi-text">{e.nombre}</div>
                    </div>
                  </button>
                ))}
              </div>
              <button onClick={() => setState("pausing")} className="w-full mt-3 p-3.5 rounded-[14px] text-[13px] font-bold font-body cursor-pointer flex items-center justify-center gap-2 bg-gypi-red/10 text-gypi-red border border-gypi-red/20">
                ⏸ Estoy parado
              </button>
            </div>
          )}

          {/* STEP 2: Selector de proyecto */}
          {step === 2 && (
            <div>
              <div className="text-[15px] font-bold mb-1 font-heading">¿En qué OT?</div>
              <div className="text-xs text-gypi-dim mb-3">Tocá la OT y la tarea arranca.</div>

              {/* Tipo de trabajo (R7): casi siempre Normal, así que va plegado */}
              {verTipos ? (
                <div role="radiogroup" aria-label="Tipo de trabajo" className="flex gap-1.5 flex-wrap mb-3">
                  {TIPOS.map(t => (
                    <button key={t.cod} role="radio" aria-checked={tipoSeleccionado === t.cod} onClick={() => setTipoSeleccionado(t.cod)}
                      className={`min-h-[44px] px-3 rounded-[10px] text-xs font-bold font-body cursor-pointer border-2 ${tipoSeleccionado === t.cod ? "border-gypi-amber bg-gypi-amber/[0.09] text-gypi-text" : "border-transparent bg-gypi-surface text-gypi-dim"}`}>
                      {t.nombre}
                    </button>
                  ))}
                </div>
              ) : (
                <button onClick={() => setVerTipos(true)} className="min-h-[44px] mb-2 px-1 bg-transparent border-none text-[13px] text-gypi-dim underline cursor-pointer font-body">
                  ¿Es retrabajo u otro caso especial?
                </button>
              )}

              <div className="flex gap-1.5 mb-3">
                <button onClick={() => { setModoManual(false); setManualOT(""); }} className={`flex-1 py-2 px-3 rounded-[10px] border-none cursor-pointer text-xs font-bold font-body ${!modoManual ? 'bg-gypi-amber/[0.13] text-gypi-amber-ink' : 'bg-gypi-surface text-gypi-dim'}`}>🔍 Buscar OT</button>
                <button onClick={() => { setModoManual(true); setProyectoSeleccionado(null); setBusqueda(""); setTimeout(() => manualInputRef.current?.focus(), 100); }} className={`flex-1 py-2 px-3 rounded-[10px] border-none cursor-pointer text-xs font-bold font-body ${modoManual ? 'bg-gypi-amber/[0.13] text-gypi-amber-ink' : 'bg-gypi-surface text-gypi-dim'}`}>✏️ Cargar manual</button>
              </div>

              {/* Modo búsqueda */}
              {!modoManual && (<>
                {puedeEscanear && (
                  escaneando ? (
                    <div className="mb-3">
                      <EscanerCodigo
                        formatos={["qr_code", "code_128", "code_39", "ean_13", "ean_8", "itf", "data_matrix"]}
                        camara="environment"
                        ayuda="Apuntá la cámara al código de la orden de trabajo"
                        onCodigo={alEscanear}
                      />
                      {avisoEscaneo && <div role="alert" className="text-xs text-gypi-red text-center mb-2">{avisoEscaneo}</div>}
                      <button onClick={() => { setEscaneando(false); setAvisoEscaneo(""); }} className="w-full py-2.5 rounded-[10px] bg-gypi-surface border border-gypi-border text-xs font-bold font-body cursor-pointer text-gypi-dim">Cancelar escaneo</button>
                    </div>
                  ) : (
                    <button onClick={() => setEscaneando(true)} className="w-full min-h-[48px] mb-3 rounded-[14px] bg-gypi-amber/[0.13] border-none text-gypi-amber-ink text-sm font-bold font-body cursor-pointer">📷 Escanear código de la OT</button>
                  )
                )}

                {!busqueda && recientes.length > 0 && (
                  <div className="mb-3">
                    <div className="text-xs text-gypi-dim mb-1.5">Recientes</div>
                    <div className="flex gap-1.5 flex-wrap">
                      {recientes.map(p => (
                        <button key={p.ot} onClick={() => iniciarTarea(p.ot)} disabled={saving} className={`min-h-[48px] px-3 rounded-[10px] border-2 text-[13px] font-bold font-mono cursor-pointer ${proyectoSeleccionado?.ot === p.ot ? "border-gypi-amber bg-gypi-amber/[0.09] text-gypi-amber-ink" : "border-transparent bg-gypi-surface text-gypi-text"}`}>
                          OT {p.ot}{detalleOt(p) ? <span className="font-body font-semibold text-gypi-dim"> · {detalleOt(p)}</span> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="text-xs text-gypi-dim mb-2">Buscá por OT, cliente u obra</div>
                <input aria-label="Buscá por OT, cliente u obra"
                  ref={inputRef}
                  type="text"
                  inputMode="search"
                  value={busqueda}
                  onChange={e => { setBusqueda(e.target.value); setProyectoSeleccionado(null); }}
                  placeholder="🔍  Buscar OT o cliente..."
                  className="w-full py-3.5 px-4 rounded-[14px] bg-gypi-surface text-gypi-text text-[15px] font-body outline-none box-border mb-3 border-2 border-gypi-amber/40"
                />

                {etapaSelInfo && (
                  <div className="bg-gypi-surface rounded-xl p-3 border border-gypi-border flex items-center gap-2.5 mb-3">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center text-base" style={{ background: `${etapaSelInfo.color}22` }}>{etapaSelInfo.icon}</div>
                    <div className="flex-1">
                      <div className="text-xs text-gypi-dim">Etapa seleccionada</div>
                      <div className="text-[13px] font-bold">{etapaSelInfo.nombre}</div>
                    </div>
                    <button onClick={() => { setStep(1); setBusqueda(""); setProyectoSeleccionado(null); }} className="bg-transparent border-none cursor-pointer text-xs font-semibold font-body text-gypi-amber-ink">Cambiar</button>
                  </div>
                )}

                <div className="max-h-[300px] overflow-y-auto flex flex-col gap-1.5 mb-4">
                  {buscandoPlanilla && proyectosFiltrados.length === 0 ? (
                    <div role="status" className="text-center py-5 text-gypi-dim text-[13px]">Buscando la OT en la planilla…</div>
                  ) : proyectosLoading ? (
                    <div className="gypi-dots py-5"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>
                  ) : proyectosFiltrados.length === 0 ? (
                    <div className="text-center py-5 text-gypi-dim text-[13px]">
                      {busqueda ? (
                        <div>
                          <div className="mb-2">No se encontró &quot;{busqueda}&quot;</div>
                          <button onClick={() => { setModoManual(true); setManualOT(busqueda.replace(/\D/g, "")); setBusqueda(""); setTimeout(() => manualInputRef.current?.focus(), 100); }} className="py-2.5 px-4 rounded-[10px] bg-gypi-surface text-xs font-bold font-body cursor-pointer border border-gypi-amber/40 text-gypi-amber-ink">✏️ Cargar OT manualmente</button>
                        </div>
                      ) : "No hay OT cargadas"}
                    </div>
                  ) : (
                    proyectosFiltrados.map(p => {
                      const sel = proyectoSeleccionado?.ot === p.ot;
                      return (
                        <button key={p.ot} onClick={() => iniciarTarea(p.ot)} disabled={saving} className={`min-h-[56px] py-3 px-3.5 rounded-xl cursor-pointer text-left flex items-center gap-2.5 font-body transition-all border-2 ${sel ? 'bg-gypi-amber/[0.09] border-gypi-amber' : 'bg-gypi-surface border-transparent'}`}>
                          <div className={`min-w-[48px] h-9 rounded-lg flex items-center justify-center font-mono text-[13px] font-bold shrink-0 px-1.5 ${sel ? 'bg-gypi-amber/10 text-gypi-amber-ink' : 'bg-gypi-surf-hi text-gypi-text'}`}>{p.ot}</div>
                          <div className="flex-1 min-w-0">
                            <NombreOt proyecto={p} forma="bloque" sinCodigo truncar className="text-xs" />
                            {p.liberada_at === null && <div className="text-xs font-bold text-gypi-amber-ink mt-[1px]">⚠ Todavía no está liberada a producción</div>}
                            {p.puntos_criticos && <div className="text-xs text-gypi-amber-ink truncate mt-[1px]">⚠ {p.puntos_criticos}</div>}
                          </div>
                          {sel && <span className="text-base text-gypi-amber-ink">✓</span>}
                        </button>
                      );
                    })
                  )}
                </div>
                {busqueda && ocultasPorRuta > 0 && (
                  <div className="text-xs text-gypi-dim -mt-2 mb-3">{ocultasPorRuta === 1 ? "Otra OT coincide" : `Otras ${ocultasPorRuta} OT coinciden`}, pero su división no pasa por esta etapa.</div>
                )}

                {saving && <div role="status" className="text-center text-[13px] text-gypi-dim mb-2">Iniciando…</div>}
                <button onClick={() => { setStep(1); setBusqueda(""); setProyectoSeleccionado(null); }} className="w-full min-h-[48px] p-3.5 rounded-[14px] border-none text-sm font-semibold font-body cursor-pointer bg-gypi-surf-hi text-gypi-text">← Cambiar la etapa</button>
              </>)}

              {/* Modo manual */}
              {modoManual && (<>
                <div className="text-xs text-gypi-dim mb-2">Ingresá el número de OT manualmente</div>
                <input aria-label="Ingresá el número de OT manualmente"
                  ref={manualInputRef}
                  type="number"
                  inputMode="numeric"
                  value={manualOT}
                  onChange={e => setManualOT(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && manualOT.trim() && iniciarTarea()}
                  placeholder="Número de OT"
                  className="w-full py-[18px] px-5 rounded-[14px] bg-gypi-surface text-gypi-text text-[32px] font-mono font-bold text-center outline-none box-border mb-4 border-2 border-gypi-amber/40 tracking-[4px]"
                />

                {etapaSelInfo && (
                  <div className="bg-gypi-surface rounded-xl p-3 border border-gypi-border flex items-center gap-2.5 mb-4">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center text-base" style={{ background: `${etapaSelInfo.color}22` }}>{etapaSelInfo.icon}</div>
                    <div className="flex-1">
                      <div className="text-xs text-gypi-dim">Etapa seleccionada</div>
                      <div className="text-[13px] font-bold">{etapaSelInfo.nombre}</div>
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <button onClick={() => { setStep(1); setManualOT(""); setModoManual(false); }} className="flex-1 p-3.5 rounded-[14px] border-none text-sm font-semibold font-body cursor-pointer bg-gypi-surf-hi text-gypi-dim">Atrás</button>
                  <button disabled={!manualOT.trim() || saving} onClick={() => iniciarTarea()} className={`flex-[2] min-h-[56px] p-3.5 rounded-[14px] border-none text-base font-bold font-body ${manualOT.trim() && !saving ? 'bg-gypi-green text-white cursor-pointer' : 'bg-gypi-surf-hi text-gypi-mute cursor-default'}`}>{saving ? "Iniciando…" : "▶ Iniciar"}</button>
                </div>
              </>)}
            </div>
          )}

        </div>
      </div>
    );
  }

  // ═══ RENDER: PAUSING ═══
  if (state === "pausing") {
    return (
      <div className="font-body flex-1">
        <div className="pt-5 px-5 flex items-center gap-3">
          <button onClick={() => setState(tareaActiva ? "active" : "selecting")} aria-label="Volver" className="min-w-[48px] min-h-[48px] -ml-2 bg-transparent border-none text-gypi-text cursor-pointer text-2xl flex items-center justify-center">←</button>
          <div>
            <div className="g-overline text-gypi-red">Parado</div>
            <div className="text-base font-bold font-heading">¿Cuál es la causa?</div>
          </div>
        </div>
        <div className="p-5 flex flex-col gap-2.5">
          {CAUSAS.map(c => (
            <button key={c.cod} onClick={() => confirmarPausa(c.cod)} disabled={saving} className={`p-[18px] rounded-2xl bg-gypi-surface cursor-pointer flex items-center gap-3.5 font-body border border-gypi-red/20 ${saving ? 'opacity-50' : ''}`}>
              <div className="w-11 h-11 rounded-xl flex items-center justify-center text-[22px] bg-gypi-red/10">{c.icon}</div>
              <div className="text-left">
                <div className="text-sm font-bold text-gypi-text">{c.nombre}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ═══ RENDER: ACTIVE TASK ═══
  const isEspera = tareaActiva?.etapa === 0;
  const accentColor = isEspera ? "#DC2626" : (etapaActiva?.color || "var(--color-empresa-primary)");
  const horaInicioFmt = tareaActiva?.hora_inicio ? fmtTime(new Date(tareaActiva.hora_inicio)) : "—";

  return (
    <div className="font-body flex flex-col flex-1 overflow-y-auto">
      <div className="p-5 flex-1 flex flex-col gap-4">
        {errorBanner}
        <div className="rounded-3xl p-6 relative overflow-hidden" style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${accentColor} 7%, transparent), var(--color-surface) 60%)`, border: `1px solid color-mix(in srgb, ${accentColor} 19%, transparent)` }}>
          <div className="absolute -top-[80px] -right-[80px] w-[240px] h-[240px] rounded-full blur-[80px]" style={{ background: `color-mix(in srgb, ${accentColor} 7%, transparent)` }} />
          <div className="relative">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-[14px] flex items-center justify-center text-2xl" style={{ background: `color-mix(in srgb, ${accentColor} 13%, transparent)`, color: accentColor }}>{etapaActiva?.icon}</div>
              <div className="flex-1">
                <div className="text-lg font-bold font-heading">{etapaActiva?.nombre}</div>
                {!isEspera && (
                  <div className="text-[13px] text-gypi-dim">
                    OT <span className="font-mono font-bold text-gypi-text">{tareaActiva?.codigo_proyecto}</span>
                    {proyectoActivo && detalleOt(proyectoActivo) && <span> · {detalleOt(proyectoActivo)}</span>}
                  </div>
                )}
                {isEspera && <div className="text-[13px] text-gypi-red">Causa: {nombreCausa(causas, tareaActiva?.causa)}{tareaActiva?.codigo_proyecto ? ` · OT ${tareaActiva.codigo_proyecto}` : ""}</div>}
              </div>
              {tareaActiva?.tipo && tareaActiva.tipo !== "N" && <Tag color={TIPOS.find(t => t.cod === tareaActiva.tipo)?.color}>{TIPOS.find(t => t.cod === tareaActiva.tipo)?.nombre}</Tag>}
            </div>

            <div className="text-center mb-5">
              <div className="font-mono text-5xl font-bold leading-none tracking-[4px]" style={{ color: accentColor }}>{fmtElapsed(elapsed)}</div>
              <div className="text-xs text-gypi-dim mt-1.5">Inicio: {horaInicioFmt}</div>
            </div>

            <div className="flex items-center justify-center gap-2 mb-1">
              <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: accentColor }} />
              <span className="text-xs text-gypi-dim font-semibold">{isEspera ? "PARADO" : "TRABAJANDO"}</span>
            </div>
            {!isEspera && !tareaActiva?.sinEnviar && (
              <CantidadTarea key={tareaActiva?.id} tareaId={tareaActiva?.id} unidad={etapaActiva?.unidad} valor={tareaActiva?.cantidad} />
            )}
            {/* Liberación (OP parte 5): solo avisa, no frena (decisión de Tadeo 19/10) */}
            {!isEspera && proyectoActivo && proyectoActivo.liberada_at === null && (
              <div role="status" className="mt-3 px-3 py-2 rounded-[10px] bg-gypi-amber/10 border border-gypi-amber/40 text-[12px] text-gypi-amber-ink">
                <b>⚠ Esta OT todavía no está liberada a producción.</b> Podés seguir trabajando; avisale a tu responsable.
              </div>
            )}
            {!isEspera && proyectoActivo?.puntos_criticos && (
              <div className="mt-3 text-[12px] text-gypi-amber-ink whitespace-pre-line"><b>⚠ Puntos críticos:</b> {proyectoActivo.puntos_criticos}</div>
            )}
          </div>
        </div>

        {/* Parado: volver con un toque a lo que estaba haciendo (U-07) */}
        {isEspera && ultimaProductiva && (
          <button onClick={seguirConLoMismo} disabled={saving} className={`w-full min-h-[64px] p-4 rounded-2xl border-none text-base font-bold font-body cursor-pointer flex items-center justify-center gap-2 bg-gypi-green text-white ${saving ? 'opacity-50' : ''}`}>
            ▶ Seguir con {getEtapaInfo(etapas, ultimaProductiva.etapa).nombre} · OT {ultimaProductiva.codigo_proyecto}
          </button>
        )}

        <div className="flex gap-2.5">
          <button onClick={cambiarTarea} disabled={saving} className={`flex-1 min-h-[64px] p-4 rounded-2xl border-none text-[15px] font-bold font-body cursor-pointer flex items-center justify-center gap-1.5 bg-gypi-amber text-gypi-on-amber ${saving ? 'opacity-50' : ''}`}><Icon name="refresh" size={16} /> {isEspera ? "Otra tarea" : "Cambiar tarea"}</button>
          {!isEspera && (
            <button onClick={() => setState("pausing")} disabled={saving} className={`flex-1 min-h-[64px] p-4 rounded-2xl text-[15px] font-bold font-body cursor-pointer bg-gypi-red/10 border border-gypi-red/20 text-gypi-red flex items-center justify-center gap-1.5 ${saving ? 'opacity-50' : ''}`}><Icon name="pause" size={16} /> Estoy parado</button>
          )}
        </div>

        {!isEspera && tareaActiva?.codigo_proyecto && !tareaActiva?.sinEnviar && (
          avanceMsg && avanceMsg.tareaId === tareaActiva.id
            ? <div role="status" className="text-[13px] text-gypi-green text-center">✓ {avanceMsg.texto}</div>
            : <button onClick={terminarEtapa} disabled={saving} className={`w-full min-h-[52px] p-3 rounded-2xl bg-gypi-green/10 border border-gypi-green/30 text-gypi-green text-sm font-bold font-body cursor-pointer ${saving ? 'opacity-50' : ''}`}>✓ Terminé esta etapa de la OT</button>
        )}

        {!isEspera && tareaActiva?.codigo_proyecto && !tareaActiva?.sinEnviar && !moduloApagado(empresa, "no_conformes") && (
          <>
            {noConformeMsg && <div role="status" className="text-[13px] text-gypi-green text-center">✓ {noConformeMsg}</div>}
            <button onClick={() => { setNoConformeMsg(null); setVerNoConforme(true); }} disabled={saving}
              className={`w-full min-h-[48px] p-3 rounded-2xl bg-transparent border border-gypi-red/30 text-gypi-red text-sm font-bold font-body cursor-pointer ${saving ? 'opacity-50' : ''}`}>
              🟥 Pieza con defecto
            </button>
          </>
        )}
        {verNoConforme && tareaActiva?.codigo_proyecto && (
          <NoConformeForm ot={tareaActiva.codigo_proyecto} etapaDetecta={tareaActiva.etapa > 0 ? tareaActiva.etapa : null}
            etapas={etapas} defectos={defectos} onClose={() => setVerNoConforme(false)}
            onCreada={() => { setVerNoConforme(false); setNoConformeMsg("Pieza registrada. Llevala a la zona de no conformes."); vibrar(); }} />
        )}

        <button onClick={() => finalizarTarea("idle")} disabled={saving} className={`w-full p-4 rounded-2xl bg-transparent border border-gypi-border text-gypi-dim text-sm font-semibold font-body cursor-pointer flex items-center justify-center gap-1.5 ${saving ? 'opacity-50' : ''}`}><Icon name="stop" size={15} /> Terminar tarea</button>
        <p className="text-[12px] text-gypi-dim text-center m-0 -mt-1">Terminar la tarea no ficha tu salida.</p>

        {historial.length > 0 && (
          <button onClick={() => setShowHistorial(true)} className="w-full p-3 rounded-xl bg-gypi-surface border border-gypi-border text-gypi-text text-xs font-semibold font-body cursor-pointer flex items-center justify-between">
            <span>📋 Ver historial ({historial.length} tramos)</span>
            <span className="text-gypi-dim">→</span>
          </button>
        )}
      </div>
    </div>
  );
}

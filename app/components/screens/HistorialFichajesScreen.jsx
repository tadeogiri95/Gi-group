"use client";
import { useState, useEffect, useMemo } from "react";
import { sb, apiFetch } from "../../lib/supabase";
import { Modal } from "../ui";
import { TareasDelDia } from "../CorregirTarea";
import { hoyArg } from "../../lib/dates";
import { clasificarTardanzas } from "../../lib/calc";
import { Ic } from "../Icons";
import EmptyState from "../ui/EmptyState";

const AMBER = "var(--color-empresa-primary, #F97316)";
const GREEN = "#16A34A";
const RED = "#DC2626";
const CYAN = "#0891B2";

export default function HistorialFichajesScreen({ usuario, ctx, legajoVer, onBack, reglas }) {
  const [fichadas, setFichadas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mes, setMes] = useState(() => hoyArg().slice(0, 7));
  const [chatHistory, setChatHistory] = useState([]);
  const [showChat, setShowChat] = useState(false);
  const legajo = legajoVer || usuario.legajo;
  const isGer = usuario.rol === "gerencial" || usuario.rol === "administrativo";
  const empleadoVer = (ctx.empleados || []).find(e => e.legajo === legajo);
  const empNombre = isGer && legajoVer ? empleadoVer?.apodo || `L-${legajo}` : usuario.apodo;
  const empleadoId = legajoVer ? empleadoVer?.id : usuario.id;
  // Gerencia corrige la entrada y la salida, o carga un día sin fichar (E4, 06/12)
  const puedeCorregir = isGer && !!empleadoId;
  const [corrigiendo, setCorrigiendo] = useState(null);
  const [recarga, setRecarga] = useState(0);
  const [correcciones, setCorrecciones] = useState(() => new Map());
  // Tareas de cada día, para corregirlas (E5, 06/12)
  const [tareasDe, setTareasDe] = useState(null);
  const [corrTareas, setCorrTareas] = useState([]);
  useEffect(() => {
    if (!puedeCorregir) return;
    let vivo = true;
    apiFetch(`/api/actividad/corregir?empleado_id=${empleadoId}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => { if (vivo) setCorrTareas(d?.correcciones || []); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [puedeCorregir, empleadoId, recarga]);
  useEffect(() => {
    if (!puedeCorregir) return;
    let vivo = true;
    (async () => {
      try {
        const r = await apiFetch(`/api/fichadas/corregir?empleado_id=${empleadoId}`);
        const d = await r.json().catch(() => ({}));
        if (!vivo || !r.ok) return;
        const m = new Map();
        for (const c of d.correcciones || []) m.set(c.fecha, [...(m.get(c.fecha) || []), c]);
        setCorrecciones(m);
      } catch { /* sin historial: las fichadas se ven igual */ }
    })();
    return () => { vivo = false; };
  }, [puedeCorregir, empleadoId, recarga]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [y, m] = mes.split("-").map(Number);
        const desde = `${y}-${String(m).padStart(2, "0")}-01`;
        const hasta = new Date(y, m, 0);
        const hastaStr = `${y}-${String(m).padStart(2, "0")}-${String(hasta.getDate()).padStart(2, "0")}`;
        const f = await sb.get(`fichadas?legajo=eq.${legajo}&fecha=gte.${desde}&fecha=lte.${hastaStr}&order=fecha.desc&select=*`);
        setFichadas(f || []);
        if (empleadoId) {
          const ch = await sb.get(`mensajes_chat?empleado_id=eq.${empleadoId}&order=created_at.desc&limit=100`);
          setChatHistory(ch || []);
        } else {
          setChatHistory([]);
        }
      } catch (e) { console.error(e); }
      setLoading(false);
    })();
  }, [legajo, mes, empleadoId, recarga]);

  const totalTardes = fichadas.filter(f => f.llegada_tarde).length;
  // Reglas de asistencia de la empresa (Configuración → Reglas), no las de la fábrica piloto
  const tardanzasMap = useMemo(() => clasificarTardanzas(fichadas, reglas), [fichadas, reglas]);
  const tardesComunes = fichadas.filter(f => f.llegada_tarde && !tardanzasMap.get(f.id ?? f.fecha)?.excede);
  const tardesExcedidas = fichadas.filter(f => f.llegada_tarde && tardanzasMap.get(f.id ?? f.fecha)?.excede);
  const cambiarMes = (dir) => { const [y, m] = mes.split("-").map(Number); const d = new Date(y, m - 1 + dir, 1); setMes(hoyArg(d).slice(0, 7)); };
  const meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const [y2, m2] = mes.split("-").map(Number);
  const mesLabel = `${meses[m2 - 1]} ${y2}`;

  return (
    <section aria-label={`Fichajes de ${empNombre}`} className="px-[18px] pb-8 overflow-y-auto flex-1">
      <div className="flex items-center gap-3 mb-4">
        <button onClick={onBack} aria-label="Volver" className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-text cursor-pointer p-1.5 flex items-center justify-center"><Ic.chevL /></button>
        <h2 className="m-0 font-heading text-xl font-bold text-gypi-text flex-1">Fichajes de {empNombre}</h2>
      </div>

      <div className="g-card flex items-center justify-between !py-2.5 !px-4 mb-4">
        <button onClick={() => cambiarMes(-1)} aria-label="Mes anterior" className="min-w-[48px] min-h-[48px] flex items-center justify-center bg-transparent border-none text-gypi-text cursor-pointer text-xl">←</button>
        <span className="font-heading text-base font-bold text-gypi-text">{mesLabel}</span>
        <button onClick={() => cambiarMes(1)} aria-label="Mes siguiente" className="min-w-[48px] min-h-[48px] flex items-center justify-center bg-transparent border-none text-gypi-text cursor-pointer text-xl">→</button>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="g-card text-center !p-3.5">
          <div className="font-heading text-[22px] font-bold" style={{ color: totalTardes > 0 ? "#F59E0B" : GREEN }}>{totalTardes}</div>
          <div className="text-xs text-gypi-dim font-semibold mt-0.5">Tardes total</div>
        </div>
        <div className="rounded-[14px] p-3.5 text-center" style={{ background: `color-mix(in srgb, ${AMBER} 3%, transparent)`, border: "1px solid #F59E0B30" }}>
          <div className="font-heading text-[22px] font-bold" style={{ color: "#F59E0B" }}>{tardesComunes.length}</div>
          <div className="text-xs text-gypi-dim font-semibold mt-0.5">Comunes</div>
        </div>
        <div className="rounded-[14px] p-3.5 text-center" style={{ background: `${RED}08`, border: `1px solid ${RED}30` }}>
          <div className="font-heading text-[22px] font-bold text-gypi-red">{tardesExcedidas.length}</div>
          <div className="text-xs text-gypi-dim font-semibold mt-0.5">Exceden la regla</div>
        </div>
      </div>

      {puedeCorregir && (
        <button type="button" onClick={() => setCorrigiendo({ nueva: true })} className="g-btn w-full min-h-[44px] mb-3">+ Cargar un día que no fichó</button>
      )}

      {loading ? (
        <div className="gypi-dots py-10"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>
      ) : fichadas.length === 0 ? (
        <EmptyState icon="calendar" title="Sin fichadas este mes" description="No hay registros de asistencia para este período." color={CYAN} style={{ padding: "32px 16px" }} />
      ) : (
        <div className="flex flex-col gap-2">
          {fichadas.map((f, i) => {
            const info = tardanzasMap.get(f.id ?? f.fecha);
            const esTardeComun = f.llegada_tarde && info && !info.excede;
            const esTardeExcedida = f.llegada_tarde && info?.excede;
            const bgColor = esTardeExcedida ? `${RED}10` : esTardeComun ? "rgba(245,158,11,0.08)" : `${GREEN}05`;
            const borderColor = esTardeExcedida ? `${RED}30` : esTardeComun ? "#F59E0B30" : "var(--color-border)";
            const statusColor = esTardeExcedida ? RED : esTardeComun ? "#F59E0B" : GREEN;
            const statusIcon = esTardeExcedida ? "⛔" : esTardeComun ? "⚠️" : "✓";
            const statusLabel = esTardeExcedida ? "Excede la regla de tardanzas" : esTardeComun ? `Tarde +${f.minutos_tarde}min` : "Puntual";
            const tardeCuenta = info?.numero || 0;
            return (
              <div key={f.id || i} className="rounded-[14px] p-3.5" style={{ background: bgColor, border: `1px solid ${borderColor}` }}>
                <div className="flex justify-between items-start">
                  <div>
                    <div className="text-[13px] font-bold text-gypi-text">{new Date(f.fecha + "T12:00:00").toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit" })}</div>
                    <div className="text-xs text-gypi-dim mt-1 font-mono">{f.ingreso?.slice(0, 5) || "—"} → {f.egreso?.slice(0, 5) || "sin egreso"}</div>
                    {f.horas_trabajadas && <div className="text-xs text-gypi-dim mt-0.5">{Number(f.horas_trabajadas).toFixed(1)}h trabajadas</div>}
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center gap-1 py-[3px] px-2 rounded-md text-xs font-bold" style={{ background: `color-mix(in srgb, ${statusColor} 13%, transparent)`, color: statusColor }}>{statusIcon} {statusLabel}</span>
                    {f.llegada_tarde && tardeCuenta > 0 && <div className="text-xs font-semibold mt-1" style={{ color: statusColor }}>Tarde #{tardeCuenta} del mes</div>}
                    {puedeCorregir && (
                      <button type="button" onClick={() => setCorrigiendo(f)} aria-label={`Corregir la fichada del ${f.fecha}`} className="mt-2 bg-transparent border-none p-0 text-xs font-bold text-gypi-cyan underline cursor-pointer min-h-[44px]">✏ Corregir</button>
                    )}
                  </div>
                </div>
                {puedeCorregir && (
                  <button type="button" onClick={() => setTareasDe(tareasDe === f.fecha ? null : f.fecha)} aria-expanded={tareasDe === f.fecha}
                    className="mt-1 bg-transparent border-none p-0 text-xs font-semibold text-gypi-dim cursor-pointer min-h-[44px]">
                    📋 {tareasDe === f.fecha ? "Ocultar tareas" : "Ver y corregir tareas del día"}
                  </button>
                )}
                {tareasDe === f.fecha && <TareasDelDia empleadoId={empleadoId} fecha={f.fecha} correcciones={corrTareas} onCorregida={() => setRecarga((n) => n + 1)} />}
                {(correcciones.get(f.fecha) || []).map((c, j) => (
                  <div key={j} className="text-xs text-gypi-dim mt-1.5">
                    ✏ Corregida{c.quien ? ` por ${c.quien}` : ""} el {new Date(c.at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })}: {c.motivo} (antes {c.antes})
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {corrigiendo && (
        <CorregirFichada fichada={corrigiendo.nueva ? null : corrigiendo} empleadoId={empleadoId} nombre={empNombre}
          onCerrar={() => setCorrigiendo(null)} onHecho={() => { setCorrigiendo(null); setRecarga((n) => n + 1); }} />
      )}

      <div className="mt-6 mb-3">
        <h3 className="m-0 text-base font-bold text-gypi-text font-heading">Historial de conversaciones</h3>
      </div>
      <button onClick={() => setShowChat(!showChat)} aria-expanded={showChat} className="g-card w-full !py-3.5 text-[13px] font-semibold font-body cursor-pointer flex justify-between items-center">
        <span>{showChat ? "Ocultar" : "Ver"} conversaciones ({chatHistory.length})</span>
        <span aria-hidden="true" className="text-xs text-gypi-dim">{showChat ? "▲" : "▼"}</span>
      </button>
      {showChat && (
        <div role="log" aria-label="Historial de conversaciones" className="mt-2.5 g-card !p-3.5 max-h-[400px] overflow-y-auto">
          {chatHistory.length === 0 ? (
            <div className="text-center text-gypi-dim text-[13px] py-4">Sin conversaciones</div>
          ) : chatHistory.map((m, i) => (
            <div key={i} className={`flex mb-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] py-2 px-3 text-xs text-gypi-text leading-relaxed ${m.role === "user" ? "rounded-[12px_12px_4px_12px] bg-gypi-amber/20" : "rounded-[12px_12px_12px_4px] bg-gypi-surf-hi"}`}>
                <div className="whitespace-pre-wrap">{m.content}</div>
                <div className={`text-xs text-gypi-mute mt-1 ${m.role === "user" ? "text-right" : "text-left"}`}>{new Date(m.created_at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Corregir la entrada y la salida de una fichada, o cargar un día sin fichar. */
export function CorregirFichada({ fichada, empleadoId, nombre, onCerrar, onHecho }) {
  const [fecha, setFecha] = useState(fichada?.fecha || hoyArg());
  const [ingreso, setIngreso] = useState(fichada?.ingreso?.slice(0, 5) || "");
  const [egreso, setEgreso] = useState(fichada?.egreso?.slice(0, 5) || "");
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const guardar = async () => {
    setGuardando(true); setError("");
    try {
      const r = await apiFetch("/api/fichadas/corregir", { method: "POST", body: JSON.stringify({ empleado_id: empleadoId, fecha, ingreso, egreso: egreso || null, motivo }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      onHecho?.(d.fichada);
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };
  const listo = fecha && ingreso && motivo.trim().length >= 3 && !guardando;
  return (
    <Modal open onClose={onCerrar} title={fichada ? `Corregir la fichada de ${nombre}` : `Cargar un día de ${nombre}`}>
      <div className="flex flex-col gap-3">
        {fichada ? (
          <div className="text-sm text-gypi-dim">{new Date(fecha + "T12:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "2-digit", month: "2-digit" })}</div>
        ) : (
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Día
            <input type="date" value={fecha} max={hoyArg()} onChange={(e) => setFecha(e.target.value)} className="g-input" />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Entrada
            <input type="time" value={ingreso} onChange={(e) => setIngreso(e.target.value)} className="g-input" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Salida
            <input type="time" value={egreso} onChange={(e) => setEgreso(e.target.value)} className="g-input" />
          </label>
        </div>
        <div className="text-xs text-gypi-dim">Si la salida es más temprano que la entrada, cuenta como del día siguiente (turno noche). Las horas, la tardanza y las horas extra se calculan solas.</div>
        <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Motivo
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} className="g-input" placeholder="Ej: se olvidó de fichar la salida" />
        </label>
        {error && <div role="alert" className="text-sm text-gypi-red">{error}</div>}
        <button type="button" onClick={guardar} disabled={!listo} className="g-btn g-btn-primary min-h-[48px]">{guardando ? "Guardando..." : "Guardar corrección"}</button>
      </div>
    </Modal>
  );
}

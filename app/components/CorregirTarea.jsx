'use client';
// app/components/CorregirTarea.jsx — Gerencia corrige una tarea cargada: OT,
// etapa, horario y cantidad, con motivo (Tadeo, 06/12; /api/actividad/corregir).
// También TareasDelDia: las tareas de una persona en un día, con ✏ Corregir y
// el historial de correcciones, para el Fichaje de cada día.
import { useEffect, useState } from "react";
import { sb, apiFetch } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { Modal } from "./ui";
import { TZ_DEFECTO, horaDe } from "../lib/tareaCorregir";
import BotonHistorial from "./BotonHistorial";

/** Ventana para corregir una tarea. */
export default function CorregirTarea({ tarea, etapas: etapasProp = null, onCerrar, onHecho }) {
  const { empresa } = useAuth() || {};
  const tz = empresa?.timezone || TZ_DEFECTO;
  const [etapas, setEtapas] = useState(etapasProp || []);
  const [ot, setOt] = useState(tarea.codigo_proyecto || "");
  const [etapa, setEtapa] = useState(String(tarea.etapa ?? 0));
  const [inicio, setInicio] = useState(horaDe(tarea.hora_inicio, tz));
  const [fin, setFin] = useState(tarea.hora_fin ? horaDe(tarea.hora_fin, tz) : "");
  const [cantidad, setCantidad] = useState(tarea.cantidad != null ? String(Number(tarea.cantidad)) : "");
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (etapasProp) return;
    sb.get(`etapas?activa=eq.true&order=orden.asc&select=codigo,nombre,division,unidad`).then((d) => setEtapas(d || [])).catch(() => {});
  }, [etapasProp]);

  const deLaDivision = etapas.filter((e) => !tarea.division || !e.division || e.division === tarea.division);
  const unidad = deLaDivision.find((e) => String(e.codigo) === etapa)?.unidad || null;

  const guardar = async () => {
    setGuardando(true); setError("");
    try {
      const body = { id: tarea.id, codigo_proyecto: ot, etapa: Number(etapa), inicio, fin: fin || null, motivo, ...(unidad || tarea.cantidad != null ? { cantidad } : {}) };
      const r = await apiFetch("/api/actividad/corregir", { method: "POST", body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      onHecho?.(d.tarea);
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };
  const listo = inicio && motivo.trim().length >= 3 && !guardando;

  return (
    <Modal open onClose={onCerrar} title="Corregir la tarea">
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">OT
          <input value={ot} onChange={(e) => setOt(e.target.value)} className="g-input" placeholder="Sin OT" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Etapa
          <select value={etapa} onChange={(e) => setEtapa(e.target.value)} className="g-input cursor-pointer">
            <option value="0">⏸ Parado / en espera</option>
            {deLaDivision.map((e) => <option key={`${e.division}-${e.codigo}`} value={String(e.codigo)}>{e.nombre}</option>)}
            {etapa !== "0" && !deLaDivision.some((e) => String(e.codigo) === etapa) && <option value={etapa}>Etapa {etapa}</option>}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Empezó
            <input type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} className="g-input" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Terminó
            <input type="time" value={fin} onChange={(e) => setFin(e.target.value)} className="g-input" />
          </label>
        </div>
        <div className="text-xs text-gypi-dim">Sin hora de fin, la tarea queda en curso. Si termina más temprano de lo que empezó, cuenta como del día siguiente.</div>
        {(unidad || tarea.cantidad != null) && (
          <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Cantidad hecha{unidad ? ` (${unidad})` : ""}
            <input value={cantidad} onChange={(e) => setCantidad(e.target.value)} inputMode="decimal" className="g-input" />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-semibold text-gypi-text">Motivo
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} className="g-input" placeholder="Ej: cargó la OT equivocada" />
        </label>
        {error && <div role="alert" className="text-sm text-gypi-red">{error}</div>}
        <button type="button" onClick={guardar} disabled={!listo} className="g-btn g-btn-primary min-h-[48px]">{guardando ? "Guardando..." : "Guardar corrección"}</button>
        {/* K1 (07/12): el mismo 🕓 Historial de todos los documentos */}
        <BotonHistorial doc="tarea" id={tarea?.id} etiquetas={{ codigo_proyecto: "OT", etapa: "Etapa", hora_inicio: "Empezó", hora_fin: "Terminó", cantidad: "Cantidad" }} />
      </div>
    </Modal>
  );
}

/** Las tareas de una persona en un día, con ✏ Corregir y lo que se corrigió. */
export function TareasDelDia({ empleadoId, fecha, correcciones = [], onCorregida }) {
  const { empresa } = useAuth() || {};
  const tz = empresa?.timezone || TZ_DEFECTO;
  const [tareas, setTareas] = useState(null);
  const [corrigiendo, setCorrigiendo] = useState(null);
  const [recarga, setRecarga] = useState(0);
  useEffect(() => {
    let vivo = true;
    sb.get(`registro_actividades?empleado_id=eq.${empleadoId}&fecha=eq.${fecha}&order=hora_inicio.asc&select=id,fecha,hora_inicio,hora_fin,codigo_proyecto,etapa,division,cantidad`)
      .then((d) => { if (vivo) setTareas(d || []); })
      .catch(() => { if (vivo) setTareas([]); });
    return () => { vivo = false; };
  }, [empleadoId, fecha, recarga]);

  if (tareas == null) return <div className="text-xs text-gypi-dim mt-2">Cargando tareas…</div>;
  if (!tareas.length) return <div className="text-xs text-gypi-dim mt-2">No cargó tareas ese día.</div>;
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {tareas.map((t) => (
        <div key={t.id} className="rounded-[10px] p-2.5 bg-gypi-surface border border-gypi-border text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-semibold text-gypi-text">{horaDe(t.hora_inicio, tz)} → {t.hora_fin ? horaDe(t.hora_fin, tz) : "en curso"}</span>
            <span className="text-gypi-text">{t.codigo_proyecto || "Sin OT"}</span>
            <span className="text-gypi-dim">{Number(t.etapa) === 0 ? "⏸ Parado" : `Etapa ${t.etapa}`}</span>
            {t.cantidad != null && <span className="text-gypi-dim">· {Number(t.cantidad)} hechas</span>}
            <button type="button" onClick={() => setCorrigiendo(t)} aria-label={`Corregir la tarea de las ${horaDe(t.hora_inicio, tz)}`} className="ml-auto bg-transparent border-none p-0 text-xs font-bold text-gypi-cyan underline cursor-pointer min-h-[44px]">✏ Corregir</button>
          </div>
          {correcciones.filter((c) => c.tarea_id === String(t.id)).map((c, j) => (
            <div key={j} className="text-gypi-dim mt-1">✏ Corregida{c.quien ? ` por ${c.quien}` : ""}: {c.motivo} (antes {c.antes})</div>
          ))}
        </div>
      ))}
      {corrigiendo && (
        <CorregirTarea tarea={corrigiendo} onCerrar={() => setCorrigiendo(null)}
          onHecho={() => { setCorrigiendo(null); setRecarga((n) => n + 1); onCorregida?.(); }} />
      )}
    </div>
  );
}

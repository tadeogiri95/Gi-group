"use client";
// CargarVacaciones — Gerencia carga las vacaciones de una persona (Tadeo,
// 12/12). Quedan aprobadas al toque y la Planificación, el Gantt, el Panel de
// control y el informe ya no cuentan sus horas esos días
// (app/lib/vacacionesCargadas.js). Abajo, las vacaciones que vienen, con
// "Anular" por si se cargaron mal.
import { useState, useEffect, useCallback, useMemo } from "react";
import { sb } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { useEscape } from "../hooks/useEscape";
import { armarVacaciones, vacacionesVigentes, seSuperpone, rangoCorto } from "../lib/vacacionesCargadas";
import { diasEntre } from "../lib/tiposSolicitud";

export default function CargarVacaciones({ empleados = [], empleadoFijo = null, usuario, onCerrar, onGuardado }) {
  useEscape(onCerrar);
  const hoy = hoyArg();
  const activos = useMemo(() => (empleados || []).filter((e) => e && e.activo !== false && e.legajo != null)
    .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""))), [empleados]);
  const [empleadoId, setEmpleadoId] = useState(empleadoFijo?.id || "");
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [lista, setLista] = useState(null);
  const [anulando, setAnulando] = useState(null);

  const persona = empleadoFijo || activos.find((e) => e.id === empleadoId) || null;
  const quien = usuario?.apodo || usuario?.nombre || "gerencia";

  const cargar = useCallback(async () => {
    try {
      const filtro = empleadoFijo ? `empleado_id=eq.${empleadoFijo.id}&` : "";
      const r = await sb.get(`solicitudes?${filtro}tipo=eq.vacaciones&estado=eq.aprobado&or=(fecha_hasta.gte.${hoy},fecha.gte.${hoy})&select=id,empleado_id,legajo,nombre_empleado,tipo,estado,fecha,fecha_hasta,motivo&order=fecha.asc&limit=300`);
      setLista(vacacionesVigentes(r || [], { hoy }));
    } catch { setLista([]); }
  }, [empleadoFijo, hoy]);
  useEffect(() => { cargar(); }, [cargar]);

  const dias = desde ? diasEntre(desde, hasta || desde) : 0;
  const pisada = persona && desde && lista ? seSuperpone(lista, { empleadoId: persona.id, desde, hasta: hasta || desde }) : null;

  const guardar = async () => {
    setError(""); setOk("");
    const r = armarVacaciones({ empleado: persona, desde, hasta: hasta || desde, motivo, quien, empresaId: usuario?.empresa_id });
    if (!r.ok) return setError(r.error);
    setGuardando(true);
    try {
      await sb.post("solicitudes", r.body);
      setOk(`Listo: ${persona.nombre} de vacaciones ${rangoCorto(desde, hasta || desde)} (${r.dias} día${r.dias === 1 ? "" : "s"}).`);
      setHasta(""); setMotivo("");
      if (!empleadoFijo) setEmpleadoId("");
      await cargar();
      onGuardado?.();
    } catch (e) {
      setError(e?.message || "No se pudo guardar. Revisá la conexión e intentá de nuevo.");
    }
    setGuardando(false);
  };

  const anular = async (v) => {
    setError(""); setOk(""); setAnulando(v.id);
    try {
      await sb.patch(`solicitudes?id=eq.${v.id}`, { estado: "rechazado", aprobador: quien, resuelto_at: new Date().toISOString(), notas_gerencia: "Vacaciones anuladas" });
      setOk(`Anuladas las vacaciones de ${v.nombre_empleado || "la persona"} (${rangoCorto(v.desde, v.hasta)}).`);
      await cargar();
      onGuardado?.();
    } catch (e) {
      setError(e?.message || "No se pudo anular. Intentá de nuevo.");
    }
    setAnulando(null);
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Cargar vacaciones">
      <div onClick={onCerrar} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[520px] bg-gypi-bg rounded-t-[20px] sm:rounded-[20px] px-[18px] pt-5 pb-[30px] max-h-[90vh] overflow-y-auto border border-gypi-border">
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">🏖️ Cargar vacaciones{empleadoFijo ? ` de ${empleadoFijo.nombre}` : ""}</h3>
        <p className="m-0 mb-4 text-xs text-gypi-dim">Quedan aprobadas. Esos días la persona no suma horas en la Planificación, el Gantt ni el Panel de control.</p>

        {!empleadoFijo && (
          <>
            <label className="g-label block mb-1.5" htmlFor="cv-persona">Persona</label>
            <select id="cv-persona" value={empleadoId} onChange={(e) => setEmpleadoId(e.target.value)} className="g-input mb-3 text-[15px]">
              <option value="">Elegí la persona…</option>
              {activos.map((e) => <option key={e.id} value={e.id}>{e.nombre} (L-{e.legajo})</option>)}
            </select>
          </>
        )}

        <div className="grid grid-cols-2 gap-2.5 mb-3">
          <div>
            <label className="g-label block mb-1.5" htmlFor="cv-desde">Desde</label>
            <input id="cv-desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="g-input" />
          </div>
          <div>
            <label className="g-label block mb-1.5" htmlFor="cv-hasta">Hasta (inclusive)</label>
            <input id="cv-hasta" type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} className="g-input" />
          </div>
        </div>
        {dias > 0 && <div className="text-xs text-gypi-dim -mt-1 mb-3">{dias} {dias === 1 ? "día" : "días"} corridos</div>}
        {pisada && <div role="status" className="text-xs text-gypi-amber-ink font-semibold mb-3">Ya tiene vacaciones cargadas del {rangoCorto(pisada.desde, pisada.hasta)} que se pisan con estas fechas.</div>}

        <label className="g-label block mb-1.5" htmlFor="cv-motivo">Detalle (opcional)</label>
        <input id="cv-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value.slice(0, 200))} placeholder="Ej.: vacaciones 2026" className="g-input mb-3" />

        {error && <div role="alert" className="text-xs text-gypi-red font-semibold mb-3">{error}</div>}
        {ok && <div role="status" aria-live="polite" className="text-xs text-gypi-green font-semibold mb-3">{ok}</div>}

        <div className="flex gap-2 mb-5">
          <button onClick={onCerrar} className="flex-1 min-h-[48px] rounded-xl border border-gypi-border bg-transparent text-gypi-dim text-sm font-bold cursor-pointer">Cerrar</button>
          <button onClick={guardar} disabled={guardando || !persona} className="flex-[2] min-h-[48px] rounded-xl border-none bg-gypi-amber text-gypi-on-amber text-sm font-bold cursor-pointer disabled:opacity-60">
            {guardando ? "Guardando..." : "Guardar vacaciones"}
          </button>
        </div>

        <h4 className="m-0 mb-2 text-sm font-bold text-gypi-text">Vacaciones que vienen</h4>
        {lista === null ? (
          <div role="status" className="text-xs text-gypi-dim">Cargando…</div>
        ) : lista.length === 0 ? (
          <div className="text-xs text-gypi-dim">No hay vacaciones cargadas de hoy en adelante.</div>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {lista.map((v) => (
              <li key={v.id} className="g-card !p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-gypi-text truncate">{empleadoFijo ? rangoCorto(v.desde, v.hasta) : `${v.nombre_empleado || "—"} · ${rangoCorto(v.desde, v.hasta)}`}</div>
                  <div className="text-xs text-gypi-dim">{v.dias} día{v.dias === 1 ? "" : "s"} · {v.cargada ? "cargadas por gerencia" : "pedidas por la persona"}</div>
                </div>
                <button onClick={() => anular(v)} disabled={anulando === v.id} className="g-btn g-btn-secondary text-xs shrink-0" aria-label={`Anular vacaciones de ${v.nombre_empleado || "la persona"} ${rangoCorto(v.desde, v.hasta)}`}>
                  {anulando === v.id ? "Anulando…" : "Anular"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

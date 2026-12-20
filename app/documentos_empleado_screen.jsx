import { useState, useEffect, useCallback, useMemo } from "react";
import { sb, apiFetch } from "./lib/supabase";
import { Tag, Chip } from "./components/ui";
import { getDivisionesConSinAsignar } from "./lib/constants";
import { useAuth } from "./context/AuthContext";
import { useToast } from "./components/ui/Toast";
import { useConfirm } from "./components/ui/ConfirmDialog";
import { useEscape } from "./hooks/useEscape";
import { hoyArg } from "./lib/dates";
import { estadoVencimiento, resumenVencimientos } from "./lib/vencimientosLegajo";

const AMBER = "var(--color-empresa-primary, #F97316)";
const GREEN = "#16A34A";
const RED = "#DC2626";
const CYAN = "#0891B2";
const VIOLET = "#7C3AED";
// 20/12 (H2 del manual de gerencia, migración 246): un tipo de documento puede
// tener vencimiento; la oficina carga la fecha en Cumplimiento y ve arriba lo
// vencido, lo que vence en 30 días y lo que no tiene fecha.
const TONO_VENC = { vencido: RED, pronto: AMBER, ok: GREEN, sin_fecha: AMBER };

const FORMATOS = [
  { id: "pdf", label: "PDF" },
  { id: "image", label: "Imagen" },
  { id: "word", label: "Word" },
];

const TABS = [
  { id: "tipos", label: "Tipos" },
  { id: "asignar", label: "Asignar" },
  { id: "cumplimiento", label: "Cumplimiento" },
];

/* ═══ MODAL TIPO DE DOCUMENTO ═══ */
function ModalTipo({ initial, onClose, onSave, saving }) {
  useEscape(onClose);
  const [form, setForm] = useState(initial || { nombre: "", formatos_aceptados: ["pdf", "image"], admite_multiples: false, tipo_carga: "puntual" });
  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));
  const toggleFormato = (f) => setForm((p) => {
    const set = new Set(p.formatos_aceptados || []);
    set.has(f) ? set.delete(f) : set.add(f);
    return { ...p, formatos_aceptados: [...set] };
  });
  const valid = form.nombre?.trim() && form.formatos_aceptados?.length > 0;
  const editando = !!initial?.id;

  return (
    <div className="fixed inset-0 z-200 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={editando ? "Editar tipo de documento" : "Nuevo tipo de documento"}>
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] p-[20px_18px_30px] max-h-[85vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" />
        <h3 className="m-0 mb-4 font-heading text-lg font-bold text-gypi-text">{editando ? "Editar tipo de documento" : "Nuevo tipo de documento"}</h3>

        <div className="mb-3">
          <label className="g-label">Nombre *</label>
          <input aria-label="Nombre" value={form.nombre} onChange={(e) => set("nombre", e.target.value)} className="g-input" placeholder="Ej: DNI - Anverso" />
        </div>

        <div className="mb-3">
          <label className="g-label block mb-1.5">Formatos aceptados *</label>
          <div className="flex gap-1.5">
            {FORMATOS.map((f) => {
              const active = (form.formatos_aceptados || []).includes(f.id);
              return (
                <button key={f.id} onClick={() => toggleFormato(f.id)} className="flex-1 py-2 rounded-[10px] border-none cursor-pointer text-xs font-bold font-body" style={{ background: active ? `${CYAN}22` : "var(--color-surface)", color: active ? CYAN : "var(--color-text-dim)" }}>
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mb-3">
          <label className="g-label block mb-1.5">Carga</label>
          <div className="flex gap-1.5">
            {[["puntual", "Puntual"], ["recurrente", "Recurrente"]].map(([id, label]) => (
              <button key={id} onClick={() => set("tipo_carga", id)} className="flex-1 py-2 rounded-[10px] border-none cursor-pointer text-xs font-bold font-body" style={{ background: form.tipo_carga === id ? `color-mix(in srgb, ${AMBER} 13%, transparent)` : "var(--color-surface)", color: form.tipo_carga === id ? AMBER : "var(--color-text-dim)" }}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3 p-3 rounded-[10px] border border-gypi-border">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" aria-label="Tiene vencimiento" checked={!!form.vence} onChange={(e) => set("vence", e.target.checked)} className="w-[18px] h-[18px] mt-0.5" />
            <div>
              <div className="text-[13px] font-bold text-gypi-text">📅 Tiene vencimiento</div>
              <div className="text-xs text-gypi-dim mt-0.5">Licencia de conducir, apto médico, ART, cursos, ropa de seguridad entregada… En Cumplimiento cargás la fecha y Gypi avisa 30 días antes.</div>
            </div>
          </label>
        </div>

        <div className="mb-5 p-3 rounded-[10px]" style={{ background: `${VIOLET}10`, border: `1px solid ${VIOLET}30` }}>
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" checked={!!form.admite_multiples} onChange={(e) => set("admite_multiples", e.target.checked)} className="w-[18px] h-[18px] mt-0.5" style={{ accentColor: VIOLET }} />
            <div>
              <div className="text-[13px] font-bold text-gypi-text">Admite múltiples archivos</div>
              <div className="text-xs text-gypi-dim mt-0.5">Útil para tickets/facturas. Si está apagado, subir uno nuevo reemplaza al anterior.</div>
            </div>
          </label>
        </div>

        <button onClick={() => onSave(form)} disabled={!valid || saving} className="w-full py-3.5 rounded-xl border-none text-[15px] font-bold font-heading cursor-pointer" style={{ background: valid && !saving ? GREEN : "var(--color-surface)", color: valid && !saving ? "#000" : "var(--color-text-muted)" }}>
          {saving ? "Guardando..." : editando ? "Guardar cambios" : "Crear tipo"}
        </button>
      </div>
    </div>
  );
}

export default function DocumentosEmpleadoScreen({ empresaId }) {
  const { divisiones: divisionesCtx } = useAuth();
  const divisiones = getDivisionesConSinAsignar(divisionesCtx);
  const [tab, setTab] = useState("tipos");
  const [tipos, setTipos] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [exigidos, setExigidos] = useState([]);
  const [cargados, setCargados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalTipo, setModalTipo] = useState(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const [confirmFn, ConfirmDialog] = useConfirm();
  const showToast = (msg, color) => toast.show(msg, color);

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const [t, e, ex, ca] = await Promise.all([
        sb.get("tipos_documento_requerido?order=orden.asc"),
        sb.get("empleados?activo=eq.true&order=nombre.asc&select=id,nombre,apodo,legajo,division"),
        sb.get("documentos_exigidos_empleado?select=empleado_id,tipo_documento_id"),
        // Con la 246 trae la fecha de vencimiento; sin ella, como antes
        sb.get("documentos_empleado?select=id,empleado_id,tipo_documento_id,estado,nombre_archivo,fecha_carga,vence_el&order=fecha_carga.desc")
          .catch(() => sb.get("documentos_empleado?select=id,empleado_id,tipo_documento_id,estado,nombre_archivo,fecha_carga&order=fecha_carga.desc")),
      ]);
      setTipos(t || []); setEmpleados(e || []); setExigidos(ex || []); setCargados(ca || []);
    } catch (err) { console.error(err); }
    setLoading(false);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const tiposActivos = tipos.filter((t) => t.activo !== false);

  /* ── CRUD tipos ── */
  const guardarTipo = async (form) => {
    setSaving(true);
    try {
      const payload = {
        nombre: form.nombre.trim(),
        formatos_aceptados: form.formatos_aceptados,
        admite_multiples: !!form.admite_multiples,
        tipo_carga: form.tipo_carga,
        // Sin la 246 la columna no existe: solo se manda si se usa
        ...(form.vence || tipos.some((t) => t.vence !== undefined) ? { vence: !!form.vence } : {}),
      };
      if (form.id) {
        await sb.patch(`tipos_documento_requerido?id=eq.${form.id}`, payload);
        showToast("✅ Tipo actualizado", GREEN);
      } else {
        await sb.post("tipos_documento_requerido", { ...payload, orden: tipos.length });
        showToast("✅ Tipo creado", GREEN);
      }
      setModalTipo(null);
      await cargar();
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
    setSaving(false);
  };

  const desactivarTipo = async (tipo) => {
    if (!await confirmFn(`¿Desactivar "${tipo.nombre}"? Deja de exigirse a nuevos empleados; lo ya cargado no se borra.`, { title: "Desactivar tipo", confirmLabel: "Desactivar" })) return;
    try {
      await sb.patch(`tipos_documento_requerido?id=eq.${tipo.id}`, { activo: false });
      await cargar();
      showToast("Tipo desactivado", AMBER);
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
  };

  const reactivarTipo = async (tipo) => {
    try {
      await sb.patch(`tipos_documento_requerido?id=eq.${tipo.id}`, { activo: true });
      await cargar();
      showToast("Tipo reactivado", GREEN);
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
  };

  /* ── Asignación masiva/selectiva ──
     Elegir un tipo precarga quién lo tiene asignado hoy; el checklist queda
     editable en ambas direcciones y "Guardar" aplica el diff (alta + baja)
     contra ese estado original, no solo agrega. */
  const [tipoAsignar, setTipoAsignar] = useState("");
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [asignadosOriginal, setAsignadosOriginal] = useState(new Set());
  const [filtroDivision, setFiltroDivision] = useState("todas");
  const [asignando, setAsignando] = useState(false);

  useEffect(() => {
    if (!tipoAsignar) { setSeleccionados(new Set()); setAsignadosOriginal(new Set()); return; }
    const actuales = new Set(exigidos.filter((ex) => ex.tipo_documento_id === tipoAsignar).map((ex) => ex.empleado_id));
    setSeleccionados(actuales);
    setAsignadosOriginal(actuales);
  }, [tipoAsignar, exigidos]);

  const empsFiltrados = filtroDivision === "todas" ? empleados : empleados.filter((e) => e.division === filtroDivision);
  const toggleEmpleado = (id) => setSeleccionados((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const seleccionarTodosFiltrados = () => {
    const ids = empsFiltrados.map((e) => e.id);
    const allSel = ids.length > 0 && ids.every((id) => seleccionados.has(id));
    setSeleccionados((p) => { const n = new Set(p); ids.forEach((id) => (allSel ? n.delete(id) : n.add(id))); return n; });
  };

  const aAsignar = useMemo(() => [...seleccionados].filter((id) => !asignadosOriginal.has(id)), [seleccionados, asignadosOriginal]);
  const aQuitar = useMemo(() => [...asignadosOriginal].filter((id) => !seleccionados.has(id)), [seleccionados, asignadosOriginal]);
  const hayCambios = aAsignar.length > 0 || aQuitar.length > 0;

  const aplicarAsignacion = async () => {
    if (!tipoAsignar || !hayCambios) { showToast("Elegí un tipo y modificá la selección", AMBER); return; }
    setAsignando(true);
    try {
      if (aAsignar.length > 0) {
        const res = await apiFetch("/api/documentos/asignar", {
          method: "POST",
          body: JSON.stringify({ tipo_documento_id: tipoAsignar, empleado_ids: aAsignar }),
        });
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || "Error al asignar");
      }
      if (aQuitar.length > 0) {
        const res = await apiFetch("/api/documentos/asignar", {
          method: "DELETE",
          body: JSON.stringify({ tipo_documento_id: tipoAsignar, empleado_ids: aQuitar }),
        });
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || "Error al desasignar");
      }
      showToast(`✅ Guardado${aAsignar.length ? ` · +${aAsignar.length}` : ""}${aQuitar.length ? ` · -${aQuitar.length}` : ""}`, GREEN);
      await cargar();
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
    setAsignando(false);
  };

  const desasignar = async (empleadoId, tipoDocumentoId) => {
    try {
      const res = await apiFetch("/api/documentos/asignar", { method: "DELETE", body: JSON.stringify({ empleado_id: empleadoId, tipo_documento_id: tipoDocumentoId }) });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Error");
      await cargar();
      showToast("Desasignado", AMBER);
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
  };

  /* ── Cumplimiento ── */
  const [filtroDivCumpl, setFiltroDivCumpl] = useState("todas");
  const [expandedEmp, setExpandedEmp] = useState(null);

  const cumplimiento = useMemo(() => {
    const empsF = filtroDivCumpl === "todas" ? empleados : empleados.filter((e) => e.division === filtroDivCumpl);
    return empsF.map((emp) => {
      const tipoIds = exigidos.filter((ex) => ex.empleado_id === emp.id).map((ex) => ex.tipo_documento_id);
      const detalle = tipoIds.map((tid) => {
        const tipo = tipos.find((t) => t.id === tid);
        const docs = cargados.filter((c) => c.empleado_id === emp.id && c.tipo_documento_id === tid && c.estado === "cargado");
        return { tipo, docs };
      }).filter((d) => d.tipo);
      const completos = detalle.filter((d) => d.docs.length > 0).length;
      return { emp, detalle, completos, total: detalle.length };
    });
  }, [empleados, exigidos, cargados, tipos, filtroDivCumpl]);

  const hoy = hoyArg();
  const vencimientos = useMemo(() => resumenVencimientos(cumplimiento, hoy), [cumplimiento, hoy]);
  const guardarVencimiento = async (documentoId, venceEl) => {
    try {
      const res = await apiFetch("/api/documentos/vencimiento", { method: "POST", body: JSON.stringify({ documento_id: documentoId, vence_el: venceEl || null }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || "No se pudo guardar el vencimiento");
      setCargados((x) => x.map((c) => (c.id === documentoId ? { ...c, vence_el: data.vence_el } : c)));
      showToast("✅ Vencimiento guardado", GREEN);
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
  };

  const descargar = async (documentoId) => {
    try {
      const res = await apiFetch("/api/documentos/sign-url", { method: "POST", body: JSON.stringify({ documento_id: documentoId }) });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Error");
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) { showToast(`Error: ${err.message}`, RED); }
  };

  if (loading) {
    return <div className="gypi-dots p-8"><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /><span className="bg-gypi-amber" /></div>;
  }

  return (
    <section aria-label="Documentación de empleados" className="font-body flex-1 overflow-y-auto px-[18px] pb-[110px]">
      {/* Tabs internos */}
      <div className="flex mb-3.5 bg-gypi-surface rounded-xl p-[3px] border border-gypi-border">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className="flex-1 py-2.5 rounded-[10px] border-none cursor-pointer text-[13px] font-bold font-heading transition-all" style={{ background: tab === t.id ? CYAN : "transparent", color: tab === t.id ? "#000" : "var(--color-text-dim)" }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ═══ TAB TIPOS ═══ */}
      {tab === "tipos" && (
        <>
          <button onClick={() => setModalTipo({})} className="w-full py-2.5 rounded-xl border-none bg-gypi-green/15 text-gypi-green text-[13px] font-bold cursor-pointer mb-3">+ Nuevo tipo de documento</button>
          {tiposActivos.length === 0 && tipos.length === 0 ? (
            <div className="g-card py-8 px-6 text-center">
              <div className="text-[28px] mb-2">📄</div>
              <div className="text-sm font-bold text-gypi-text mb-1">Sin tipos de documento</div>
              <div className="text-xs text-gypi-dim">Creá el primero (ej: DNI, Licencia de conducir).</div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {tipos.map((t) => (
                <div key={t.id} className={`g-card !p-3.5 ${t.activo === false ? "opacity-50" : ""}`}>
                  <div className="flex items-center gap-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-gypi-text truncate">{t.nombre}</div>
                      <div className="text-xs text-gypi-dim mt-0.5">{(t.formatos_aceptados || []).join(", ")} · {t.tipo_carga}{t.admite_multiples ? " · múltiples" : ""}{t.vence ? " · 📅 vence" : ""}</div>
                    </div>
                    {t.activo === false && <Tag color="var(--color-text-muted)">inactivo</Tag>}
                  </div>
                  <div className="flex gap-1.5 mt-2.5 pt-2.5 border-t border-gypi-border">
                    <button onClick={() => setModalTipo(t)} className="flex-1 py-2.5 rounded-lg border-none bg-gypi-cyan/10 text-gypi-cyan text-xs font-bold cursor-pointer min-h-[44px]">✏️ Editar</button>
                    {t.activo === false ? (
                      <button onClick={() => reactivarTipo(t)} className="py-2.5 px-3.5 rounded-lg border-none bg-gypi-green/10 text-gypi-green text-xs font-bold cursor-pointer min-h-[44px]">Reactivar</button>
                    ) : (
                      <button onClick={() => desactivarTipo(t)} className="py-2.5 px-3.5 rounded-lg border-none bg-gypi-amber/10 text-gypi-amber-ink text-xs font-bold cursor-pointer min-h-[44px]">Desactivar</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ═══ TAB ASIGNAR ═══ */}
      {tab === "asignar" && (
        <>
          <div className="bg-gypi-surface rounded-2xl p-4 mb-3.5" style={{ border: `1px solid ${CYAN}30` }}>
            <div className="text-xs font-bold uppercase tracking-[0.08em] mb-3" style={{ color: CYAN }}>① Elegí el documento</div>
            <select aria-label="Documento a asignar" value={tipoAsignar} onChange={(e) => setTipoAsignar(e.target.value)} className="g-input cursor-pointer">
              <option value="">Seleccionar tipo de documento...</option>
              {tiposActivos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </div>

          <div className="bg-gypi-surface rounded-2xl p-4 border border-gypi-border mb-3.5">
            <div className="flex justify-between items-center mb-3">
              <div className="text-xs font-bold uppercase tracking-[0.08em]" style={{ color: CYAN }}>② Marcá quiénes lo tienen que subir</div>
              <Tag color={seleccionados.size > 0 ? AMBER : "var(--color-text-dim)"}>{seleccionados.size} seleccionados</Tag>
            </div>
            {tipoAsignar && (
              <div className="text-xs text-gypi-dim mb-2.5">
                Tildados = ya lo tienen asignado o se va a asignar ahora. Destildá para sacarlo.
                {hayCambios && (
                  <span className="ml-1 font-bold">
                    {aAsignar.length > 0 && <span style={{ color: GREEN }}>+{aAsignar.length}</span>}
                    {aAsignar.length > 0 && aQuitar.length > 0 && " · "}
                    {aQuitar.length > 0 && <span style={{ color: RED }}>-{aQuitar.length}</span>}
                  </span>
                )}
              </div>
            )}
            <div className="flex gap-1 mb-2.5 overflow-x-auto pb-0.5">
              <Chip active={filtroDivision === "todas"} onClick={() => setFiltroDivision("todas")} color={AMBER}>Todas</Chip>
              {divisiones.filter((d) => d.id !== "todas").map((d) => <Chip key={d.id} active={filtroDivision === d.id} onClick={() => setFiltroDivision(d.id)} color={d.color || CYAN}>{d.label}</Chip>)}
            </div>
            <button onClick={seleccionarTodosFiltrados} className="w-full py-2 rounded-lg text-gypi-cyan text-xs font-bold font-body cursor-pointer mb-2 bg-transparent" style={{ border: "1px dashed var(--color-border)" }}>
              {empsFiltrados.length > 0 && empsFiltrados.every((e) => seleccionados.has(e.id)) ? "✕ Deseleccionar todos" : `☑ Seleccionar todos (${empsFiltrados.length})`}
            </button>
            <div className="flex flex-col gap-1 max-h-[280px] overflow-y-auto">
              {empsFiltrados.map((emp) => {
                const sel = seleccionados.has(emp.id);
                return (
                  <button key={emp.id} onClick={() => toggleEmpleado(emp.id)} className="flex items-center gap-2.5 py-2.5 px-3 rounded-[10px] cursor-pointer font-body text-left transition-all" style={{ border: `1px solid ${sel ? `${CYAN}40` : "var(--color-border)"}`, background: sel ? `${CYAN}10` : "transparent" }}>
                    <div className="w-[22px] h-[22px] rounded-md flex items-center justify-center text-xs font-bold shrink-0" style={{ border: `2px solid ${sel ? CYAN : "var(--color-text-muted)"}`, background: sel ? CYAN : "transparent", color: "#000" }}>{sel && "✓"}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-semibold text-gypi-text truncate">{emp.nombre}</div>
                      <div className="text-xs text-gypi-dim truncate">{divisiones.find((d) => d.id === emp.division)?.label || "Sin división"}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <button onClick={aplicarAsignacion} disabled={asignando || !tipoAsignar || !hayCambios} className="w-full py-3.5 rounded-[14px] border-none text-[15px] font-bold font-heading mb-2.5" style={{
            background: tipoAsignar && hayCambios ? `linear-gradient(135deg, ${CYAN}, ${GREEN})` : "var(--color-surface)",
            color: tipoAsignar && hayCambios ? "#000" : "var(--color-text-muted)", cursor: tipoAsignar && hayCambios ? "pointer" : "default",
          }}>{asignando ? "Guardando..." : !tipoAsignar ? "⚡ Elegí un documento" : hayCambios ? `💾 Guardar cambios (+${aAsignar.length} / -${aQuitar.length})` : "Sin cambios"}</button>
        </>
      )}

      {/* ═══ TAB CUMPLIMIENTO ═══ */}
      {tab === "cumplimiento" && (
        <>
          {(vencimientos.vencidos.length > 0 || vencimientos.pronto.length > 0 || vencimientos.sin_fecha.length > 0) && (
            <div role="region" aria-label="Vencimientos" className="g-card mb-3 text-[13px]">
              <div className="text-[14px] font-bold mb-1.5">📅 Vencimientos</div>
              {[["vencidos", "🔴 Vencidos"], ["pronto", "🟡 Vencen en 30 días"], ["sin_fecha", "⚪ Sin fecha cargada"]].map(([k, titulo]) => vencimientos[k].length > 0 && (
                <div key={k} className="mb-1.5">
                  <div className="font-semibold">{titulo} ({vencimientos[k].length})</div>
                  <ul className="list-none p-0 m-0 text-xs text-gypi-dim">
                    {vencimientos[k].slice(0, 20).map((v, i) => <li key={i}>{v.empleado} · {v.tipo}{k !== "sin_fecha" ? ` · ${v.texto}` : ""}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-1 mb-3 overflow-x-auto pb-0.5">
            <Chip active={filtroDivCumpl === "todas"} onClick={() => setFiltroDivCumpl("todas")} color={AMBER}>Todas</Chip>
            {divisiones.filter((d) => d.id !== "todas").map((d) => <Chip key={d.id} active={filtroDivCumpl === d.id} onClick={() => setFiltroDivCumpl(d.id)} color={d.color || CYAN}>{d.label}</Chip>)}
          </div>

          {cumplimiento.length === 0 ? (
            <div className="g-card py-8 px-6 text-center">
              <div className="text-sm font-bold text-gypi-text mb-1">Sin empleados</div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {cumplimiento.map(({ emp, detalle, completos, total }) => {
                const isExp = expandedEmp === emp.id;
                const color = total === 0 ? "var(--color-text-muted)" : completos === total ? GREEN : completos === 0 ? RED : AMBER;
                return (
                  <div key={emp.id} className="bg-gypi-surface rounded-[14px] overflow-hidden border border-gypi-border">
                    <button onClick={() => setExpandedEmp(isExp ? null : emp.id)} aria-expanded={isExp} className="w-full py-3 px-3.5 bg-transparent border-none cursor-pointer flex items-center gap-2.5 font-body text-left">
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-bold text-gypi-text truncate">{emp.nombre}</div>
                        <div className="text-xs text-gypi-dim mt-0.5">{divisiones.find((d) => d.id === emp.division)?.label || "Sin división"}</div>
                      </div>
                      {total > 0 && <Tag color={color}>{completos}/{total} documentos</Tag>}
                      <span className="text-gypi-dim text-xs transition-transform" style={{ transform: isExp ? "rotate(90deg)" : "rotate(0)" }}>▶</span>
                    </button>
                    {isExp && (
                      <div className="px-3.5 pb-3.5">
                        {detalle.length === 0 ? (
                          <div className="text-xs text-gypi-dim py-2">Sin documentos exigidos.</div>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            {detalle.map(({ tipo, docs }) => (
                              <div key={tipo.id} className="flex flex-wrap items-center gap-2 py-2 px-2.5 rounded-lg" style={{ background: docs.length > 0 ? `${GREEN}08` : `${RED}08`, border: `1px solid ${docs.length > 0 ? `${GREEN}20` : `${RED}20`}` }}>
                                <span className="text-xs flex-1 font-semibold text-gypi-text">{tipo.nombre}</span>
                                {docs.length > 0 ? (
                                  <>
                                    {tipo.vence ? (() => {
                                      const v = estadoVencimiento(docs[0].vence_el, hoy);
                                      return (
                                        <>
                                          <Tag color={TONO_VENC[v.estado]}>{v.estado === "vencido" ? "vencido" : v.estado === "pronto" ? "por vencer" : v.estado === "ok" ? "al día" : "sin fecha"}</Tag>
                                          <input type="date" aria-label={`Vence el (${tipo.nombre} de ${emp.nombre})`} title={v.texto} className="g-input !w-[150px] !min-h-[44px] text-xs"
                                            defaultValue={docs[0].vence_el || ""} onBlur={(e) => { if ((e.target.value || null) !== (docs[0].vence_el || null)) guardarVencimiento(docs[0].id, e.target.value); }} />
                                        </>
                                      );
                                    })() : <Tag color={GREEN}>cargado</Tag>}
                                    <button onClick={() => descargar(docs[0].id)} className="py-1 px-2 rounded-md border-none bg-gypi-cyan/15 text-gypi-cyan text-xs font-bold cursor-pointer">⬇ Ver</button>
                                  </>
                                ) : (
                                  <>
                                    <Tag color={RED}>falta</Tag>
                                    <button onClick={() => desasignar(emp.id, tipo.id)} className="py-1 px-2 rounded-md border-none bg-gypi-surf-hi text-gypi-dim text-xs font-bold cursor-pointer">Quitar</button>
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {modalTipo && <ModalTipo initial={modalTipo} onClose={() => setModalTipo(null)} onSave={guardarTipo} saving={saving} />}
      {ConfirmDialog}
    </section>
  );
}

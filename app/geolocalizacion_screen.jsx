import { useState, useEffect, useCallback } from "react";
import { sb } from "./lib/supabase";
import { Tag, Chip, Button } from "./components/ui";
import { haversine } from "./lib/calc";

// Colores por token (R11): el de la empresa para lo principal, cian para la
// asignación masiva y verde para "control activo".
const MARCA = "var(--color-empresa-primary)";
const CIAN = "var(--color-cyan)";

import { getDivisionesConTodos } from "./lib/constants";
import { useAuth } from "./context/AuthContext";
import { useToast } from "./components/ui/Toast";
import { useConfirm } from "./components/ui/ConfirmDialog";
import PlantasPanel from "./components/PlantasPanel";
import { ordenarPlantas, nombrePlanta } from "./lib/plantas";
import { MODOS_GEO, modoGeo, configParaModo, resumenGeo, avisoGeo } from "./lib/geoConfig";
import { useApagado } from "./hooks/useApagado";
import ModalUbicacion from "./components/ModalUbicacion";

function PanelUbicaciones({ ubicaciones, onEdit, onDelete, onNew, deleting, plantas = [] }) {
  if (ubicaciones.length === 0) {
    return (
      <div className="g-card p-6 text-center mb-3.5">
        <div className="text-[32px] mb-2">📍</div>
        <div className="text-[15px] font-bold font-heading text-gypi-text mb-1">Sin ubicaciones</div>
        <div className="text-[13px] text-gypi-dim mb-4">Creá puntos de fichaje para habilitar el control de geolocalización</div>
        <Button onClick={onNew}>+ Nueva ubicación</Button>
      </div>
    );
  }

  return (
    <div className="mb-3.5">
      <div className="flex justify-between items-center mb-2.5">
        <div className="g-overline">
          Ubicaciones ({ubicaciones.length})
        </div>
        <Button size="sm" variant="secondary" onClick={onNew}>+ Nueva ubicación</Button>
      </div>
      <div className="flex flex-col gap-1.5">
        {ubicaciones.map(u => (
          <div
            key={u.id}
            className="g-card flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 bg-gypi-cyan/10" aria-hidden="true">
              📍
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-bold text-gypi-text truncate">{u.nombre}</div>
              <div className="text-xs text-gypi-dim font-mono mt-0.5">
                {u.lat?.toFixed(5)}, {u.lng?.toFixed(5)} · {u.radio || 150}m
              </div>
              {plantas.length > 1 && nombrePlanta(plantas, u.planta_id) && (
                <div className="text-xs text-gypi-dim mt-0.5">🏭 {nombrePlanta(plantas, u.planta_id)}</div>
              )}
            </div>
            <div className="flex gap-1.5 shrink-0">
              <button
                onClick={() => onEdit(u)}
                aria-label={`Editar ${u.nombre}`}
                className="w-11 h-11 rounded-lg border-none cursor-pointer flex items-center justify-center text-[16px] bg-gypi-amber/10"
              >
                ✏️
              </button>
              <button
                onClick={() => onDelete(u.id)}
                disabled={deleting}
                aria-label={`Eliminar ${u.nombre}`}
                className="w-11 h-11 rounded-lg border-none cursor-pointer flex items-center justify-center text-[16px] bg-gypi-red/10"
              >
                🗑
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Elegir cómo se controla la ubicación al fichar (fuera de la pantalla: C1, no se rearma en cada render) ── */
function ModoGeoSelector({ valor, onChange }) {
  return (
    <div role="radiogroup" aria-label="Control de ubicación al fichar" className="flex flex-col gap-1.5 mb-3">
      {MODOS_GEO.map(m => (
        <button
          key={m.id}
          role="radio"
          aria-checked={valor === m.id}
          onClick={() => onChange(m.id)}
          className={`text-left py-2 px-3 rounded-lg border cursor-pointer font-body ${valor === m.id ? "border-gypi-cyan bg-gypi-cyan/10" : "border-gypi-border bg-transparent"}`}
        >
          <div className="text-[13px] font-semibold text-gypi-text">{m.label}</div>
          <div className="text-xs text-gypi-dim mt-0.5">{m.detalle}</div>
        </button>
      ))}
    </div>
  );
}

/* ═══ COMPONENTE PRINCIPAL ═══ */
// Con el Fichaje apagado quedan solo las plantas: los puntos y el control de
// ubicación son para fichar (N14, auditoría 25/12). Lo cargado no se borra.
export default function GeolocalizacionScreen({ empresaId }) {
  if (useApagado("fichaje")) {
    return (
      <section aria-label="Plantas" className="font-body flex-1 overflow-y-auto px-[18px] pb-[110px]">
        <PlantasPanel />
      </section>
    );
  }
  return <UbicacionesDeFichaje empresaId={empresaId} />;
}

function UbicacionesDeFichaje({ empresaId }) {
  const { divisiones: divisionesCtx, plantas: plantasCtx } = useAuth();
  const plantas = ordenarPlantas(plantasCtx);
  const DIVISIONES = getDivisionesConTodos(divisionesCtx);
  const [empleados, setEmpleados] = useState([]);
  const [ubicaciones, setUbicaciones] = useState([]);
  const [config, setConfig] = useState({});
  const [original, setOriginal] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();
  const [confirmFn, ConfirmDialog] = useConfirm();
  const [modo, setModo] = useState("individual");
  const [filtroDivision, setFiltroDivision] = useState("todas");
  const [expandedId, setExpandedId] = useState(null);
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [masivoCfg, setMasivoCfg] = useState({ modo: "asignada", ubicacion_id: "", radio: 150 });
  const [modalUbicacion, setModalUbicacion] = useState(null);
  const [savingUbicacion, setSavingUbicacion] = useState(false);

  const cargarDatos = useCallback(async () => {
    setLoading(true);
    try {
      const [emps, ubis] = await Promise.all([
        sb.get("empleados?activo=eq.true&order=nombre.asc&select=id,nombre,apodo,legajo,area,division,rol,geo_config"),
        sb.get(`geo_zonas?empresa_id=eq.${empresaId}&order=nombre.asc`),
      ]);
      setEmpleados(emps || []);
      setUbicaciones(ubis || []);
      const cfg = {}, orig = {};
      (emps || []).forEach(e => {
        const gc = e.geo_config || { activo: false, ubicacion_id: null, radio: 150 };
        cfg[e.id] = { ...gc };
        orig[e.id] = { ...gc };
      });
      setConfig(cfg);
      setOriginal(orig);
    } catch (e) {
      console.error("Error cargando datos geo:", e);
    } finally {
      setLoading(false);
    }
  }, [empresaId]);

  useEffect(() => { cargarDatos(); }, [cargarDatos]);

  const tienesCambios = (id) => JSON.stringify(config[id]) !== JSON.stringify(original[id]);
  const totalCambios = empleados.filter(e => tienesCambios(e.id)).length;

  const setGeoConfig = (empId, campo, valor) => {
    setConfig(p => ({ ...p, [empId]: { ...p[empId], [campo]: valor } }));
  };
  const setModoGeo = (empId, modo) => {
    setConfig(p => ({ ...p, [empId]: configParaModo(modo, p[empId]) }));
  };

  const toggleEmpleado = (id) => {
    setSeleccionados(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };

  const empsFiltrados = filtroDivision === "todas" ? empleados : empleados.filter(e => e.division === filtroDivision);

  const seleccionarTodosFiltrados = () => {
    const ids = empsFiltrados.map(e => e.id);
    const allSelected = ids.every(id => seleccionados.has(id));
    if (allSelected) setSeleccionados(p => { const n = new Set(p); ids.forEach(id => n.delete(id)); return n; });
    else setSeleccionados(p => { const n = new Set(p); ids.forEach(id => n.add(id)); return n; });
  };

  const aplicarMasivo = () => {
    if (seleccionados.size === 0) { toast.show("Seleccioná al menos un empleado"); return; }
    if (masivoCfg.modo === "asignada" && !masivoCfg.ubicacion_id) { toast.show("Seleccioná una ubicación"); return; }
    setConfig(p => {
      const c = { ...p };
      seleccionados.forEach(id => {
        c[id] = configParaModo(masivoCfg.modo, masivoCfg);
      });
      return c;
    });
    toast.success(`Listo para ${seleccionados.size} empleado${seleccionados.size > 1 ? "s" : ""}. Tocá "Guardar" abajo para confirmar.`);
  };

  const guardar = async () => {
    const cambios = empleados.filter(e => tienesCambios(e.id));
    if (!cambios.length) { toast.show("No hay cambios para guardar"); return; }
    setSaving(true);
    let ok = 0, errores = 0;
    for (const emp of cambios) {
      const gc = config[emp.id];
      try {
        await sb.patch(`empleados?id=eq.${emp.id}`, { geo_config: gc });
        try {
          const aviso = avisoGeo(gc, getUbicacionNombre(gc.ubicacion_id));
          await sb.post("notificaciones", {
            destinatario_rol: String(emp.legajo),
            tipo: "info",
            asunto: aviso.asunto,
            detalle: aviso.detalle,
            urgencia: "normal",
            empresa_id: empresaId,
          });
        } catch {}
        ok++;
      } catch (e) {
        console.error("Error guardando geo_config de", emp.nombre, ":", e);
        errores++;
      }
    }
    if (ok > 0) {
      setOriginal(JSON.parse(JSON.stringify(config)));
      setSeleccionados(new Set());
    }
    (errores > 0 ? toast.show : toast.success)(
      errores > 0
        ? `⚠️ ${ok} guardado${ok !== 1 ? "s" : ""}, ${errores} con error.`
        : `✅ ${ok} configuración${ok > 1 ? "es" : ""} guardada${ok > 1 ? "s" : ""}`
    );
    setSaving(false);
  };

  /* ── Ubicación CRUD ── */
  const handleSaveUbicacion = async (data) => {
    setSavingUbicacion(true);
    try {
      if (data.id) {
        await sb.patch(`geo_zonas?id=eq.${data.id}`, {
          nombre: data.nombre,
          lat: data.lat,
          lng: data.lng,
          radio: data.radio,
          ...(data.planta_id ? { planta_id: data.planta_id } : {}),
        });
        toast.success("Ubicación actualizada");
      } else {
        await sb.post("geo_zonas", {
          empresa_id: empresaId,
          nombre: data.nombre,
          lat: data.lat,
          lng: data.lng,
          radio: data.radio,
          ...(data.planta_id ? { planta_id: data.planta_id } : {}),
        });
        toast.success("Ubicación creada");
      }
      setModalUbicacion(null);
      cargarDatos();
    } catch (e) {
      console.error("Error guardando ubicación:", e);
      toast.error("Error al guardar ubicación");
    } finally {
      setSavingUbicacion(false);
    }
  };

  const handleDeleteUbicacion = async (id) => {
    if (!await confirmFn("¿Eliminar esta ubicación? Los empleados asignados perderán esta referencia.", { title: "Eliminar ubicación", confirmLabel: "Eliminar", destructive: true })) return;
    setDeleting(true);
    try {
      await sb.del(`geo_zonas?id=eq.${id}`);
      toast.success("Ubicación eliminada");
      cargarDatos();
    } catch (e) {
      console.error("Error eliminando ubicación:", e);
      toast.error("Error al eliminar");
    } finally {
      setDeleting(false);
    }
  };

  const getUbicacionNombre = (ubiId) => {
    const u = ubicaciones.find(x => x.id === ubiId);
    return u ? u.nombre : "Sin asignar";
  };


  return (
    <section aria-label="Geolocalización" className="font-body flex-1 overflow-y-auto px-[18px] pb-[110px] relative">

      <PlantasPanel />

      {/* Modo toggle */}
      <div className="flex mb-3.5 bg-gypi-surface rounded-xl p-[3px] border border-gypi-border">
        <button
          onClick={() => setModo("masivo")}
          aria-pressed={modo === "masivo"}
          className={`flex-1 py-2.5 rounded-[10px] border-none cursor-pointer text-[13px] font-bold font-heading transition-all min-h-11 ${modo === "masivo" ? "bg-gypi-cyan text-black" : "bg-transparent text-gypi-dim"}`}
        >
          ⚡ Varios a la vez
        </button>
        <button
          onClick={() => setModo("individual")}
          aria-pressed={modo === "individual"}
          className={`flex-1 py-2.5 rounded-[10px] border-none cursor-pointer text-[13px] font-bold font-heading transition-all min-h-11 ${modo === "individual" ? "bg-gypi-amber text-gypi-on-amber" : "bg-transparent text-gypi-dim"}`}
        >
          ✏️ De a uno
        </button>
      </div>

      {/* Panel de Ubicaciones (al terminar de cargar: antes mostraba "Sin ubicaciones" un instante) */}
      {!loading && <PanelUbicaciones
        ubicaciones={ubicaciones}
        onEdit={(u) => setModalUbicacion(u)}
        onDelete={handleDeleteUbicacion}
        onNew={() => setModalUbicacion({})}
        deleting={deleting}
        plantas={plantas}
      />}

      {loading ? (
        <div className="gypi-dots" role="status" aria-label="Cargando"><span className="bg-gypi-cyan" /><span className="bg-gypi-cyan" /><span className="bg-gypi-cyan" /></div>
      ) : modo === "masivo" ? (
        <>
          {/* Paso 1: Configuración masiva */}
          <div className="bg-gypi-surface rounded-2xl p-4 mb-3.5 border border-gypi-cyan/20">
            <div className="text-[12px] font-bold uppercase tracking-[0.08em] mb-3 text-gypi-cyan-ink">
              ① Definí la configuración
            </div>

            {/* Control de ubicación */}
            <div className="text-[13px] font-semibold text-gypi-text mb-1.5">Control de ubicación</div>
            <ModoGeoSelector valor={masivoCfg.modo} onChange={(modo) => setMasivoCfg(p => ({ ...p, modo }))} />

            {masivoCfg.modo === "asignada" && (
              <>
                {/* Ubicación */}
                <div className="mb-3">
                  <label className="g-label">Ubicación</label>
                  <select aria-label="Ubicación"
                    value={masivoCfg.ubicacion_id}
                    onChange={e => setMasivoCfg(p => ({ ...p, ubicacion_id: e.target.value }))}
                    className="g-input"
                  >
                    <option value="">Seleccionar ubicación...</option>
                    {ubicaciones.map(u => (
                      <option key={u.id} value={u.id}>{u.nombre} ({u.lat?.toFixed(3)}, {u.lng?.toFixed(3)})</option>
                    ))}
                  </select>
                </div>

                {/* Radio */}
                <div className="mb-1">
                  <label className="g-label">
                    Radio de tolerancia: {masivoCfg.radio}m
                  </label>
                  <input aria-label="Radio de tolerancia en metros"
                    type="range"
                    min={50}
                    max={500}
                    step={10}
                    value={masivoCfg.radio}
                    onChange={e => setMasivoCfg(p => ({ ...p, radio: Number(e.target.value) }))}
                    className="w-full accent-gypi-cyan"
                  />
                  <div className="flex justify-between text-xs text-gypi-mute mt-1">
                    <span>50m</span>
                    <span>500m</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Paso 2: Seleccionar empleados */}
          <div className="g-card mb-3.5">
            <div className="flex justify-between items-center mb-3">
              <div className="text-[12px] font-bold uppercase tracking-[0.08em] text-gypi-cyan-ink">
                ② Seleccioná empleados
              </div>
              <Tag color={seleccionados.size > 0 ? MARCA : "var(--color-text-dim)"}>{seleccionados.size} seleccionados</Tag>
            </div>
            <div className="flex gap-1 mb-2.5 overflow-x-auto pb-0.5">
              {DIVISIONES.map(d => (
                <Chip key={d.id} active={filtroDivision === d.id} onClick={() => setFiltroDivision(d.id)} color={d.color || CIAN}>
                  {d.label}
                </Chip>
              ))}
            </div>
            <button
              onClick={seleccionarTodosFiltrados}
              className="w-full py-2 rounded-lg text-gypi-cyan-ink text-[13px] font-bold font-body cursor-pointer mb-2 bg-transparent border border-dashed border-gypi-border min-h-11"
            >
              {empsFiltrados.every(e => seleccionados.has(e.id)) && empsFiltrados.length > 0
                ? "✕ Deseleccionar todos"
                : `☑ Seleccionar todos (${empsFiltrados.length})`}
            </button>
            <div className="flex flex-col gap-1 max-h-[280px] overflow-y-auto">
              {empsFiltrados.map(emp => {
                const sel = seleccionados.has(emp.id);
                const changed = tienesCambios(emp.id);
                const gc = config[emp.id] || {};
                return (
                  <button
                    key={emp.id}
                    onClick={() => toggleEmpleado(emp.id)}
                    aria-pressed={sel}
                    className={`flex items-center gap-2.5 py-2.5 px-3 rounded-[10px] cursor-pointer font-body text-left transition-all border min-h-11 ${sel ? "border-gypi-cyan/25 bg-gypi-cyan/[0.06]" : "border-gypi-border bg-transparent"}`}
                  >
                    <div
                      className={`w-[22px] h-[22px] rounded-md flex items-center justify-center text-xs font-bold shrink-0 border-2 text-black ${sel ? "border-gypi-cyan bg-gypi-cyan" : "border-(--color-text-muted) bg-transparent"}`}
                      aria-hidden="true"
                    >
                      {sel && "✓"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-semibold text-gypi-text truncate">{emp.apodo || emp.nombre}</div>
                      <div className="text-xs text-gypi-dim">
                        L-{emp.legajo} · {resumenGeo(gc, getUbicacionNombre(gc.ubicacion_id))}
                      </div>
                    </div>
                    {changed && <Tag color={MARCA}>Editado</Tag>}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            onClick={aplicarMasivo}
            disabled={seleccionados.size === 0}
            className={`w-full py-3.5 rounded-[14px] border-none text-[15px] font-bold font-heading mb-2.5 min-h-12 ${seleccionados.size > 0 ? "bg-gypi-cyan text-black cursor-pointer" : "bg-gypi-surface text-gypi-mute cursor-default"}`}
          >
            ⚡ Aplicar a {seleccionados.size || "..."} empleado{seleccionados.size !== 1 ? "s" : ""}
          </button>
        </>
      ) : (
        /* ═══ MODO INDIVIDUAL ═══ */
        <>
          <div className="flex gap-1 mb-2.5 overflow-x-auto pb-0.5">
            {DIVISIONES.map(d => (
              <Chip key={d.id} active={filtroDivision === d.id} onClick={() => setFiltroDivision(d.id)} color={d.color || MARCA}>
                {d.label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            {empsFiltrados.map(emp => {
              const isExp = expandedId === emp.id;
              const changed = tienesCambios(emp.id);
              const gc = config[emp.id] || {};
              return (
                <div
                  key={emp.id}
                  className={`bg-gypi-surface rounded-[14px] overflow-hidden border ${changed ? "border-gypi-amber/25" : "border-gypi-border"}`}
                >
                  {/* Header */}
                  <button
                    onClick={() => setExpandedId(isExp ? null : emp.id)}
                    aria-expanded={isExp}
                    className="w-full py-3 px-3.5 bg-transparent border-none cursor-pointer flex items-center gap-2.5 font-body text-left"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-gypi-text truncate">{emp.apodo || emp.nombre}</div>
                      <div className="text-xs text-gypi-dim mt-0.5">
                        L-{emp.legajo} · {resumenGeo(gc, getUbicacionNombre(gc.ubicacion_id))}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {gc.activo && (
                        <div className="w-2 h-2 rounded-full shrink-0 bg-gypi-green" aria-hidden="true" />
                      )}
                      {changed && <Tag color={MARCA}>Editado</Tag>}
                      <span className={`inline-block text-gypi-dim text-xs transition-transform ${isExp ? "rotate-90" : ""}`} aria-hidden="true">
                        ▶
                      </span>
                    </div>
                  </button>

                  {/* Collapsed summary */}
                  {!isExp && gc.activo && (
                    <div className="px-3.5 pb-2.5">
                      <div
                        className="inline-block py-1 px-2.5 rounded-lg text-xs font-bold font-mono bg-gypi-green/10 text-gypi-green-ink"
                      >
                        📍 {getUbicacionNombre(gc.ubicacion_id)} · {gc.radio || 150}m
                      </div>
                    </div>
                  )}

                  {/* Expanded */}
                  {isExp && (
                    <div className="px-3.5 pb-3.5">
                      {/* Control de ubicación */}
                      <div className="text-[13px] font-semibold text-gypi-text mb-1.5">Control de ubicación</div>
                      <ModoGeoSelector valor={modoGeo(gc)} onChange={(modo) => setModoGeo(emp.id, modo)} />

                      {modoGeo(gc) === "asignada" && (
                        <>
                          {/* Ubicación select */}
                          <div className="mb-3">
                            <label className="g-label">Ubicación</label>
                            <select aria-label="Ubicación"
                              value={gc.ubicacion_id || ""}
                              onChange={e => setGeoConfig(emp.id, "ubicacion_id", e.target.value || null)}
                              className="g-input"
                            >
                              <option value="">Sin asignar</option>
                              {ubicaciones.map(u => (
                                <option key={u.id} value={u.id}>{u.nombre}</option>
                              ))}
                            </select>
                          </div>

                          {/* Radio */}
                          <div className="mb-2">
                            <label className="g-label">
                              Radio: {gc.radio || 150}m
                            </label>
                            <input aria-label="Radio en metros"
                              type="range"
                              min={50}
                              max={500}
                              step={10}
                              value={gc.radio || 150}
                              onChange={e => setGeoConfig(emp.id, "radio", Number(e.target.value))}
                              className="w-full accent-gypi-cyan"
                            />
                            <div className="flex justify-between text-xs text-gypi-mute mt-1">
                              <span>50m</span>
                              <span>500m</span>
                            </div>
                          </div>
                        </>
                      )}

                      {changed && (
                        <div className="mt-2 text-xs text-gypi-dim">
                          <Tag color={MARCA}>sin guardar</Tag>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Save bar flotante */}
      {totalCambios > 0 && (
        <div className="fixed bottom-[100px] left-1/2 -translate-x-1/2 z-50 max-w-[440px] w-[calc(100%-36px)]">
          <button
            onClick={guardar}
            disabled={saving}
            className={`w-full py-4 rounded-2xl border-none text-[15px] font-bold font-heading flex items-center justify-center gap-2 min-h-14 shadow-[0_8px_32px_color-mix(in_srgb,var(--color-empresa-primary)_19%,transparent)] ${saving ? "bg-gypi-surface text-gypi-dim cursor-default" : "bg-gypi-amber text-gypi-on-amber cursor-pointer"}`}
          >
            {saving ? "⏳ Guardando..." : `📤 Guardar ${totalCambios} cambio${totalCambios > 1 ? "s" : ""}`}
          </button>
        </div>
      )}

      <div className="text-center mt-4 text-xs text-gypi-mute">
        {empleados.length} empleados activos · {ubicaciones.length} ubicación{ubicaciones.length !== 1 ? "es" : ""} · {totalCambios} con cambios
      </div>

      {/* Modal */}
      {modalUbicacion !== null && (
        <ModalUbicacion
          ubicacion={modalUbicacion}
          onClose={() => setModalUbicacion(null)}
          onSave={handleSaveUbicacion}
          saving={savingUbicacion}
          plantas={plantas}
        />
      )}
      {ConfirmDialog}
    </section>
  );
}

/* ═══ EXPORTED: validarGeoFichaje ═══ */
export function validarGeoFichaje({ empleado, ubicaciones }) {
  const gc = empleado?.geo_config;
  if (!gc || !gc.activo) return { ok: true, motivo: null };
  if (!gc.ubicacion_id) return { ok: true, motivo: null };

  const ubi = ubicaciones.find(u => u.id === gc.ubicacion_id);
  if (!ubi) return { ok: false, motivo: "Ubicación asignada no encontrada." };

  if (!navigator.geolocation) {
    return { ok: false, motivo: "Tu navegador no soporta geolocalización." };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const dist = haversine(pos.coords.latitude, pos.coords.longitude, ubi.lat, ubi.lng);
        // Mismo criterio que /api/fichar: el mayor entre el radio de la zona y el del empleado
        const radio = Math.max(Number(ubi.radio) || 0, Number(gc.radio) || 0) || 150;
        if (dist <= radio) {
          resolve({ ok: true, distancia: Math.round(dist), ubicacion: ubi.nombre });
        } else {
          resolve({
            ok: false,
            motivo: `Estás a ${Math.round(dist)}m de "${ubi.nombre}" (máximo ${radio}m).`,
            distancia: Math.round(dist),
            ubicacion: ubi.nombre,
            radio,
          });
        }
      },
      (err) => {
        const motivos = {
          1: "Permiso de ubicación denegado. Habilitalo en la configuración del navegador.",
          2: "No se pudo obtener la ubicación. Intentá de nuevo.",
          3: "Tiempo agotado obteniendo ubicación. Intentá de nuevo.",
        };
        resolve({ ok: false, motivo: motivos[err.code] || "Error de geolocalización." });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

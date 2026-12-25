"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { THEME_PRESETS, FONT_OPTIONS, setColoresEmpresa } from "./lib/theme";
import { apiFetch } from "./lib/supabase";
import ResumenSemanalSwitch from "./components/ResumenSemanalSwitch";
import RutasEditor from "./components/RutasEditor";
import CausasEditor from "./components/CausasEditor";
import ChecklistEditor from "./components/ChecklistEditor";
import DefectosEditor from "./components/DefectosEditor";
import CostoEditor from "./components/CostoEditor";
import { cambiosEtapa, formDeEtapa, planDelForm, ETAPA_NUEVA } from "./lib/etapasForm";
import { resumenPlanEtapa } from "./lib/etapasProduccion";
import PlanEtapaCampos from "./components/PlanEtapaCampos";
import LineaProduccion from "./components/LineaProduccion";
import { useToast } from "./components/ui/Toast";
import { confirmar } from "./components/ui/Confirmador";
import { useAuth } from "./context/AuthContext";
import { comoDueno } from "./lib/menuGestion";
import { moduloApagado } from "./lib/modulos";

/* ─── Icon list for selectors ─── */
const ICON_OPTIONS = [
  "📁", "📂", "🏢", "🏗️", "🏭", "🔧", "⚙️", "🛠️", "📊", "📈",
  "💼", "🎯", "🚀", "💡", "🔑", "📋", "📝", "✅", "⭐", "🔔",
];

/* ─── Tabs ───
 * Auditoría 01/11 (PR 3): las 12 pestañas no entraban en la pantalla. Ahora
 * son dos pantallas de Más: "Datos y apariencia" (grupo empresa) y
 * "Producción" (grupo produccion, cómo trabaja la planta). */
const TABS = [
  { key: "general", label: "General", grupo: "empresa" },
  { key: "apariencia", label: "Apariencia", grupo: "empresa" },
  { key: "logo", label: "Logo", grupo: "empresa" },
  { key: "divisiones", label: "Divisiones", grupo: "produccion" },
  { key: "etapas", label: "Etapas", grupo: "produccion" },
  { key: "rutas", label: "Rutas", grupo: "produccion" },
  { key: "paradas", label: "Paradas", grupo: "produccion" },
  { key: "liberacion", label: "Liberación", grupo: "produccion" },
  { key: "carga", label: "Carga", grupo: "produccion" },
  { key: "instalacion", label: "Instalación", grupo: "produccion" },
  { key: "defectos", label: "Defectos", grupo: "produccion" },
  { key: "costo", label: "Costo", grupo: "produccion", soloDueno: true },
];

/* ─── Hex validation ─── */
const isHex = (v) => v && /^#[0-9A-Fa-f]{6}$/.test(v);

/* ─── Color picker row ─── */
function ColorRow({ label, value, onChange }) {
  return (
    <div className="mb-3.5">
      <div className="g-label mb-1.5">{label}</div>
      <div className="flex items-center gap-2.5">
        <input aria-label={label}
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-10 h-10 rounded-[10px] border border-gypi-border cursor-pointer bg-transparent p-0"
        />
        <input aria-label={`${label} (código)`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="g-input flex-1 font-mono"
        />
        <div className="w-10 h-10 rounded-[10px] border border-gypi-border shrink-0" style={{ background: value }} />
      </div>
    </div>
  );
}

export default function AdminEmpresaScreen({ empresa, empresaId, onUpdate, divisiones: divisionesProp = [], etapas: etapasProp = [], grupo = null, soloLectura = false }) {
  const [tab, setTab] = useState(grupo === "produccion" ? "divisiones" : "general");
  const { usuario, causasParada, setCausasParada, checklistLiberacion, setChecklistLiberacion, checklistCarga, setChecklistCarga, checklistInstalacion, setChecklistInstalacion, defectos, setDefectos } = useAuth();
  // Los costos los ve solo el dueño (OP parte 8)
  const tabs = TABS.filter((t) => (!t.soloDueno || comoDueno(usuario)) && (!grupo || t.grupo === grupo) && !(t.key === "defectos" && moduloApagado(empresa, "no_conformes")));
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const [nombre, setNombre] = useState(empresa?.nombre || "");
  const [nombreCorto, setNombreCorto] = useState(empresa?.nombre_corto || "");
  const [rubro, setRubro] = useState(empresa?.rubro || "");

  const [themePreset, setThemePreset] = useState(empresa?.theme_preset || "default");
  const [colorPrimario, setColorPrimario] = useState(empresa?.color_primario || "#F97316");
  const [colorSecundario, setColorSecundario] = useState(empresa?.color_secundario || "#7C3AED");
  const [colorFondo, setColorFondo] = useState(empresa?.color_fondo || "#F7F7F5");
  const [colorTexto, setColorTexto] = useState(empresa?.color_texto || "#1A1A1A");
  const [typography, setTypography] = useState(empresa?.typography || "system");
  const [customMode, setCustomMode] = useState(false);

  const [logoUrl, setLogoUrl] = useState(empresa?.logo_url || "");
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(empresa?.logo_url || "");
  const fileInputRef = useRef(null);

  const [divisiones, setDivisiones] = useState(divisionesProp);
  const [divForm, setDivForm] = useState({ icon: "📁", label: "", color: "#4f8cff", clave: "" });
  const [editDivId, setEditDivId] = useState(null);

  const [etapas, setEtapas] = useState(etapasProp);
  const [etapaForm, setEtapaForm] = useState(ETAPA_NUEVA);
  const [editEtapaId, setEditEtapaId] = useState(null);
  const formEtapaRef = useRef(null);

  const showToast = useCallback((msg, type = "success") => {
    if (type === "error") toast.error(msg);
    else toast.success(msg);
  }, [toast]);

  useEffect(() => {
    if (!empresa) return;
    setNombre(empresa.nombre || "");
    setNombreCorto(empresa.nombre_corto || "");
    setRubro(empresa.rubro || "");
    setColorPrimario(empresa.color_primario || "#F97316");
    setColorSecundario(empresa.color_secundario || "#7C3AED");
    setColorFondo(empresa.color_fondo || "#F7F7F5");
    setColorTexto(empresa.color_texto || "#1A1A1A");
    setTypography(empresa.typography || "system");
    setThemePreset(empresa.theme_preset || "default");
    setLogoUrl(empresa.logo_url || "");
    setLogoPreview(empresa.logo_url || "");
  }, [empresa]);

  useEffect(() => { setDivisiones(divisionesProp); }, [divisionesProp]);
  useEffect(() => { setEtapas(etapasProp); }, [etapasProp]);

  const applyPreset = (key) => {
    const p = THEME_PRESETS[key];
    if (!p) return;
    setThemePreset(key);
    setColorPrimario(p.primary);
    setColorSecundario(p.secondary);
    setColorFondo(p.bg);
    setColorTexto(p.text);
    setCustomMode(false);
    setColoresEmpresa({ theme_preset: key, color_primario: p.primary, color_secundario: p.secondary, color_fondo: p.bg, color_texto: p.text, typography });
  };

  const previewColors = (overrides = {}) => {
    setColoresEmpresa({
      color_primario: overrides.color_primario ?? colorPrimario,
      color_secundario: overrides.color_secundario ?? colorSecundario,
      color_fondo: overrides.color_fondo ?? colorFondo,
      color_texto: overrides.color_texto ?? colorTexto,
      typography: overrides.typography ?? typography,
    });
  };

  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => setLogoPreview(ev.target.result);
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setSaving(true);
    try {

      const body = {};
      if (tab === "general") {
        Object.assign(body, { nombre, nombre_corto: nombreCorto, rubro });
      } else if (tab === "apariencia") {
        Object.assign(body, {
          color_primario: colorPrimario,
          color_secundario: colorSecundario,
          color_fondo: colorFondo,
          color_texto: colorTexto,
          typography,
          theme_preset: customMode ? "custom" : themePreset,
        });
      }

      if (tab === "logo" && logoFile) {
        const formData = new FormData();
        formData.append("file", logoFile);
        const lr = await apiFetch("/api/upload-logo", {
          method: "POST",
          body: formData,
        });
        if (!lr.ok) {
          const e = await lr.json().catch(() => ({}));
          throw new Error(e.error || "Error subiendo logo");
        }
        const ld = await lr.json();
        const newLogoUrl = ld.logo_url || ld.url;
        setLogoUrl(newLogoUrl);
        setLogoPreview(newLogoUrl);
        setLogoFile(null);
        onUpdate?.({ logo_url: newLogoUrl });
        showToast("Logo guardado");
        return;
      }

      if (Object.keys(body).length > 0) {
        const r = await apiFetch("/api/empresa", {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        if (!r.ok) {
          const err = await r.json().catch(() => ({}));
          throw new Error(err.error || "Error guardando");
        }
        const updated = await r.json();
        onUpdate?.(updated);
      }

      showToast("Guardado correctamente");
    } catch (err) {
      showToast(err.message || "Error al guardar", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleAddDivision = async () => {
    if (!divForm.label.trim()) return showToast("El nombre es requerido", "error");
    if (!divForm.clave.trim()) return showToast("La clave es requerida", "error");
    try {
      if (editDivId !== null) {
        const r = await apiFetch("/api/config-empresa", {
          method: "PATCH",
          body: JSON.stringify({ action: "update_division", id: editDivId, ...divForm }),
        });
        if (!r.ok) throw new Error((await r.json()).error || "Error actualizando");
        const { division } = await r.json();
        setDivisiones((prev) => prev.map((d) => (d.id === editDivId ? division : d)));
        setEditDivId(null);
        showToast("División actualizada");
      } else {
        const r = await apiFetch("/api/config-empresa", {
          method: "POST",
          body: JSON.stringify({ action: "add_division", ...divForm }),
        });
        if (!r.ok) throw new Error((await r.json()).error || "Error agregando");
        const { division } = await r.json();
        setDivisiones((prev) => [...prev, division]);
        showToast("División agregada");
      }
      setDivForm({ icon: "📁", label: "", color: "#4f8cff", clave: "" });
      onUpdate?.({});
    } catch (err) {
      showToast(err.message || "Error al guardar", "error");
    }
  };

  const handleEditDivision = (div) => {
    setDivForm({ icon: div.icon, label: div.label, color: div.color, clave: div.clave });
    setEditDivId(div.id);
  };

  const handleDeleteDivision = async (id) => {
    try {
      const r = await apiFetch(`/api/config-empresa?type=division&id=${id}`, {
        method: "DELETE",
      });
      if (!r.ok) throw new Error((await r.json()).error || "Error eliminando");
      setDivisiones((prev) => prev.filter((d) => d.id !== id));
      if (editDivId === id) { setEditDivId(null); setDivForm({ icon: "📁", label: "", color: "#4f8cff", clave: "" }); }
      showToast("División eliminada");
      onUpdate?.({});
    } catch (err) {
      showToast(err.message || "Error al eliminar", "error");
    }
  };

  const handleAddEtapa = async () => {
    if (!etapaForm.nombre.trim()) return showToast("El nombre es requerido", "error");
    const codigoAntes = etapas.find((e) => e.id === editEtapaId)?.codigo;
    if (etapaForm.codigo !== codigoAntes && (!etapaForm.codigo || etapaForm.codigo < 1)) return showToast("El código debe ser un número positivo", "error");
    // Cómo se planifica (231): se valida antes de mandar
    const { plan, error: errorPlan } = planDelForm(etapaForm.plan);
    if (errorPlan) return showToast(errorPlan, "error");
    const sinPlan = { ...etapaForm };
    delete sinPlan.plan;
    try {
      if (editEtapaId !== null) {
        const r = await apiFetch("/api/config-empresa", {
          method: "PATCH",
          body: JSON.stringify({ action: "update_etapa", id: editEtapaId, ...cambiosEtapa(etapas.find((e) => e.id === editEtapaId), sinPlan, plan) }),
        });
        if (!r.ok) throw new Error((await r.json()).error || "Error actualizando");
        const { etapa } = await r.json();
        setEtapas((prev) => prev.map((e) => (e.id === editEtapaId ? etapa : e)));
        setEditEtapaId(null);
        showToast("Etapa actualizada");
      } else {
        const r = await apiFetch("/api/config-empresa", {
          method: "POST",
          body: JSON.stringify({ action: "add_etapa", ...sinPlan, ...(plan?.planifica ? { plan } : {}) }),
        });
        if (!r.ok) throw new Error((await r.json()).error || "Error agregando");
        const { etapa } = await r.json();
        setEtapas((prev) => [...prev, etapa]);
        showToast("Etapa agregada");
      }
      setEtapaForm(ETAPA_NUEVA);
      onUpdate?.({});
    } catch (err) {
      showToast(err.message || "Error al guardar", "error");
    }
  };

  const handleEditEtapa = (etapa) => {
    setEtapaForm(formDeEtapa(etapa));
    setEditEtapaId(etapa.id);
    // El formulario está arriba de la lista: llevarlo a la vista
    requestAnimationFrame(() => formEtapaRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };

  const handleDeleteEtapa = async (id) => {
    // Puestos del catálogo con esa etapa (puestos en la planta, 21/12): avisar antes
    const etapa = etapas.find((e) => e.id === id);
    const usan = await apiFetch("/api/puestos").then((r) => r.json()).catch(() => ({}))
      .then((d) => (d?.puestos || []).filter((p) => etapa && String(p.etapa_codigo) === String(etapa.codigo)))
      .catch(() => []);
    const aviso = usan.length
      ? ` La usan ${usan.length === 1 ? "el puesto" : "los puestos"} ${usan.map((p) => `"${p.nombre}"`).join(", ")}: su gente queda sin etapa y deja de contar en la planificación hasta que le pongas otra.`
      : "";
    if (!(await confirmar(`¿Eliminar la etapa "${etapa?.nombre || ""}"?${aviso}`, { titulo: "Eliminar etapa", boton: "Eliminar", peligro: true }))) return;
    try {
      const r = await apiFetch(`/api/config-empresa?type=etapa&id=${id}`, {
        method: "DELETE",
      });
      if (!r.ok) throw new Error((await r.json()).error || "Error eliminando");
      setEtapas((prev) => prev.filter((e) => e.id !== id));
      if (editEtapaId === id) { setEditEtapaId(null); setEtapaForm(ETAPA_NUEVA); }
      showToast("Etapa eliminada");
      onUpdate?.({});
    } catch (err) {
      showToast(err.message || "Error al eliminar", "error");
    }
  };

  const renderTab = () => {
    switch (tab) {

      case "general":
        return <>
          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Nombre de la empresa</div>
            <input aria-label="Nombre de la empresa" className="g-input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Mi Empresa S.A." />
          </div>
          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Nombre corto</div>
            <input aria-label="Nombre corto" className="g-input" value={nombreCorto} onChange={(e) => setNombreCorto(e.target.value)} placeholder="Ej: MIEMPRESA" />
          </div>
          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Rubro</div>
            <input aria-label="Rubro" className="g-input" value={rubro} onChange={(e) => setRubro(e.target.value)} placeholder="Ej: Tecnología, Construcción..." />
          </div>
          <button className={`g-btn g-btn-primary w-full ${saving ? 'opacity-50' : ''}`} onClick={handleSave} disabled={saving}>{saving ? "Guardando..." : "Guardar cambios"}</button>
          <ResumenSemanalSwitch empresa={empresa} onUpdate={onUpdate} />
        </>;

      case "apariencia":
        return <>
          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Temas preestablecidos</div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(THEME_PRESETS).map(([key, p]) => {
                const sel = !customMode && themePreset === key;
                return (
                  <button
                    key={key}
                    onClick={() => applyPreset(key)}
                    className="flex items-center gap-2.5 p-3 rounded-xl cursor-pointer transition-all"
                    style={{
                      border: sel ? `2px solid ${p.primary}` : `1px solid rgba(128,128,128,0.2)`,
                      background: p.bg,
                    }}
                  >
                    <div className="flex gap-1">
                      <div className="w-3.5 h-3.5 rounded" style={{ background: p.primary }} />
                      <div className="w-3.5 h-3.5 rounded" style={{ background: p.secondary }} />
                    </div>
                    <span className="text-xs font-semibold" style={{ color: p.text }}>{p.label}</span>
                    {sel && <span className="ml-auto text-sm font-bold" style={{ color: p.primary }}>✓</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="g-card mb-3.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-gypi-text">Personalización individual</div>
                <div className="text-xs text-gypi-dim mt-0.5">Ajustar cada color por separado</div>
              </div>
              <button
                onClick={() => setCustomMode(!customMode)}
                aria-pressed={customMode}
                aria-label="Personalización individual de colores"
                className="w-12 h-7 rounded-full border-none cursor-pointer relative transition-colors"
                style={{ background: customMode ? '#16A34A' : 'var(--color-surf-hi)' }}
              >
                <div className="w-[22px] h-[22px] rounded-full bg-white absolute top-[3px] shadow-sm transition-[left]" style={{ left: customMode ? 23 : 3 }} />
              </button>
            </div>
          </div>

          {customMode && (
            <div className="g-card mb-3.5">
              <ColorRow label="Color primario (botones, acentos)" value={colorPrimario} onChange={(v) => { setColorPrimario(v); if (isHex(v)) previewColors({ color_primario: v }); }} />
              <ColorRow label="Color secundario (etiquetas, complementos)" value={colorSecundario} onChange={(v) => { setColorSecundario(v); if (isHex(v)) previewColors({ color_secundario: v }); }} />
              <ColorRow label="Color de fondo" value={colorFondo} onChange={(v) => { setColorFondo(v); if (isHex(v)) previewColors({ color_fondo: v }); }} />
              <ColorRow label="Color de texto" value={colorTexto} onChange={(v) => { setColorTexto(v); if (isHex(v)) previewColors({ color_texto: v }); }} />
            </div>
          )}

          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Vista previa</div>
            <div className="rounded-xl p-4 border border-black/[0.15]" style={{ background: colorFondo }}>
              <div className="text-base font-bold mb-2" style={{ color: colorTexto, fontFamily: FONT_OPTIONS[typography]?.heading || "system-ui" }}>
                {nombreCorto || "Mi Empresa"}
              </div>
              <div className="text-xs opacity-60 mb-3" style={{ color: colorTexto, fontFamily: FONT_OPTIONS[typography]?.body || "system-ui" }}>
                Texto de ejemplo para ver la tipografía
              </div>
              <div className="flex gap-2">
                <div className="py-2 px-4 rounded-lg text-xs font-bold text-black" style={{ background: colorPrimario }}>Primario</div>
                <div className="py-2 px-4 rounded-lg text-xs font-bold text-white" style={{ background: colorSecundario }}>Secundario</div>
              </div>
            </div>
          </div>

          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Tipografía</div>
            <div className="flex flex-col gap-1.5">
              {Object.entries(FONT_OPTIONS).map(([key, f]) => {
                const sel = typography === key;
                return (
                  <button
                    key={key}
                    onClick={() => { setTypography(key); previewColors({ typography: key }); }}
                    className={`flex items-center justify-between py-3 px-3.5 rounded-[10px] cursor-pointer ${
                      sel ? 'border-2 border-gypi-amber bg-gypi-amber/[0.08]' : 'border border-gypi-border bg-gypi-surface'
                    }`}
                  >
                    <span className={`text-sm text-gypi-text ${sel ? 'font-bold' : 'font-medium'}`} style={{ fontFamily: f.heading }}>{f.label}</span>
                    <span className="text-xs text-gypi-dim" style={{ fontFamily: f.body }}>Aa Bb Cc 123</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button className={`g-btn g-btn-primary w-full ${saving ? 'opacity-50' : ''}`} onClick={handleSave} disabled={saving}>{saving ? "Guardando..." : "Guardar apariencia"}</button>
        </>;

      case "logo":
        return <>
          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Logo de la empresa</div>
            <div className="flex items-center justify-center mb-3.5 rounded-xl bg-gypi-surf-lo border border-gypi-border overflow-hidden h-40">
              {logoPreview
                ? <img src={logoPreview} alt="Logo" className="max-w-full max-h-full object-contain" />
                : <span className="text-gypi-mute text-[13px]">Sin logo</span>}
            </div>
            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoChange} className="hidden" />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="g-btn g-btn-secondary w-full"
            >
              {logoPreview ? "Cambiar logo" : "Subir logo"}
            </button>
            {logoPreview && (
              <button
                onClick={() => { setLogoFile(null); setLogoPreview(""); setLogoUrl(""); }}
                className="w-full mt-2 py-2.5 rounded-[10px] border-none bg-transparent text-gypi-red text-[13px] cursor-pointer"
              >
                Eliminar logo
              </button>
            )}
          </div>
          <button className={`g-btn g-btn-primary w-full ${saving ? 'opacity-50' : ''}`} onClick={handleSave} disabled={saving}>{saving ? "Guardando..." : "Guardar logo"}</button>
        </>;

      case "divisiones":
        return <>
          <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">{editDivId !== null ? "Editar división" : "Nueva división"}</div>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {ICON_OPTIONS.map((ic) => (
                <button key={ic} onClick={() => setDivForm((f) => ({ ...f, icon: ic }))}
                  className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg cursor-pointer ${
                    divForm.icon === ic ? 'border border-gypi-amber bg-gypi-amber/[0.13]' : 'border border-gypi-border bg-gypi-surface'
                  }`}>{ic}</button>
              ))}
            </div>
            <div className="g-label mb-1.5">Nombre</div>
            <input aria-label="Nombre" className="g-input mb-2.5" value={divForm.label} onChange={(e) => setDivForm((f) => ({ ...f, label: e.target.value }))} placeholder="Ej: Producción" />
            <div className="g-label mb-1.5">Clave</div>
            <input aria-label="Clave" className="g-input mb-2.5" value={divForm.clave} onChange={(e) => setDivForm((f) => ({ ...f, clave: e.target.value.toUpperCase() }))} placeholder="Ej: PROD" maxLength={6} />
            <div className="g-label mb-1.5">Color</div>
            <div className="flex gap-2.5 mb-3.5">
              <input aria-label="Color" type="color" value={divForm.color} onChange={(e) => setDivForm((f) => ({ ...f, color: e.target.value }))} className="w-10 h-10 rounded-[10px] border border-gypi-border cursor-pointer bg-transparent p-0" />
              <input aria-label="Color" className="g-input" value={divForm.color} onChange={(e) => setDivForm((f) => ({ ...f, color: e.target.value }))} />
            </div>
            <div className="flex gap-2.5">
              <button onClick={handleAddDivision} className="g-btn g-btn-primary flex-1">{editDivId !== null ? "Actualizar" : "Agregar"}</button>
              {editDivId !== null && <button onClick={() => { setEditDivId(null); setDivForm({ icon: "📁", label: "", color: "#4f8cff", clave: "" }); }} className="g-btn g-btn-secondary">Cancelar</button>}
            </div>
          </div>
          {divisiones.length > 0 && <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Divisiones ({divisiones.length})</div>
            {divisiones.map((div) => (
              <div key={div.id} className="flex items-center gap-2.5 p-3 rounded-xl border border-gypi-border bg-gypi-surf-lo mb-1.5">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center text-lg" style={{ background: div.color + "22" }}>{div.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-bold text-gypi-text truncate">{div.label}</div>
                  <div className="text-xs text-gypi-dim font-mono">{div.clave}</div>
                </div>
                <div className="w-4 h-4 rounded-full" style={{ background: div.color }} />
                <button onClick={() => handleEditDivision(div)} className="text-xs text-gypi-cyan bg-transparent border-none cursor-pointer">Editar</button>
                <button onClick={() => handleDeleteDivision(div.id)} className="text-xs text-gypi-red bg-transparent border-none cursor-pointer">Eliminar</button>
              </div>
            ))}
          </div>}
        </>;

      case "etapas":
        return <>
          <LineaProduccion etapas={etapas} divisiones={divisiones} avisar={showToast}
            onEtapas={(lista) => { setEtapas(lista); onUpdate?.({}); }} />
          <div ref={formEtapaRef} className="g-card mb-3.5">
            <div className="g-label mb-1.5">{editEtapaId !== null ? "Editar etapa" : "Nueva etapa"}</div>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {ICON_OPTIONS.map((ic) => (
                <button key={ic} onClick={() => setEtapaForm((f) => ({ ...f, icon: ic }))}
                  className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg cursor-pointer ${
                    etapaForm.icon === ic ? 'border border-gypi-amber bg-gypi-amber/[0.13]' : 'border border-gypi-border bg-gypi-surface'
                  }`}>{ic}</button>
              ))}
            </div>
            <div className="g-label mb-1.5">Código</div>
            <input aria-label="Código" type="number" min="1" max="999" className="g-input mb-2.5" value={etapaForm.codigo} onChange={(e) => setEtapaForm((f) => ({ ...f, codigo: parseInt(e.target.value) || 1 }))} placeholder="Ej: 1" />
            <div className="g-label mb-1.5">Nombre</div>
            <input aria-label="Nombre" className="g-input mb-2.5" value={etapaForm.nombre} onChange={(e) => setEtapaForm((f) => ({ ...f, nombre: e.target.value }))} placeholder="Ej: Planificación" />
            <div className="g-label mb-1.5">Unidad (opcional)</div>
            <input aria-label="Unidad (opcional)" className="g-input mb-1" maxLength={20} value={etapaForm.unidad} onChange={(e) => setEtapaForm((f) => ({ ...f, unidad: e.target.value }))} placeholder="Ej: placas, metros, piezas, módulos" />
            <div className="text-xs text-gypi-dim mb-2.5">En qué se mide lo hecho en esta etapa. Si la cargás, el operario puede anotar la cantidad de cada tarea.</div>
            <div className="g-label mb-1.5">Condición para firmar el cierre (opcional)</div>
            <input aria-label="Condición para firmar el cierre (opcional)" className="g-input mb-1" maxLength={300} value={etapaForm.condicion_cierre} onChange={(e) => setEtapaForm((f) => ({ ...f, condicion_cierre: e.target.value }))} placeholder="Ej: Todas las piezas cortadas y con sticker" />
            <div className="text-xs text-gypi-dim mb-2.5">El responsable la ve en el tablero al firmar la etapa de una OT.</div>
            <label className="flex items-center gap-2 mb-1 text-[13px] font-bold cursor-pointer min-h-[44px]">
              <input type="checkbox" checked={etapaForm.por_pieza} onChange={(e) => setEtapaForm((f) => ({ ...f, por_pieza: e.target.checked }))} className="w-5 h-5" />
              Se escanea por pieza
            </label>
            {etapaForm.por_pieza && <>
              <label className="g-label mb-1.5 block" htmlFor="etapa-columna-pieza">Columnas de la planilla técnica (opcional)</label>
              <input id="etapa-columna-pieza" className="g-input mb-1" maxLength={300} value={etapaForm.columna_pieza} onChange={(e) => setEtapaForm((f) => ({ ...f, columna_pieza: e.target.value }))} placeholder="Ej: Canto, L1A, L1B" />
              <div className="text-xs text-gypi-dim mb-2.5">Vacío: pasan todas las piezas. Si escribís nombres de columnas (separados por coma), pasan solo las piezas que tienen algo en alguna de esas columnas. Con los lados L1A, L1B, L2A, L2B (canto), cada pieza se escanea una vez por lado con canto (E y COLOR distintos de 0).</div>
            </>}
            <div className="text-xs text-gypi-dim mb-2.5">Las etapas que se escanean por pieza aparecen en 🧩 Escanear piezas. Cuando pasan todas las piezas de una OT, la etapa queda terminada.</div>
            <PlanEtapaCampos plan={etapaForm.plan} onCambio={(plan) => setEtapaForm((f) => ({ ...f, plan }))} />
            <div className="g-label mb-1.5">Color</div>
            <div className="flex gap-2.5 mb-3.5">
              <input aria-label="Color" type="color" value={etapaForm.color} onChange={(e) => setEtapaForm((f) => ({ ...f, color: e.target.value }))} className="w-10 h-10 rounded-[10px] border border-gypi-border cursor-pointer bg-transparent p-0" />
              <input aria-label="Color" className="g-input" value={etapaForm.color} onChange={(e) => setEtapaForm((f) => ({ ...f, color: e.target.value }))} />
            </div>
            <div className="flex gap-2.5">
              <button onClick={handleAddEtapa} className="g-btn g-btn-primary flex-1">{editEtapaId !== null ? "Actualizar" : "Agregar"}</button>
              {editEtapaId !== null && <button onClick={() => { setEditEtapaId(null); setEtapaForm(ETAPA_NUEVA); }} className="g-btn g-btn-secondary">Cancelar</button>}
            </div>
          </div>
          {etapas.length > 0 && <div className="g-card mb-3.5">
            <div className="g-label mb-1.5">Etapas ({etapas.length})</div>
            {etapas.map((etapa) => (
              <div key={etapa.id} className="flex items-center gap-2.5 p-3 rounded-xl border border-gypi-border bg-gypi-surf-lo mb-1.5">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center text-lg" style={{ background: etapa.color + "22" }}>{etapa.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-bold text-gypi-text truncate">{etapa.nombre}</div>
                  <div className="text-xs text-gypi-dim font-mono">{etapa.codigo}{etapa.unidad ? ` · en ${etapa.unidad}` : ""}{etapa.por_pieza ? ` · 🧩 por pieza${etapa.columna_pieza ? ` (${etapa.columna_pieza})` : ""}` : ""}</div>
                  {resumenPlanEtapa(etapa.plan) && <div className="text-xs text-gypi-dim">📅 {resumenPlanEtapa(etapa.plan)}</div>}
                </div>
                <div className="w-4 h-4 rounded-full" style={{ background: etapa.color }} />
                <button onClick={() => handleEditEtapa(etapa)} className="text-xs text-gypi-cyan bg-transparent border-none cursor-pointer">Editar</button>
                <button onClick={() => handleDeleteEtapa(etapa.id)} className="text-xs text-gypi-red bg-transparent border-none cursor-pointer">Eliminar</button>
              </div>
            ))}
          </div>}
        </>;

      case "rutas":
        return <RutasEditor divisiones={divisiones} etapas={etapas} avisar={showToast}
          onEtapaCreada={(etapa) => setEtapas((prev) => [...prev, etapa])}
          onGuardado={(div) => { setDivisiones((prev) => prev.map((d) => (d.id === div.id ? div : d))); onUpdate?.({}); }} />;

      case "paradas":
        return <CausasEditor causas={causasParada} onGuardadas={setCausasParada} avisar={showToast} />;

      case "liberacion":
        return <ChecklistEditor key="liberacion" items={checklistLiberacion} onGuardado={setChecklistLiberacion} avisar={showToast} />;

      case "carga":
        return <ChecklistEditor key="carga" tipo="carga" items={checklistCarga} onGuardado={setChecklistCarga} avisar={showToast} />;
      case "instalacion":
        return <ChecklistEditor key="instalacion" tipo="instalacion" items={checklistInstalacion} onGuardado={setChecklistInstalacion} avisar={showToast} />;

      case "defectos":
        return <DefectosEditor defectos={defectos} etapas={etapas} onGuardados={setDefectos} avisar={showToast} />;

      case "costo":
        return comoDueno(usuario) ? <CostoEditor avisar={showToast} /> : null;

      default: return null;
    }
  };

  return (
    <div className="flex flex-col h-full text-gypi-text">
      {/* Tab bar */}
      <div role="tablist" aria-label={grupo === "produccion" ? "Configuración de producción" : "Configuración de empresa"} className="flex overflow-x-auto px-3.5 pb-2.5 gap-1 shrink-0">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`py-2 px-4 rounded-full border-none cursor-pointer text-xs font-bold whitespace-nowrap shrink-0 ${
              tab === t.key ? 'bg-gypi-amber text-gypi-on-amber' : 'bg-transparent text-gypi-dim'
            }`}
          >{t.label}</button>
        ))}
      </div>

      {/* Content */}
      <div role="tabpanel" aria-label={`Contenido de ${TABS.find(t => t.key === tab)?.label || tab}`} className="flex-1 overflow-y-auto px-[18px] pb-[110px]">
        {/* Sin permiso para configurar (181): se mira sin cambiar nada */}
        <fieldset disabled={!!soloLectura} className="contents border-0 p-0 m-0 min-w-0">{renderTab()}</fieldset>
      </div>
    </div>
  );
}

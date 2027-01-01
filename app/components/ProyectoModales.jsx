'use client';
// app/components/ProyectoModales.jsx — La ventana de una OT (nueva o editar),
// la vista previa del CSV y el lector del CSV de la Lista de OT. Salieron de
// proyectos_screen.jsx (auditoría 01/01/2027, cambio 9) porque ese archivo
// estaba en 999 líneas con el tope en 1000. Es el mismo código, sin cambios.
import { useState } from "react";
import { textoDatoOt } from "../lib/otCorregida";
import { Tag } from "./ui";
import NombreOt from "./NombreOt";
import { useEscape } from "../hooks/useEscape";

const CYAN = "#0891B2";

/* ═══ PARSER CSV ═══ */
export function parseProyectosCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const parseRow = (line) => {
    const out = []; let cur = ""; let inQ = false;
    for (const ch of line) {
      if (ch === '"') inQ = !inQ;
      else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseRow(lines[0]).map(h => h.toLowerCase().replace(/^﻿/, ""));
  const idx = (n) => headers.findIndex(h => h.includes(n));
  const iOt = idx("ot"), iCli = idx("cliente"), iObra = idx("obra"), iProy = idx("proyecto"), iDiv = idx("division") >= 0 ? idx("division") : idx("división");
  if (iOt < 0) return [];
  return lines.slice(1).map(line => {
    const c = parseRow(line);
    return {
      ot: c[iOt] || "",
      cliente: iCli >= 0 ? c[iCli] || "" : "",
      obra: iObra >= 0 ? c[iObra] || "" : "",
      proyecto: iProy >= 0 ? c[iProy] || "" : "",
      division: iDiv >= 0 ? c[iDiv] || "" : "",
    };
  }).filter(r => r.ot);
}

/* ═══ MODAL ═══ */
export function ModalProyecto({ initial, divisiones, onClose, onSave, onVolver, saving }) {
  useEscape(onClose);
  const [f, setF] = useState(initial || { ot: "", cliente: "", obra: "", proyecto: "", division: "" });
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const modulosTexto = String(f.total_modulos ?? "").trim();
  const modulosValido = modulosTexto === "" || (/^\d{1,4}$/.test(modulosTexto));
  const valid = f.ot?.trim() && modulosValido;
  const editando = !!initial?.id;
  // Datos corregidos en Gypi (228): la planilla no los pisa mientras no cambie ese dato
  const corregido = (k) => editando && initial?.correcciones_app?.[k] ? (
    <MarcaCorregido campo={k} correccion={initial.correcciones_app[k]} saving={saving} onVolver={onVolver ? () => onVolver(k) : null} />
  ) : null;
  const hayPlanilla = editando && (initial?.semana_planilla != null || initial?.terminado_planilla != null || initial?.fecha_entrega != null);

  return (
    <div className="fixed inset-0 z-200 flex items-end justify-center">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] p-[20px_18px_30px] max-h-[85vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" />
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">{editando ? "Editar OT" : "Nueva OT"}</h3>
        {hayPlanilla && <p className="m-0 mb-4 text-xs text-gypi-dim">Lo que corrijas acá queda en Gypi: la planilla no lo pisa, salvo que después cambies ese mismo dato en la planilla.</p>}
        {!hayPlanilla && <div className="mb-3" />}

        <div className="mb-3">
          <label className="g-label">OT / Código *</label>
          <input aria-label="OT / Código" value={f.ot} onChange={e => set("ot", e.target.value)} className="g-input" placeholder="Ej: 7450" />
        </div>
        <div className="mb-3">
          <label className="g-label">Cliente</label>
          <input aria-label="Cliente" value={f.cliente || ""} onChange={e => set("cliente", e.target.value)} className="g-input" />
          {corregido("cliente")}
        </div>
        <div className="mb-3">
          <label className="g-label">Obra</label>
          <input aria-label="Obra" value={f.obra || ""} onChange={e => set("obra", e.target.value)} className="g-input" />
          {corregido("obra")}
        </div>
        <div className="mb-3">
          <label className="g-label">Descripción</label>
          <input aria-label="Descripción" value={f.proyecto || ""} onChange={e => set("proyecto", e.target.value)} className="g-input" />
          {corregido("proyecto")}
        </div>
        {editando && (
          <>
            <div className="mb-3">
              <label className="g-label" htmlFor="ot-detalle">Detalle</label>
              <textarea id="ot-detalle" value={f.descripcion || ""} onChange={e => set("descripcion", e.target.value)} className="g-input min-h-[64px]" rows={2} />
              {corregido("descripcion")}
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <label className="g-label" htmlFor="ot-entrega">Fecha de entrega</label>
                <input id="ot-entrega" type="date" value={f.fecha_entrega || ""} onChange={e => set("fecha_entrega", e.target.value)} className="g-input" />
              </div>
              <div>
                <label className="g-label" htmlFor="ot-cantidad">Cantidad</label>
                <input id="ot-cantidad" value={f.cantidad ?? ""} onChange={e => set("cantidad", e.target.value)} className="g-input" inputMode="decimal" />
              </div>
            </div>
            {corregido("fecha_entrega")}
            {corregido("cantidad")}
          </>
        )}
        <div className="mb-3">
          <label className="g-label" htmlFor="ot-modulos">Total de módulos</label>
          <input id="ot-modulos" value={f.total_modulos ?? ""} onChange={e => set("total_modulos", e.target.value)} className="g-input" inputMode="numeric" placeholder="Ej: 12 (si viene en la planilla, se completa solo)" />
          {!modulosValido && <div className="text-xs text-gypi-red mt-1">Un número entero, sin decimales.</div>}
          {corregido("total_modulos")}
        </div>
        <div className="mb-5">
          <label className="g-label">División</label>
          <select aria-label="División" value={f.division || ""} onChange={e => set("division", e.target.value)} className="g-input cursor-pointer">
            {divisiones.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          {corregido("division")}
        </div>
        {corregido("terminado_planilla") && <div className="mb-5">{corregido("terminado_planilla")}</div>}

        <button
          onClick={() => onSave(f)}
          disabled={!valid || saving}
          className={`w-full py-3.5 rounded-xl border-none text-[15px] font-bold font-heading cursor-pointer ${valid && !saving ? "bg-gypi-green text-black" : "bg-gypi-surface text-gypi-mute cursor-default"}`}
        >
          {saving ? "Guardando..." : editando ? "Guardar cambios" : "Crear OT"}
        </button>
      </div>
    </div>
  );
}

/** "Corregido en Gypi · la planilla dice X · Volver a la planilla" debajo de un dato. */
function MarcaCorregido({ campo, correccion, onVolver, saving }) {
  return (
    <div className="mt-1 text-xs text-gypi-cyan flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>✏ {campo === "terminado_planilla" ? `Terminada: ${textoDatoOt(campo, correccion.valor)} (corregido en Gypi)` : "Corregido en Gypi"}</span>
      <span className="text-gypi-dim">La planilla dice: {textoDatoOt(campo, correccion.planilla)}</span>
      {onVolver && (
        <button type="button" onClick={onVolver} disabled={saving} className="bg-transparent border-none p-0 text-xs font-bold text-gypi-cyan underline cursor-pointer">
          Volver a la planilla
        </button>
      )}
    </div>
  );
}

/* ═══ MODAL CSV PREVIEW ═══ */
export function ModalCSVPreview({ filas, onClose, onConfirm, saving, progreso }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-200 flex items-end justify-center">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] p-[20px_18px_30px] max-h-[85vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" />
        <h3 className="m-0 mb-1.5 font-heading text-lg font-bold text-gypi-text">Vista previa CSV</h3>
        <p className="text-xs text-gypi-dim mb-3.5">{filas.length} OT detectadas. Revisá y confirmá.</p>

        <div className="max-h-80 overflow-y-auto mb-3.5 border border-gypi-border rounded-[10px]">
          {filas.slice(0, 50).map((r, i) => (
            <div key={i} className={`p-2.5 text-xs ${i < Math.min(filas.length, 50) - 1 ? "border-b border-gypi-border" : ""}`}>
              <div className="flex gap-2 items-center">
                <span className="font-mono font-bold text-gypi-amber-ink min-w-[60px]">{r.ot}</span>
                <NombreOt proyecto={r} sinCodigo truncar className="flex-1 text-gypi-text" />
                {r.division && <Tag color={CYAN}>{r.division}</Tag>}
              </div>
            </div>
          ))}
          {filas.length > 50 && <div className="p-2.5 text-center text-xs text-gypi-mute">+ {filas.length - 50} más</div>}
        </div>

        {saving && progreso && <div className="p-2.5 bg-gypi-amber/10 text-gypi-amber-ink rounded-[10px] text-xs mb-2.5 text-center">{progreso}</div>}

        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving} className="g-btn g-btn-secondary flex-1">Cancelar</button>
          <button
            onClick={onConfirm}
            disabled={saving}
            className={`flex-2 py-3 rounded-xl border-none text-sm font-bold cursor-pointer ${saving ? "bg-gypi-surface text-gypi-dim cursor-default" : "bg-gypi-green text-black"}`}
          >
            {saving ? "Importando..." : `Importar ${filas.length} OT`}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ═══ COMPONENTE PRINCIPAL ═══ */
// vistaInicial / ganttTipo: abrir directo una vista o un tipo de Gantt
// (lo usaba la pestaña Instalaciones, sacada el 23/11)

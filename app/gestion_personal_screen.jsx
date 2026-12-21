import { useState, useEffect, useCallback, useRef } from "react";
import { sb, apiFetch } from "./lib/supabase";
import { imprimirTarjetas, linkPersonal } from "./lib/tarjetasQR";
import { activarKiosco } from "./lib/kioscoCliente";
import { Tag, Chip, FilaDeslizable } from "./components/ui";
import { getDivisionesConSinAsignar } from "./lib/constants";
import { useAuth } from "./context/AuthContext";
import { nombreRol } from "./lib/textos";
import { ordenarPlantas, nombrePlanta } from "./lib/plantas";
import { useToast } from "./components/ui/Toast";
import { useConfirm } from "./components/ui/ConfirmDialog";
import { useEscape } from "./hooks/useEscape";
import { tieneModulo } from "./lib/modulos";
import { leToca } from "./lib/mantenimiento";
import { puestosPlanta } from "./lib/cargaPlanta";
import MatrizPolivalencia from "./components/MatrizPolivalencia";
import MatrizGrados from "./components/MatrizGrados";
import { gradosEnPlanta } from "./lib/polivalencia";
import { etapasDePlanta } from "./lib/etapasProduccion";
import { normalizarParametros } from "./lib/planificacion";
import CargarVacaciones from "./components/CargarVacaciones";
import { AREAS_VIEJAS, PUESTOS_PERSONA, catalogoPorArea, datosDelPuesto, lugarLibre, nombreArea, pasarPlantaACatalogo, plantaDePuestos, sugeridosPorMatriz, textoNivel, textoPlanta, textoPuestos } from "./lib/puestosTrabajo";

// "Le toca: SEC-01, CNC-01, AB123CD" (parte 34): lo que tiene a cargo como
// responsable o suplente. Se asigna desde Mantenimiento.
function LeToca({ empleadoId }) {
  const [lista, setLista] = useState(null);
  useEffect(() => {
    if (!empleadoId) return;
    let vivo = true;
    Promise.all([
      sb.get("vehiculos?activo=eq.true&select=id,patente,activo,mant_responsable_id,mant_suplente_id").catch(() => []),
      sb.get("maquinas?activo=eq.true&select=id,codigo,activo,responsable_id,suplente_id").catch(() => []),
    ]).then(([vehiculos, maquinas]) => { if (vivo) setLista(leToca(empleadoId, { vehiculos: vehiculos || [], maquinas: maquinas || [] })); });
    return () => { vivo = false; };
  }, [empleadoId]);
  if (!lista?.length) return null;
  return <div className="text-xs text-gypi-text mt-1">Le toca: {lista.join(", ")}</div>;
}

const ROLES = ["operativo", "gerencial", "administrativo"];
// Sin catálogo de puestos (migración 249) siguen las 4 áreas de siempre; con
// catálogo, las áreas de Más → Configuración → Puestos de trabajo
const AREAS = AREAS_VIEJAS;

const AMBER = "var(--color-empresa-primary, #F97316)";
const GREEN = "#16A34A";
const RED   = "#DC2626";
const CYAN  = "#0891B2";

/* ═══ PARSER CSV GENÉRICO ═══ */
function parseEmpleadosCSV(text) {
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
  const iNombre = headers.findIndex(h => h.includes("nombre"));
  const iLegajo = headers.findIndex(h => h.includes("legajo") || h.includes("dni"));
  const iDiv = headers.findIndex(h => h.includes("division") || h.includes("división"));
  const iRol = headers.findIndex(h => h.includes("rol"));
  const iArea = headers.findIndex(h => h.includes("area") || h.includes("área"));
  const iPuesto = headers.findIndex(h => h.includes("puesto"));
  const iEmail = headers.findIndex(h => h.includes("email") || h.includes("correo"));
  if (iNombre < 0) return [];
  return lines.slice(1).map(line => {
    const c = parseRow(line);
    return {
      nombre: c[iNombre] || "",
      legajo: iLegajo >= 0 ? c[iLegajo] || "" : "",
      division: iDiv >= 0 ? c[iDiv] || "" : "",
      rol: iRol >= 0 ? c[iRol] || "operativo" : "operativo",
      area: iArea >= 0 ? c[iArea] || "produccion" : "produccion",
      email: iEmail >= 0 ? c[iEmail] || "" : "",
      puesto: iPuesto >= 0 ? c[iPuesto] || "" : "",
    };
  }).filter(r => r.nombre.length > 2);
}

function capitalizarNombre(str) {
  return str.split(" ").filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}
function generarApodo(nombre) {
  const p = nombre.split(" ").filter(Boolean);
  return p.length >= 2 ? p[1] : p[0];
}
function legajoProvisorio() {
  return Math.floor(Date.now() / 1000) % 900000 + 100000;
}

/* ═══ MODAL EMPLEADO ═══ */
function ModalEmpleado({ mode, initialData, divisiones, onClose, onSave, saving, rolesPermitidos = ROLES, puedeMarcarSupervisor = false, plantas = [], puestos = puestosPlanta(), catalogo = null, procesos = [], conPuestoId = false, grados = null, gradosPuesto = null }) {
  useEscape(onClose);
  // Alta con catálogo: el área por defecto es Producción del catálogo (antes, "produccion")
  // Con la 252, el 2° y 3° también son del catálogo; lo que ya tenía en la
  // planta se propone como puesto del catálogo de esa etapa
  const conTresPuestos = conPuestoId && (catalogo?.puestos?.length ?? 0) > 0 && initialData.puesto_2_id !== undefined;
  const [form, setForm] = useState(() => {
    const activas = (catalogo?.areas || []).filter((a) => a.activa !== false);
    const base = conTresPuestos ? { ...initialData, ...pasarPlantaACatalogo(initialData, catalogo.puestos, procesos, puestos) } : initialData;
    if (base.area || !activas.length) return base;
    return { ...base, area: (activas.find((a) => /^producci/i.test(a.nombre)) || activas[0]).nombre };
  });
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));
  // Puesto principal (puestos de trabajo, parte 2, migración 250): al elegirlo,
  // el área sale del puesto y, en Producción, también el puesto de la planta
  const conCatalogo = conPuestoId && (catalogo?.puestos?.length ?? 0) > 0;
  const areasCatalogo = (catalogo?.areas || []).filter((a) => a.activa !== false);
  const puestoElegido = conCatalogo ? catalogo.puestos.find((p) => p.id === form.puesto_id) || null : null;
  const sugeridos = conTresPuestos ? sugeridosPorMatriz(form, gradosPuesto, catalogo.puestos) : [];
  const libre = lugarLibre(form);
  const nivelElegido = puestoElegido ? (catalogo.niveles || []).find((n) => n.id === puestoElegido.nivel_id) : null;
  const jefeElegido = puestoElegido?.reporta_a ? catalogo.puestos.find((p) => p.id === puestoElegido.reporta_a) : null;
  const elegirPuesto = (id) => {
    const puesto = catalogo.puestos.find((p) => p.id === id) || null;
    const datos = datosDelPuesto(puesto, { areas: catalogo.areas, procesos, puestosPlanta: puestos });
    setForm((p) => {
      const n = { ...p, puesto_id: id || null };
      if (datos.area) n.area = datos.area;
      // El puesto de la planta y las marcas solo donde la ficha los tiene
      if (datos.puesto_planta && p.puesto_planta !== undefined && (p.rol || "operativo") === "operativo") n.puesto_planta = datos.puesto_planta;
      if (datos.es_instalador && p.es_instalador !== undefined) n.es_instalador = true;
      if (datos.es_mantenimiento && p.es_mantenimiento !== undefined) n.es_mantenimiento = true;
      return n;
    });
  };
  const opcionesArea = areasCatalogo.length ? areasCatalogo.map((a) => a.nombre) : AREAS;
  const valid = form.nombre?.trim();
  const titulo = mode === "alta" ? "Alta de empleado" : "Editar empleado";
  const btnLabel = mode === "editar" ? "Guardar cambios" : "Dar de alta";
  const btnColor = mode === "editar" ? AMBER : GREEN;

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={titulo}>
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] max-h-[85vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-4 font-heading text-lg font-bold text-gypi-text">{titulo}</h3>

        {[["Nombre completo", "nombre"], ["Legajo / DNI", "legajo"], ["Apodo", "apodo"], ["Email", "email"]].map(([label, key]) => {
          // El legajo identifica las fichadas históricas — no se edita una vez creado.
          const bloqueado = key === "legajo" && mode === "editar";
          return (
            <div key={key} className="mb-3">
              <label className="g-label block mb-1.5">{label}{bloqueado ? " (no editable)" : ""}</label>
              <input aria-label={label} value={form[key] || ""} onChange={e => set(key, e.target.value)} disabled={bloqueado} placeholder={key === "legajo" ? "Opcional — se asigna uno provisorio" : ""} className="g-input" style={bloqueado ? { opacity: 0.5, cursor: "not-allowed" } : undefined} />
            </div>
          );
        })}

        {conTresPuestos && (
          <div className="mb-3 p-3 rounded-[10px] bg-gypi-surface border border-gypi-border">
            {PUESTOS_PERSONA.map(({ campo, nombre }) => (campo === "puesto_id" || form.puesto_id) && (
              <div key={campo} className="mb-2">
                <label htmlFor={`emp-${campo}`} className="g-label block mb-1.5">{nombre}</label>
                <select id={`emp-${campo}`} value={form[campo] || ""} onChange={e => (campo === "puesto_id" ? elegirPuesto(e.target.value) : set(campo, e.target.value || null))} className="g-input cursor-pointer text-[13px] w-full">
                  <option value="">{campo === "puesto_id" ? "Sin puesto" : "Ninguno"}</option>
                  {catalogoPorArea(catalogo).map((g) => {
                    const otros = PUESTOS_PERSONA.filter((x) => x.campo !== campo).map((x) => form[x.campo]);
                    const lista = g.puestos.filter((p) => (p.activo !== false || p.id === form[campo]) && !otros.includes(p.id));
                    if (!lista.length) return null;
                    return (
                      <optgroup key={g.area?.id || "sin-area"} label={g.area?.nombre || "Sin área"}>
                        {lista.map((p) => <option key={p.id} value={p.id}>{p.nombre}{gradosPuesto?.has(p.id) ? ` · grado ${gradosPuesto.get(p.id)}` : ""}</option>)}
                      </optgroup>
                    );
                  })}
                </select>
              </div>
            ))}
            {/* Puestos en planta, parte 4: la matriz sugiere el 2° y el 3° (grado 2 o 3) */}
            {form.puesto_id && sugeridos.length > 0 && (
              <div className="mb-2">
                <div className="text-xs text-gypi-text mb-1">Según la matriz de polivalencia también sabe hacer:</div>
                <div className="flex flex-wrap gap-1.5">
                  {sugeridos.slice(0, 6).map(({ puesto, grado }) => (
                    <Chip key={puesto.id} disabled={!libre} onClick={() => libre && set(libre, puesto.id)} aria-label={`Poner ${puesto.nombre} de ${libre === "puesto_2_id" ? "2°" : "3°"}`}>
                      {libre ? "＋ " : ""}{puesto.nombre} · grado {grado}
                    </Chip>
                  ))}
                </div>
                {!libre && <div className="text-xs text-gypi-dim mt-1">El 2° y el 3° ya están elegidos: cambialos arriba si querés usar uno de estos.</div>}
              </div>
            )}
            <div className="text-xs text-gypi-dim mt-1">
              {puestoElegido ? `${textoNivel(nivelElegido)}${jefeElegido ? ` · reporta a ${jefeElegido.nombre}` : ""}. El área sale del puesto principal.` : "Los puestos se arman en Más → Configuración → Puestos de trabajo."}
              {" "}Puede tener puestos de cualquier área a la vez (por ejemplo, Gerente de Operaciones y de 2° Asamblea de Socios, o de 2° Chofer).
            </div>
            {(form.rol || "operativo") === "operativo" && (
              <div role="status" className="text-xs text-gypi-text mt-1.5">
                {form.puesto_id
                  ? textoPlanta(plantaDePuestos(form, catalogo.puestos, procesos, puestos), puestos)
                  : "Sin puesto: en Planificación y Balanceo hace de todo (cuenta en Armado)."}
                {" "}Trabaja en su puesto principal; si ahí sobra gente pasa al secundario y después al terciario.
              </div>
            )}
          </div>
        )}

        {conCatalogo && !conTresPuestos && (
          <div className="mb-3">
            <label htmlFor="emp-puesto" className="g-label block mb-1.5">Puesto</label>
            <select id="emp-puesto" value={form.puesto_id || ""} onChange={e => elegirPuesto(e.target.value)} className="g-input cursor-pointer text-[13px]">
              <option value="">Sin puesto</option>
              {catalogoPorArea(catalogo).map((g) => {
                const lista = g.puestos.filter((p) => p.activo !== false || p.id === form.puesto_id);
                if (!lista.length) return null;
                return (
                  <optgroup key={g.area?.id || "sin-area"} label={g.area?.nombre || "Sin área"}>
                    {lista.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </optgroup>
                );
              })}
            </select>
            <div className="text-xs text-gypi-dim mt-1">
              {puestoElegido
                ? `${textoNivel(nivelElegido)}${jefeElegido ? ` · reporta a ${jefeElegido.nombre}` : ""}. El área sale del puesto${puestoElegido.etapa_codigo ? " y también el puesto en la planta" : ""}.`
                : "Los puestos se arman en Más → Configuración → Puestos de trabajo."}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 mb-3">
          <div>
            <label className="g-label block mb-1.5">Área</label>
            <select aria-label="Área" value={form.area || "produccion"} onChange={e => set("area", e.target.value)} disabled={!!puestoElegido?.area_id} className="g-input cursor-pointer text-[13px]">
              {opcionesArea.map(a => <option key={a} value={a}>{nombreArea(a)}</option>)}
              {/* El área que tiene hoy, aunque ya no esté en la lista (una vieja o una desactivada) */}
              {!opcionesArea.includes(form.area || "produccion") && <option value={form.area || "produccion"}>{nombreArea(form.area || "produccion")}</option>}
            </select>
          </div>
          <div>
            <label className="g-label block mb-1.5">Division</label>
            <select aria-label="Division" value={form.division || ""} onChange={e => set("division", e.target.value)} className="g-input cursor-pointer text-[13px]">
              {divisiones.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </div>
        </div>

        {/* Planta (ítem 36): solo se pregunta cuando la empresa tiene más de una */}
        {plantas.length > 1 && (
          <div className="mb-3">
            <label htmlFor="empleado-planta" className="g-label block mb-1.5">¿En qué planta trabaja?</label>
            <select id="empleado-planta" value={form.planta_id || plantas[0].id} onChange={e => set("planta_id", e.target.value)} className="g-input cursor-pointer text-[13px]">
              {plantas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
        )}

        <div className="mb-5">
          <label className="g-label block mb-1.5">Rol</label>
          <div className="flex gap-1.5">
            {rolesPermitidos.map(r => (
              <button key={r} onClick={() => set("rol", r)} className="flex-1 py-[9px] rounded-[10px] border-none cursor-pointer text-xs font-bold font-body" style={{ background: form.rol === r ? `color-mix(in srgb, ${AMBER} 13%, transparent)` : "var(--color-surface)", color: form.rol === r ? AMBER : "var(--color-text-dim)" }}>{nombreRol(r)}</button>
            ))}
          </div>
        </div>

        {/* Supervisor (columna solo_su_division, 075): solo el dueño lo marca.
            Desde el 05/11 puede lo mismo que el dueño. Si la migración 075 no
            se corrió, el dato no viene y la casilla no aparece. */}
        {mode === "editar" && puedeMarcarSupervisor && form.rol === "administrativo" && initialData.solo_su_division !== undefined && (
          <div className="mb-4 p-3 rounded-[10px] bg-gypi-surface border border-gypi-border">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={!!form.solo_su_division} onChange={e => set("solo_su_division", e.target.checked)} className="w-[18px] h-[18px] mt-0.5" />
              <div>
                <div className="text-[13px] font-bold text-gypi-text">Es supervisor de su división</div>
                <div className="text-xs text-gypi-dim mt-0.5">Puede ver y cambiar lo mismo que el dueño, también la planificación (menos el pago del plan). Recibe los avisos de fin de proceso de su división.</div>
              </div>
            </label>
          </div>
        )}

        {/* Instalador (parte 24): ve la pestaña Instalaciones. Si la migración 116
            no se corrió, el dato no viene y la casilla no aparece. */}
        {mode === "editar" && initialData.es_instalador !== undefined && (
          <div className="mb-4 p-3 rounded-[10px] bg-gypi-surface border border-gypi-border">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={!!form.es_instalador} onChange={e => set("es_instalador", e.target.checked)} className="w-[18px] h-[18px] mt-0.5" />
              <div>
                <div className="text-[13px] font-bold text-gypi-text">Es instalador</div>
                <div className="text-xs text-gypi-dim mt-0.5">Va a ver la pestaña Instalaciones para dejar el reporte del día.</div>
              </div>
            </label>
          </div>
        )}

        {/* Puesto en la planta (migración 140): para planificar Armado con varios
            armadores. "Otra línea" (por ejemplo Puertas) no cuenta en la
            planificación. Sin la migración el dato no viene y no aparece. */}
        {mode === "editar" && !conTresPuestos && initialData.puesto_planta !== undefined && (form.rol || "operativo") === "operativo" && (
          <div className="mb-4 p-3 rounded-[10px] bg-gypi-surface border border-gypi-border">
            <label htmlFor="emp-puesto-planta" className="text-[13px] font-bold text-gypi-text block mb-1">Puesto en la planta{initialData.puesto_planta_2 !== undefined ? " (primario)" : ""}</label>
            <select id="emp-puesto-planta" className="g-input w-full" value={form.puesto_planta || ""} onChange={e => set("puesto_planta", e.target.value || null)}>
              <option value="">Sin puesto (hace de todo)</option>
              {puestos.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.fuera ? " (no se planifica)" : ""}</option>)}
              {/* Un puesto que ya no está en la línea (una etapa que se sacó): se ve, para poder cambiarlo */}
              {form.puesto_planta && !puestos.some((p) => p.id === form.puesto_planta) && <option value={form.puesto_planta}>{form.puesto_planta} (ya no está en la línea)</option>}
            </select>
            <div className="text-xs text-gypi-dim mt-1">Se usa en Producción → Planificación y Balanceo para saber cuánta gente hay en cada etapa. Los de otra línea no cuentan, y tampoco los de una etapa que no se planifica (salvo que su 2° o 3° puesto sí se planifique). Un instalador cuenta en su puesto o, sin puesto, en Instalación si se planifica.</div>
            {/* 2° y 3° puesto (migración 236, Tadeo 10/12): si en su máquina sobra
                gente, pasa al secundario y, si ahí tampoco hace falta, al terciario */}
            {initialData.puesto_planta_2 !== undefined && form.puesto_planta && form.puesto_planta !== "otra_linea" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                {[["puesto_planta_2", "Puesto secundario"], ["puesto_planta_3", "Puesto terciario"]].map(([campo, label]) => (
                  <div key={campo}>
                    <label htmlFor={`emp-${campo}`} className="text-xs font-bold text-gypi-text block mb-1">{label}</label>
                    <select id={`emp-${campo}`} className="g-input w-full" value={form[campo] || ""} onChange={e => set(campo, e.target.value || null)}>
                      <option value="">Ninguno</option>
                      {puestos.filter((p) => p.id !== "otra_linea" && p.id !== form.puesto_planta).map((p) => <option key={p.id} value={p.id}>{p.nombre}{grados?.has(p.id) ? ` · grado ${grados.get(p.id)}` : ""}{p.fuera ? " (no se planifica)" : ""}</option>)}
                      {form[campo] && !puestos.some((p) => p.id === form[campo]) && <option value={form[campo]}>{form[campo]} (ya no está en la línea)</option>}
                    </select>
                  </div>
                ))}
                {grados && (
                  <div className="text-xs text-gypi-text sm:col-span-2">
                    {[...grados].filter(([id, g]) => g >= 2 && id !== form.puesto_planta).length
                      ? `Según la matriz de polivalencia sabe hacer solo: ${[...grados].filter(([id, g]) => g >= 2 && id !== form.puesto_planta).map(([id, g]) => `${puestos.find((p) => p.id === id)?.nombre || id} (grado ${g})`).join(", ")}.`
                      : "En la matriz de polivalencia no tiene otro puesto de la planta con grado 2 o más."}
                  </div>
                )}
                <div className="text-xs text-gypi-dim sm:col-span-2">Trabaja en su puesto primario. Solo si ahí sobra gente (por ejemplo 2 CNC y 3 operarios de CNC, o más armadores de los que entran en Armado) pasa al secundario y, si ahí no hay lugar, al terciario.</div>
              </div>
            )}
          </div>
        )}

        {/* Responsable de mantenimiento (parte 34): ve "Mi mantenimiento" en su
            Inicio. Sin la migración 133 el dato no viene y la casilla no aparece. */}
        {mode === "editar" && initialData.es_mantenimiento !== undefined && (
          <div className="mb-4 p-3 rounded-[10px] bg-gypi-surface border border-gypi-border">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={!!form.es_mantenimiento} onChange={e => set("es_mantenimiento", e.target.checked)} className="w-[18px] h-[18px] mt-0.5" />
              <div>
                <div className="text-[13px] font-bold text-gypi-text">Responsable de mantenimiento</div>
                <div className="text-xs text-gypi-dim mt-0.5">Se lo puede elegir en Mantenimiento como responsable o suplente de vehículos y máquinas, y ve "Mi mantenimiento" en su Inicio.</div>
                <LeToca empleadoId={initialData.id} />
              </div>
            </label>
          </div>
        )}

        {mode === "alta" && (
          <div className="mb-4 p-3 rounded-[10px]" style={{ background: `${CYAN}10`, border: `1px solid ${CYAN}30` }}>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={!!form.pre_cargado} onChange={e => set("pre_cargado", e.target.checked)} className="w-[18px] h-[18px] mt-0.5" style={{ accentColor: CYAN }} />
              <div>
                <div className="text-[13px] font-bold text-gypi-text">Pre-cargar (pendiente de activacion)</div>
                <div className="text-xs text-gypi-dim mt-0.5">El empleado activa su cuenta con el link de invitacion.</div>
              </div>
            </label>
          </div>
        )}

        <button onClick={() => onSave(form)} disabled={!valid || saving} className="w-full py-3.5 rounded-xl border-none text-[15px] font-bold font-heading" style={{ background: valid && !saving ? btnColor : "var(--color-surface)", color: valid && !saving ? "#000" : "var(--color-text-muted)", cursor: valid && !saving ? "pointer" : "default" }}>
          {saving ? "Guardando..." : btnLabel}
        </button>
      </div>
    </div>
  );
}

/* ═══ MODAL CSV PREVIEW ═══ */
function ModalCSVPreview({ filas, divisiones, onClose, onConfirm, saving, progreso }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Vista previa CSV">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] max-h-[85vh] overflow-y-auto border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">Vista previa CSV</h3>
        <p className="text-xs text-gypi-dim mb-3.5">{filas.length} empleados detectados. Revisá y confirmá.</p>

        <div className="max-h-[320px] overflow-y-auto mb-3.5 border border-gypi-border rounded-[10px]">
          {filas.slice(0, 100).map((r, i) => {
            const divInfo = divisiones.find(d => d.id === r.division);
            const sinLegajo = !/^\d+$/.test(String(r.legajo || "").trim());
            return (
              <div key={i} className="p-2.5 text-xs" style={{ borderBottom: i < Math.min(filas.length, 100) - 1 ? "1px solid var(--color-border)" : "none" }}>
                <div className="flex gap-2 items-center">
                  <span className="font-mono font-bold min-w-[60px] text-xs" style={{ color: sinLegajo ? RED : GREEN }}>{r.legajo || "sin legajo"}</span>
                  <span className="flex-1 text-gypi-text truncate">{capitalizarNombre(r.nombre)}</span>
                  {divInfo && r.division && <Tag color={divInfo.color || CYAN}>{divInfo.label}</Tag>}
                  {sinLegajo && <Tag color={RED}>sin legajo</Tag>}
                </div>
              </div>
            );
          })}
          {filas.length > 100 && <div className="p-2.5 text-center text-xs text-gypi-mute">+ {filas.length - 100} mas</div>}
        </div>

        {saving && progreso && <div className="p-2.5 rounded-[10px] text-xs mb-2.5 text-center" style={{ background: `color-mix(in srgb, ${AMBER} 8%, transparent)`, color: AMBER }}>{progreso}</div>}

        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving} className="g-btn g-btn-secondary flex-1" style={{ cursor: saving ? "default" : "pointer" }}>Cancelar</button>
          <button onClick={onConfirm} disabled={saving} className="flex-[2] py-3 rounded-xl border-none text-sm font-bold" style={{ background: saving ? "var(--color-surface)" : GREEN, color: saving ? "var(--color-text-dim)" : "#000", cursor: saving ? "default" : "pointer" }}>
            {saving ? "Importando..." : `Importar ${filas.length} empleados`}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ═══ MODAL CONFIRMAR BAJA ═══ */
function ModalConfirmarBaja({ empleado, onClose, onConfirm, saving }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Confirmar baja de empleado">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-2 font-heading text-lg font-bold text-gypi-text">Confirmar baja</h3>
        <p className="text-sm text-gypi-dim mb-4">
          Dar de baja a <strong className="text-gypi-text">{empleado.nombre}</strong> (L-{empleado.legajo})? Se desactivara su cuenta y no podra fichar.
        </p>
        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving} className="g-btn g-btn-secondary flex-1" style={{ cursor: saving ? "default" : "pointer" }}>Cancelar</button>
          <button onClick={onConfirm} disabled={saving} className="flex-[2] py-3 rounded-xl border-none text-sm font-bold" style={{ background: saving ? "var(--color-surface)" : RED, color: saving ? "var(--color-text-dim)" : "#fff", cursor: saving ? "default" : "pointer" }}>
            {saving ? "Procesando..." : "Dar de baja"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ═══ MODAL CÓDIGOS DE ACCESO ═══ */
// Muestra los códigos de activación recién generados. Se ven UNA sola vez:
// el servidor guarda solo el hash. El empleado los usa en /{slug}/unirse.
function textoCodigo(c, vigencia) {
  return `Hola ${c.nombre}! Para entrar a Gypi abrí este link y elegí tu PIN o tu contraseña: ${c.link || ""}\nTu código: ${c.codigo} (vence en ${vigencia} días)`;
}

function ModalCodigos({ codigos, vigencia, empresa, onClose }) {
  useEscape(onClose);
  const [copiado, setCopiado] = useState(null);
  const copiar = (clave, texto) => {
    navigator.clipboard?.writeText(texto).then(() => {
      setCopiado(clave);
      setTimeout(() => setCopiado(null), 2000);
    }).catch(() => {});
  };
  const todos = codigos.map(c => `${c.legajo} · ${c.nombre} · ${c.codigo}${c.link ? ` · ${c.link}` : ""}`).join("\n");
  const [errorQR, setErrorQR] = useState("");
  // Tarjetas con el QR del link de activación (ítem 18): escanear = abrir el link con el código
  const conLink = codigos.filter(c => c.link);
  const imprimirQR = () => {
    setErrorQR("");
    imprimirTarjetas({
      titulo: "Códigos de acceso",
      empresa: empresa?.nombre_corto || empresa?.nombre || "",
      tarjetas: conLink.map(c => ({
        nombre: c.nombre,
        detalle: `Legajo ${c.legajo} · Código ${c.codigo}`,
        link: c.link,
        pie: `Escaneá con la cámara del celular y elegí tu PIN de 4 números. Sirve una vez y vence en ${vigencia} días.`,
      })),
    }).catch(e => setErrorQR(e.message));
  };
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Códigos de acceso">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] max-h-[85dvh] overflow-y-auto bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-2 font-heading text-lg font-bold text-gypi-text">
          {codigos.length === 1 ? "Código de acceso" : `Códigos de acceso (${codigos.length})`}
        </h3>
        <p className="text-xs text-gypi-dim mb-3">
          Entregá cada código a su empleado (en mano o por WhatsApp). Con el link y el código elige su PIN de 4 números.
          Sirve una sola vez y vence en {vigencia} días. <b>Anotalos ahora: no se pueden volver a ver</b>; si se pierde, generá uno nuevo.
        </p>
        <div className="flex flex-col gap-2 mb-3">
          {codigos.map((c, i) => (
            <div key={`${c.legajo}-${i}`} className="bg-gypi-surface border border-gypi-border rounded-[10px] p-3">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-gypi-dim truncate">{c.legajo} · {c.nombre}</div>
                  <div className="font-mono text-lg font-bold tracking-[0.15em] text-gypi-text">{c.codigo}</div>
                </div>
                <button onClick={() => copiar(i, textoCodigo(c, vigencia))} className="px-3 py-1.5 rounded-lg border-none text-xs font-bold cursor-pointer" style={{ background: copiado === i ? "rgba(22,163,74,0.10)" : `${CYAN}22`, color: copiado === i ? GREEN : CYAN }}>
                  {copiado === i ? "Copiado" : "Copiar"}
                </button>
                <a href={`https://wa.me/?text=${encodeURIComponent(textoCodigo(c, vigencia))}`} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg text-xs font-bold no-underline" style={{ background: "rgba(22,163,74,0.10)", color: GREEN }}>
                  WhatsApp
                </a>
              </div>
            </div>
          ))}
        </div>
        {conLink.length > 0 && (
          <button onClick={imprimirQR} className="g-btn g-btn-secondary w-full mb-2">
            {conLink.length === 1 ? "Imprimir tarjeta con QR" : `Imprimir tarjetas con QR (${conLink.length})`}
          </button>
        )}
        {errorQR && <div role="alert" className="text-xs text-gypi-red mb-2">{errorQR}</div>}
        {codigos.length > 1 && (
          <button onClick={() => copiar("todos", todos)} className="g-btn g-btn-secondary w-full mb-2">
            {copiado === "todos" ? "Copiados" : "Copiar todos"}
          </button>
        )}
        <button onClick={onClose} className="g-btn g-btn-secondary w-full">Cerrar</button>
      </div>
    </div>
  );
}

/* ═══ MAIN COMPONENT ═══ */
/* ═══ MODAL PIN ASIGNADO (reforma UX R6) ═══ */
// Administración le da un PIN al operario: con su legajo y este PIN ficha en el
// kiosco o entra desde cualquier celular. Se ve una sola vez.
function ModalPin({ datos, empresa, onClose }) {
  useEscape(onClose);
  const [errorQR, setErrorQR] = useState("");
  const imprimir = () => {
    setErrorQR("");
    imprimirTarjetas({
      titulo: "Acceso a Gypi",
      empresa: empresa?.nombre_corto || empresa?.nombre || "",
      tarjetas: [{
        nombre: datos.nombre,
        detalle: `Legajo ${datos.legajo} · PIN ${datos.pin}`,
        link: linkPersonal(window.location.origin, empresa?.slug || "", datos.legajo),
        pie: "Escaneá con el celular o usá el kiosco: legajo + PIN. Guardá esta tarjeta y no la compartas.",
      }],
    }).catch(e => setErrorQR(e.message));
  };
  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="PIN nuevo">
      <div onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-[460px] bg-gypi-bg rounded-t-[20px] px-[18px] pt-5 pb-[30px] border border-gypi-border">
        <div className="w-9 h-1 rounded-sm bg-gypi-mute mx-auto mb-4" aria-hidden="true" />
        <h3 className="m-0 mb-1 font-heading text-lg font-bold text-gypi-text">PIN de {datos.nombre}</h3>
        <p className="text-[13px] text-gypi-dim mt-0 mb-4">Legajo {datos.legajo}</p>
        <div className="text-center font-mono text-[44px] font-bold tracking-[0.3em] text-gypi-text bg-gypi-surface border border-gypi-border rounded-2xl py-4 mb-4" aria-label={`PIN ${datos.pin.split("").join(" ")}`}>
          {datos.pin}
        </div>
        <p className="text-[14px] text-gypi-text leading-relaxed mt-0 mb-1">
          Con su <b>legajo y este PIN</b> ficha en el kiosco o entra desde cualquier celular.
        </p>
        <p className="text-[13px] text-gypi-dim leading-relaxed mt-0 mb-4">
          <b>Anotalo o imprimilo ahora: no se vuelve a mostrar.</b> El PIN anterior ya no sirve.
        </p>
        <button onClick={imprimir} className="g-btn g-btn-secondary w-full mb-2">Imprimir tarjeta con QR</button>
        {errorQR && <div role="alert" className="text-xs text-gypi-red mb-2">{errorQR}</div>}
        <button onClick={onClose} className="g-btn g-btn-primary w-full">Listo</button>
      </div>
    </div>
  );
}

export default function GestionPersonalScreen({ empresaId }) {
  const { divisiones: divisionesCtx, usuario: sesion, empresa, plantas: plantasCtx, etapas: etapasCtx } = useAuth();
  const plantas = ordenarPlantas(plantasCtx);
  // Puestos de la planta (Tadeo, 11/12): todas las etapas de Configuración → Etapas, primero las de la línea
  const procesos = etapasDePlanta(etapasCtx || [], normalizarParametros(null), divisionesCtx || []);
  const puestos = puestosPlanta(procesos, etapasCtx || []);
  // Catálogo de puestos de trabajo (migración 249); sin la migración, null
  const [catalogo, setCatalogo] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/puestos").then((r) => r.json().catch(() => ({}))).then((d) => {
      if (vivo && d?.ok) setCatalogo({ areas: d.areas || [], niveles: d.niveles || [], puestos: d.puestos || [] });
    }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  // Un administrativo (o supervisor) no puede crear/asignar rol gerencial (misma regla que /api/empleados)
  const rolesPermitidos = sesion?.rol === "gerencial" ? ROLES : ROLES.filter(r => r !== "gerencial");
  const DIVISIONES = getDivisionesConSinAsignar(divisionesCtx);
  const [empleados, setEmpleados] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filtroDiv, setFiltroDiv] = useState("todas");
  const [filtroRol, setFiltroRol] = useState("todos");
  const [filtroPlanta, setFiltroPlanta] = useState("todas");
  const [filtroEstado, setFiltroEstado] = useState("activos");
  // Filtros y acciones de vez en cuando, plegados para que la lista se vea enseguida
  const [verFiltros, setVerFiltros] = useState(false);
  const [masAcciones, setMasAcciones] = useState(false);
  const [modalAlta, setModalAlta] = useState(null);
  const [modalEditar, setModalEditar] = useState(null);
  const [modalBaja, setModalBaja] = useState(null);
  const [modalCSV, setModalCSV] = useState(null);
  const [modalCodigos, setModalCodigos] = useState(null); // { codigos: [...], vigencia }
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [progresoCSV, setProgresoCSV] = useState("");
  const [csvRawText, setCsvRawText] = useState(null);
  const fileRef = useRef(null);
  const toast = useToast();
  const [confirmar, ConfirmDialog] = useConfirm();
  const [modalPin, setModalPin] = useState(null); // { nombre, legajo, pin }
  const [modalVacaciones, setModalVacaciones] = useState(null); // empleado (Tadeo, 12/12)

  /* ── Cargar empleados ── */
  const cargar = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await sb.get(`empleados?empresa_id=eq.${empresaId}&order=nombre.asc`);
      setEmpleados(data || []);
    } catch (err) {
      console.error("Error cargando empleados:", err);
      setLoadError("No se pudo cargar el personal. Tocá para reintentar.");
    } finally {
      setLoading(false);
    }
  }, [empresaId]);

  useEffect(() => { cargar(); }, [cargar]);
  // Grados de polivalencia (migración 251); null = sin la migración (sigue la matriz de antes)
  const [grados, setGrados] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch("/api/polivalencia").then((r) => r.json().catch(() => ({}))).then((d) => { if (vivo && d?.ok) setGrados(d.filas || []); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  // La columna empleados.puesto_id (migración 250) viene en select=* si se corrió
  const conPuestoId = empleados.some((e) => e && "puesto_id" in e);

  /* ── Filtrado ── */
  // Cuántos filtros cambiaron del valor de siempre: se ve en el botón Filtrar
  const filtrosActivos = [filtroPlanta !== "todas", filtroDiv !== "todas", filtroRol !== "todos", filtroEstado !== "activos"].filter(Boolean).length;

  const filtrados = empleados.filter(e => {
    if (filtroEstado === "activos" && e.activo === false) return false;
    if (filtroEstado === "inactivos" && e.activo !== false) return false;
    if (filtroDiv !== "todas" && e.division !== filtroDiv) return false;
    if (filtroRol !== "todos" && e.rol !== filtroRol) return false;
    if (filtroPlanta !== "todas" && e.planta_id !== filtroPlanta) return false;
    if (search) {
      const q = search.toLowerCase();
      return (e.nombre || "").toLowerCase().includes(q) || String(e.legajo).includes(q) || (e.apodo || "").toLowerCase().includes(q);
    }
    return true;
  });

  /* ── Métricas ── */
  const totalActivos = empleados.filter(e => e.activo !== false).length;
  const totalInactivos = empleados.filter(e => e.activo === false).length;
  const preCargados = empleados.filter(e => e.pre_cargado && e.activo !== false).length;
  const porDiv = {};
  empleados.filter(e => e.activo !== false).forEach(e => {
    const d = e.division || "sin_asignar";
    porDiv[d] = (porDiv[d] || 0) + 1;
  });

  /* ── Tarjetas con QR personal (ítem 18) ── */
  // Escanear abre el ingreso con PIN y el legajo cargado: solo operarios activos de la lista filtrada
  const operariosParaQR = filtrados.filter(e => e.activo !== false && e.rol === "operativo");
  const imprimirQRPersonales = () => {
    if (!empresa?.slug || operariosParaQR.length === 0) return;
    imprimirTarjetas({
      titulo: "Tarjetas de ingreso",
      empresa: empresa.nombre_corto || empresa.nombre || "",
      tarjetas: operariosParaQR.map(e => ({
        nombre: e.nombre,
        detalle: `Legajo ${e.legajo}`,
        link: linkPersonal(window.location.origin, empresa.slug, e.legajo),
        pie: "Escaneá con la cámara y poné tu PIN. ¿Sin PIN? Entrá con tu contraseña y crealo en el inicio.",
      })),
    }).catch(e => toast.error(e.message));
  };

  /* ── Modo kiosco (ítem 19) ── */
  // Este dispositivo pasa a ser un punto de fichaje: se cierra la sesión del
  // gerente acá (si no, cualquiera podría usarla) y se abre el kiosco.
  const activarKioscoAqui = async () => {
    if (!empresa?.slug) return;
    if (!(await confirmar("Este dispositivo va a quedar como kiosco de fichaje y se va a cerrar tu sesión en él. ¿Seguir?", { titulo: "Kiosco de fichaje", boton: "Usar como kiosco" }))) return;
    try {
      await activarKiosco();
      await apiFetch("/api/logout", { method: "POST" }).catch(() => {});
      try { sessionStorage.removeItem("gi-session"); } catch {}
      window.location.href = `/${empresa.slug}/kiosco`;
    } catch (e) {
      toast.error(e.message);
    }
  };

  /* ── Alta ── */
  // Va por POST /api/empleados (no /api/data): hashea la contraseña inicial
  // server-side, valida legajo único (409), respeta el límite del plan,
  // registra auditoría y manda el email de invitación si corresponde.
  const handleAlta = async (form) => {
    setSaving(true);
    try {
      const nombre = capitalizarNombre(form.nombre.trim());
      const res = await apiFetch("/api/empleados", {
        method: "POST",
        body: JSON.stringify({
          nombre,
          apodo: form.apodo?.trim() || generarApodo(nombre),
          legajo: form.legajo?.trim() || String(legajoProvisorio()),
          division: form.division || null,
          rol: form.rol || "operativo",
          area: form.area || "produccion",
          email: form.email?.trim() || null,
          pre_cargado: !!form.pre_cargado,
          ...(conPuestoId && form.puesto_id ? { puesto_id: form.puesto_id } : {}),
          ...(plantas.length > 1 && form.planta_id ? { planta_id: form.planta_id } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalAlta(null);
      if (data.activacion?.codigo) {
        setModalCodigos({
          codigos: [{ nombre: data.nombre, legajo: data.legajo, codigo: data.activacion.codigo, link: data.activacion.link }],
          vigencia: data.activacion.vigencia_dias,
        });
      }
      cargar();
    } catch (err) {
      console.error("Error en alta:", err);
      toast.error("Error al dar de alta: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── Editar ── */
  // PATCH /api/empleados valida pertenencia a la empresa y solo permite
  // cambiar rol a usuarios gerenciales. El legajo no se edita (identifica
  // las fichadas históricas).
  const handleEditar = async (form) => {
    setSaving(true);
    try {
      const nombre = capitalizarNombre(form.nombre.trim());
      const res = await apiFetch(`/api/empleados?id=${encodeURIComponent(form.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          nombre,
          apodo: form.apodo?.trim() || generarApodo(nombre),
          division: form.division || null,
          rol: form.rol || "operativo",
          area: form.area || "produccion",
          email: form.email?.trim() || null,
          ...(plantas.length > 1 && form.planta_id ? { planta_id: form.planta_id } : {}),
          ...(form.puesto_id !== undefined ? { puesto_id: form.puesto_id || null } : {}),
          ...(form.es_instalador !== undefined ? { es_instalador: !!form.es_instalador } : {}),
          ...(form.es_mantenimiento !== undefined ? { es_mantenimiento: !!form.es_mantenimiento } : {}),
          // Con la 252 la etapa de la planta la calcula el servidor desde los puestos; sin puesto, hace de todo
          ...(form.puesto_2_id !== undefined
            ? { puesto_2_id: (form.puesto_id && form.puesto_2_id) || null, puesto_3_id: (form.puesto_id && form.puesto_3_id) || null,
                ...(form.puesto_id ? {} : { puesto_planta: null, puesto_planta_2: null, puesto_planta_3: null }) }
            : {
                ...(form.puesto_planta !== undefined ? { puesto_planta: form.puesto_planta || null } : {}),
                ...(form.puesto_planta_2 !== undefined ? { puesto_planta_2: form.puesto_planta_2 || null } : {}),
                ...(form.puesto_planta_3 !== undefined ? { puesto_planta_3: form.puesto_planta_3 || null } : {}),
              }),
          ...(sesion?.rol === "gerencial" && form.solo_su_division !== undefined
            ? { solo_su_division: form.rol === "administrativo" && !!form.solo_su_division }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalEditar(null);
      cargar();
    } catch (err) {
      console.error("Error editando:", err);
      toast.error("Error al editar: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── Baja ── */
  // DELETE /api/empleados hace el soft-delete con auditoría y bloquea
  // desactivarse a uno mismo.
  const handleBaja = async () => {
    if (!modalBaja) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/empleados?id=${encodeURIComponent(modalBaja.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalBaja(null);
      cargar();
    } catch (err) {
      console.error("Error en baja:", err);
      toast.error("Error al dar de baja: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── CSV import ── */
  const handleCSVFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target.result;
      const filas = parseEmpleadosCSV(text);
      if (filas.length === 0) {
        toast.error("No se encontraron registros válidos en el CSV. Verificá que tenga al menos una columna 'nombre'.");
        return;
      }
      setModalCSV(filas);
      setCsvRawText(text);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleCSVConfirm = async () => {
    if (!csvRawText) return;
    setSaving(true);
    setProgresoCSV(`Importando ${modalCSV.length} empleados...`);
    try {
      const res = await apiFetch("/api/empleados/import-csv", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: csvRawText,
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Error al importar");

      const erroresTxt = data.errors?.length ? ` · ${data.errors.length} con error` : "";
      if (data.errors?.length) console.warn("Errores import CSV empleados:", data.errors);
      if (data.created > 0) {
        toast.success(`${data.created} importados · ${data.skipped} duplicados${erroresTxt}`);
      } else {
        toast.info(`0 importados · ${data.skipped} duplicados${erroresTxt}`);
      }
      if (data.activaciones?.length) {
        setModalCodigos({ codigos: data.activaciones, vigencia: data.vigencia_dias });
      }
    } catch (err) {
      console.error("Error en importación CSV:", err);
      toast.error("Error al importar: " + err.message);
    }
    setProgresoCSV("");
    setModalCSV(null);
    setCsvRawText(null);
    setSaving(false);
    await cargar();
  };

  /* ── Código de acceso ── */
  // Genera un código nuevo (invalida el anterior). Sirve para reenviar la
  // activación o para recuperar el acceso de quien no tiene email.
  // Un administrativo solo puede hacerlo para operativos (lo valida el server).
  const puedeGenerarCodigo = (emp) =>
    emp.id !== sesion?.id && (sesion?.rol === "gerencial" || (emp.rol || "operativo") === "operativo");

  const generarCodigo = async (emp) => {
    setSaving(true);
    try {
      const res = await apiFetch("/api/empleados/activacion", {
        method: "POST",
        body: JSON.stringify({ empleado_id: emp.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setModalCodigos({
        codigos: [{ nombre: data.nombre, legajo: data.legajo, codigo: data.activacion.codigo, link: data.activacion.link }],
        vigencia: data.activacion.vigencia_dias,
      });
    } catch (err) {
      toast.error("No se pudo generar el código: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── PIN asignado por administración (reforma UX R6) ── */
  const puedeDarPin = (emp) => emp.id !== sesion?.id && (emp.rol || "operativo") === "operativo";
  const darPin = async (emp) => {
    const ok = await confirmar(
      `Se genera un PIN nuevo de 4 números para ${emp.nombre}. Si ya tenía uno, deja de servir.`,
      { title: "¿Dar un PIN nuevo?", confirmLabel: "Dar PIN" }
    );
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiFetch("/api/empleados/pin", { method: "POST", body: JSON.stringify({ empleado_id: emp.id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo generar el PIN");
      setModalPin({ nombre: data.nombre, legajo: data.legajo, pin: data.pin });
      cargar();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ── Iniciales avatar ── */
  const iniciales = (nombre) => (nombre || "").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();

  /* ═══ RENDER ═══ */
  return (
    <section aria-label="Equipo" className="font-body flex-1 overflow-y-auto px-[18px] pb-[110px]">
      {/* Métricas */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="g-card text-center">
          <div className="g-overline">Activos</div>
          <div className="font-heading text-[26px] font-bold text-gypi-green mt-0.5">{totalActivos}</div>
        </div>
        <div className="g-card text-center">
          <div className="g-overline">Inactivos</div>
          <div className="font-heading text-[26px] font-bold text-gypi-mute mt-0.5">{totalInactivos}</div>
        </div>
        <div className="g-card text-center">
          <div className="g-overline">Pre-carga</div>
          <div className="font-heading text-[26px] font-bold text-gypi-cyan mt-0.5">{preCargados}</div>
        </div>
      </div>

      {/* H4 del manual (20/12): quién sabe hacer cada puesto */}
      {catalogo && conPuestoId && grados && catalogo.puestos.length > 0
        ? <MatrizGrados empleados={empleados} catalogo={catalogo} filas={grados} onFilas={setGrados} procesos={procesos} puestosPlanta={puestos}
            onMeta={(id, meta) => setCatalogo((c) => ({ ...c, puestos: c.puestos.map((p) => (p.id === id ? { ...p, meta_polivalencia: meta } : p)) }))} />
        : <MatrizPolivalencia empleados={empleados} puestos={puestos} />}

      {/* Buscador y filtros plegados */}
      <div className="flex gap-2 mb-3">
        <label htmlFor="search-personal" className="sr-only">Buscar empleado</label>
        <input
          id="search-personal"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar nombre o legajo"
          className="g-input flex-1 min-w-0"
        />
        <button onClick={() => setVerFiltros(v => !v)} aria-expanded={verFiltros}
          className={`shrink-0 min-h-[48px] px-3.5 rounded-xl border text-[15px] font-semibold cursor-pointer ${filtrosActivos ? "border-gypi-amber bg-gypi-amber/10 text-gypi-amber-ink" : "border-gypi-border bg-transparent text-gypi-text"}`}>
          Filtrar{filtrosActivos ? ` (${filtrosActivos})` : ""}
        </button>
      </div>
      {verFiltros && (
        <div className="mb-3">
        {/* Filtro planta: solo con más de una (ítem 36) */}
        {plantas.length > 1 && (
          <FilaDeslizable role="group" aria-label="Filtrar por planta" activa={filtroPlanta} className="gap-1.5 mb-2 pb-1">
            <Chip active={filtroPlanta === "todas"} onClick={() => setFiltroPlanta("todas")} color={AMBER}>Todas las plantas</Chip>
            {plantas.map(p => (
              <Chip key={p.id} active={filtroPlanta === p.id} onClick={() => setFiltroPlanta(p.id)} color={CYAN}>🏭 {p.nombre}</Chip>
            ))}
          </FilaDeslizable>
        )}

        {/* Filtro división */}
        <FilaDeslizable role="group" aria-label="Filtrar por división" activa={filtroDiv} className="gap-1.5 mb-2 pb-1">
          <Chip active={filtroDiv === "todas"} onClick={() => setFiltroDiv("todas")} color={AMBER}>Todas</Chip>
          {DIVISIONES.map(d => (
            <Chip key={d.id} active={filtroDiv === d.id} onClick={() => setFiltroDiv(d.id)} color={d.color || CYAN}>
              {d.icon ? `${d.icon} ` : ""}{d.label}
            </Chip>
          ))}
        </FilaDeslizable>

        {/* Filtro rol */}
        <FilaDeslizable role="group" aria-label="Filtrar por rol" activa={filtroRol} className="gap-1.5 mb-2 pb-1">
          {[["todos", "Todos", "var(--color-text-dim)"], ...ROLES.map(r => [r, nombreRol(r), AMBER])].map(([key, label, color]) => (
            <Chip key={`rol-${key}`} active={filtroRol === key} onClick={() => setFiltroRol(key)} color={color}>{label}</Chip>
          ))}
        </FilaDeslizable>

        {/* Filtro estado */}
        <FilaDeslizable role="group" aria-label="Filtrar por estado" activa={filtroEstado} className="gap-1.5 pb-1">
          {[["activos", "Activos", GREEN], ["inactivos", "Inactivos", "var(--color-text-muted)"], ["todos", "Todos", "var(--color-text-dim)"]].map(([key, label, color]) => (
            <Chip key={key} active={filtroEstado === key} onClick={() => setFiltroEstado(key)} color={color}>{label}</Chip>
          ))}
        </FilaDeslizable>
        </div>
      )}

      {/* Lo de todos los días a la vista; CSV, tarjetas y kiosco en Más acciones */}
      <div className="flex gap-2 mb-2">
        <button
          onClick={() => setModalAlta({ nombre: "", legajo: "", apodo: "", email: "", division: "", rol: "operativo", area: "produccion", pre_cargado: false })}
          className="flex-1 min-h-[48px] rounded-xl border-none bg-gypi-green/15 text-gypi-green text-[15px] font-bold cursor-pointer"
        >
          + Alta
        </button>
        <button onClick={() => setMasAcciones(v => !v)} aria-expanded={masAcciones}
          className="flex-1 min-h-[48px] rounded-xl border border-gypi-border bg-transparent text-gypi-text text-[15px] font-semibold cursor-pointer">
          ⋯ Más acciones {masAcciones ? "▲" : "▼"}
        </button>
      </div>
      <input ref={fileRef} type="file" accept=".csv" onChange={handleCSVFile} className="hidden" />
      {masAcciones && (
        <div className="flex flex-col gap-2 mb-3">
          <div className="g-card !p-3 flex flex-col gap-2">
            <button onClick={() => fileRef.current?.click()} className="g-btn g-btn-secondary w-full text-[14px] font-bold">
              📤 Importar personas desde un CSV
            </button>
            <div className="text-xs text-gypi-dim">
              Columnas <span className="font-mono">legajo, nombre</span> (obligatorias), <span className="font-mono">division, rol, area, email</span> (opcionales).
            </div>
          </div>
          <button
            onClick={imprimirQRPersonales}
            disabled={operariosParaQR.length === 0 || !empresa?.slug}
            title="Imprimir una tarjeta con QR por operario (los de la lista filtrada)"
            className="g-btn g-btn-secondary w-full text-[14px] font-bold disabled:opacity-50"
          >
            Imprimir tarjetas QR
          </button>
          {/* Sin fichaje (Más → Módulos) no hay kiosco de fichaje */}
          {tieneModulo(empresa, "fichaje") && <div className="g-card !p-3 flex items-center justify-between gap-2">
            <div className="text-xs text-gypi-dim">
              <b className="text-gypi-text">Modo kiosco:</b> usá este dispositivo como punto de fichaje en la entrada (tarjeta QR o legajo + PIN).
            </div>
            <button onClick={activarKioscoAqui} disabled={!empresa?.slug} className="g-btn g-btn-secondary text-xs font-bold font-heading shrink-0 disabled:opacity-50">
              Activar acá
            </button>
          </div>}
        </div>
      )}

      {/* Lista empleados */}
      {loadError ? (
        <button onClick={cargar} className="w-full g-card text-center p-8 cursor-pointer border border-gypi-red/30">
          <div className="text-sm font-bold text-gypi-red">⚠ {loadError}</div>
        </button>
      ) : loading && empleados.length === 0 ? (
        <div className="gypi-dots"><span style={{ background: AMBER }} /><span style={{ background: AMBER }} /><span style={{ background: AMBER }} /></div>
      ) : filtrados.length === 0 ? (
        <div className="g-card text-center p-10">
          <div className="text-[32px] mb-3">👥</div>
          <div className="text-sm font-bold text-gypi-text">Sin resultados</div>
          <div className="text-xs text-gypi-dim mt-1.5">
            {search ? "No se encontraron empleados con ese criterio." : "No hay empleados cargados aún."}
          </div>
        </div>
      ) : (
        <div className="lista-ancha flex flex-col gap-2">
          {filtrados.map(emp => {
            const divInfo = DIVISIONES.find(d => d.id === emp.division);
            const isInactivo = emp.activo === false;
            return (
              <div key={emp.id} className="g-card" style={{ opacity: isInactivo ? 0.5 : 1 }}>
                <div className="flex items-center gap-2.5">
                  {/* Avatar iniciales */}
                  <div className="w-[38px] h-[38px] rounded-[10px] flex items-center justify-center font-heading text-xs font-bold" style={{
                    background: isInactivo ? "var(--color-surf-lo)" : (divInfo?.color ? `${divInfo.color}22` : "var(--color-surf-lo)"),
                    color: isInactivo ? "var(--color-text-muted)" : (divInfo?.color || "var(--color-text-dim)"),
                  }}>
                    {iniciales(emp.nombre)}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-bold text-gypi-text truncate">{emp.nombre}</div>
                    <div className="text-xs text-gypi-dim mt-px truncate">
                      {divInfo?.label || "Sin división"} · {textoPuestos(emp, catalogo?.puestos || []) ? `${textoPuestos(emp, catalogo?.puestos || [])} · ` : ""}{nombreArea(emp.area || "produccion")} · {nombreRol(emp.rol, { soloSuDivision: emp.solo_su_division })}{emp.es_instalador ? " · instalador" : ""}{emp.es_mantenimiento ? " · mantenimiento" : ""}
                      {plantas.length > 1 && nombrePlanta(plantas, emp.planta_id) ? ` · 🏭 ${nombrePlanta(plantas, emp.planta_id)}` : ""}
                    </div>
                  </div>

                  {/* Tags */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {divInfo && emp.division && <Tag color={divInfo.color || CYAN}>{divInfo.label}</Tag>}
                    {emp.pre_cargado && <Tag color={CYAN}>pre</Tag>}
                    {emp.estado_activacion === "pendiente_activacion" && !isInactivo && <Tag color={AMBER}>sin activar</Tag>}
                    {isInactivo && <Tag color={RED}>baja</Tag>}
                  </div>
                </div>

                {/* Acciones */}
                {!isInactivo && (
                  <div className="flex flex-wrap gap-2 mt-2.5 pt-2.5 border-t border-gypi-border">
                    <button
                      onClick={() => setModalEditar({ ...emp })}
                      className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => setModalVacaciones(emp)}
                      className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                      title="Cargar los días de vacaciones: esos días no cuenta sus horas en la planificación"
                    >
                      🏖️ Vacaciones
                    </button>
                    {puedeDarPin(emp) && (
                      <button
                        onClick={() => darPin(emp)}
                        disabled={saving}
                        className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                        title="Le da un PIN de 4 números para fichar en el kiosco o entrar sin contraseña"
                      >
                        Dar PIN
                      </button>
                    )}
                    {puedeGenerarCodigo(emp) && (
                      <button
                        onClick={() => generarCodigo(emp)}
                        disabled={saving}
                        className="g-btn g-btn-secondary flex-1 min-w-[120px] text-xs"
                        title="Genera un código nuevo para activar la cuenta o recuperar el acceso"
                      >
                        Código de acceso
                      </button>
                    )}
                    <button
                      onClick={() => setModalBaja(emp)}
                      className="g-btn g-btn-danger flex-1 min-w-[120px] text-xs"
                    >
                      Dar de baja
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modales */}
      {modalAlta && (
        <ModalEmpleado
          mode="alta"
          initialData={modalAlta}
          divisiones={DIVISIONES}
          rolesPermitidos={rolesPermitidos}
          plantas={plantas}
          catalogo={catalogo}
          procesos={procesos}
          conPuestoId={conPuestoId}
          onClose={() => setModalAlta(null)}
          onSave={handleAlta}
          saving={saving}
        />
      )}
      {modalEditar && (
        <ModalEmpleado
          mode="editar"
          initialData={modalEditar}
          divisiones={DIVISIONES}
          puedeMarcarSupervisor={sesion?.rol === "gerencial"}
          rolesPermitidos={rolesPermitidos}
          plantas={plantas}
          puestos={puestos}
          catalogo={catalogo}
          procesos={procesos}
          conPuestoId={conPuestoId}
          grados={grados && catalogo ? gradosEnPlanta(modalEditar.id, grados, catalogo, { procesos, puestosPlanta: puestos }) : null}
          gradosPuesto={grados ? new Map(grados.filter((f) => f.empleado_id === modalEditar.id).map((f) => [f.puesto_id, f.grado])) : null}
          onClose={() => setModalEditar(null)}
          onSave={handleEditar}
          saving={saving}
        />
      )}
      {modalBaja && (
        <ModalConfirmarBaja
          empleado={modalBaja}
          onClose={() => setModalBaja(null)}
          onConfirm={handleBaja}
          saving={saving}
        />
      )}
      {modalCSV && (
        <ModalCSVPreview
          filas={modalCSV}
          divisiones={DIVISIONES}
          onClose={() => { setModalCSV(null); setCsvRawText(null); }}
          onConfirm={handleCSVConfirm}
          saving={saving}
          progreso={progresoCSV}
        />
      )}
      {modalPin && <ModalPin datos={modalPin} empresa={empresa} onClose={() => setModalPin(null)} />}
      {modalVacaciones && <CargarVacaciones empleadoFijo={modalVacaciones} usuario={sesion} onCerrar={() => setModalVacaciones(null)} />}
      {ConfirmDialog}
      {modalCodigos && (
        <ModalCodigos
          codigos={modalCodigos.codigos}
          vigencia={modalCodigos.vigencia}
          empresa={empresa}
          onClose={() => setModalCodigos(null)}
        />
      )}
    </section>
  );
}

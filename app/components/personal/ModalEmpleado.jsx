// app/components/personal/ModalEmpleado.jsx — alta y edición de un empleado
// (salió de gestion_personal_screen.jsx en la auditoría 24/12, C1).
import { useState, useEffect } from "react";
import { sb } from "../../lib/supabase";
import { Chip } from "../ui";
import { nombreRol } from "../../lib/textos";
import { useEscape } from "../../hooks/useEscape";
import { leToca } from "../../lib/mantenimiento";
import { puestosPlanta } from "../../lib/cargaPlanta";
import { PUESTOS_PERSONA, catalogoPorArea, datosDelPuesto, lugarLibre, nombreArea, pasarPlantaACatalogo, plantaDePuestos, sugeridosPorMatriz, textoNivel, textoPlanta } from "../../lib/puestosTrabajo";
import { rolCoincide, rolDelPerfil, perfilDe } from "../../lib/perfilNivel";
import { ROLES, AREAS, AMBER, GREEN, CYAN } from "./comun";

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

/* ═══ MODAL EMPLEADO ═══ */
export default function ModalEmpleado({ mode, initialData, divisiones, onClose, onSave, saving, rolesPermitidos = ROLES, puedeMarcarSupervisor = false, plantas = [], puestos = puestosPlanta(), catalogo = null, procesos = [], conPuestoId = false, grados = null, gradosPuesto = null }) {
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
  // Cambio 12 (28/12): el rol que corresponde al perfil del nivel del puesto
  const rolDelPuesto = nivelElegido ? rolDelPerfil(perfilDe(nivelElegido)) : null;
  const rolPuestoOk = !rolDelPuesto || !rolesPermitidos.includes(rolDelPuesto.rol) || rolCoincide(puedeMarcarSupervisor ? form : { rol: form.rol }, rolDelPuesto);
  const usarRolDelPuesto = () => setForm((p) => ({ ...p, rol: rolDelPuesto.rol, ...(p.solo_su_division !== undefined && puedeMarcarSupervisor ? { solo_su_division: rolDelPuesto.supervisor } : {}) }));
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
          {rolDelPuesto && (
            <div className="mt-1.5 text-xs text-gypi-dim" role="status">
              Su puesto ({textoNivel(nivelElegido)}) corresponde a <b className="text-gypi-text">{rolDelPuesto.texto}</b>.
              {!rolPuestoOk && <button type="button" onClick={usarRolDelPuesto} className="ml-1.5 bg-transparent border-none p-0 cursor-pointer text-xs font-bold text-gypi-amber-ink underline font-body">Usar ese rol</button>}
            </div>
          )}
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

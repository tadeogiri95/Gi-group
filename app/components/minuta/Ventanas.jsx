// app/components/minuta/Ventanas.jsx — renglones para agregar con un toque,
// revisión de feedback y participantes de la minuta.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/supabase";
import { LISTO, participantesDe } from "../../lib/minutas";
import { Modal, Spinner } from "../ui";
import { useToast } from "../ui/Toast";
import { textoRenglonOt } from "../../lib/nombreOt";
import SeleccionarTodos from "../ui/SeleccionarTodos";
import { normal, fechaCorta } from "./comun";

/**
 * Renglones para agregar con un toque: lo que Gypi sugiere (parte M2) o lo que
 * sigue abierto de minutas anteriores (parte M3).
 * opciones: [{ clave, nombre, detalle, valor }]
 */
export function ParaAgregar({ titulo, label, opciones, onAgregar, alerta = false }) {
  // Empieza cerrado (03/11): se ve cuántos hay y se abre con un toque
  const [abierto, setAbierto] = useState(false);
  if (!opciones.length) return null;
  return (
    <div className={`rounded-lg border border-dashed p-2 mb-2 ${alerta ? "border-gypi-amber" : "border-gypi-border"}`} aria-label={label} role="group">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="bg-transparent border-none cursor-pointer text-left text-[13px] font-semibold text-gypi-text min-h-[44px] px-1"
          aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}>
          {titulo} ({opciones.length}) {abierto ? "▾" : "▸"}
        </button>
        {opciones.length > 1 && <button type="button" className="g-btn g-btn-secondary" onClick={() => onAgregar(opciones.map((o) => o.valor))}>＋ Agregar todos</button>}
      </div>
      {abierto && (
        <ul className="list-none m-0 p-0">
          {opciones.map((o) => (
            <li key={o.clave} className="flex items-center gap-2 py-1 border-t border-gypi-border first:border-t-0">
              <span className="flex-1 min-w-0 text-[13px]">
                <span className="font-semibold">{o.nombre}</span>
                {o.detalle && <span className="block text-[12px] text-gypi-mute">{o.detalle}</span>}
              </span>
              <button type="button" className="g-btn g-btn-secondary" aria-label={`Agregar ${o.nombre}`} onClick={() => onAgregar([o.valor])}>＋</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Texto de una sugerencia de Gypi: "40 % · arranca hoy · Todo listo · entrega 6/11". */
export function detalleSugerencia(x, s, hoy) {
  return [
    x.datos?.avance != null ? `${x.datos.avance} %` : "",
    x.datos?.arranca ? (x.datos.arranca === hoy ? "arranca hoy" : `arranca el ${fechaCorta(x.datos.arranca)}`) : "",
    x.datos?.listo ? LISTO.find((l) => l.id === x.datos.listo)?.label : "",
    // Reparto del día (263): quiénes van y en qué vehículo
    x.datos?.instaladores ? `🔧 ${x.datos.instaladores}` : "",
    x.datos?.vehiculo ? `🚐 ${x.datos.vehiculo}` : "",
    x.texto || "",
    x.fecha_objetivo ? `${s.id === "prod_a_iniciar" ? "entrega" : "fecha"} ${fechaCorta(x.fecha_objetivo)}` : "",
  ].filter(Boolean).join(" · ");
}

/**
 * Revisión del jueves (parte M3): el feedback de la última semana junto, por
 * área, para revisarlo entre todos. ✓ Revisado lo deja anotado.
 */
export function RevisionFeedback({ abierto, hasta, onCerrar }) {
  const toast = useToast();
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!abierto) return;
    setItems(null);
    const desde = new Date(Date.parse(`${hasta}T12:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
    apiFetch(`/api/minutas?feedback=${desde}`).then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => setItems(ok ? j.items || [] : []))
      .catch(() => setItems([]));
  }, [abierto, hasta]);
  async function revisar(it) {
    const r = await apiFetch("/api/minutas", { method: "POST", body: JSON.stringify({ accion: "resolver", id: it.id, resuelto: !it.resuelto_at }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(j.error || "No se pudo marcar"); return; }
    setItems((l) => l.map((x) => (x.id === it.id ? { ...x, resuelto_at: j.item?.resuelto_at ?? null } : x)));
  }
  const areas = [...new Set((items || []).map((it) => it.area || "Sin área"))];
  return (
    <Modal open={abierto} onClose={onCerrar} title="Revisión del jueves: feedback de la semana" maxWidth={640}>
      {items === null ? <div className="flex justify-center py-6"><Spinner /></div> : items.length === 0 ? (
        <p className="text-[14px] text-gypi-mute">No hubo feedback en los últimos 7 días.</p>
      ) : areas.map((area) => {
        const deArea = items.filter((it) => (it.area || "Sin área") === area);
        return (
          <section key={area} className="mb-3" aria-label={`Feedback para ${area}`}>
            <h3 className="text-[14px] font-bold m-0 mb-1">{area} <span className="font-normal text-gypi-mute text-[12px]">{deArea.filter((it) => it.resuelto_at).length} de {deArea.length} revisados</span></h3>
            {deArea.map((it) => (
              <div key={it.id} className={`flex items-center gap-2 py-2 border-t border-gypi-border ${it.resuelto_at ? "opacity-60" : ""}`}>
                <span className="flex-1 min-w-0 text-[13px]">
                  <span className="font-semibold">{[it.tipo, textoRenglonOt(it)].filter(Boolean).join(" · ")}</span>
                  <span className="block">{it.texto}</span>
                  <span className="block text-[12px] text-gypi-mute">{[fechaCorta(it.fecha), it.responsable ? `lo trajo ${it.responsable}` : ""].filter(Boolean).join(" · ")}</span>
                </span>
                <button type="button" className="g-btn g-btn-secondary whitespace-nowrap" aria-pressed={!!it.resuelto_at} onClick={() => revisar(it)}>
                  {it.resuelto_at ? "✓ Revisado" : "Revisar"}
                </button>
              </div>
            ))}
          </section>
        );
      })}
      <button type="button" className="g-btn g-btn-secondary w-full mt-2" onClick={onCerrar}>Cerrar</button>
    </Modal>
  );
}

/**
 * Modera / Registra: una persona del equipo de la empresa. Los participantes
 * de la reunión van primero. Un nombre viejo que no está en el equipo se
 * sigue mostrando para no perderlo.
 */
export function ElegirPersona({ label, value, onChange, personas, participantes, disabled }) {
  const enReunion = new Set(participantes.map((p) => p.nombre));
  const primero = personas.filter((p) => enReunion.has(p.label));
  const resto = personas.filter((p) => !enReunion.has(p.label));
  const fuera = value && !personas.some((p) => p.label === value);
  return (
    <select className="g-input w-full" aria-label={label} value={value || ""} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">Elegí</option>
      {fuera && <option value={value}>{value}</option>}
      {primero.length > 0 && (
        <optgroup label="En la reunión">{primero.map((p) => <option key={p.valor} value={p.label}>{p.label}</option>)}</optgroup>
      )}
      {resto.length > 0 && (
        <optgroup label={primero.length ? "Resto del equipo" : "Equipo"}>{resto.map((p) => <option key={p.valor} value={p.label}>{p.label}</option>)}</optgroup>
      )}
    </select>
  );
}

/**
 * Participantes de la reunión: se tildan del equipo cargado en la empresa
 * (Equipo). El área es lo que cada uno cuenta; por defecto, su división.
 */
export function EditarParticipantes({ abierto, inicial, personas, onCerrar, onGuardar }) {
  const [elegidos, setElegidos] = useState({});
  const [buscar, setBuscar] = useState("");
  useEffect(() => {
    if (!abierto) return;
    const m = {};
    for (const p of inicial) m[p.nombre] = { ...p };
    setElegidos(m);
    setBuscar("");
  }, [abierto, inicial]);
  const q = normal(buscar).trim();
  const equipo = personas.filter((p) => !q || normal(`${p.label} ${p.detalle || ""}`).includes(q));
  // Los que quedaron de antes y no están en el equipo: se pueden sacar
  const viejos = Object.values(elegidos).filter((p) => !personas.some((x) => x.label === p.nombre));
  const tildar = (p) => setElegidos((m) => {
    const n = { ...m };
    if (n[p.label]) delete n[p.label];
    else n[p.label] = { nombre: p.label, area: p.detalle || "", empleado_id: p.valor };
    return n;
  });
  const area = (nombre, v) => setElegidos((m) => ({ ...m, [nombre]: { ...m[nombre], area: v } }));
  const guardar = () => {
    const orden = [...personas.map((p) => p.label), ...viejos.map((p) => p.nombre)];
    onGuardar(participantesDe({ participantes: orden.filter((n) => elegidos[n]).map((n) => elegidos[n]) }));
  };
  return (
    <Modal open={abierto} onClose={onCerrar} title="Participantes de la reunión" maxWidth={560}>
      <p className="text-[13px] text-gypi-mute mt-0">Tildá del equipo a los que participan. El área es lo que cada uno cuenta (por ejemplo, Prod. muebles).</p>
      <input className="g-input w-full mb-2" aria-label="Buscar en el equipo" placeholder="Buscar en el equipo" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      {personas.length === 0 && <p className="text-[13px] text-gypi-mute">No hay personas activas en el equipo. Cargalas en Equipo.</p>}
      <SeleccionarTodos etiqueta="el equipo" total={equipo.length} elegidos={equipo.filter((p) => elegidos[p.label]).length}
        onTodos={() => setElegidos((m) => {
          const n = { ...m };
          for (const p of equipo) if (!n[p.label]) n[p.label] = { nombre: p.label, area: p.detalle || "", empleado_id: p.valor };
          return n;
        })}
        onNinguno={() => setElegidos((m) => {
          const n = { ...m };
          for (const p of equipo) delete n[p.label];
          return n;
        })} />
      <ul className="list-none m-0 p-0 max-h-[50vh] overflow-y-auto" aria-label="Equipo">
        {equipo.map((p) => {
          const el = elegidos[p.label];
          return (
            <li key={p.valor} className="flex items-center gap-2 py-1 border-b border-gypi-border last:border-b-0">
              <label className="flex items-center gap-2 flex-1 min-w-0 min-h-[44px] cursor-pointer text-[14px]">
                <input type="checkbox" checked={!!el} onChange={() => tildar(p)} aria-label={`Participa ${p.label}`} />
                <span className="truncate">{p.label}</span>
              </label>
              {el && <input className="g-input !w-40" aria-label={`Área de ${p.label}`} placeholder="Área" value={el.area} maxLength={60} onChange={(e) => area(p.label, e.target.value)} />}
            </li>
          );
        })}
        {viejos.map((p) => (
          <li key={`v-${p.nombre}`} className="flex items-center gap-2 py-1 border-b border-gypi-border last:border-b-0">
            <span className="flex-1 min-w-0 text-[14px]">{p.nombre} <span className="text-[12px] text-gypi-mute">no está en el equipo</span></span>
            <button type="button" aria-label={`Sacar ${p.nombre}`} onClick={() => setElegidos((m) => { const n = { ...m }; delete n[p.nombre]; return n; })}
              className="min-h-[44px] min-w-[44px] bg-transparent border-none text-gypi-red-ink cursor-pointer">✕</button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2 mt-3">
        <button type="button" className="g-btn g-btn-secondary flex-1" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="g-btn g-btn-primary flex-1" onClick={guardar}>Guardar ({Object.keys(elegidos).length})</button>
      </div>
    </Modal>
  );
}

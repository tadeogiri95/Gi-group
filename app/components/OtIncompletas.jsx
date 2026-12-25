"use client";
// app/components/OtIncompletas.jsx — 📝 OT incompletas (D2, auditoría 25/12).
// Producción → OT → Lista → "N incompletas": las OT activas sin semana o sin
// cliente, juntas por obra, para completarlas sin entrar a cada una. La semana
// se pone en el renglón o a varias tildadas juntas; el cliente se elige de la
// agenda. Las que ya no están en la planilla se pueden cerrar desde acá.
// Reglas en app/lib/otIncompletas.js.
import { useEffect, useMemo, useState } from "react";
import { apiFetch, sb } from "../lib/supabase";
import { cambioSemana, opcionesSemana } from "../lib/semanaEditable";
import { FALTANTES, agruparPorObra, sinNumero } from "../lib/otIncompletas";
import { enTandas } from "../lib/otOrdenar";
import { fechaCorta } from "../lib/ot";
import { Chip, Modal } from "./ui";
import { useToast } from "./ui/Toast";
import NombreOt from "./NombreOt";
import SelectorSemana from "./SelectorSemana";
import SeleccionarTodos from "./ui/SeleccionarTodos";
import ClientePresupuesto from "./PresupuestoCliente";

/**
 * @param {{ lista: { p: object, faltan: string[] }[], modo: string, hoy: string,
 *   onActualizadas: (cambios: object[]) => void, onCerrar: (ids: any[]) => Promise<void>,
 *   onAbrir: (p: object) => void }} props lista: otIncompletas() con los filtros de la pantalla
 */
export default function OtIncompletas({ lista, modo, hoy, onActualizadas, onCerrar, onAbrir }) {
  const toast = useToast();
  const [ver, setVer] = useState(null);
  const [tildadas, setTildadas] = useState(() => new Set());
  const [semana, setSemana] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [clienteDe, setClienteDe] = useState(null);

  const conSemana = modo !== "entrega";
  const opciones = FALTANTES.map((f) => ({ ...f, nombre: (!conSemana && f.nombreEntrega) || f.nombre, n: lista.filter((x) => x.faltan.includes(f.id)).length }));
  // Al completar la última de un grupo se pasa sola al que sigue
  const elegida = opciones.find((o) => o.id === ver && o.n) || opciones.find((o) => o.n);
  const visibles = lista.filter((x) => x.faltan.includes(elegida?.id));
  const grupos = agruparPorObra(visibles);
  const marcadas = visibles.filter((x) => tildadas.has(x.p.id));
  const semanas = useMemo(() => (conSemana ? opcionesSemana(hoy, modo) : []), [conSemana, hoy, modo]);

  if (!elegida) {
    return <div className="g-card py-8 px-6 text-center text-sm text-gypi-dim">✅ No hay OT incompletas con estos filtros.</div>;
  }

  const tildar = (ids, si) => setTildadas((s) => { const n = new Set(s); ids.forEach((id) => (si ? n.add(id) : n.delete(id))); return n; });

  const ponerSemana = async () => {
    // Las que ya tienen semana (les falta el cliente) no se tocan
    const ots = marcadas.filter((x) => x.faltan.includes("fecha")).map((x) => x.p);
    if (!ots.length) return;
    setGuardando(true);
    const hechas = [];
    try {
      // Mismo cambio para todas las que tienen la misma semana en la planilla
      const juntas = new Map();
      for (const p of ots) juntas.set(p.semana_planilla ?? null, [...(juntas.get(p.semana_planilla ?? null) || []), p]);
      for (const grupo of juntas.values()) {
        const cambio = cambioSemana(grupo[0], semana, { modo, hoy });
        for (const ids of enTandas(grupo.map((p) => p.id))) {
          await sb.patch(`proyectos?id=in.(${ids.join(",")})`, cambio);
          hechas.push(...ids.map((id) => ({ id, ...cambio })));
        }
      }
      toast.success(`Semana ${semana} puesta en ${hechas.length} OT`);
      setTildadas(new Set());
      setSemana("");
    } catch (e) {
      toast.error(`${hechas.length ? `Se guardaron ${hechas.length} de ${ots.length}. ` : ""}No se pudo guardar: ${e.message}`);
    } finally {
      if (hechas.length) onActualizadas(hechas);
      setGuardando(false);
    }
  };

  const cerrar = async () => {
    setGuardando(true);
    try {
      await onCerrar(marcadas.map((x) => x.p.id));
      setTildadas(new Set());
    } finally {
      setGuardando(false);
      setConfirmar(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Qué les falta">
        {opciones.filter((o) => o.n).map((o) => (
          <Chip key={o.id} active={o.id === elegida.id} onClick={() => { setVer(o.id); setTildadas(new Set()); }}>{o.nombre} ({o.n})</Chip>
        ))}
      </div>
      <p className="m-0 text-[13px] text-gypi-dim">
        {elegida.id === "fecha" ? (conSemana ? "Sin semana no entran en la planificación. Elegila en el renglón, o tildá varias y ponela a todas juntas." : "Sin fecha de entrega no entran en la planificación. Tocá Completar y después ✏️ Editar.")
          : elegida.id === "cliente" ? "Sin cliente no suman en su cuenta corriente."
            : "Hace días que la planilla no las trae. Si ya no van, tildalas y cerralas."}
      </p>
      <SeleccionarTodos etiqueta="las OT incompletas" total={visibles.length} elegidos={marcadas.length} disabled={guardando}
        onTodos={() => tildar(visibles.map((x) => x.p.id), true)} onNinguno={() => setTildadas(new Set())} />

      {marcadas.length > 0 && (
        <div role="group" aria-label="Para las OT tildadas" className="g-card !p-3 flex flex-wrap items-center gap-2 sticky top-0 z-10">
          <b className="text-[14px]">{marcadas.length} tildadas</b>
          {conSemana && marcadas.some((x) => x.faltan.includes("fecha")) && (
            <>
              <select aria-label="Semana para las tildadas" className="g-input !w-auto min-h-[44px]" value={semana} disabled={guardando} onChange={(e) => setSemana(e.target.value)}>
                <option value="">Elegí la semana</option>
                {semanas.map((o) => <option key={o.semana} value={o.semana}>{o.texto}</option>)}
              </select>
              <button type="button" className="g-btn g-btn-primary" disabled={!semana || guardando} onClick={ponerSemana}>{guardando ? "Guardando…" : "Poner semana"}</button>
            </>
          )}
          <button type="button" className="g-btn g-btn-secondary" disabled={guardando} onClick={() => setConfirmar(true)}>🔒 Cerrar OT</button>
        </div>
      )}

      {grupos.map((g) => {
        const ids = g.ots.map((x) => x.p.id);
        const todas = ids.every((id) => tildadas.has(id));
        return (
          <section key={g.nombre} aria-label={g.nombre} className="g-card !p-0 overflow-hidden">
            <label className="flex items-center gap-2.5 p-3 cursor-pointer font-bold text-[14px] min-h-[48px]">
              <input type="checkbox" checked={todas} disabled={guardando} onChange={() => tildar(ids, !todas)} aria-label={`Tildar las ${g.ots.length} OT de ${g.nombre}`} />
              <span className="flex-1 min-w-0 break-words">{g.nombre}</span>
              <span className="text-[13px] text-gypi-dim font-semibold">{g.ots.length} OT</span>
            </label>
            <ul className="list-none m-0 p-0">
              {g.ots.map(({ p, faltan }) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2 border-t border-gypi-border">
                  <input type="checkbox" checked={tildadas.has(p.id)} disabled={guardando} onChange={() => tildar([p.id], !tildadas.has(p.id))} aria-label={`Tildar la OT ${p.ot}`} />
                  <button type="button" onClick={() => onAbrir(p)} aria-label={`Abrir la OT ${p.ot}`}
                    className="flex-1 min-w-[180px] min-h-[44px] text-left bg-transparent border-none p-0 cursor-pointer text-gypi-text font-body text-[14px]">
                    <NombreOt proyecto={{ ot: p.ot, descripcion: p.descripcion || p.proyecto }} />
                    {sinNumero(p) && <span className="block text-[12px] text-gypi-amber-ink">Renglón sin número de OT</span>}
                    {faltan.includes("planilla") && <span className="block text-[12px] text-gypi-dim">No está en la planilla desde el {fechaCorta(p.updated_at)}</span>}
                  </button>
                  {faltan.includes("cliente") && <button type="button" className="g-btn g-btn-secondary text-[13px]" aria-label={`Elegir el cliente de la OT ${p.ot}`} onClick={() => setClienteDe(p)}>👤 Elegir cliente</button>}
                  {faltan.includes("fecha") && (conSemana ? (
                    <div className="w-full sm:w-[230px]">
                      <SelectorSemana proyecto={p} modo={modo} hoy={hoy} compacto onCambio={(c) => { tildar([p.id], false); onActualizadas([c]); toast.success(`OT ${p.ot}: semana ${c.semana_objetivo}`); }} />
                    </div>
                  ) : <button type="button" className="g-btn g-btn-secondary text-[13px]" aria-label={`Completar la OT ${p.ot}`} onClick={() => onAbrir(p)}>Completar</button>)}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {clienteDe && <ElegirCliente proyecto={clienteDe} onCerrar={() => setClienteDe(null)}
        onListo={(p) => { setClienteDe(null); tildar([p.id], false); onActualizadas([p]); toast.success(`OT ${p.ot}: cliente guardado`); }} />}
      <Modal open={confirmar} onClose={() => setConfirmar(false)} title={`Cerrar ${marcadas.length} OT`}>
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[14px]">Dejan de verse en la planificación y en el Gantt. La planilla no se toca, y cada una se puede reactivar.</p>
          <p className="m-0 text-[13px] text-gypi-dim break-words max-h-[30vh] overflow-y-auto">{marcadas.map((x) => x.p.ot).join(", ")}</p>
          <button type="button" className="g-btn g-btn-primary min-h-[48px]" disabled={guardando} onClick={cerrar}>{guardando ? "Cerrando…" : `Sí, cerrar ${marcadas.length} OT`}</button>
        </div>
      </Modal>
    </div>
  );
}

/** Unir la OT a un cliente de la agenda (o darlo de alta), con el buscador del Presupuestero. */
function ElegirCliente({ proyecto, onListo, onCerrar }) {
  const [clientes, setClientes] = useState(null);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    apiFetch("/api/presupuestos?clientes=1")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "No se pudo leer la agenda");
        if (vivo) setClientes(d.clientes || []);
      })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, []);

  const elegir = async (c) => {
    if (!c.cliente_id) { setError("No se pudo guardar ese cliente: probá de nuevo"); return; }
    setGuardando(true);
    setError("");
    try {
      const r = await apiFetch("/api/proyectos/corregir", { method: "POST", body: JSON.stringify({ id: proyecto.id, cliente_id: c.cliente_id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      onListo(d.proyecto);
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  };

  return (
    <Modal open onClose={onCerrar} title={`Cliente de la OT ${proyecto.ot}`}>
      <div className="flex flex-col gap-3">
        {proyecto.cliente && <p className="m-0 text-[14px]">En la planilla dice <b>{proyecto.cliente}</b>, que todavía no está en la agenda. Elegí quién es o dalo de alta.</p>}
        {guardando ? <p className="m-0 text-[14px]">Guardando…</p>
          : <ClientePresupuesto clientes={clientes} cliente="" clienteId={null} textoInicial={proyecto.cliente || ""} autoFocus onElegir={elegir} onAgenda={(c) => setClientes((l) => [...(l || []), c])} />}
        {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
      </div>
    </Modal>
  );
}

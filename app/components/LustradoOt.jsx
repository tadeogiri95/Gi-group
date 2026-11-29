'use client';
// app/components/LustradoOt.jsx — 🎨 Lustrado tercerizado de una OT, en su
// detalle (Tadeo, 29/11; migración 221; app/lib/lustradoOt.js). Gerencia,
// supervisores y administración marcan que la OT lleva lustrado (antes o
// después del armado), cuándo salió al lustrador y cuándo volvió. Los demás
// solo ven en qué está.
import { useState } from "react";
import { sb } from "../lib/supabase";
import {
  MOMENTOS_LUSTRADO, DIAS_PREVISTOS_LUSTRADO, AVISO_MIGRACION_221, validarLustrado, estadoLustrado,
  lustradosDe, textoLustrado, textoMomento, lustradoAtrasado, vuelveElDia, fechaCortaLustrado, diasEnLustrador,
} from "../lib/lustradoOt";
import { textoDias } from "../lib/pausaOt";
import { Chip } from "./ui";

const fechaHora = (ts) => {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const errorDe = (e) => {
  const m = String(e?.message || e);
  if (/lustrados_ot/.test(m) && /exist|PGRST205|42P01|find/i.test(m)) return AVISO_MIGRACION_221;
  if (/uq_lustrados_ot_abierto|duplicate/i.test(m)) return "Esta OT ya tiene un lustrado sin volver. Cerrá el detalle y volvé a abrirlo.";
  return `No se pudo guardar: ${m}`;
};

/**
 * @param {{ ot: string, lustrados?: object[], puedeEditar?: boolean, usuarioNombre?: string|null, onCambio?: () => void }} props
 *   lustrados: los de la empresa (o de la OT); onCambio: para volver a leerlos
 */
export default function LustradoOt({ ot, lustrados = [], puedeEditar = false, usuarioNombre = null, onCambio }) {
  // Lo guardado acá se ve sin esperar a que se vuelvan a leer
  const [propios, setPropios] = useState(null);
  const lista = propios ?? lustradosDe(lustrados, ot);
  const abierto = lista.find((l) => !l.vuelto_at) || null;
  const anteriores = lista.filter((l) => l.vuelto_at);
  const [form, setForm] = useState(null); // null | "nuevo" | "editar"
  const [momento, setMomento] = useState("");
  const [que, setQue] = useState("");
  const [dias, setDias] = useState(String(DIAS_PREVISTOS_LUSTRADO));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const nombre = usuarioNombre ? String(usuarioNombre).slice(0, 120) : null;

  if (!ot || (!lista.length && !puedeEditar)) return null;

  const abrirForm = (modo) => {
    const base = modo === "editar" && abierto ? abierto : anteriores[0] || null;
    setMomento(base?.momento || "");
    setQue(base?.que || "");
    setDias(String(base?.dias_previstos || DIAS_PREVISTOS_LUSTRADO));
    setError(null);
    setForm(modo);
  };

  const guardarForm = async () => {
    const diasNum = Number(dias);
    const datos = { momento: momento || null, que: que.trim() || null, dias_previstos: Number.isInteger(diasNum) ? diasNum : NaN };
    const err = validarLustrado({ ot: String(ot), ...datos });
    if (err) { setError(err); return; }
    setGuardando(true);
    setError(null);
    try {
      if (form === "editar" && abierto?.id) {
        await sb.patch(`lustrados_ot?id=eq.${abierto.id}`, datos);
        setPropios(lista.map((l) => (l === abierto ? { ...l, ...datos } : l)));
      } else {
        const fila = { ot: String(ot), ...datos, creado_nombre: nombre };
        const r = await sb.post("lustrados_ot", fila);
        const guardada = Array.isArray(r) ? r[0] : r;
        setPropios([{ ...fila, ...(guardada || {}), created_at: guardada?.created_at || new Date().toISOString() }, ...lista]);
      }
      setForm(null);
      onCambio?.();
    } catch (e) {
      setError(errorDe(e));
    }
    setGuardando(false);
  };

  const cambiar = async (cambio) => {
    if (!abierto?.id) { setError("Cerrá el detalle y volvé a abrirlo."); return; }
    setGuardando(true);
    setError(null);
    try {
      await sb.patch(`lustrados_ot?id=eq.${abierto.id}`, cambio);
      setPropios(cambio.anulado_at ? lista.filter((l) => l !== abierto) : lista.map((l) => (l === abierto ? { ...l, ...cambio } : l)));
      onCambio?.();
    } catch (e) {
      setError(errorDe(e));
    }
    setGuardando(false);
  };
  const ahora = () => new Date().toISOString();

  const estado = estadoLustrado(abierto);
  const atrasado = lustradoAtrasado(abierto);
  const borde = atrasado ? "border-gypi-red bg-gypi-red/10" : estado === "en_lustrador" ? "border-gypi-amber bg-gypi-amber/10" : "border-gypi-border bg-gypi-surface";

  return (
    <section className={`mb-4 rounded-xl p-3 border ${borde}`} aria-label="Lustrado tercerizado">
      {form ? (
        <>
          <div className="text-[15px] font-bold mb-1">🎨 {form === "editar" ? "Datos del lustrado" : `La OT ${ot} lleva lustrado`}</div>
          <div className="text-xs text-gypi-dim mb-2">Las partes lustradas las hace el lustrador de afuera. Marcá cuándo salen y cuándo vuelven para que se vea que la OT está esperando.</div>
          <div className="g-label">¿Cuándo se lustra?</div>
          <div className="flex flex-wrap gap-1.5 mb-1" role="radiogroup" aria-label="Cuándo se lustra">
            {MOMENTOS_LUSTRADO.map((m) => (
              <Chip key={m.id} role="radio" aria-checked={momento === m.id} active={momento === m.id} onClick={() => setMomento(m.id)}>{m.label}</Chip>
            ))}
          </div>
          {momento && <div className="text-xs text-gypi-dim mb-2">{MOMENTOS_LUSTRADO.find((m) => m.id === momento)?.ayuda}</div>}
          <label className="g-label" htmlFor={`lustrado-que-${ot}`}>¿Qué se lustra? (si querés)</label>
          <input id={`lustrado-que-${ot}`} className="g-input w-full mb-2" maxLength={300} placeholder="Ej: frentes y puertas del placard" value={que} onChange={(e) => setQue(e.target.value)} />
          <label className="g-label" htmlFor={`lustrado-dias-${ot}`}>¿Cuántos días suele tardar el lustrador? (corridos)</label>
          <input id={`lustrado-dias-${ot}`} type="number" inputMode="numeric" min={1} max={90} className="g-input w-28 mb-2" value={dias} onChange={(e) => setDias(e.target.value)} />
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setForm(null); setError(null); }} disabled={guardando} className="g-btn flex-1">Cancelar</button>
            <button type="button" onClick={guardarForm} disabled={guardando} className="g-btn g-btn-primary flex-1">{guardando ? "Guardando…" : "Guardar"}</button>
          </div>
        </>
      ) : abierto ? (
        <>
          <div className={`text-[15px] font-bold ${atrasado ? "text-gypi-red" : estado === "en_lustrador" ? "text-gypi-amber-ink" : ""}`}>{textoLustrado(abierto)}</div>
          <div className="text-[13px] mt-0.5">
            {textoMomento(abierto.momento)}{abierto.que ? ` · ${abierto.que}` : ""}
          </div>
          {estado === "en_lustrador" ? (
            <div className="text-xs text-gypi-dim mt-1">
              Salió el {fechaHora(abierto.enviado_at)}{abierto.enviado_nombre ? ` (lo marcó ${abierto.enviado_nombre})` : ""}. Debería volver alrededor del {fechaCortaLustrado(vuelveElDia(abierto))}.
              {abierto.momento === "antes_armado" ? " Se arma lo que no fue al lustrador; el armado termina cuando vuelve." : " La entrega o instalación espera que vuelva."}
            </div>
          ) : (
            <div className="text-xs text-gypi-dim mt-1">
              Suele tardar {textoDias(Number(abierto.dias_previstos) || DIAS_PREVISTOS_LUSTRADO)}.{abierto.creado_nombre ? ` Lo marcó ${abierto.creado_nombre}.` : ""}
            </div>
          )}
          {error && <div role="alert" className="text-[13px] text-gypi-red mt-2">{error}</div>}
          {puedeEditar && (
            <div className="flex flex-wrap gap-2 mt-2">
              {estado === "por_enviar" && (
                <button type="button" onClick={() => cambiar({ enviado_at: ahora(), enviado_nombre: nombre })} disabled={guardando} className="g-btn g-btn-primary flex-1">
                  {guardando ? "Guardando…" : "🚚 Salió al lustrador"}
                </button>
              )}
              {estado === "en_lustrador" && (
                <button type="button" onClick={() => cambiar({ vuelto_at: ahora(), vuelto_nombre: nombre })} disabled={guardando} className="g-btn g-btn-primary flex-1">
                  {guardando ? "Guardando…" : "✅ Volvió del lustrador"}
                </button>
              )}
              <button type="button" onClick={() => abrirForm("editar")} disabled={guardando} className="g-btn">Editar</button>
              {estado === "por_enviar" && (
                <button type="button" onClick={() => cambiar({ anulado_at: ahora(), anulado_nombre: nombre })} disabled={guardando} className="g-btn">Ya no lleva lustrado</button>
              )}
              {estado === "en_lustrador" && (
                <button type="button" onClick={() => cambiar({ enviado_at: null, enviado_nombre: null })} disabled={guardando} className="g-btn">Deshacer salida</button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {!lista.length && <div className="text-xs text-gypi-dim mb-2">Si alguna parte de esta OT va al lustrador de afuera, marcalo acá.</div>}
          {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          {puedeEditar && (
            <button type="button" onClick={() => abrirForm("nuevo")} className="g-btn w-full">
              {lista.length ? "🎨 Mandar otra tanda al lustrador" : "🎨 Lleva lustrado tercerizado"}
            </button>
          )}
        </>
      )}
      {anteriores.length > 0 && !form && (
        <ul className="list-none m-0 p-0 mt-2 flex flex-col gap-1">
          {anteriores.map((l) => (
            <li key={l.id ?? l.created_at} className="text-xs text-gypi-dim">
              🎨 Salió {fechaCortaLustrado(l.enviado_at)} → volvió {fechaCortaLustrado(l.vuelto_at)} · {textoDias(diasEnLustrador(l))} en el lustrador ({textoMomento(l.momento).toLowerCase()}){l.que ? ` · ${l.que}` : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

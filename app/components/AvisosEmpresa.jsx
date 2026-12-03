"use client";
// app/components/AvisosEmpresa.jsx — 📣 Cartelera de avisos de la empresa
// (03/12, mejora del operario en el celular, parte 4; migración 226).
//   - CarteleraAvisos: en el Inicio del operario, lo que publicó la oficina
//     (fijados primero), con "Nuevo" en lo que todavía no vio en este celular.
//   - AvisosOficina: en el Inicio de gestión, publicar y sacar avisos.
// Sin la 226 la cartelera no aparece y la oficina ve que falta correrla.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/supabase";
import { hoyArg } from "../lib/dates";
import { fechaCorta } from "../lib/movimientosStock";
import { confirmar } from "./ui/Confirmador";
import { MAX_TITULO, MAX_TEXTO, MAX_AVISOS_INICIO, CLAVE_AVISOS_VISTOS, avisosNuevos } from "../lib/avisosEmpresa";

export function useAvisos(activo = true) {
  const [datos, setDatos] = useState({ avisos: [], falta: null, cargado: false });
  const cargar = useCallback(async () => {
    if (!activo) return;
    try {
      const r = await apiFetch("/api/avisos");
      const d = await r.json().catch(() => ({}));
      if (r.ok) setDatos({ avisos: d.avisos || [], falta: d.falta || null, cargado: true });
    } catch { /* sin señal: queda lo último */ }
  }, [activo]);
  useEffect(() => { cargar(); }, [cargar]);
  return { ...datos, cargar };
}

function leerVisto() {
  try { return Number(localStorage.getItem(CLAVE_AVISOS_VISTOS)) || 0; } catch { return 0; }
}

function Aviso({ a, nuevo = false, children }) {
  return (
    <li className={`p-3 rounded-[14px] border ${a.fijado ? "bg-gypi-amber/[0.07] border-gypi-amber/30" : "bg-gypi-surface border-gypi-border"}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-bold text-gypi-text">
            {a.fijado && <span aria-label="Fijado">📌 </span>}{a.titulo}
            {nuevo && <span className="ml-1.5 align-middle text-[12px] font-bold px-1.5 py-0.5 rounded-md bg-gypi-amber text-gypi-on-amber">Nuevo</span>}
          </div>
          {a.texto && <p className="m-0 mt-1 text-[14px] text-gypi-text whitespace-pre-line leading-snug">{a.texto}</p>}
          <div className="text-[12px] text-gypi-dim mt-1">
            {[a.autor, a.created_at ? fechaCorta(String(a.created_at).slice(0, 10)) : null, a.hasta ? `hasta el ${fechaCorta(a.hasta)}` : null].filter(Boolean).join(" · ")}
          </div>
        </div>
        {children}
      </div>
    </li>
  );
}

/** En el Inicio del operario: lo último de la oficina. Sin avisos no ocupa lugar. */
export function CarteleraAvisos({ activo = true }) {
  const { avisos } = useAvisos(activo);
  const [visto] = useState(leerVisto);
  const [verTodos, setVerTodos] = useState(false);
  const maxId = avisos.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
  // Al mostrarlos quedan vistos para la próxima vez (el "Nuevo" se ve esta vez)
  useEffect(() => {
    if (!maxId) return;
    try { localStorage.setItem(CLAVE_AVISOS_VISTOS, String(maxId)); } catch { /* sin almacenamiento */ }
  }, [maxId]);
  if (!avisos.length) return null;
  const nuevos = avisosNuevos(avisos, visto);
  const mostrar = verTodos ? avisos : avisos.slice(0, MAX_AVISOS_INICIO);
  return (
    <section aria-label="Avisos de la empresa" className="mb-[18px]">
      <h3 className="m-0 mb-2 px-1 text-[13px] font-bold uppercase tracking-wide text-gypi-dim font-heading">
        📣 Avisos de la empresa{nuevos > 0 ? ` · ${nuevos} ${nuevos === 1 ? "nuevo" : "nuevos"}` : ""}
      </h3>
      <ul className="list-none m-0 p-0 flex flex-col gap-2">
        {mostrar.map((a) => <Aviso key={a.id} a={a} nuevo={Number(a.id) > visto} />)}
      </ul>
      {avisos.length > MAX_AVISOS_INICIO && (
        <button type="button" onClick={() => setVerTodos(!verTodos)} className="min-h-[44px] px-1 bg-transparent border-none text-[14px] font-semibold text-gypi-amber-ink cursor-pointer">
          {verTodos ? "Ver menos" : `Ver los ${avisos.length} avisos`}
        </button>
      )}
    </section>
  );
}

/** En el Inicio de gestión: publicar un aviso para el equipo y sacar los viejos. */
export function AvisosOficina() {
  const { avisos, falta, cargado, cargar } = useAvisos(true);
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [fijado, setFijado] = useState(false);
  const [hasta, setHasta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  const post = async (body) => {
    const r = await apiFetch("/api/avisos", { method: "POST", body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo guardar");
    return d;
  };

  const publicar = async () => {
    if (!titulo.trim()) { setError("Poné un título"); return; }
    setEnviando(true);
    setError(null);
    try {
      await post({ accion: "crear", titulo: titulo.trim(), texto: texto.trim() || null, fijado, hasta: hasta || null });
      setTitulo(""); setTexto(""); setFijado(false); setHasta(""); setAbierto(false);
      await cargar();
    } catch (e) { setError(e.message); }
    setEnviando(false);
  };

  const sacar = async (a) => {
    if (!(await confirmar(`¿Sacar "${a.titulo}" de la cartelera? El equipo deja de verlo.`, { titulo: "Sacar aviso", boton: "Sacar", peligro: true }))) return;
    try { await post({ accion: "borrar", id: a.id }); await cargar(); } catch (e) { setError(e.message); }
  };

  if (!cargado) return null;
  return (
    // Un atajo al final del Panel (como Mi caja), no uno de sus bloques: sin región propia
    <div className="g-card mb-4">
      <div className="flex items-center gap-2 mb-2">
        <h3 className="flex-1 m-0 font-heading font-bold text-base">📣 Avisos para el equipo</h3>
        {!falta && !abierto && <button type="button" onClick={() => setAbierto(true)} className="g-btn g-btn-secondary !min-h-[44px]">＋ Nuevo aviso</button>}
      </div>
      {falta ? (
        <div className="text-[13px] text-gypi-dim">Para publicar avisos que el equipo vea en su Inicio, falta correr la migración 226 en Supabase.</div>
      ) : (
        <>
          {abierto && (
            <div className="flex flex-col gap-2 mb-3">
              <label className="g-label" htmlFor="aviso-titulo">Título</label>
              <input id="aviso-titulo" className="g-input w-full" maxLength={MAX_TITULO} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ej: El 24 cerramos a las 13" />
              <label className="g-label" htmlFor="aviso-texto">Detalle (opcional)</label>
              <textarea id="aviso-texto" className="g-input w-full min-h-[88px]" maxLength={MAX_TEXTO} value={texto} onChange={(e) => setTexto(e.target.value)} />
              <label className="flex items-center gap-2 min-h-[44px] text-[14px] cursor-pointer">
                <input type="checkbox" checked={fijado} onChange={(e) => setFijado(e.target.checked)} className="w-5 h-5" />
                📌 Fijarlo arriba
              </label>
              <label className="g-label" htmlFor="aviso-hasta">Mostrar hasta (opcional)</label>
              <input id="aviso-hasta" type="date" className="g-input w-full" min={hoyArg()} value={hasta} onChange={(e) => setHasta(e.target.value)} />
              {error && <div role="alert" className="text-[13px] text-gypi-red">{error}</div>}
              <div className="flex gap-2">
                <button type="button" onClick={() => { setAbierto(false); setError(null); }} disabled={enviando} className="g-btn g-btn-secondary flex-1">Cancelar</button>
                <button type="button" onClick={publicar} disabled={enviando || !titulo.trim()} className="g-btn g-btn-primary flex-1">{enviando ? "Publicando…" : "Publicar"}</button>
              </div>
            </div>
          )}
          {!abierto && error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
          {avisos.length ? (
            <ul className="list-none m-0 p-0 flex flex-col gap-2">
              {avisos.map((a) => (
                <Aviso key={a.id} a={a}>
                  <button type="button" onClick={() => sacar(a)} aria-label={`Sacar el aviso ${a.titulo}`}
                    className="min-h-[44px] px-2 bg-transparent border-none text-[13px] font-semibold text-gypi-red cursor-pointer">Sacar</button>
                </Aviso>
              ))}
            </ul>
          ) : !abierto && (
            <div className="text-[13px] text-gypi-dim">Lo que publiques acá lo ve todo el equipo en su Inicio del celular.</div>
          )}
        </>
      )}
    </div>
  );
}

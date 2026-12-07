// app/components/BotonAvance.jsx — 📈 Avance: un solo botón para anotar el
// avance de producción, en el detalle de la OT, el Tablero de producción y el
// Inicio de planta (plan de canales únicos, P2; 07/12). El catálogo y los
// permisos están en app/lib/registrarAvance.js.
//
// <BotonAvance usuario etapas divisiones contexto={{ ot, proyecto }} documentos onHecho />
//   contexto   → la OT que ya se sabe (si no, se elige o se escanea).
//   documentos → solo esas formas (si no, todas las que puede el rol).
//   boton(abrir) → para dibujar el botón a medida (la tarjeta del Inicio).
//   directo    → abre esa forma sin pasar por la lista.
"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Modal from "./ui/Modal";
import { useToast } from "./ui/Toast";
import { apiFetch } from "../lib/supabase";
import {
  DOCUMENTOS_AVANCE, documentosAvance, etapasParaAvance, cuerpoAvance, textoHecho,
} from "../lib/registrarAvance";

const EscanearPiezas = dynamic(() => import("./EscanearPiezas"), { ssr: false });
const ElegirOtCarga = dynamic(() => import("./ElegirOtCarga"), { ssr: false });

/** La lista de formas de anotar avance. */
export function CatalogoAvance({ documentos, onElegir }) {
  return (
    <div className="flex flex-col gap-2">
      {documentos.map((id) => {
        const d = DOCUMENTOS_AVANCE[id];
        return (
          <button key={id} type="button" onClick={() => onElegir(id)}
            className="flex items-center gap-3 min-h-[56px] px-3 py-2 rounded-[10px] border border-gypi-border bg-gypi-surface text-left cursor-pointer font-body">
            <span aria-hidden="true" className="text-[22px]">{d.icono}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold text-gypi-text">{d.nombre}</span>
              <span className="block text-[13px] text-gypi-dim">{d.detalle}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Terminar o firmar una etapa de una OT: se elige la etapa y se manda. */
export function EtapaAvance({ doc, ot, proyecto = null, etapas = [], divisiones = [], onListo, onClose }) {
  const toast = useToast();
  const [etapa, setEtapa] = useState(null);
  const [noAplica, setNoAplica] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const lista = etapasParaAvance(proyecto || { ot }, etapas, divisiones);
  const d = DOCUMENTOS_AVANCE[doc];

  async function guardar() {
    if (!etapa) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await apiFetch("/api/avance", { method: "POST", body: JSON.stringify(cuerpoAvance(doc, { ot, etapa: etapa.codigo, noAplica })) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "No se pudo guardar");
      toast.success(textoHecho(doc, etapa.nombre, ot, noAplica));
      onListo?.(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`${d.icono} ${d.nombre} · OT ${ot}`}>
      {lista.length === 0 ? (
        <div className="text-sm text-gypi-dim">No hay etapas cargadas para esta OT (Configuración → Etapas).</div>
      ) : (
        <div role="radiogroup" aria-label="Etapa" className="flex flex-col gap-1.5 mb-3">
          {lista.map((e) => (
            <button key={e.codigo} type="button" role="radio" aria-checked={etapa?.codigo === e.codigo} onClick={() => setEtapa(e)}
              className={`flex items-center gap-2 min-h-[48px] px-3 rounded-[10px] border text-left cursor-pointer font-body text-[15px] ${etapa?.codigo === e.codigo ? "bg-gypi-amber text-gypi-on-amber border-gypi-amber font-bold" : "bg-gypi-surface text-gypi-text border-gypi-border"}`}>
              {e.icono && <span aria-hidden="true">{e.icono}</span>}
              <span className="flex-1">{e.nombre}</span>
            </button>
          ))}
        </div>
      )}
      {doc === "firmar" && (
        <label className="flex items-center gap-2 min-h-[44px] text-sm mb-2">
          <input type="checkbox" checked={noAplica} onChange={(ev) => setNoAplica(ev.target.checked)} />
          Esta etapa no aplica a la OT
        </label>
      )}
      {error && <div role="alert" className="text-sm text-gypi-red mb-2">{error}</div>}
      <button type="button" disabled={!etapa || guardando} onClick={guardar} className="g-btn g-btn-primary w-full min-h-[52px] text-[15px]">
        {guardando ? "Guardando…" : doc === "terminar" ? "✅ Terminé esta etapa" : noAplica ? "Marcar que no aplica" : "✍️ Firmar"}
      </button>
    </Modal>
  );
}

export function BotonAvance({ usuario, etapas = [], divisiones = [], contexto = {}, documentos = null, onHecho = null, boton = null, directo = null, tareaActiva = null, children = "📈 Avance", className = "g-btn g-btn-primary w-full min-h-[52px] text-[15px] mb-3" }) {
  const [abierto, setAbierto] = useState(false);
  const [doc, setDoc] = useState(null);
  const [ot, setOt] = useState(null);
  const lista = documentosAvance(usuario?.rol, documentos);
  const otFija = contexto.ot ? String(contexto.ot) : contexto.proyecto?.ot ? String(contexto.proyecto.ot) : null;
  const cerrar = () => { setAbierto(false); setDoc(null); setOt(null); };
  const listo = (data) => { cerrar(); onHecho?.(data); };
  const abrir = () => { setDoc(directo && lista.includes(directo) ? directo : null); setOt(null); setAbierto(true); };
  if (!usuario || !lista.length) return null;

  const otElegida = otFija || ot;
  let ventana = null;
  if (abierto && !doc) {
    ventana = (
      <Modal open onClose={cerrar} title={otFija ? `📈 Avance · OT ${otFija}` : "📈 Avance"}>
        <CatalogoAvance documentos={lista} onElegir={setDoc} />
      </Modal>
    );
  } else if (doc === "escanear") {
    ventana = <EscanearPiezas usuario={usuario} etapas={etapas} tareaActiva={tareaActiva} onClose={() => listo()} />;
  } else if ((doc === "terminar" || doc === "firmar") && !otElegida) {
    ventana = (
      <ElegirOtCarga empresaId={usuario.empresa_id} titulo={`¿De qué OT? (${DOCUMENTOS_AVANCE[doc].nombre})`} verbo="Elegir"
        textoEscanear="📷 Escanear la OT, una pieza o un módulo" ayudaEscaner="Apuntá a la etiqueta de una pieza o de un módulo, o al QR de la OT"
        onClose={cerrar} onElegir={(o) => setOt(String(o))} />
    );
  } else if (doc === "terminar" || doc === "firmar") {
    ventana = <EtapaAvance doc={doc} ot={otElegida} proyecto={contexto.proyecto || null} etapas={etapas} divisiones={divisiones} onListo={listo} onClose={cerrar} />;
  }

  return (
    <>
      {boton ? boton(abrir) : <button type="button" onClick={abrir} className={className}>{children}</button>}
      {ventana}
    </>
  );
}

export default BotonAvance;

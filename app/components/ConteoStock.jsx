'use client';
// app/components/ConteoStock.jsx — 🔢 Contar stock (plan de control de
// inventario del 15/12, parte 2; migración 243). Se abre desde 📦 Mover stock.
//
// 1. Arriba, lo que conviene contar hoy (en negativo, retirado sin stock, lo
//    de más valor sin contar) y qué tan exacto viene el inventario.
// 2. Se escanea o se busca el artículo y se pone cuántos hay en el estante.
//    Gypi NO muestra antes su número: así se cuenta de verdad, sin copiarlo.
// 3. Gypi compara y, si no coincide, corrige solo (ajuste). Muestra cuánto
//    tenía y cuánto se corrigió.
// U3 (auditoría 22/12): el conteo guiado lleva de a uno por los 20 artículos
// más usados; se puede cortar y seguir después, también otra persona.
// Reglas en app/lib/conteoStock.js; datos en /api/stock/conteo.
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, sbGetAll, apiFetch } from "../lib/supabase";
import Modal from "./ui/Modal";
import EscanerCodigo, { escanerDisponible } from "./EscanerCodigo";
import { filtrarArticulos, leerQrArticulo, buscarArticuloPorSku } from "../lib/stock";
import { leerCantidadMovimiento } from "../lib/movimientosStock";
import { conOpId, olvidarOp } from "../lib/operacionUnica";
import { FotoArticulo } from "./AvisoSinStock";
import { coincide, pendientesGuiado, textoResultado } from "../lib/conteoStock";

const MAX_VISIBLES = 30;
const COLS = "sku,nombre,unidad,division,familia,activo";

export default function ConteoStock({ usuario, skuInicial = null, onClose }) {
  const [info, setInfo] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [articulo, setArticulo] = useState(null);
  const [contado, setContado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [hecho, setHecho] = useState(null);
  const [lista, setLista] = useState(null);
  const [texto, setTexto] = useState("");
  const [escaneando, setEscaneando] = useState(false);
  // Conteo guiado: si está en marcha, y lo contado o salteado en esta pasada
  const [guiando, setGuiando] = useState(false);
  const [pasados, setPasados] = useState([]);

  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/stock/conteo");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setAviso(data.error || "No se pudo leer qué contar."); return; }
      setInfo(data);
    } catch {
      setAviso("No se pudo leer qué contar.");
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const asegurarLista = useCallback(async () => {
    if (lista) return lista;
    const { data } = await sbGetAll(`articulos_stock?activo=eq.true&select=${COLS}&order=sku.asc`, { maxFilas: 20000 });
    setLista(data || []);
    return data || [];
  }, [lista]);

  const elegir = (a) => {
    setArticulo(a);
    setContado("");
    setError(null);
    setHecho(null);
    setEscaneando(false);
    setTexto("");
  };

  useEffect(() => {
    if (!skuInicial) return;
    buscarArticuloPorSku((p) => sb.get(p), skuInicial, COLS).then((a) => { if (a) elegir(a); }).catch(() => null);
  }, [skuInicial]);

  const alEscanear = async (codigo) => {
    const sku = leerQrArticulo(codigo);
    if (!sku) { setError("Ese código no es de un artículo."); return; }
    const a = await buscarArticuloPorSku((p) => sb.get(p), sku, COLS).catch(() => null);
    if (!a) { setError(`El código ${sku} no está en el stock. Puede que falte sincronizar la planilla.`); return; }
    elegir(a);
  };

  const filtrados = useMemo(() => (texto.trim() ? filtrarArticulos(lista || [], { texto }) : []), [lista, texto]);

  const guardar = async () => {
    const limpio = String(contado).trim();
    const n = /^0+([.,]0*)?$/.test(limpio) ? 0 : leerCantidadMovimiento(limpio);
    if (n === null || n === undefined || n < 0) { setError("Poné cuántos hay (0 si no hay ninguno)."); return; }
    setEnviando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/stock/conteo", { method: "POST", body: JSON.stringify(conOpId("conteo", { renglones: [{ sku: articulo.sku, contado: n }] })) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo guardar el conteo");
      olvidarOp("conteo");
      if (guiando) setPasados((p) => [...p, articulo.sku]);
      setHecho(data.resultados?.[0] || null);
      cargar();
    } catch (e) {
      setError(e.message);
    }
    setEnviando(false);
  };

  const otro = () => { setArticulo(null); setHecho(null); setContado(""); setError(null); setGuiando(false); };
  const guia = info?.guiado;
  const faltanGuia = pendientesGuiado(guia);
  const siguientes = faltanGuia.filter((a) => !pasados.includes(a.sku) && a.sku !== articulo?.sku);
  const empezarGuia = () => { setPasados([]); setGuiando(true); elegir(faltanGuia[0]); };
  const seguirGuia = () => { if (siguientes.length) elegir(siguientes[0]); else otro(); };
  const saltear = () => { setPasados((p) => [...p, articulo.sku]); seguirGuia(); };
  const ex = info?.exactitud;
  const sugeridos = info?.para_contar || [];

  return (
    <Modal open onClose={onClose} title="🔢 Contar stock">
      <div className="p-4 overflow-y-auto text-gypi-text">
        {!articulo && (
          <>
            <div className="text-[13px] text-gypi-dim mb-3">Contá lo que hay en el estante y anotalo. Si no coincide con Gypi, se corrige solo.</div>
            {faltanGuia.length > 0 && (
              <section aria-label="Conteo guiado" className="p-3 rounded-xl border-[1.5px] border-gypi-green/40 bg-gypi-green/10 mb-3 flex flex-col gap-2">
                <div>
                  <div className="text-[16px] font-bold">🏁 Conteo guiado</div>
                  <div className="text-[13px] text-gypi-dim">Los {guia.total} artículos que más se usan, de a uno. Podés cortar y seguir después.</div>
                </div>
                <svg role="img" aria-label={`Van ${guia.contados} de ${guia.total}`} viewBox={`0 0 ${guia.total} 1`} preserveAspectRatio="none" className="h-2 w-full rounded-full bg-gypi-surface">
                  {guia.contados > 0 && <rect x="0" y="0" width={guia.contados} height="1" className="fill-gypi-green" />}
                </svg>
                <button type="button" onClick={empezarGuia} className="g-btn g-btn-primary w-full min-h-[52px]">
                  {guia.contados > 0 ? `Seguir: van ${guia.contados} de ${guia.total}` : "Empezar el conteo"}
                </button>
              </section>
            )}
            {ex?.conteos > 0 && (
              <div role="status" className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-3 text-[13px]">
                Último mes: <b>{ex.coinciden} de {ex.conteos}</b> conteos coincidieron con Gypi ({ex.pct}%).
              </div>
            )}
            {escanerDisponible() && (
              <div className="mb-2">
                <button onClick={() => setEscaneando(!escaneando)} aria-pressed={escaneando} className="g-btn g-btn-primary w-full min-h-[52px]">
                  {escaneando ? "Cerrar la cámara" : "📷 Escanear el artículo que contás"}
                </button>
                {escaneando && <div className="mt-2"><EscanerCodigo onCodigo={alEscanear} ayuda="Apuntá a la etiqueta del estante" /></div>}
              </div>
            )}
            <input className="g-input w-full mb-2" value={texto} inputMode="search" aria-label="Buscar artículo para contar"
              placeholder="O buscalo por nombre o código" onFocus={() => asegurarLista().catch(() => setError("No se pudo leer el stock."))}
              onChange={(e) => setTexto(e.target.value)} />
            {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
            {filtrados.length > 0 && (
              <ul aria-label="Artículos" className="list-none p-0 m-0 flex flex-col gap-1.5 mb-3">
                {filtrados.slice(0, MAX_VISIBLES).map((a) => (
                  <li key={a.sku}>
                    <button onClick={() => elegir(a)} className="w-full min-h-[52px] text-left bg-gypi-surface rounded-xl px-3 py-2 border border-gypi-border cursor-pointer font-body text-gypi-text">
                      <div className="text-[14px] font-bold">{a.nombre || a.sku}</div>
                      <div className="text-[12px] text-gypi-dim">{a.sku}{a.unidad ? ` · ${a.unidad}` : ""}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 pt-3 border-t border-gypi-border">
              <div className="text-[14px] font-bold mb-1">Para contar hoy</div>
              {aviso && <div role="alert" className="text-[13px] text-gypi-red mb-2">{aviso}</div>}
              {!aviso && info === null && <div className="text-[13px] text-gypi-dim" role="status">Buscando qué conviene contar…</div>}
              {info && !sugeridos.length && <div className="text-[13px] text-gypi-dim">No hay nada urgente para contar. Podés contar cualquier artículo escaneándolo.</div>}
              {sugeridos.length > 0 && (
                <ul aria-label="Para contar hoy" className="list-none p-0 m-0 flex flex-col gap-1.5">
                  {sugeridos.map((s) => (
                    <li key={s.sku}>
                      <button onClick={() => elegir(s)} className="w-full min-h-[52px] text-left bg-gypi-surface rounded-xl px-3 py-2 border border-gypi-border cursor-pointer font-body text-gypi-text">
                        <div className="text-[14px] font-bold">{s.nombre}</div>
                        <div className={`text-[12px] ${s.prioridad === 1 ? "text-gypi-red font-semibold" : "text-gypi-dim"}`}>{s.motivo}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        {articulo && !hecho && (
          <>
            {guiando && <div className="text-[13px] font-bold text-gypi-dim mb-2">🏁 Conteo guiado · {siguientes.length ? `después de este ${siguientes.length === 1 ? "queda 1" : `quedan ${siguientes.length}`}` : "es el último"}</div>}
            <div className="p-3 rounded-xl bg-gypi-surface border border-gypi-border mb-3 flex items-center gap-3">
              {articulo.foto_url && <FotoArticulo url={articulo.foto_url} nombre={articulo.nombre || articulo.sku} />}
              <div className="min-w-0">
                <div className="text-[16px] font-bold">{articulo.nombre || articulo.sku}</div>
                <div className="text-[12px] text-gypi-dim">{articulo.sku}{articulo.unidad ? ` · ${articulo.unidad}` : ""}</div>
              </div>
            </div>
            <label className="g-label" htmlFor="conteo-cantidad">¿Cuántos hay?{articulo.unidad ? ` (${articulo.unidad})` : ""}</label>
            <input key={articulo.sku} id="conteo-cantidad" className="g-input w-full mb-1 text-[20px]" inputMode="decimal" autoFocus value={contado}
              onChange={(e) => setContado(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") guardar(); }} placeholder="Ej: 12 (0 si no hay)" />
            <div className="text-[12px] text-gypi-dim mb-3">Contá todo lo que hay, también lo que esté en otro lugar del depósito.</div>
            {error && <div role="alert" className="text-[13px] text-gypi-red mb-2">{error}</div>}
            <button onClick={guardar} disabled={enviando || !String(contado).trim()} className="g-btn g-btn-primary w-full mb-2">{enviando ? "Guardando…" : "Guardar conteo"}</button>
            {guiando && <button onClick={saltear} disabled={enviando} className="g-btn g-btn-secondary w-full mb-2">Saltear por ahora</button>}
            <button onClick={otro} disabled={enviando} className="g-btn g-btn-secondary w-full">{guiando ? "Cortar y seguir después" : "Elegir otro artículo"}</button>
          </>
        )}

        {hecho && (
          <>
            <div role="status" className={`p-3 rounded-xl mb-3 text-[15px] font-semibold ${coincide(hecho.diferencia) ? "bg-gypi-green/10 text-gypi-green" : "bg-gypi-amber/10 text-gypi-amber-ink"}`}>
              {coincide(hecho.diferencia) ? "✅ " : "⚖️ "}{hecho.nombre}
              <div className="text-[14px] font-normal mt-1 text-gypi-text">{textoResultado(hecho)}</div>
            </div>
            {guiando && siguientes.length > 0 && <button onClick={seguirGuia} className="g-btn g-btn-primary w-full mb-2">Siguiente artículo ({siguientes.length === 1 ? "queda 1" : `quedan ${siguientes.length}`})</button>}
            {guiando && !siguientes.length && <div role="status" className="text-[14px] font-semibold mb-3">🎉 Llegaste al final del conteo guiado.</div>}
            {!(guiando && siguientes.length > 0) && <button onClick={otro} className="g-btn g-btn-primary w-full mb-2">Contar otro</button>}
            <button onClick={onClose} className="g-btn g-btn-secondary w-full">Listo</button>
          </>
        )}
      </div>
    </Modal>
  );
}

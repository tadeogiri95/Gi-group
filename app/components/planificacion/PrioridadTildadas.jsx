// app/components/planificacion/PrioridadTildadas.jsx — ② ordenar las OT
// tildadas: número de prioridad a mano, arrastrar y ⚡ orden eficiente.
import { useMemo, useState } from "react";
import { textoObjetivo } from "../../lib/semanaObjetivo";
import SelectorSemana from "../SelectorSemana";
import { materialOt } from "../../lib/ot";
import { buscarOts, quitarPrioridad, semanaVencida } from "../../lib/planificacion";
import NombreOt from "../NombreOt";

// ─── Prioridad ──────────────────────────────────────────────────────────────

/**
 * Número de prioridad que se escribe a mano (Tadeo, 28/10): al salir de la
 * casilla o con Enter, la OT pasa a ese lugar; vacía, se le quita la prioridad.
 */
function NumeroPrioridad({ p, total, disabled, onNumero, onQuitar }) {
  const [texto, setTexto] = useState(p.prioridad ? String(p.prioridad) : "");
  const confirmar = () => {
    const n = Number(texto);
    if (!texto.trim()) { if (p.prioridad) onQuitar(); return; }
    if (!Number.isInteger(n) || n < 1) { setTexto(p.prioridad ? String(p.prioridad) : ""); return; }
    if (n !== p.prioridad) onNumero(Math.min(n, total));
  };
  return (
    <input type="number" inputMode="numeric" min={1} max={total} value={texto} disabled={disabled}
      onChange={(e) => setTexto(e.target.value)} onBlur={confirmar}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      aria-label={`Prioridad de la OT ${p.ot}`} placeholder="—"
      className={`g-input w-[64px] shrink-0 text-center text-[14px] font-bold ${p.prioridad ? "text-gypi-amber-ink" : "text-gypi-dim"}`} />
  );
}

/**
 * ② Prioridad de las OT tildadas (Tadeo, 29/10: solo las tildadas). Arrastrar
 * o ▲▼ cambia el orden sin poner números (onOrdenar); el número lo pone solo
 * quien lo escribe (onNumero) o ⚡, que propone los del orden más eficiente.
 * Sin número ni orden a mano, van por fecha objetivo.
 */
export default function PrioridadTildadas({ ots, sinColumna, aviso, onAplicar, onOrdenar, onNumero, onEficiente, onBorrar, conNumeroDivision = 0, modo, hoy, onSemana, abierta = true, onAbrir = () => {} }) {
  const [arrastre, setArrastre] = useState(null);
  // Buscador (Tadeo, 29/10): filtra lo que se ve; los lugares siguen siendo los de toda la lista
  const [busca, setBusca] = useState("");
  const lista = useMemo(() => {
    let n = 0;
    return ots.map((p) => (Number.isInteger(p.prioridad) && p.prioridad > 0 ? { ...p, prioridad: ++n } : { ...p, prioridad: null }));
  }, [ots]);
  const aplicar = (nueva) => onAplicar(nueva);
  const mover = (desde, hasta) => {
    const ids = lista.map((p) => p.id);
    const [x] = ids.splice(desde, 1);
    ids.splice(hasta, 0, x);
    onOrdenar(ids);
  };

  // Arrastrar con el dedo o el mouse desde la manija ⠿
  const filtrando = busca.trim() !== "";
  const visibles = new Set(buscarOts(lista, busca).map((p) => p.id));
  const empezar = (e, i) => {
    if (sinColumna || filtrando) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastre({ desde: i, sobre: i });
  };
  const moverPuntero = (e) => {
    if (!arrastre || typeof document === "undefined" || !document.elementFromPoint) return;
    const fila = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-fila]");
    const i = fila ? Number(fila.getAttribute("data-fila")) : null;
    if (i != null && i !== arrastre.sobre) setArrastre({ ...arrastre, sobre: i });
  };
  const soltar = () => {
    if (!arrastre) return;
    const { desde, sobre } = arrastre;
    setArrastre(null);
    if (desde !== sobre) mover(desde, sobre);
  };

  const conNumero = lista.filter((p) => p.prioridad > 0).length;
  return (
    <section aria-label="Prioridad de las OT" className="g-card mb-3">
      {/* Se puede achicar (Tadeo, 24/11: "ocupa mucho espacio"); se recuerda en este navegador */}
      <button type="button" onClick={() => onAbrir(!abierta)} aria-expanded={abierta}
        className="w-full flex items-center gap-2 bg-transparent border-0 p-0 min-h-11 cursor-pointer text-left text-gypi-text">
        <span className="g-label flex-1">② Prioridad de las tildadas · {lista.length === 1 ? "1 OT" : `${lista.length} OT`}</span>
        <span className="text-xs font-bold text-gypi-amber-ink">{abierta ? "Cerrar ▲" : "Abrir ▼"}</span>
      </button>
      {aviso && !abierta && <div role="status" className="text-[13px] text-gypi-dim mt-1">{aviso}</div>}
      {abierta && (
      <div className="mt-1">
      <div className="text-[13px] text-gypi-dim mb-2 leading-normal">
        Arrastrá las OT desde ⠿ o usá ▲▼ para cambiar el orden: no les pone número. El número lo ponés vos escribiéndolo (la 1 es la más urgente) o ⚡; al escribir uno, la lista vuelve a ordenarse por número y, sin número, por semana de entrega (la SEMANA del Plan de trabajo, que podés cambiar acá y pasa a la planilla). Es el único orden que usa el plan. 🧹 Borrar prioridades saca los números de todas las OT de la división.
      </div>
      {sinColumna && <div role="alert" className="text-[13px] text-gypi-red mb-2">Para ordenar las OT falta correr la migración 137 en Supabase.</div>}
      {aviso && <div role="status" className="text-[13px] text-gypi-dim mb-2">{aviso}</div>}
      {!lista.length ? (
        <div className="text-sm text-gypi-dim py-3 text-center">Tildá en ① las OT que querés planificar.</div>
      ) : (
        <>
          <div className="flex gap-2 mb-1">
            <button type="button" onClick={onEficiente} disabled={sinColumna || lista.length < 2} className="g-btn g-btn-secondary flex-1">⚡ Ordenar de la forma más eficiente</button>
            <button type="button" onClick={onBorrar} disabled={sinColumna || !conNumeroDivision} className="g-btn g-btn-secondary flex-1">🧹 Borrar prioridades</button>
          </div>
          <div className="text-xs text-gypi-dim mb-2">
            Pone los números por vos (después los podés cambiar): arranca por la semana de entrega más cercana (las sin semana van al final) y prueba cambiar de lugar las OT vecinas. Se queda con el cambio si, con el horario normal, 1) llegan más OT a su semana; si empatan, 2) suman menos días de atraso; si empatan, 3) terminan todas antes.
          </div>
          <input type="search" className="g-input w-full mb-1" value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar OT, cliente u obra" aria-label="Buscar en la prioridad" />
          {filtrando && (
            <div className="text-xs text-gypi-dim mb-2">
              {!visibles.size ? `Ninguna OT coincide con “${busca.trim()}”.` : `${visibles.size === 1 ? "1 OT" : `${visibles.size} OT`} de ${lista.length}. Mientras buscás, movelas con ▲▼ o escribiendo su número (arrastrar se apaga).`}
            </div>
          )}
          <ol className="list-none m-0 p-0 flex flex-col gap-1.5">
            {lista.map((p, i) => {
              if (!visibles.has(p.id)) return null;
              const destino = arrastre && arrastre.sobre === i && arrastre.desde !== i;
              const material = materialOt(p).map((m) => `${m.label} ${m.valor}`).join(" · ");
              return (
                <li key={p.id} data-fila={i} aria-label={`OT ${p.ot}`}
                  className={`flex items-center gap-2 bg-gypi-surface rounded-xl p-2.5 border ${destino ? "border-gypi-amber" : "border-gypi-border"} ${arrastre?.desde === i ? "opacity-60" : ""}`}>
                  <button type="button" aria-label={`Arrastrar OT ${p.ot}`} disabled={sinColumna || filtrando}
                    onPointerDown={(e) => empezar(e, i)} onPointerMove={moverPuntero} onPointerUp={soltar} onPointerCancel={() => setArrastre(null)}
                    className="touch-none select-none min-w-[44px] min-h-[44px] bg-transparent border-none text-xl text-gypi-dim cursor-grab">⠿</button>
                  <NumeroPrioridad key={`${p.id}-${p.prioridad || 0}`} p={p} total={lista.length} disabled={sinColumna}
                    onNumero={(n) => onNumero(p.id, n)} onQuitar={() => aplicar(quitarPrioridad(lista, p.id))} />
                  <div className="flex-1 min-w-0">
                    <NombreOt proyecto={p} truncar className="block text-[14px]" />
                    {semanaVencida(p, hoy) && <div className="text-xs font-bold text-gypi-red" data-vencida>🔴 Semana vencida · {textoObjetivo(p)}</div>}
                    <div className="text-xs text-gypi-dim truncate">{[p.obra, modo === "entrega" ? textoObjetivo(p, modo) || "sin entrega" : null, material].filter(Boolean).join(" · ")}</div>
                    <SelectorSemana proyecto={p} modo={modo} hoy={hoy} onCambio={onSemana} compacto />
                  </div>
                  <div className="flex flex-col">
                    <button type="button" aria-label={`Subir OT ${p.ot}`} disabled={sinColumna || i === 0} onClick={() => mover(i, i - 1)}
                      className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-dim cursor-pointer disabled:opacity-30">▲</button>
                    <button type="button" aria-label={`Bajar OT ${p.ot}`} disabled={sinColumna || i === lista.length - 1} onClick={() => mover(i, i + 1)}
                      className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-dim cursor-pointer disabled:opacity-30">▼</button>
                  </div>
                  {p.prioridad > 0 && (
                    <button type="button" aria-label={`Quitar prioridad de la OT ${p.ot}`} onClick={() => aplicar(quitarPrioridad(lista, p.id))}
                      className="min-w-[44px] min-h-[44px] bg-transparent border-none text-gypi-dim cursor-pointer">✕</button>
                  )}
                </li>
              );
            })}
          </ol>
          {conNumero > 0 && <div className="text-xs text-gypi-dim mt-2">{conNumero === 1 ? "1 OT ordenada a mano" : `${conNumero} OT ordenadas a mano`}.</div>}
        </>
      )}
      </div>
      )}
    </section>
  );
}

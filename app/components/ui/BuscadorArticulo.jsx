"use client";
// BuscadorArticulo — El único buscador de artículos del MRP (D1, auditoría
// 28/11). Antes había 5 escritos por separado (Movimientos, Pedir material,
// Remitos, Facturas y Pedir para un problema), cada uno con su lista, su
// cantidad de sugerencias y su aviso. Ahora todos usan este:
//  - las mismas reglas (sugerirArticulos: palabras en el nombre, código o
//    familia; solo los activos; los urgentes primero),
//  - el mismo teclado (↓ ↑ marcan, Enter elige, Escape borra; useTecladoLista),
//  - el mismo aviso cuando hay más de los que se ven,
//  - y el salto a la cantidad después de elegir (K1): onElegir decide a qué
//    campo ir con enfocarLuego, o se pasa irA con el selector.
import { useMemo, useState } from "react";
import { sugerirArticulos, MAX_SUGERIDOS } from "../../lib/stock";
import { useTecladoLista, CLASE_MARCADA, enfocarLuego } from "../../hooks/useTecladoLista";

/**
 * @param {object} p
 * @param {object[]} p.articulos  Los artículos del MRP.
 * @param {(a: object) => void} p.onElegir  Qué hacer con el elegido.
 * @param {string} [p.texto]  Lo escrito, si lo maneja la pantalla (si no, lo maneja el buscador y se borra al elegir).
 * @param {(t: string) => void} [p.onTexto]
 * @param {string} [p.irA]  Selector del campo al que va el cursor después de elegir (K1).
 * @param {string} [p.id]  id del campo (para su <label>).
 * @param {string} [p.etiqueta]  Nombre del campo cuando no tiene <label>.
 * @param {string} [p.placeholder]
 * @param {number} [p.max]  Cuántos se muestran (los demás se avisan).
 * @param {string} [p.titulo]  Nombre de la lista de encontrados.
 */
export default function BuscadorArticulo({
  articulos, onElegir, texto: textoDe, onTexto, irA, id, etiqueta, placeholder = "Nombre o código",
  max = MAX_SUGERIDOS, titulo = "Artículos encontrados", maxLength = 200, className = "",
}) {
  const [propio, setPropio] = useState("");
  const controlado = textoDe !== undefined;
  const texto = controlado ? textoDe : propio;
  const cambiar = (t) => { if (!controlado) setPropio(t); onTexto?.(t); };
  const { lista, resto } = useMemo(() => sugerirArticulos(articulos, texto, max), [articulos, texto, max]);
  const elegir = (a) => {
    if (!controlado) setPropio("");
    onElegir(a);
    if (irA) enfocarLuego(irA);
  };
  const teclado = useTecladoLista(lista, elegir, () => cambiar(""));
  return (
    <div className={className}>
      <input id={id} aria-label={etiqueta} className="g-input w-full mb-1" value={texto} onChange={(e) => cambiar(e.target.value)} onKeyDown={teclado.onKeyDown}
        autoComplete="off" maxLength={maxLength} placeholder={placeholder} />
      {lista.length > 0 && (
        <ul aria-label={titulo} className="list-none p-0 m-0 mb-2 flex flex-col gap-1">
          {lista.map((a, i) => (
            <li key={a.sku}>
              <button type="button" {...teclado.props(i)} onClick={() => elegir(a)}
                className={`w-full min-h-[44px] text-left bg-gypi-bg rounded-lg px-2 border border-gypi-border cursor-pointer font-body text-gypi-text text-[13px] ${i === teclado.activa ? CLASE_MARCADA : ""}`}>
                <b>{a.nombre || a.sku}</b> <span className="text-gypi-dim">· {a.sku}{a.unidad ? ` · ${a.unidad}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {resto > 0 && (
        <div role="status" className="text-[12px] text-gypi-dim mb-2">Hay {resto} más. Escribí otra palabra del nombre o el código para encontrarlo.</div>
      )}
    </div>
  );
}

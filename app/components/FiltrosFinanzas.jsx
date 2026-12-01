'use client';
// app/components/FiltrosFinanzas.jsx — La barra de filtros de los cuadros de
// Finanzas (01/12, pedido de Tadeo). La usan el 📚 Mayor de cuentas, los
// cheques y los movimientos de la ficha de un proveedor o de un cliente.
// Las reglas están en app/lib/filtrosFinanzas.js.
//
// Arriba siempre se ve el buscador de texto; "⚙ Filtros" abre el resto
// (fechas, proveedor o cliente, monto, debe o haber, tipo, cuenta contra),
// cada cuadro muestra solo los que le sirven. "Limpiar" saca todo.
import { useState } from "react";
import { FILTROS_VACIOS, cuantosFiltros, errorFiltros } from "../lib/filtrosFinanzas";
import { Chip, SelectBuscable } from "./ui";

/**
 * @typedef {{ valor: string, nombre: string }} Opcion
 * @param {{
 *   valor: Partial<typeof FILTROS_VACIOS>,
 *   onChange: (f: typeof FILTROS_VACIOS) => void,
 *   placeholder?: string,
 *   fechas?: string,
 *   monto?: boolean,
 *   entidad?: { etiqueta: string, opciones: Opcion[] },
 *   lado?: { etiqueta: string, opciones: Opcion[] },
 *   tipo?: { etiqueta: string, opciones: Opcion[] },
 *   contra?: { etiqueta: string, opciones: Opcion[] },
 *   abierto?: boolean,
 *   children?: any,
 * }} props fechas = la etiqueta de las fechas ("Fecha", "Vence"); sin ella no se muestran. children = lo que va al lado del buscador.
 */
export default function FiltrosFinanzas({ valor, onChange, placeholder = "Buscar", fechas = "", monto = false, entidad, lado, tipo, contra, abierto = false, children }) {
  const [ver, setVer] = useState(abierto);
  const f = { ...FILTROS_VACIOS, ...valor };
  const set = (k, v) => onChange({ ...f, [k]: v });
  const de = (k) => (e) => set(k, e.target.value);
  const activos = cuantosFiltros(f);
  const hayAlgo = activos > 0 || f.texto.trim() !== "";
  const error = errorFiltros(f);
  const etiqueta = "flex flex-col gap-1 text-[12px] text-gypi-dim";
  const lista = (k, conf) => conf && (
    <label className={`${etiqueta} flex-1 min-w-[170px]`}>{conf.etiqueta}
      <SelectBuscable className="g-input w-full" listaAncha value={f[k]} onChange={de(k)} aria-label={conf.etiqueta}>
        <option value="">Todos</option>
        {conf.opciones.map((o) => <option key={o.valor} value={o.valor}>{o.nombre}</option>)}
      </SelectBuscable>
    </label>
  );

  return (
    <section aria-label="Filtros" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input className="g-input flex-1 min-w-[180px]" aria-label="Buscar texto" placeholder={placeholder} value={f.texto} onChange={de("texto")} />
        <button type="button" onClick={() => setVer((v) => !v)} aria-expanded={ver}
          className={`min-h-[44px] px-3 rounded-lg border text-[13px] font-semibold cursor-pointer ${activos ? "bg-gypi-amber/15 border-gypi-amber text-gypi-amber-ink" : "bg-gypi-bg border-gypi-border text-gypi-dim"}`}>
          ⚙ Filtros{activos ? ` (${activos})` : ""}
        </button>
        {hayAlgo && <button type="button" className="g-btn g-btn-secondary" onClick={() => onChange({ ...FILTROS_VACIOS })}>✕ Limpiar</button>}
        {children}
      </div>
      {ver && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-gypi-border bg-gypi-surface p-2">
          {fechas && (
            <>
              <label className={etiqueta}>{fechas} desde
                <input type="date" className="g-input" aria-label={`${fechas} desde`} value={f.desde} onChange={de("desde")} />
              </label>
              <label className={etiqueta}>{fechas} hasta
                <input type="date" className="g-input" aria-label={`${fechas} hasta`} value={f.hasta} onChange={de("hasta")} />
              </label>
            </>
          )}
          {monto && (
            <>
              <label className={etiqueta}>Monto desde ($)
                <input className="g-input w-[140px]" inputMode="decimal" aria-label="Monto desde" placeholder="0" value={f.montoDesde} onChange={de("montoDesde")} />
              </label>
              <label className={etiqueta}>Monto hasta ($)
                <input className="g-input w-[140px]" inputMode="decimal" aria-label="Monto hasta" placeholder="sin tope" value={f.montoHasta} onChange={de("montoHasta")} />
              </label>
            </>
          )}
          {lista("entidad", entidad)}
          {lista("tipo", tipo)}
          {lista("contra", contra)}
          {lado && (
            <div className={etiqueta} role="group" aria-label={lado.etiqueta}>{lado.etiqueta}
              <div className="flex flex-wrap gap-1">
                <Chip active={!f.lado} onClick={() => set("lado", "")}>Todos</Chip>
                {lado.opciones.map((o) => <Chip key={o.valor} active={f.lado === o.valor} onClick={() => set("lado", o.valor)}>{o.nombre}</Chip>)}
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {error}</p>}
    </section>
  );
}

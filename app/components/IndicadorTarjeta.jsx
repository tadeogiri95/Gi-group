'use client';
// app/components/IndicadorTarjeta.jsx — Una tarjeta de indicador (K1, 28/12;
// reglas en app/lib/indicadores.js): el número con su color según la meta, la
// meta, la tendencia de las últimas semanas, el cambio contra la anterior y,
// al tocarla, lo que más lo empuja.
import { useState } from "react";
import { textoCambio } from "../lib/indicadores";

const TONO = {
  bien: { txt: "text-gypi-green-ink", caja: "bg-gypi-green/10 border-gypi-green/25", linea: "stroke-gypi-green", palabra: "En la meta" },
  atencion: { txt: "text-gypi-amber-ink", caja: "bg-gypi-amber/10 border-gypi-amber/25", linea: "stroke-gypi-amber", palabra: "Cerca de la meta" },
  mal: { txt: "text-gypi-red-ink", caja: "bg-gypi-red/10 border-gypi-red/25", linea: "stroke-gypi-red", palabra: "Lejos de la meta" },
};
const SIN = { txt: "text-gypi-dim", caja: "bg-gypi-surface border-gypi-border", linea: "stroke-gypi-dim", palabra: "Sin dato" };
const fmt = (v) => (v == null ? "—" : v.toLocaleString("es-AR", { maximumFractionDigits: 1 }));

/** La línea de las últimas semanas (SVG con atributos, sin estilos sueltos). */
export function Tendencia({ serie = [], meta, clase, periodo = "semana" }) {
  const W = 100, H = 28;
  const n = serie.length;
  if (n < 2) return null;
  const x = (i) => (i / (n - 1)) * W;
  // De 0 a 100, o hasta el valor más alto si pasa (horas de más)
  const tope = Math.max(100, meta?.atencion || 0, ...serie.map((s) => s.valor || 0));
  const y = (v) => H - 2 - (Math.max(0, Math.min(tope, v)) / tope) * (H - 4);
  const puntos = serie.map((s, i) => (s.valor == null ? null : `${x(i).toFixed(1)},${y(s.valor).toFixed(1)}`)).filter(Boolean);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-7 block" role="img" aria-label={`Últim${periodo === "mes" ? "os" : "as"} ${n} ${periodo === "mes" ? "meses" : "semanas"}: ${serie.map((s) => fmt(s.valor)).join(", ")}`}>
      {meta && <line x1="0" x2={W} y1={y(meta.bien)} y2={y(meta.bien)} className="stroke-gypi-border" strokeWidth="1" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
      {puntos.length > 1 && <polyline points={puntos.join(" ")} fill="none" className={clase} strokeWidth="2" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** @param {{ ind: object, goto?: Function }} props */
export default function IndicadorTarjeta({ ind, goto }) {
  const [abierta, setAbierta] = useState(false);
  const t = TONO[ind.color] || SIN;
  const cambio = textoCambio(ind.cambio, ind.meta, ind.periodo, ind.unidad);
  const unidad = ind.unidad === "%" ? " %" : ind.unidad ? ` ${ind.unidad}` : "";
  return (
    <li className={`rounded-xl border ${t.caja}`}>
      <button type="button" onClick={() => setAbierta((x) => !x)} aria-expanded={abierta} className="w-full flex flex-col gap-0.5 px-3 py-2.5 text-left cursor-pointer bg-transparent border-none font-body">
        <span className="text-[12px] font-bold text-gypi-dim leading-tight">{ind.titulo}</span>
        <span className={`mt-1 font-heading text-[26px] font-extrabold leading-none tabular-nums ${t.txt}`}>{fmt(ind.valor)}{ind.valor == null ? "" : unidad}</span>
        <span className={`text-[12px] font-bold ${t.txt}`}>{t.palabra}</span>
        <span className="text-[12px] text-gypi-dim">Meta {ind.meta?.menor ? "hasta" : ""} {fmt(ind.meta?.bien)}{unidad}{ind.meta?.menor ? "" : " o más"}</span>
        <Tendencia serie={ind.serie} meta={ind.meta} clase={t.linea} periodo={ind.periodo} />
        {ind.periodoTexto && <span className="text-[12px] text-gypi-dim">{ind.periodoTexto}</span>}
        {cambio && <span className={`text-[12px] ${cambio.mejor == null ? "text-gypi-dim" : cambio.mejor ? "text-gypi-green-ink" : "text-gypi-red-ink"}`}>{cambio.texto}</span>}
      </button>
      {abierta && (
        <div className="px-3 pb-2.5 text-[12px] text-gypi-text">
          <p className="m-0 mb-1 text-gypi-dim">{ind.pregunta} {ind.base}.</p>
          {ind.culpables?.length > 0 && (
            <>
              <p className="m-0 font-bold">{ind.tituloCulpables || "Lo que más lo empuja"}</p>
              <ul className="m-0 mb-1.5 pl-4">
                {ind.culpables.map((c, i) => <li key={i}>{c.texto} · <b>{c.detalle}</b></li>)}
              </ul>
            </>
          )}
          {ind.destino && goto && <button type="button" onClick={() => goto(ind.destino)} className="g-btn g-btn-secondary w-full">Ver el detalle</button>}
        </div>
      )}
    </li>
  );
}

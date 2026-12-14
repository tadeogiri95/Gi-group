'use client';
// app/components/FinanzasEquilibrio.jsx — Budget 2027, parte 4 (13/12): el
// tablero "Equilibrio y márgenes" del Estado de Resultados. Margen de
// contribución, costos fijos, punto de equilibrio por mes y por semana,
// margen de seguridad, rentabilidad sobre precio (antes y después de
// ganancias) y el bono por tramos (14/12, configurables), real contra
// presupuesto.
// Cálculos en app/lib/finanzasEquilibrio.js; la marca Variable/Fijo, en
// ⚙ Variable / Fijo.
// 14/12 (rediseño, pedido de Tadeo): arriba, tarjetas con los 5 números que
// importan (entregas, margen, equilibrio, rentabilidad y bono) con el
// presupuesto y la diferencia; la fórmula del equilibrio a la vista; un
// gráfico de entregas contra equilibrio por mes; los tramos del bono; y el
// detalle (todos los indicadores y mes por mes) en secciones que se abren.
import { equilibrio, partidasPresupuesto, partidasReales } from "../lib/finanzasEquilibrio";
import { tramosBono } from "../lib/finanzasBonos";
import { nombreMes } from "../lib/finanzasResultados";
import { hoyAr } from "../lib/finanzasOperaciones";

const miles = (n) => (n == null ? "—" : Math.round(Number(n) || 0).toLocaleString("es-AR"));
/** 14/12 (rediseño): en las tarjetas, en millones ("4.120 M") si es grande. */
const corto = (n) => {
  if (n == null) return "—";
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString("es-AR", { maximumFractionDigits: Math.abs(v) >= 1e8 ? 0 : 1 })} M`;
  return miles(v);
};
const pct = (n) => (n == null ? "—" : `${String(n).replace(".", ",")} %`);

/** Verde si el real es mejor que el presupuesto; mas = true si "más" es mejor. */
function colorComparado(real, ppto, mas) {
  if (real == null || ppto == null || Math.abs(real - ppto) < 0.005) return "";
  return (real > ppto) === mas ? "text-gypi-green-ink" : "text-gypi-red";
}

const FILAS = [
  { k: "entregas", nombre: "Entregas netas", f: miles, mas: true },
  { k: "variables", nombre: "Costos variables", f: miles, mas: false },
  { k: "variables_pct", nombre: "  % sobre entregas", f: pct, mas: false, sub: true },
  { k: "mc", nombre: "Margen de contribución", f: miles, mas: true, fuerte: true },
  { k: "mc_pct", nombre: "  % sobre entregas", f: pct, mas: true, sub: true },
  { k: "fijos", nombre: "Costos fijos (netos de otros ingresos)", f: miles, mas: false },
  { k: "pe", nombre: "Punto de equilibrio del lapso", f: miles, mas: false, fuerte: true },
  { k: "pe_mes", nombre: "  por mes", f: miles, mas: false, sub: true },
  { k: "pe_semana", nombre: "  por semana", f: miles, mas: false, sub: true },
  { k: "margen_seguridad", nombre: "Margen de seguridad", f: pct, mas: true },
  { k: "rai", nombre: "Resultado antes de ganancias", f: miles, mas: true },
  { k: "rentabilidad", nombre: "Rentabilidad sobre precio (antes de ganancias)", f: pct, mas: true, fuerte: true },
  { k: "ganancias", nombre: "Impuesto a las ganancias", f: miles, mas: false },
  { k: "rentabilidad_neta", nombre: "Rentabilidad sobre precio (neta)", f: pct, mas: true, fuerte: true },
];

export default function FinanzasEquilibrio({ datos, renglonesPpto = null, errorPpto = null, onConfigBonos = null }) {
  const n = datos.meses.length;
  const marcas = datos.config?.comportamiento || {};
  const tramos = tramosBono(datos.config?.bonos);
  const real = equilibrio(partidasReales(datos), n, marcas, tramos);
  // renglonesPpto ya viene con lo de la división (presupuestoDeDivision)
  const ppto = renglonesPpto ? equilibrio(partidasPresupuesto(datos.meses, renglonesPpto), n, marcas, tramos) : null;
  const conPpto = !!ppto?.hay;
  const entregasMes = n ? real.total.entregas / n : 0;
  const t = real.total;
  const tp = conPpto ? ppto.total : null;

  return (
    <section aria-label="Equilibrio y márgenes" className="mb-4 flex flex-col gap-4 text-[13px] text-gypi-text">
      {errorPpto && <p role="alert" className="m-0 text-[13px] text-gypi-red">⚠ {errorPpto}</p>}
      {renglonesPpto && !conPpto && <p className="m-0 text-[13px] text-gypi-amber-ink">⚠ No hay presupuesto cargado para estos meses: se ve solo el real. Cargalo en 📥 Presupuesto.</p>}

      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(190px,1fr))]" role="list" aria-label="Resumen del lapso">
        <Tarjeta titulo="Entregas netas" valor={corto(t.entregas)} sub={`${corto(entregasMes)} por mes`} ppto={tp && corto(tp.entregas)} delta={tp && deltaPct(t.entregas, tp.entregas)} mas />
        <Tarjeta titulo="Margen de contribución" valor={pct(t.mc_pct)} sub={`${corto(t.mc)} en el lapso`} ppto={tp && pct(tp.mc_pct)} delta={tp && deltaPuntos(t.mc_pct, tp.mc_pct)} mas />
        <Tarjeta titulo="Punto de equilibrio" valor={`${corto(t.pe_mes)} / mes`} sub={t.pe_semana == null ? "sin margen positivo" : `${corto(t.pe_semana)} por semana`} ppto={tp && `${corto(tp.pe_mes)} / mes`} delta={tp && deltaPct(t.pe_mes, tp.pe_mes)} mas={false} />
        <Tarjeta titulo="Rentabilidad sobre precio" valor={pct(t.rentabilidad)} sub={`neta ${pct(t.rentabilidad_neta)} (después de ganancias)`} ppto={tp && pct(tp.rentabilidad)} delta={tp && deltaPuntos(t.rentabilidad, tp.rentabilidad)} mas />
        <Tarjeta titulo="Bono del lapso" valor={t.bono_tramo == null ? "Sin bono" : corto(t.bono_monto)} sub={t.bono_tramo == null ? `primer tramo desde ${pct(tramos[0]?.rentabilidad)}` : `${pct(t.bono_pct)} de las entregas`} ppto={tp && (tp.bono_tramo == null ? "sin bono" : corto(tp.bono_monto))} />
      </div>

      <div className="rounded-lg border border-gypi-border bg-gypi-surface px-3 py-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-semibold">Cómo sale el equilibrio:</span>
        <span>costos fijos <b className="font-mono">{corto(t.fijos)}</b> ÷ margen de contribución <b className="font-mono">{pct(t.mc_pct)}</b> = <b className="font-mono">{corto(t.pe)}</b> en el lapso.</span>
        <span className="text-gypi-dim">Entregando eso, el margen paga justo los fijos y el resultado da cero. Margen de seguridad: <b>{pct(t.margen_seguridad)}</b> (cuánto pueden bajar las entregas antes de perder).</span>
      </div>

      <GraficoEquilibrio meses={datos.meses} real={real.meses} />

      <section aria-label="Bono por tramos" className="rounded-lg border border-gypi-border p-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-[15px] font-bold">Bono por tramos</h3>
          {onConfigBonos && <button type="button" className="g-btn g-btn-secondary" onClick={onConfigBonos}>⚙ Tramos del bono</button>}
        </div>
        <p className="m-0 text-[13px]">
          Con lo real (rentabilidad {pct(t.rentabilidad)}): {t.bono_tramo == null ? <b>todavía no se alcanza ningún tramo.</b> : <><b>bono de {miles(t.bono_monto)}</b> en el lapso ({pct(t.bono_pct)} de {miles(t.entregas)} entregados, tramo desde {pct(t.bono_tramo)}).</>}
          {conPpto && <span className="text-gypi-dim"> Presupuesto: {tp.bono_tramo == null ? "sin bono" : `${miles(tp.bono_monto)} (tramo desde ${pct(tp.bono_tramo)})`}.</span>}
        </p>
        <div className="overflow-x-auto border border-gypi-border rounded-lg">
          <table className="w-full border-collapse" aria-label="Tramos del bono">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Tramo</th>
                <th className="text-right px-2 py-1.5">Bono</th>
                <th className="text-right px-2 py-1.5">Entregas por mes</th>
                <th className="text-right px-2 py-1.5">Bono por mes</th>
                <th className="text-right px-2 py-1.5">Falta por mes</th>
                {conPpto && <th className="text-right px-2 py-1.5">Entregas por mes (ppto.)</th>}
              </tr>
            </thead>
            <tbody>
              {t.tramos.map((x, k) => {
                const falta = x.entregas_mes == null ? null : x.entregas_mes - entregasMes;
                const p = tp?.tramos[k];
                return (
                  <tr key={x.rentabilidad} className={`border-t border-gypi-border ${t.bono_tramo === x.rentabilidad ? "bg-gypi-surface font-semibold" : ""}`}>
                    <td className="px-2 py-1 whitespace-nowrap">desde {pct(x.rentabilidad)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{pct(x.bono)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{x.entregas_mes == null ? "no se llega" : miles(x.entregas_mes)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{x.bono_mes == null ? "—" : miles(x.bono_mes)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${x.alcanzado ? "text-gypi-green-ink" : falta == null ? "" : "text-gypi-red"}`}>{x.alcanzado ? "✓ alcanzado" : falta == null ? "—" : miles(Math.max(falta, 0))}</td>
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{p?.entregas_mes == null ? "no se llega" : miles(p.entregas_mes)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="m-0 text-[12px] text-gypi-dim">Cada tramo: desde qué rentabilidad sobre precio (antes de ganancias) se paga y qué % de las entregas. Se paga el tramo más alto alcanzado. Entregas necesarias = fijos ÷ (% de margen − % del tramo).{t.tramos.some((x) => x.entregas == null) ? ` "No se llega": con un margen de ${pct(t.mc_pct)} ninguna cantidad de entregas alcanza para ese tramo.` : ""}</p>
      </section>

      <details className="rounded-lg border border-gypi-border" open>
        <summary className="cursor-pointer px-3 py-2 font-bold text-[14px]">Todos los indicadores del lapso</summary>
        <div className="overflow-x-auto border-t border-gypi-border">
          <table className="w-full border-collapse" aria-label="Indicadores del lapso">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Indicador</th>
                <th className="text-right px-2 py-1.5">Real</th>
                {conPpto && <th className="text-right px-2 py-1.5">Presupuesto</th>}
                {conPpto && <th className="text-right px-2 py-1.5">Diferencia</th>}
              </tr>
            </thead>
            <tbody>
              {FILAS.map((fila) => (
                <tr key={fila.k} className={`border-t border-gypi-border ${fila.fuerte ? "font-semibold" : ""}`}>
                  <td className={`px-2 py-1 ${fila.sub ? "pl-6 text-gypi-dim" : ""}`}>{fila.nombre.trim()}</td>
                  <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{fila.f(t[fila.k])}</td>
                  {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{fila.f(tp[fila.k])}</td>}
                  {conPpto && <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${colorComparado(t[fila.k], tp[fila.k], fila.mas)}`}>{diferencia(t[fila.k], tp[fila.k], fila.f === pct)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details className="rounded-lg border border-gypi-border">
        <summary className="cursor-pointer px-3 py-2 font-bold text-[14px]">Mes por mes</summary>
        <div className="overflow-x-auto border-t border-gypi-border">
          <table className="w-full border-collapse" aria-label="Equilibrio mes por mes">
            <thead>
              <tr className="bg-gypi-surface">
                <th className="text-left px-2 py-1.5">Mes</th>
                <th className="text-right px-2 py-1.5">Entregas</th>
                <th className="text-right px-2 py-1.5">Equilibrio</th>
                <th className="text-right px-2 py-1.5">Por semana</th>
                <th className="text-right px-2 py-1.5">Arriba / abajo</th>
                <th className="text-right px-2 py-1.5">% margen</th>
                <th className="text-right px-2 py-1.5">Rentab.</th>
                {conPpto && <th className="text-right px-2 py-1.5">Entregas ppto.</th>}
                {conPpto && <th className="text-right px-2 py-1.5">Equilibrio ppto.</th>}
              </tr>
            </thead>
            <tbody>
              {real.meses.map((m, i) => {
                const dif = m.pe == null ? null : m.entregas - m.pe;
                return (
                  <tr key={datos.meses[i]} className="border-t border-gypi-border">
                    <td className="px-2 py-1 whitespace-nowrap">{nombreMes(datos.meses[i])}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.entregas)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.pe)}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{miles(m.pe_semana)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${dif == null ? "" : dif >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{dif == null ? "—" : `${dif > 0 ? "+" : ""}${miles(dif)}`}</td>
                    <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{pct(m.mc_pct)}</td>
                    <td className={`px-2 py-1 text-right font-mono whitespace-nowrap ${m.rentabilidad == null ? "" : m.rentabilidad >= 0 ? "text-gypi-green-ink" : "text-gypi-red"}`}>{pct(m.rentabilidad)}</td>
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.meses[i].entregas)}</td>}
                    {conPpto && <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-gypi-dim">{miles(ppto.meses[i].pe)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="m-0 px-3 py-2 text-[12px] text-gypi-dim">"—" en equilibrio: ese mes no hubo entregas o el margen de contribución fue negativo. Por semana = por mes × 12 ÷ 52.</p>
      </details>
    </section>
  );
}

/** Diferencia real − presupuesto: en puntos si son %, en pesos si no. */
function diferencia(real, ppto, esPct) {
  if (real == null || ppto == null) return "—";
  const d = real - ppto;
  if (esPct) return `${d > 0 ? "+" : ""}${String(Math.round(d * 10) / 10).replace(".", ",")} pts`;
  return `${d > 0 ? "+" : ""}${miles(d)}`;
}
const deltaPct = (real, ppto) => (real == null || ppto == null || Math.abs(ppto) < 0.5 ? null : { v: Math.round(((real - ppto) / Math.abs(ppto)) * 1000) / 10, unidad: "%" });
const deltaPuntos = (real, ppto) => (real == null || ppto == null ? null : { v: Math.round((real - ppto) * 10) / 10, unidad: " pts" });

/** Una tarjeta del resumen: el número grande, una aclaración y el presupuesto con la diferencia. */
function Tarjeta({ titulo, valor, sub, ppto = null, delta = null, mas = true }) {
  const bien = delta && delta.v !== 0 ? (delta.v > 0) === mas : null;
  return (
    <div role="listitem" className="rounded-lg border border-gypi-border bg-gypi-surface px-3 py-2.5 flex flex-col gap-0.5">
      <span className="text-[12px] font-semibold uppercase tracking-wide text-gypi-dim">{titulo}</span>
      <span className="text-[22px] font-bold leading-tight">{valor}</span>
      <span className="text-[12px] text-gypi-dim">{sub}</span>
      {ppto != null && (
        <span className="text-[12px] mt-1 flex flex-wrap items-center gap-1.5">
          <span className="text-gypi-dim">Ppto. {ppto}</span>
          {delta && <span className={`font-semibold ${bien == null ? "text-gypi-dim" : bien ? "text-gypi-green-ink" : "text-gypi-red"}`}>{bien == null ? "=" : bien ? "▲" : "▼"} {delta.v > 0 ? "+" : ""}{String(delta.v).replace(".", ",")}{delta.unidad}</span>}
        </span>
      )}
    </div>
  );
}

/**
 * Entregas de cada mes (barras) contra su punto de equilibrio (raya): la
 * barra que pasa la raya es un mes con ganancia. Tooltip con los números;
 * la tabla "Mes por mes" tiene lo mismo para leer.
 */
function GraficoEquilibrio({ meses, real }) {
  // El mes en curso todavía no terminó: no se marca arriba/abajo
  const enCurso = hoyAr().slice(0, 7);
  const tope = Math.max(1, ...real.map((m) => Math.max(m.entregas || 0, m.pe || 0)));
  const alto = 160;
  return (
    <figure className="m-0 rounded-lg border border-gypi-border p-3" aria-label="Entregas contra punto de equilibrio">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-[15px] font-bold">Entregas contra punto de equilibrio, por mes</span>
        <span className="flex items-center gap-3 text-[12px] text-gypi-dim">
          <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-sm bg-gypi-cyan" aria-hidden="true" />Entregas</span>
          <span className="flex items-center gap-1"><span className="inline-block w-4 border-t-2 border-dashed border-gypi-text" aria-hidden="true" />Equilibrio</span>
        </span>
      </figcaption>
      <svg className="block w-full h-[160px] border-b border-gypi-border" viewBox={`0 0 ${real.length * 100} ${alto}`} preserveAspectRatio="none" role="img" aria-label="Barras de entregas por mes con la raya del punto de equilibrio">
        {real.map((m, i) => {
          const h = Math.max(0, (m.entregas || 0) / tope) * alto;
          const pe = m.pe == null ? null : alto - (m.pe / tope) * alto;
          const arriba = m.pe != null && m.entregas >= m.pe;
          return (
            <g key={meses[i]}>
              <title>{`${nombreMes(meses[i])}: entregas ${miles(m.entregas)} · equilibrio ${miles(m.pe)}${m.pe == null ? "" : arriba ? " · arriba" : " · abajo"}`}</title>
              <rect x={i * 100 + 22} y={alto - h} width={56} height={h} rx={3} className="fill-gypi-cyan" />
              {pe != null && <line x1={i * 100 + 4} x2={i * 100 + 96} y1={pe} y2={pe} className="stroke-gypi-text" strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
            </g>
          );
        })}
      </svg>
      <div className="flex gap-1.5 mt-1">
        {real.map((m, i) => (
          <span key={meses[i]} className="flex-1 text-center text-[12px] text-gypi-dim whitespace-nowrap overflow-hidden">
            {nombreMes(meses[i]).split(" ")[0]}
            {meses[i] === enCurso
              ? <span className="block font-semibold">en curso</span>
              : <span className={`block font-semibold ${m.pe == null ? "" : m.entregas >= m.pe ? "text-gypi-green-ink" : "text-gypi-red"}`}>{m.pe == null ? "—" : m.entregas >= m.pe ? "▲" : "▼"}</span>}
          </span>
        ))}
      </div>
    </figure>
  );
}
